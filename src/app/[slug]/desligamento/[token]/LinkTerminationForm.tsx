'use client'

import { TerminationForm } from '@/components/staff/termination/TerminationForm'
import { enviarFormularioDesligamentoPorLink } from '@/lib/staff/terminationActions'
import type { RequestKind } from '@/lib/staff/leavePolicy'

// Formulário de saída pelo link pessoal: mesmo formulário de Minha conta,
// enviado sem login. Depois do envio a página mostra a entrevista de saída.
export function LinkTerminationForm({ orgId, slug, token, kind, endsOn, keepRoom }: {
  orgId: string; slug: string; token: string; kind: RequestKind; endsOn: string | null; keepRoom: boolean | null
}) {
  return (
    <TerminationForm orgId={orgId} slug={slug} fixedKind={kind} defaultEndsOn={endsOn} defaultKeepRoom={keepRoom}
      submitAction={fd => enviarFormularioDesligamentoPorLink(slug, token, fd)} />
  )
}
