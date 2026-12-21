'use client'

import { useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { LangSwitcher } from '@/components/ui/LangSwitcher'
import { normalizeLang, type Lang } from '@/lib/i18n/forms'
import { getEventFormDict } from '@/lib/i18n/eventForm'
import { eventMembers, priceForFormData, type EventFormConfig, type EventFormData, type EventPricingInput } from '@/lib/school/eventForm'
import type { PixInfo } from '@/lib/school/formConfig'
import type { CategoriaHospedagem } from '@/lib/students/classCapacity'
import { conferirVagasEvento, enviarInscricaoEvento, salvarEtapaEvento } from './actions'
import { Capa, TelaEnviado } from './Capa'
import { EtapaDados } from './EtapaDados'
import { EtapaFamilia } from './EtapaFamilia'
import { EtapaHospedagem } from './EtapaHospedagem'
import { EtapaSaude } from './EtapaSaude'
import { EtapaTermos } from './EtapaTermos'
import { TelaPagamento } from './TelaPagamento'
import { TelaPixAutomatico } from './TelaPixAutomatico'
import { ErrorBox } from './ui'
import type { EvFormData, EventInfo, Patch, StepId, StepProps } from './types'

type Screen = StepId | 'capa' | 'pagamento' | 'enviado'

// Formulário de inscrição de evento por blocos — ver lib/school/eventForm.ts.
// Cada etapa salva no servidor ao avançar (salvarEtapaEvento), então a
// pessoa pode fechar e voltar pelo mesmo link de onde parou.
export function FormularioEvento({
  slug, token, config, pricing, event, initialStep, initialData, categoriesFull,
  pix, paymentInfo, automaticPix, lodgingGuidelines, eventInfo, eventInfoPdfUrl, initialLang, receiptOnly, full,
}: {
  slug: string
  token: string
  config: EventFormConfig
  pricing: EventPricingInput
  event: EventInfo
  initialStep: number
  initialData: EvFormData
  categoriesFull: Record<CategoriaHospedagem, boolean> | null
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
}) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [lang, setLangState] = useState<Lang>(normalizeLang(initialLang))
  const d = getEventFormDict(lang)

  const steps: StepId[] = [
    'dados',
    ...(config.blocks.familia ? ['familia' as const] : []),
    ...(config.blocks.hospedagem ? ['hospedagem' as const] : []),
    ...(config.blocks.saude ? ['saude' as const] : []),
    'termos',
  ]

  const [data, setData] = useState<EvFormData>(initialData)
  const [screen, setScreen] = useState<Screen>(() => {
    if (receiptOnly) return 'pagamento'
    return 'capa'
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [names, setNames] = useState<string[]>([])
  const resuming = !!initialData.s1?.nome
  const resumeStep = steps[Math.min(Math.max(initialStep, 1), steps.length) - 1] ?? 'dados'

  const price = priceForFormData(config, pricing, data)
  const paymentRequired = price.total > 0 && (automaticPix || !!pix || !!paymentInfo)

  function setLang(l: Lang) {
    setLangState(l)
    const params = new URLSearchParams(searchParams.toString())
    params.set('lang', l)
    router.replace(`${pathname}?${params.toString()}`, { scroll: false })
  }

  function go(next: Screen) {
    setError('')
    setScreen(next)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function mergeLocal(patch: Patch): EvFormData {
    const next: EvFormData = { ...data }
    for (const key of ['s1', 's4', 's5', 's8', 's12'] as const) {
      if (patch[key]) next[key] = { ...(data[key] ?? {}), ...patch[key] }
    }
    if (patch.ev) {
      const ev = { ...(data.ev ?? { v: 1 }), ...patch.ev } as EventFormData
      ev.pessoas = 1 + eventMembers(ev).length
      next.ev = ev
    }
    return next
  }

  async function submitFinal(current: EvFormData) {
    const currentPrice = priceForFormData(config, pricing, current)
    if (currentPrice.total > 0 && (automaticPix || !!pix || !!paymentInfo)) {
      const capacity = await conferirVagasEvento(slug, token)
      if ('error' in capacity) { setError(capacity.error ?? d.nav.error_generic); return }
      go('pagamento')
      return
    }
    const sent = await enviarInscricaoEvento(slug, token)
    if ('error' in sent) { setError(sent.error ?? d.nav.error_generic); return }
    setNames(sent.names ?? [])
    go('enviado')
  }

  async function saveStep(stepId: StepId, patch: Patch, opts?: { checkCapacity?: boolean }) {
    setBusy(true)
    setError('')
    try {
      const index = steps.indexOf(stepId)
      const isLast = index === steps.length - 1
      const patchWithLang = patch.ev || stepId === 'dados' ? { ...patch, ev: { ...(patch.ev ?? {}), lang } } : patch
      const saved = await salvarEtapaEvento(slug, token, patchWithLang, isLast ? index + 1 : index + 2)
      if ('error' in saved) { setError(saved.error ?? d.nav.error_generic); return }
      const merged = mergeLocal(patchWithLang)
      setData(merged)
      if (opts?.checkCapacity) {
        const capacity = await conferirVagasEvento(slug, token)
        if ('error' in capacity) { setError(capacity.error ?? d.nav.error_generic); return }
      }
      if (isLast) await submitFinal(merged)
      else go(steps[index + 1])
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
        eventInfo={eventInfo} eventInfoPdfUrl={eventInfoPdfUrl} />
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
    d, slug, token, data, config, pricing, event, busy, categoriesFull,
    number: index + 1,
    total: steps.length,
    onBack: index > 0 ? () => go(steps[index - 1]) : () => go('capa'),
    onSave: (patch, opts) => saveStep(screen, patch, opts),
  }

  return (
    <div>
      {header}
      {/* key: cada etapa monta do zero com os dados salvos (defaultValue). */}
      <div key={screen}>
        {screen === 'dados' && <EtapaDados {...common} />}
        {screen === 'familia' && <EtapaFamilia {...common} />}
        {screen === 'hospedagem' && <EtapaHospedagem {...common} />}
        {screen === 'saude' && <EtapaSaude {...common} />}
        {screen === 'termos' && <EtapaTermos {...common} guidelines={lodgingGuidelines} paymentRequired={paymentRequired} />}
      </div>
      {error && <div className="mt-4"><ErrorBox>{error}</ErrorBox></div>}
    </div>
  )
}
