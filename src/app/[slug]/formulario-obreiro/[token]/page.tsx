import { completionContext, incompleteSections } from '@/lib/staff/staffFormCompletion'
import { createAdminClient } from '@/lib/supabase/admin'
import { shareMetadata, getShareOrg, FORM_SHARE_HINT } from '@/lib/shareMetadata'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import { FormularioObreiro } from './FormularioObreiro'
import { CheckCircle2 } from 'lucide-react'
import { getStaffFormDict, normalizeStaffLang } from '@/lib/i18n/staff-forms'
import { PROFILE_COMPLETION_BLOCK_AFTER } from '@/lib/profile-completion'
import { getRequiredDocuments } from '@/lib/org-documents/pending'
import { SignOnlyPanel } from '@/components/org-documents/SignOnlyPanel'
import { isMinorByBirthDate } from '@/lib/staff/obreiroPendencias'

type Props = {
  params: Promise<{ slug: string; token: string }>
  searchParams: Promise<{ print?: string; lang?: string }>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, token } = await params
  const org = await getShareOrg(slug)
  const { data: app } = await createAdminClient().from('staff_applications')
    .select('person_id, ministries(name)').eq('token', token).maybeSingle()
  const ministry = (app?.ministries as unknown as { name: string } | null)?.name
  // Obreiro que já serve (importado) só está atualizando o cadastro.
  const { data: profile } = app?.person_id
    ? await createAdminClient().from('staff_profiles').select('id').eq('person_id', app.person_id).eq('active', true).limit(1).maybeSingle()
    : { data: null }
  const title = profile ? 'Atualização do seu cadastro de obreiro' : `Inscrição de obreiro${ministry ? ` — ${ministry}` : ''}`
  return shareMetadata(slug, { title, description: `${org?.name ?? ''} · ${FORM_SHARE_HINT}`.replace(/^ · /, ''), noindex: true })
}

export default async function FormularioObreiroPage({ params, searchParams }: Props) {
  const { slug, token } = await params
  const { print, lang } = await searchParams
  const printMode = print === '1'
  const sb = createAdminClient()

  const { data: app } = await sb
    .from('staff_applications')
    .select(`
      id, status, current_section, form_data, token_expires_at, pastor_reference_skip_reason, amigo_reference_skip_reason,
      organization_id, ministry_id, reminder_skips, person_id,
      staff_interest_forms(full_name, email, phone, language),
      ministries(name)
    `)
    .eq('token', token)
    .single()

  if (!app) notFound()

  // Quem já tem perfil ativo de obreiro tá só confirmando/atualizando o
  // cadastro (ex.: importado em massa, ver CadastroIncompletoAlert) — não é
  // uma candidatura nova, então o texto de boas-vindas muda (ver banner
  // abaixo). Sem isso todo mundo lê "bem-vindo à inscrição", mesmo quem já
  // faz parte da instituição.
  const { data: existingProfile } = await sb
    .from('staff_profiles')
    .select('id')
    .eq('person_id', app.person_id)
    .eq('active', true)
    .maybeSingle()
  const isUpdatingExisting = !!existingProfile

  const { data: org } = await sb
    .from('organizations')
    .select('slug, active, name, org_type, staff_communication_languages, staff_friend_reference_required')
    .eq('id', app.organization_id)
    .single()

  if (!org?.active || org.slug !== slug) notFound()

  // Sem `?lang=` na URL e sem idioma salvo no formulário, o padrão segue os
  // idiomas de comunicação configurados pela organização (pt se disponível,
  // senão o primeiro da lista) em vez de cair direto para 'pt' fixo.
  const orgStaffLanguages = (org.staff_communication_languages as string[] | null) ?? []
  const orgDefaultLang = orgStaffLanguages.includes('pt') ? 'pt' : (orgStaffLanguages[0] ?? 'pt')

  const preform = app.staff_interest_forms as unknown as {
    full_name?: string; email?: string; phone?: string; language?: string
  } | null
  const formData = { ...((app.form_data as Record<string, unknown>) ?? {}) }
  // Quem o DH escolheu para recomendar é assunto do DH, não vai para a tela.
  delete formData.referencias
  const prefillFromForm = (formData.prefill as Record<string, string | undefined>) ?? {}

  // Documentos já enviados em visitas anteriores ficam salvos como
  // `{path, name, type, size, uploaded_at}` dentro de cada seção do
  // form_data — o bucket é privado, então pra mostrar a miniatura de volta
  // no formulário (em vez de só "nenhum arquivo escolhido" de novo) cada um
  // precisa de uma URL assinada, gerada aqui no server component.
  const documentUrls: Record<string, { url: string; name: string; type: string; size?: number }> = {}
  const docEntries: Array<[string, { path: string; name: string; type: string; size?: number }]> = []
  for (const section of Object.values(formData)) {
    if (!section || typeof section !== 'object') continue
    for (const [key, value] of Object.entries(section as Record<string, unknown>)) {
      const doc = value as { path?: string; name?: string; type?: string; size?: number } | undefined
      if (doc?.path && doc.name && doc.type) docEntries.push([key, doc as { path: string; name: string; type: string; size?: number }])
    }
  }
  if (docEntries.length) {
    const signedUrls = await Promise.all(
      docEntries.map(([, doc]) => sb.storage.from('staff-application-documents').createSignedUrl(doc.path, 3600))
    )
    docEntries.forEach(([key, doc], i) => {
      const url = signedUrls[i].data?.signedUrl
      if (url) documentUrls[key] = { url, name: doc.name, type: doc.type, size: doc.size }
    })
  }
  const prefill = {
    nome: preform?.full_name ?? prefillFromForm.nome,
    email: preform?.email ?? prefillFromForm.email,
    telefone: preform?.phone ?? prefillFromForm.telefone,
    idioma: preform?.language ?? prefillFromForm.idioma,
  }

  const pageLang = normalizeStaffLang(lang ?? prefill.idioma ?? orgDefaultLang)
  const dict = getStaffFormDict(pageLang)
  const d = dict.bigFormChrome
  // Readmissão: dados do último cadastro recuperados (ver staffApplicationInvite).
  const readmission = (formData.prefill as { readmissao?: { documentos?: string[] } } | undefined)?.readmissao ?? null

  if (new Date(app.token_expires_at!) < new Date()) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-6">
        <div className="bg-white rounded-2xl shadow p-10 max-w-md text-center">
          <p className="text-4xl mb-4">⏰</p>
          <h1 className="text-xl font-bold text-gray-900 mb-2">{d.link_expired_title}</h1>
          <p className="text-gray-500 text-sm">{d.link_expired_body}</p>
        </div>
      </div>
    )
  }

  const documents = await getRequiredDocuments(sb, {
    organizationId: app.organization_id, audiences: ['obreiro'], personIds: [app.person_id], staffApplicationId: app.id,
  })
  const s2 = (formData.s2 as Record<string, string> | undefined) ?? {}

  if (app.status === 'enviado' || app.status === 'em_analise' || app.status === 'aprovado') {
    // Já enviou antes de existir (ou de mudar) um documento: o mesmo link abre só as assinaturas.
    if (documents.some(doc => doc.status !== 'assinado')) {
      return (
        <SignOnlyPanel orgName={org.name} lang={pageLang} tone="amber" source={{ tipo: 'obreiro', slug, token }} documents={documents}
          defaultName={s2.nome ?? prefill.nome} defaultCpf={s2.cpf} foreigner={s2.is_brasileiro === 'nao'} isMinor={isMinorByBirthDate(s2.data_nascimento)} />
      )
    }
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-6">
        <div className="bg-white rounded-2xl shadow p-10 max-w-md text-center">
          <CheckCircle2 className="size-12 mx-auto mb-4 text-green-500" />
          <h1 className="text-xl font-bold text-gray-900 mb-2">{d.already_sent_title}</h1>
          <p className="text-gray-500 text-sm">{d.already_sent_body}</p>
        </div>
      </div>
    )
  }

  const ministry = app.ministries as unknown as { name: string } | null

  // Obreiro que já serve só atualiza o cadastro: não pede amigo. Rascunho que
  // passou da seção 4 sem informar o amigo volta para ela.
  const completion = completionContext({
    isUpdatingExisting,
    orgRequiresFriend: (org as { staff_friend_reference_required?: boolean }).staff_friend_reference_required !== false,
    formData: app.form_data,
    pastorSkipped: !!app.pastor_reference_skip_reason, amigoSkipped: !!app.amigo_reference_skip_reason,
  })
  const friendRequired = completion.friendRequired
  // Reabre na primeira seção incompleta, mesmo que a pessoa já tenha passado dela.
  const [firstIncomplete] = incompleteSections(formData, completion)
  const reopenAt = firstIncomplete && firstIncomplete.section < (app.current_section ?? 1) ? firstIncomplete : null
  const friendMissing = reopenAt?.section === 4 && reopenAt.started && reopenAt.missing.every(f => f.startsWith('amigo_'))

  const { data: ministriesRaw } = await sb
    .from('ministries')
    .select('id, name')
    .eq('organization_id', app.organization_id)
    .eq('active', true)
    .order('name')

  const ministries = (ministriesRaw ?? []) as { id: string; name: string }[]

  return (
    <div className="min-h-screen bg-gradient-to-br from-amber-50 via-white to-orange-50">

      <header className="bg-white border-b border-gray-100 px-4 sm:px-6 pb-4 pt-[calc(1rem+env(safe-area-inset-top))]">
        <div className="max-w-2xl mx-auto">
          <p className="text-xs font-bold text-amber-600 uppercase tracking-widest">
            {org.name}
          </p>
          <h1 className="text-lg font-bold text-gray-900 mt-0.5">
            {d.title}
          </h1>
          {ministry && <p className="text-sm text-gray-400">{ministry.name}</p>}
        </div>
      </header>

      <div className="print:hidden max-w-2xl mx-auto px-4 sm:px-6 pt-5 sm:pt-6">
        <div className="bg-amber-600 text-white rounded-2xl p-5 mb-6">
          <h2 className="font-bold text-base mb-1">
            {isUpdatingExisting ? d.welcome_title_update : readmission ? dict.readmission.welcome_title : d.welcome_title}
          </h2>
          <p className="text-sm text-amber-100 leading-relaxed">
            {printMode ? d.welcome_body_print : isUpdatingExisting ? d.welcome_body_update : readmission ? dict.readmission.welcome_body : d.welcome_body_online}
          </p>
        </div>
      </div>

      <main className="max-w-2xl mx-auto px-4 sm:px-6 pb-28 sm:pb-24">
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-6 md:p-8">
          <FormularioObreiro
            slug={slug}
            token={token}
            applicationId={app.id}
            orgName={org.name}
            ministryName={ministry?.name}
            ministryId={app.ministry_id}
            ministries={ministries}
            prefill={prefill}
            initialSection={reopenAt?.section ?? app.current_section ?? 1}
            sectionIncomplete={!!reopenAt}
            leaderReferenceRequired={completion.leaderReferenceRequired}
            friendRequired={friendRequired}
            friendMissing={friendMissing}
            initialData={formData}
            initialLang={pageLang}
            printMode={printMode}
            documents={documents}
            documentUrls={documentUrls}
            canExit={(app.reminder_skips ?? 0) < PROFILE_COMPLETION_BLOCK_AFTER}
            isUpdatingExisting={isUpdatingExisting}
            readmission={readmission}
          />
        </div>

        <p className="text-center text-xs text-gray-400 mt-6">
          {d.footer_contact}
        </p>
        <p className="text-center text-xs text-gray-400 mt-1.5">
          <Link href={`/${slug}/privacidade`} target="_blank" className="underline hover:text-gray-600">{d.privacy_notice}</Link>
        </p>
      </main>
    </div>
  )
}
