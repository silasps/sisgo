'use client'

import { useActionState } from 'react'
import { CheckCircle2 } from 'lucide-react'
import { InternationalPhoneField } from '@/components/ui/InternationalPhoneField'
import { SubmitButton } from '@/components/ui/SubmitButton'
import { startApplicationFromInviteLink, type InviteStartState } from '@/lib/staff/inviteLinkActions'

const INPUT = 'w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-violet-400'

// Primeiro passo do link fixo: identifica a pessoa e já leva ao formulário
// definitivo (com estes dados preenchidos). O link pessoal do formulário
// também vai pro e-mail, pra ela poder parar e continuar depois.
export function InviteLinkStartForm({ slug, code, unitLabel }: { slug: string; code: string; unitLabel: string }) {
  const [state, formAction] = useActionState<InviteStartState, FormData>(
    startApplicationFromInviteLink.bind(null, slug, code),
    {},
  )

  if (state.alreadySubmitted) {
    return (
      <div className="rounded-xl border border-green-200 bg-green-50 p-6 text-center text-sm text-green-800 space-y-2">
        <CheckCircle2 className="mx-auto size-8 text-green-600" />
        <p className="font-semibold">Você já enviou sua inscrição{state.firstName ? `, ${state.firstName}` : ''}!</p>
        <p>Ela está em análise para {unitLabel}. A liderança vai te dar retorno pelos contatos que você informou.</p>
      </div>
    )
  }

  return (
    <form action={formAction} className="rounded-xl border border-gray-200 bg-white p-5 space-y-4">
      <p className="text-sm text-gray-600">
        Comece com seus dados. Em seguida você vai direto para o formulário de inscrição — e também mandamos o link
        dele para o seu e-mail, caso queira terminar depois.
      </p>

      {/* Campo escondido contra robôs */}
      <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden className="hidden" />

      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1">Nome completo *</label>
        <input name="full_name" required autoComplete="name" defaultValue={state.values?.fullName} className={INPUT} />
      </div>

      <InternationalPhoneField phoneName="phone" label="WhatsApp" required accentRing="ring-violet-400" defaultPhone={state.values?.phone} />

      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1">E-mail *</label>
        <input name="email" type="email" required autoComplete="email" defaultValue={state.values?.email} className={INPUT} />
      </div>

      {state.error && <p className="text-sm text-red-600">{state.error}</p>}

      <SubmitButton
        pendingText="Abrindo formulário…"
        className="w-full rounded-lg bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-violet-700 disabled:opacity-60"
      >
        Continuar para o formulário
      </SubmitButton>
    </form>
  )
}
