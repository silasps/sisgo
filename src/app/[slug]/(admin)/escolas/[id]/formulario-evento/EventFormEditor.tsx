import { createAdminClient } from '@/lib/supabase/admin'
import { unitKey, unitName } from '@/lib/finance/receiving'
import { createClient } from '@/lib/supabase/server'
import { notFound, redirect } from 'next/navigation'
import Link from '@/components/ui/PrefetchLink'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { isManagementRole } from '@/lib/auth/permissions'
import { canManagePayments } from '@/lib/auth/payment-access'
import { getSchoolLink } from '@/lib/auth/unit-access'
import { SubmitButton } from '@/components/ui/SubmitButton'
import { CurrencyField } from '@/components/ui/CurrencyField'
import type { FormConfig } from '@/lib/school/formConfig'
import {
  DEFAULT_AGE_BANDS, DEFAULT_EVENT_FORM, normalizeAddons, normalizeEventForm, normalizePackages,
  type AgeBand, type EventFormConfig,
} from '@/lib/school/eventForm'
import { PackagesEditor } from './PackagesEditor'
import { eventFormPt } from '@/lib/i18n/eventForm/pt'


const BAND_ROWS = 3

// Configuração do formulário de evento por blocos (lib/school/eventForm.ts).
// Fica na escola (tipo "evento"); pagamento/Pix, orientações de hospedagem e
// informações pós-inscrição continuam em Configurar formulário (servem aos
// dois formulários).
// Aberta pela área do evento (/eventos/[classId]/formulario): eventClassId diz
// para onde voltar depois de salvar.
export async function EventFormEditor({ slug, id, saved, eventClassId }: { slug: string; id: string; saved?: string; eventClassId: string }) {
  const here = `/${slug}/eventos/${eventClassId}/formulario`
  const supabase = await createClient()
  const sb = createAdminClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) notFound()
  const { data: org } = await supabase.from('organizations').select('id').eq('slug', slug).single()
  if (!org) notFound()
  const { role, preview, allRoles } = await getCurrentOrganizationRole(supabase, user.id, org.id)
  const canEdit = isManagementRole(role) || (await getSchoolLink({ userId: user.id, orgId: org.id, role, preview }, id)) === 'lider'
  if (!canEdit) notFound()

  const { data: school } = await sb.from('schools').select('id, name, school_type, form_config').eq('id', id).eq('organization_id', org.id).single()
  if (!school || school.school_type !== 'evento') notFound()

  const canConfigurePayments = await canManagePayments(sb, { userId: user.id, orgId: org.id, role, allRoles })
  const { eventGateway } = await import('@/lib/school/eventPayments')
  const { ready: gatewayOk, receiving } = await eventGateway(sb, org.id, id)
  const receiverName = receiving.receiver === 'own' && receiving.unit ? await unitName(sb, org.id, receiving.unit) : null
  const ownKey = receiving.receiver === 'own' && receiving.unit ? unitKey(receiving.unit) : null
  const current = normalizeEventForm((school.form_config as FormConfig | null)?.event_form)
  const enabled = !!current
  const config: EventFormConfig = current ?? DEFAULT_EVENT_FORM
  // As faixas com teto viram linhas editáveis; a última (sem teto) é "demais idades".
  const cappedBands = config.age_bands.filter(b => b.max_age != null).slice(0, BAND_ROWS)
  const othersPercent = config.age_bands.find(b => b.max_age == null)?.percent ?? 100

  async function salvar(fd: FormData) {
    'use server'
    const { createAdminClient: adm } = await import('@/lib/supabase/admin')
    const { createClient: createServerClient } = await import('@/lib/supabase/server')
    const { getCurrentOrganizationRole: getRole } = await import('@/lib/auth/org-role')
    const { isManagementRole: isMgmt } = await import('@/lib/auth/permissions')
    const { getSchoolLink: getLink } = await import('@/lib/auth/unit-access')
    const db = adm()
    const authClient = await createServerClient()
    const { data: { user: actionUser } } = await authClient.auth.getUser()
    if (!actionUser) return
    const { data: orgRow } = await db.from('organizations').select('id').eq('slug', slug).single()
    if (!orgRow) return
    const { role: r, preview: p } = await getRole(authClient, actionUser.id, orgRow.id)
    const allowed = isMgmt(r) || (await getLink({ userId: actionUser.id, orgId: orgRow.id, role: r, preview: p }, id)) === 'lider'
    if (!allowed) return

    const num = (k: string): number | null => {
      const raw = (fd.get(k) as string | null)?.trim()
      if (!raw) return null
      const n = Number(raw.replace(',', '.'))
      return Number.isFinite(n) ? n : null
    }
    const bands: AgeBand[] = []
    for (let i = 0; i < BAND_ROWS; i++) {
      const maxAge = num(`band_${i}_max`)
      const percent = num(`band_${i}_pct`)
      if (maxAge != null && percent != null) bands.push({ max_age: Math.max(0, Math.round(maxAge)), percent: Math.min(100, Math.max(0, percent)) })
    }
    bands.sort((a, b) => (a.max_age ?? 0) - (b.max_age ?? 0))
    bands.push({ max_age: null, percent: Math.min(100, Math.max(0, num('band_others_pct') ?? 100)) })

    const eventForm: EventFormConfig = {
      blocks: {
        familia: fd.get('block_familia') === 'on',
        hospedagem: fd.get('block_hospedagem') === 'on',
        saude: fd.get('block_saude') === 'on',
        igreja_base: fd.get('block_igreja_base') === 'on',
      },
      terms: ((fd.get('terms') as string | null) ?? '').split('\n').map(t => t.replace(/^[\s•\-*\d.)]+/, '').trim()).filter(Boolean),
      age_bands: bands,
      day_use_price: fd.get('day_use_enabled') === 'on' ? (num('day_use_price') ?? 0) : null,
      checkin_mode: fd.get('checkin_mode') === 'diario' ? 'diario' : 'chegada',
      payment_mode: fd.get('payment_mode') === 'automatico' ? 'automatico' : 'manual',
      packages: normalizePackages(parseJson(fd.get('packages_json'))),
      adicionais: normalizeAddons(parseJson(fd.get('adicionais_json'))),
      waitlist: fd.get('waitlist') === 'on',
    }

    const { data: row } = await db.from('schools').select('form_config').eq('id', id).single()
    const formConfig = (row?.form_config as FormConfig | null) ?? {}
    await db.from('schools').update({
      form_config: { ...formConfig, event_form: fd.get('enabled') === 'on' ? eventForm : null },
    }).eq('id', id)

    redirect(`${here}?saved=${Date.now()}&flash_success=${encodeURIComponent('Formulário do evento salvo.')}`)
  }

  return (
    <>
      <main className="p-4 md:p-6 max-w-2xl mx-auto">
        <div className="bg-indigo-600 text-white rounded-2xl p-5 mb-5">
          <h1 className="text-lg font-black">Formulário do evento por blocos</h1>
          <p className="text-indigo-100 text-sm mt-1">
            Um formulário curto, só com o que o evento precisa. Ligue os blocos que fazem sentido: um evento
            pequeno e gratuito fica com &ldquo;Seus dados&rdquo; e os termos; com hospedagem, família e pagamento,
            são no máximo 5 etapas + pagamento.
          </p>
          <p className="text-indigo-200 text-xs mt-2">
            Valores (diária, pacote), datas, local e vagas ficam em Configurar. Chave Pix, orientações de
            hospedagem e informações pós-inscrição ficam em{' '}
            <Link href={`/${slug}/escolas/${id}/formulario`} className="underline font-semibold text-white">Pix e textos do formulário</Link>.
          </p>
        </div>

        <form key={saved ?? 'inicial'} action={salvar} className="space-y-4">
          <section className="bg-white rounded-xl border border-gray-200 p-5">
            <Toggle name="enabled" defaultChecked={enabled} label="Usar o formulário por blocos neste evento"
              description="Desligado, o evento volta para o formulário completo de 16 seções (o mesmo das escolas)." />
          </section>

          <section className="bg-white rounded-xl border border-gray-200 p-5 space-y-4">
            <div>
              <h2 className="font-semibold text-gray-900 text-sm">Blocos</h2>
              <p className="text-xs text-gray-400 mt-0.5">&ldquo;Seus dados&rdquo; (nome, e-mail, celular, CPF, nascimento, sexo, cidade) e os termos aparecem sempre.</p>
            </div>
            <Toggle name="block_familia" defaultChecked={config.blocks.familia} label="Família no mesmo pedido"
              description="O responsável inscreve cônjuge e filhos numa inscrição só. Cada pessoa aparece separada em Inscrições, ligada à família. A capa avisa para não fazer duas inscrições." />
            <Toggle name="block_hospedagem" defaultChecked={config.blocks.hospedagem} label="Hospedagem"
              description="Chegada e saída, acomodação (masculina, feminina, casal ou família, pelo que a pessoa informou) com vagas ao vivo." />
            <Toggle name="block_saude" defaultChecked={config.blocks.saude} label="Saúde e emergência"
              description="Contato de emergência e, de cada pessoa, alergia, restrição alimentar, medicamento e condição de saúde." />
            <Toggle name="block_igreja_base" defaultChecked={config.blocks.igreja_base} label="Igreja ou base de origem"
              description="Pergunta opcional em “Seus dados”." />
          </section>

          <section className="bg-white rounded-xl border border-gray-200 p-5 space-y-3">
            <div>
              <h2 className="font-semibold text-gray-900 text-sm">Pacotes</h2>
              <p className="text-xs text-gray-400 mt-0.5">
                Opcional. Monte as opções do evento (ex.: &ldquo;Só o evento&rdquo;, &ldquo;Evento + hospedagem&rdquo;, &ldquo;Um dia&rdquo;) e
                cada pessoa da inscrição escolhe a sua. Com um pacote só e sem adicionais, ninguém precisa escolher nada.
                Com pacotes, o valor da turma (diária/valor base) e o day use abaixo deixam de valer; a hospedagem é
                perguntada só para quem escolheu pacote com hospedagem.
              </p>
            </div>
            <PackagesEditor packages={config.packages} adicionais={config.adicionais} />
          </section>

          <section className="bg-white rounded-xl border border-gray-200 p-5 space-y-3">
            <h2 className="font-semibold text-gray-900 text-sm">Vagas esgotadas</h2>
            <Toggle name="waitlist" defaultChecked={config.waitlist} label="Lista de espera"
              description="Quando acabar a vaga (do evento, da acomodação ou do pacote), a pessoa é avisada logo no começo e pode terminar a inscrição na lista de espera, sem pagar. Em Inscrições, a equipe oferece a vaga quando alguém desistir." />
          </section>

          <section className="bg-white rounded-xl border border-gray-200 p-5 space-y-3">
            <div>
              <h2 className="font-semibold text-gray-900 text-sm">Sem hospedagem (day use)</h2>
              <p className="text-xs text-gray-400 mt-0.5">Com o bloco de hospedagem ligado, deixa a pessoa escolher vir só para o evento, com outro valor.</p>
            </div>
            <Toggle name="day_use_enabled" defaultChecked={config.day_use_price != null} label="Oferecer inscrição sem hospedagem" />
            <CurrencyField name="day_use_price" label="Valor por pessoa sem hospedagem (R$)" defaultValue={config.day_use_price} />
          </section>

          <section className="bg-white rounded-xl border border-gray-200 p-5 space-y-3">
            <div>
              <h2 className="font-semibold text-gray-900 text-sm">Valor por idade</h2>
              <p className="text-xs text-gray-400 mt-0.5">
                Percentual do valor que cada faixa paga, pela idade no primeiro dia do evento. Deixe a linha em
                branco para não usar. Padrão: até 5 anos não paga, de 6 a 12 paga 50%.
              </p>
            </div>
            {Array.from({ length: BAND_ROWS }, (_, i) => {
              const band = cappedBands[i] ?? (current ? undefined : DEFAULT_AGE_BANDS.filter(b => b.max_age != null)[i])
              return (
                <div key={i} className="flex flex-wrap items-center gap-2 text-sm text-gray-700">
                  <span>Até</span>
                  <input name={`band_${i}_max`} type="number" min={0} max={120} defaultValue={band?.max_age ?? ''}
                    className="w-20 px-3 py-2 border border-gray-200 rounded-lg text-sm" />
                  <span>anos paga</span>
                  <input name={`band_${i}_pct`} type="number" min={0} max={100} defaultValue={band?.percent ?? ''}
                    className="w-20 px-3 py-2 border border-gray-200 rounded-lg text-sm" />
                  <span>%</span>
                </div>
              )
            })}
            <div className="flex flex-wrap items-center gap-2 text-sm text-gray-700 border-t border-gray-100 pt-3">
              <span>Demais idades pagam</span>
              <input name="band_others_pct" type="number" min={0} max={100} defaultValue={othersPercent}
                className="w-20 px-3 py-2 border border-gray-200 rounded-lg text-sm" />
              <span>%</span>
            </div>
          </section>

          <section className="bg-white rounded-xl border border-gray-200 p-5 space-y-2">
            <h2 className="font-semibold text-gray-900 text-sm">Termos do evento</h2>
            <p className="text-xs text-gray-400">Um por linha. Em branco, usa os termos padrão (abaixo, como exemplo). A pessoa confirma todos com um único &ldquo;li e concordo&rdquo;.</p>
            <textarea name="terms" rows={7} defaultValue={config.terms.join('\n')}
              placeholder={eventFormPt.termos.defaults.join('\n')}
              className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-400 resize-y" />
          </section>

          <section className="bg-white rounded-xl border border-gray-200 p-5 space-y-3">
            <h2 className="font-semibold text-gray-900 text-sm">Check-in na porta (QR Code)</h2>
            <p className="text-xs text-gray-400">Cada participante confirmado recebe um QR Code por e-mail; a equipe e os credenciadores leem na entrada.</p>
            <Radio name="checkin_mode" value="chegada" defaultChecked={config.checkin_mode === 'chegada'} label="Só na chegada"
              description="Um check-in por pessoa. Ler de novo mostra que já entrou, com o horário." />
            <Radio name="checkin_mode" value="diario" defaultChecked={config.checkin_mode === 'diario'} label="Um check-in por dia"
              description="Presença diária: o QR vale de novo a cada dia do evento." />
          </section>

          <section className="bg-white rounded-xl border border-gray-200 p-5 space-y-3">
            <h2 className="font-semibold text-gray-900 text-sm">Pagamento</h2>
            <Radio name="payment_mode" value="manual" defaultChecked={config.payment_mode === 'manual'} label="Pix manual com comprovante"
              description="A pessoa copia a chave Pix e anexa o comprovante; a equipe confere." />
            <Radio name="payment_mode" value="automatico" defaultChecked={config.payment_mode === 'automatico'} label="Pagamento automático"
              description="A pessoa paga pela plataforma de quem recebe (Pix com QR Code, PayPal ou Stripe) e a inscrição é confirmada sozinha. Sem plataforma configurada, continua no manual." />
            <p className={`text-xs rounded-lg px-3 py-2 border ${gatewayOk ? 'text-green-800 bg-green-50 border-green-200' : 'text-amber-800 bg-amber-50 border-amber-200'}`}>
              {receiverName ? `Quem recebe este evento: ${receiverName}, na própria conta. ` : 'Quem recebe este evento: a base. '}
              {gatewayOk ? 'Plataforma de pagamento pronta.' : 'Ainda não há plataforma de pagamento pronta: com "automático", o formulário segue no Pix manual até quem cuida do recebimento configurar.'}
              {receiving.pix && ` No Pix manual, aparece a chave ${receiving.pix.key}, cadastrada no Financeiro, e não a do formulário. Confira se o texto de pagamento não cita outra.`}
              {canConfigurePayments && (
                <> <Link href={ownKey ? `/${slug}/financeiro/repasses/${ownKey}` : `/${slug}/configuracoes/pagamentos-inscricoes`} className="font-semibold underline">Configurar plataforma</Link></>
              )}
            </p>
          </section>

          <div className="flex items-center justify-end gap-3">
            <Link href={`/${slug}/eventos/${eventClassId}`} className="text-sm text-gray-500 hover:text-gray-800">Cancelar</Link>
            <SubmitButton pendingText="Salvando…" className="px-5 py-2.5 bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white text-sm font-semibold rounded-lg">
              Salvar
            </SubmitButton>
          </div>
        </form>
      </main>
    </>
  )
}

function parseJson(raw: FormDataEntryValue | null): unknown {
  try { return typeof raw === 'string' ? JSON.parse(raw) : null } catch { return null }
}

function Toggle({ name, label, description, defaultChecked }: { name: string; label: string; description?: string; defaultChecked?: boolean }) {
  return (
    <label className="flex items-start gap-3 cursor-pointer">
      <div className="relative mt-0.5 flex-shrink-0">
        <input type="checkbox" name={name} defaultChecked={defaultChecked} className="sr-only peer" />
        <div className="w-10 h-6 bg-gray-200 peer-checked:bg-brand-500 rounded-full transition-colors" />
        <div className="absolute left-1 top-1 w-4 h-4 bg-white rounded-full shadow transition-transform peer-checked:translate-x-4" />
      </div>
      <div>
        <p className="text-sm font-medium text-gray-900">{label}</p>
        {description && <p className="text-xs text-gray-500">{description}</p>}
      </div>
    </label>
  )
}

function Radio({ name, value, label, description, defaultChecked }: { name: string; value: string; label: string; description?: string; defaultChecked?: boolean }) {
  return (
    <label className="flex items-start gap-3 cursor-pointer rounded-lg border border-gray-200 p-3 has-[:checked]:border-brand-400 has-[:checked]:bg-brand-50">
      <input type="radio" name={name} value={value} defaultChecked={defaultChecked} className="mt-0.5 accent-brand-500" />
      <div>
        <p className="text-sm font-medium text-gray-900">{label}</p>
        {description && <p className="text-xs text-gray-500">{description}</p>}
      </div>
    </label>
  )
}
