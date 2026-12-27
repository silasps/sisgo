'use client'

import { useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { LangSwitcher } from '@/components/ui/LangSwitcher'
import { normalizeLang, type Lang } from '@/lib/i18n/forms'
import { getEventFormDict } from '@/lib/i18n/eventForm'
import {
  applyEventDerived, eventMembers, packageLodging, packageStepNeeded, priceForFormData, usesPackages,
  type EventFormConfig, type EventPricingInput,
} from '@/lib/school/eventForm'
import type { OrganizerContactInfo } from '@/components/forms/OrganizerContact'
import type { PixInfo } from '@/lib/school/formConfig'
import type { CategoriaHospedagem } from '@/lib/students/classCapacity'
import { conferirVagasEvento, enviarInscricaoEvento, salvarEtapaEvento } from './actions'
import { Capa, TelaEnviado } from './Capa'
import { EtapaDados } from './EtapaDados'
import { EtapaFamilia } from './EtapaFamilia'
import { EtapaHospedagem } from './EtapaHospedagem'
import { EtapaPacote } from './EtapaPacote'
import { EtapaSaude } from './EtapaSaude'
import { EtapaTermos } from './EtapaTermos'
import { TelaPagamento } from './TelaPagamento'
import { TelaPixAutomatico } from './TelaPixAutomatico'
import { AvailabilityNotice, ErrorBox, tr } from './ui'
import { backupStepFields, clearStepBackup, useRestoreStepFields } from './formBackup'
import type { EvFormData, EventInfo, Patch, StepId, StepProps } from './types'

type Screen = StepId | 'capa' | 'pagamento' | 'enviado'

// Formulário de inscrição de evento por blocos — ver lib/school/eventForm.ts.
// Cada etapa salva no servidor ao avançar (salvarEtapaEvento), então a
// pessoa pode fechar e voltar pelo mesmo link de onde parou: recarregar
// abre direto na etapa em que parou (não na capa), e o que estava sendo
// digitado na etapa aberta volta da cópia local (formBackup.ts). Reabrir o
// link público no mesmo aparelho também volta para este rascunho (cookie
// gravado em salvarEtapaEvento, lido na página /matricula).
export function FormularioEvento({
  slug, token, config, pricing, event, initialStep, initialData, categoriesFull, packagesFull, contact,
  pix, paymentInfo, automaticPix, lodgingGuidelines, eventInfo, eventInfoPdfUrl, initialLang, receiptOnly, full, newRegistrationUrl,
}: {
  slug: string
  token: string
  config: EventFormConfig
  pricing: EventPricingInput
  event: EventInfo
  initialStep: number
  initialData: EvFormData
  categoriesFull: Record<CategoriaHospedagem, boolean> | null
  packagesFull: Record<string, boolean>
  contact: OrganizerContactInfo | null
  pix: PixInfo | null
  paymentInfo: string | null
  /** Pix automático pelo gateway (organizador escolheu e a base tem gateway pronto). */
  automaticPix: boolean
  lodgingGuidelines: string[]
  eventInfo: string | null
  eventInfoPdfUrl: string | null
  initialLang: string
  /** Já enviada sem o comprovante exigido: abre direto no pagamento. */
  receiptOnly: boolean
  /** Turma sem nenhuma vaga — a capa avisa em vez de deixar começar. */
  full: boolean
  /** Link público que começa outra inscrição (ignora o rascunho lembrado neste aparelho). */
  newRegistrationUrl: string | null
}) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [lang, setLangState] = useState<Lang>(normalizeLang(initialLang))
  const d = getEventFormDict(lang)

  // Etapas conforme os blocos ligados e o que a pessoa já escolheu: com
  // pacotes, "Hospedagem" só aparece se alguém escolheu pacote com hospedagem.
  function stepsFor(fd: EvFormData): StepId[] {
    const packages = usesPackages(config)
    const lodging = packages ? packageLodging(config, fd as Record<string, unknown>).hospedes > 0 : config.blocks.hospedagem
    return [
      'dados',
      ...(config.blocks.familia ? ['familia' as const] : []),
      ...(packages && packageStepNeeded(config) ? ['pacote' as const] : []),
      ...(lodging ? ['hospedagem' as const] : []),
      ...(config.blocks.saude ? ['saude' as const] : []),
      'termos',
    ]
  }

  const [data, setData] = useState<EvFormData>(initialData)
  const steps = stepsFor(data)
  const resuming = !!initialData.s1?.nome
  const resumeStep = steps[Math.min(Math.max(initialStep, 1), steps.length) - 1] ?? 'dados'
  // Rascunho já começado abre na etapa em que parou; sem vaga, a capa avisa antes.
  const resumeDirect = resuming && !receiptOnly && !full
  // Voltou da página da plataforma (PayPal, Stripe): abre direto na conferência do pagamento.
  const returningFromCheckout = automaticPix && resuming && searchParams.get('pagamento') === '1'
  const [screen, setScreen] = useState<Screen>(() => {
    if (receiptOnly || returningFromCheckout) return 'pagamento'
    return resumeDirect ? resumeStep : 'capa'
  })
  const [resumedNotice, setResumedNotice] = useState(resumeDirect)
  const stepRef = useRef<HTMLDivElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [names, setNames] = useState<string[]>([])
  // Vaga esgotada com lista de espera: a pessoa confirma antes de seguir (sem pagar).
  const [waitOffer, setWaitOffer] = useState<null | { resume: () => Promise<void> }>(null)
  const [waitlisted, setWaitlisted] = useState(false)
  const [sentWaitlist, setSentWaitlist] = useState(false)

  // Etapa aberta: devolve o que estava digitado e não salvo (cópia local).
  useRestoreStepFields(stepRef, token, screen)

  const price = priceForFormData(config, pricing, data)
  const paymentRequired = price.total > 0 && (automaticPix || !!pix || !!paymentInfo) && !waitlisted

  function setLang(l: Lang) {
    setLangState(l)
    const params = new URLSearchParams(searchParams.toString())
    params.set('lang', l)
    router.replace(`${pathname}?${params.toString()}`, { scroll: false })
  }

  function go(next: Screen) {
    setError('')
    setWaitOffer(null)
    setResumedNotice(false)
    if (next === 'enviado') clearStepBackup(token)
    setScreen(next)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function mergeLocal(patch: Patch): EvFormData {
    const next: EvFormData = { ...data }
    for (const key of ['s1', 's4', 's5', 's8', 's12'] as const) {
      if (patch[key]) next[key] = { ...(data[key] ?? {}), ...patch[key] }
    }
    if (patch.ev) next.ev = { ...(data.ev ?? { v: 1 }), ...patch.ev } as EvFormData['ev']
    // Mesmo cálculo do servidor (pessoas, hospedagem, acomodação).
    return applyEventDerived(config, next as Record<string, unknown>) as EvFormData
  }

  // Rede oscilando (a chamada nem chega ao servidor): salvar a etapa é
  // idempotente — o mesmo patch grava o mesmo — então tenta mais uma vez
  // antes de mostrar "confira sua conexão".
  async function saveWithRetry(patch: Patch, nextStep: number) {
    try {
      return await salvarEtapaEvento(slug, token, patch, nextStep)
    } catch {
      await new Promise(resolve => setTimeout(resolve, 1500))
      return await salvarEtapaEvento(slug, token, patch, nextStep)
    }
  }

  /** Confere as vagas no servidor: ok, segue na lista de espera, oferece a lista ou para com erro. */
  async function checkCapacity(): Promise<'ok' | 'wait' | 'offer' | 'stop'> {
    const capacity = await conferirVagasEvento(slug, token)
    if ('error' in capacity) {
      if (capacity.waitlist) return 'offer'
      setError(capacity.error ?? d.nav.error_generic)
      return 'stop'
    }
    setWaitlisted(!!capacity.waitlist)
    return capacity.waitlist ? 'wait' : 'ok'
  }

  async function acceptWaitlist() {
    if (!waitOffer) return
    setBusy(true)
    setError('')
    try {
      const saved = await saveWithRetry({ ev: { aceita_espera: 'sim' } }, Math.max(1, steps.indexOf(screen as StepId) + 1))
      if ('error' in saved) { setError(saved.error ?? d.nav.error_generic); return }
      setData(prev => ({ ...prev, ev: { ...(prev.ev ?? { v: 1 }), aceita_espera: 'sim' } as EvFormData['ev'] }))
      setWaitlisted(true)
      const resume = waitOffer.resume
      setWaitOffer(null)
      await resume()
    } catch {
      setError(d.nav.error_generic)
    } finally {
      setBusy(false)
    }
  }

  // Antes de enviar (ou de ir pro pagamento) confere a vaga de novo: ninguém
  // paga por vaga que acabou. Na lista de espera, envia sem pagar.
  async function submitFinal(current: EvFormData) {
    const capacity = await checkCapacity()
    if (capacity === 'stop') return
    if (capacity === 'offer') { setWaitOffer({ resume: () => submitFinal(current) }); return }
    const currentPrice = priceForFormData(config, pricing, current)
    if (capacity !== 'wait' && currentPrice.total > 0 && (automaticPix || !!pix || !!paymentInfo)) {
      go('pagamento')
      return
    }
    const sent = await enviarInscricaoEvento(slug, token)
    if ('error' in sent) { setError(sent.error ?? d.nav.error_generic); return }
    setNames(sent.names ?? [])
    setSentWaitlist(capacity === 'wait')
    go('enviado')
  }

  async function saveStep(stepId: StepId, patch: Patch, opts?: { checkCapacity?: boolean }) {
    setBusy(true)
    setError('')
    try {
      const patchWithLang = patch.ev || stepId === 'dados' ? { ...patch, ev: { ...(patch.ev ?? {}), lang } } : patch
      const merged = mergeLocal(patchWithLang)
      // As etapas seguintes dependem do que acabou de ser escolhido (ex.: pacote com hospedagem).
      const nextSteps = stepsFor(merged)
      const index = nextSteps.indexOf(stepId)
      const isLast = index === nextSteps.length - 1
      const saved = await saveWithRetry(patchWithLang, isLast ? index + 1 : index + 2)
      if ('error' in saved) { setError(saved.error ?? d.nav.error_generic); return }
      clearStepBackup(token, stepId)
      setData(merged)
      const proceed = async () => {
        if (isLast) await submitFinal(merged)
        else go(nextSteps[index + 1])
      }
      if (opts?.checkCapacity) {
        const capacity = await checkCapacity()
        if (capacity === 'stop') return
        if (capacity === 'offer') { setWaitOffer({ resume: proceed }); return }
      }
      await proceed()
    } catch {
      setError(d.nav.error_generic)
    } finally {
      setBusy(false)
    }
  }

  const header = (
    <div className="mb-6 flex justify-end">
      <LangSwitcher lang={lang} onChange={setLang} tone="indigo" />
    </div>
  )

  if (screen === 'enviado') {
    return (
      <TelaEnviado d={d} names={names} email={data.s5?.email ?? ''} family={eventMembers(data.ev).length > 0}
        eventInfo={eventInfo} eventInfoPdfUrl={eventInfoPdfUrl} waitlist={sentWaitlist} contact={contact} />
    )
  }

  if (screen === 'capa') {
    return (
      <div>
        {event.imageUrl && (
          // Banner do evento encostado nas bordas do cartão (padding p-4/sm:p-6/md:p-8 da página).
          // eslint-disable-next-line @next/next/no-img-element
          <img src={event.imageUrl} alt={event.name ?? ''}
            className="-mx-4 -mt-4 mb-5 aspect-[16/7] w-[calc(100%+2rem)] max-w-none rounded-t-2xl object-cover sm:-mx-6 sm:-mt-6 sm:w-[calc(100%+3rem)] md:-mx-8 md:-mt-8 md:w-[calc(100%+4rem)]" />
        )}
        {header}
        <Capa d={d} config={config} pricing={pricing} event={event} full={full} resuming={resuming}
          categoriesFull={categoriesFull} packagesFull={packagesFull} contact={contact}
          onStart={() => go(resuming ? resumeStep : 'dados')} />
      </div>
    )
  }

  if (screen === 'pagamento') {
    return (
      <div>
        {header}
        {automaticPix && !receiptOnly ? (
          <TelaPixAutomatico d={d} slug={slug} token={token} data={data} price={price} lodgingBlock={config.blocks.hospedagem}
            returning={returningFromCheckout}
            onBack={() => go('termos')}
            onDone={n => { setNames(n); go('enviado') }} />
        ) : (
          <TelaPagamento d={d} slug={slug} token={token} data={data} price={price} lodgingBlock={config.blocks.hospedagem}
            pix={pix} paymentInfo={paymentInfo} alreadySubmitted={receiptOnly}
            onBack={receiptOnly ? undefined : () => go('termos')}
            onDone={n => { setNames(n); go('enviado') }} />
        )}
      </div>
    )
  }

  const index = steps.indexOf(screen)
  const common: StepProps = {
    d, slug, token, data, config, pricing, event, busy, categoriesFull, packagesFull, contact,
    number: index + 1,
    total: steps.length,
    onBack: index > 0 ? () => go(steps[index - 1]) : () => go('capa'),
    onSave: (patch, opts) => saveStep(screen, patch, opts),
  }

  const firstName = (data.s1?.nome ?? '').trim().split(' ')[0]

  return (
    <div>
      {header}
      {resumedNotice && (
        <div className="mb-5 rounded-xl border border-indigo-100 bg-indigo-50 px-4 py-3 text-sm text-indigo-900">
          <p>{newRegistrationUrl && firstName ? tr(d.nav.resumed_named, { nome: firstName }) : d.nav.resumed}</p>
          {newRegistrationUrl && (
            <a href={newRegistrationUrl} className="mt-1 inline-block text-xs font-semibold text-indigo-700 underline hover:text-indigo-900">
              {d.nav.resumed_not_you}
            </a>
          )}
        </div>
      )}
      {/* key: cada etapa monta do zero com os dados salvos (defaultValue).
          onInput/onChange: cópia local do que está sendo digitado (formBackup.ts). */}
      <div key={screen} ref={stepRef}
        onInput={() => backupStepFields(stepRef.current, token, screen)}
        onChange={() => backupStepFields(stepRef.current, token, screen)}>
        {screen === 'dados' && <EtapaDados {...common} />}
        {screen === 'familia' && <EtapaFamilia {...common} />}
        {screen === 'pacote' && <EtapaPacote {...common} />}
        {screen === 'hospedagem' && <EtapaHospedagem {...common} />}
        {screen === 'saude' && <EtapaSaude {...common} />}
        {screen === 'termos' && <EtapaTermos {...common} guidelines={lodgingGuidelines} paymentRequired={paymentRequired} waitlisted={waitlisted} />}
      </div>
      {waitOffer && (
        <div className="mt-4">
          <AvailabilityNotice d={d} tipo={null} waitlist contact={contact}>
            <button type="button" onClick={acceptWaitlist} disabled={busy}
              className="mt-3 inline-flex items-center gap-2 rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-amber-700 disabled:opacity-60">
              {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {busy ? d.nav.saving : d.espera.join}
            </button>
          </AvailabilityNotice>
        </div>
      )}
      {error && <div className="mt-4"><ErrorBox>{error}</ErrorBox></div>}
    </div>
  )
}
