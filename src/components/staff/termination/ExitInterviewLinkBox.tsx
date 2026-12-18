'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Copy, Check, MessageCircle, Loader2, Lock } from 'lucide-react'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { whatsappDigits } from '@/lib/phone'
import { gerarNovoLinkEntrevista, salvarIdentidadeParaLink } from '@/lib/staff/terminationActions'

// Link da entrevista de saída (sem login): copiar, mandar por WhatsApp ou
// abrir para preencher junto com a pessoa. O link é pessoal: pede o CPF ou a
// data de nascimento da ficha antes das perguntas (lib/staff/terminationLink)
// — sem nenhum dos dois, o DH completa aqui; travado por tentativas, gera
// outro. Mensagem sem emoji (o WhatsApp Desktop estraga emoji vindo pelo
// link — ver lib/staff/accountCredentials).
export function ExitInterviewLinkBox({ url, phone, firstName, orgName, orgId, slug, personId, terminationId, canVerify, locked }: {
  url: string; phone: string | null; firstName: string; orgName: string
  orgId: string; slug: string; personId: string; terminationId: string
  /** A ficha tem CPF ou data de nascimento. */
  canVerify: boolean
  /** 5 tentativas erradas: o link travou. */
  locked: boolean
}) {
  const router = useRouter()
  const [copied, setCopied] = useState(false)
  const [cpf, setCpf] = useState('')
  const [birth, setBirth] = useState('')
  const [pending, start] = useTransition()
  const message = [
    `Olá, ${firstName}! Tudo bem?`,
    `Obrigado pelo seu tempo servindo em *${orgName}*. Queremos ouvir você: como foi a sua experiência aqui? São perguntas rápidas, e as respostas são sigilosas, só a liderança da base vê.`,
    'O link é só seu: antes de abrir, vai pedir o seu CPF ou a sua data de nascimento.',
    url,
    'Desejamos o melhor nos seus próximos passos!',
  ].join('\n\n')

  const newLinkButton = (
    <ConfirmDialog variant="warning" confirmLabel="Gerar outro link"
      message={`Gerar outro link da entrevista para ${firstName}? O link anterior para de funcionar.`}
      onConfirm={async () => {
        const res = await gerarNovoLinkEntrevista(orgId, slug, personId, terminationId)
        if ('error' in res) toast.error(res.error); else { toast.success('Novo link gerado.'); router.refresh() }
      }}>
      <button type="button" className="text-xs font-medium text-gray-500 underline hover:text-gray-700">Gerar outro link</button>
    </ConfirmDialog>
  )

  if (!canVerify) {
    return (
      <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3">
        <p className="text-xs text-amber-800">
          O link é pessoal: antes das perguntas, {firstName} confirma o CPF ou a data de nascimento. A ficha não tem nenhum dos dois. Informe um deles para liberar o link.
        </p>
        <div className="flex flex-wrap gap-2">
          <input value={cpf} onChange={e => setCpf(e.target.value)} inputMode="numeric" placeholder="CPF"
            className="w-40 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm" />
          <input type="date" value={birth} onChange={e => setBirth(e.target.value)} aria-label="Data de nascimento"
            className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm" />
          <button type="button" disabled={pending || (!cpf.trim() && !birth)}
            onClick={() => start(async () => {
              const fd = new FormData(); fd.set('cpf', cpf); fd.set('birth_date', birth)
              const res = await salvarIdentidadeParaLink(orgId, slug, personId, fd)
              if ('error' in res) { toast.error(res.error); return }
              toast.success('Salvo na ficha — o link está liberado.')
              router.refresh()
            })}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50">
            {pending && <Loader2 className="size-3.5 animate-spin" />}
            {pending ? 'Salvando…' : 'Salvar e liberar o link'}
          </button>
        </div>
      </div>
    )
  }

  if (locked) {
    return (
      <div className="space-y-1 rounded-lg border border-red-200 bg-red-50 p-3">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-red-800"><Lock className="size-3.5" /> Link travado</p>
        <p className="text-xs text-red-700">Erraram o CPF ou a data de nascimento 5 vezes. Confira com {firstName} e gere outro link.</p>
        {newLinkButton}
      </div>
    )
  }

  return (
    <div className="space-y-2">
      <p className="text-xs text-gray-500">Só {firstName} consegue abrir: o link pede o CPF ou a data de nascimento da ficha antes das perguntas.</p>
      <div className="flex items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2">
        <span className="min-w-0 flex-1 truncate text-xs text-gray-600">{url}</span>
        <button type="button" onClick={async () => { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1500) }}
          className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-indigo-700">
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {copied ? 'Copiado' : 'Copiar'}
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {phone && (
          <a href={`https://wa.me/${whatsappDigits(phone)}?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg bg-green-600 px-3 py-2 text-xs font-semibold text-white hover:bg-green-700">
            <MessageCircle className="size-3.5" /> Enviar por WhatsApp
          </a>
        )}
        <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center rounded-lg border border-gray-200 px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50">
          Preencher junto com a pessoa
        </a>
        {newLinkButton}
      </div>
    </div>
  )
}
