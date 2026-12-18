'use client'

import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Copy, Check, MessageCircle, Mail, Loader2, Lock } from 'lucide-react'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { whatsappDigits } from '@/lib/phone'
import type { TerminationRequest } from '@/lib/staff/termination'
import { enviarLinkDesligamentoPorEmail, gerarNovoLinkDesligamento, salvarIdentidadeParaLink } from '@/lib/staff/terminationActions'

// Link pessoal do formulário de desligamento (/[slug]/desligamento/[token]):
// a pessoa preenche sem login, depois de confirmar CPF ou data de nascimento,
// e responde a entrevista de saída em seguida. DH e líder mandam por
// WhatsApp/e-mail. Mensagem sem emoji (o WhatsApp Desktop estraga emoji vindo
// pelo link — ver lib/staff/accountCredentials).
export function TerminationFormLinkBox({ orgId, slug, req, canFixIdentity }: {
  orgId: string
  slug: string
  req: TerminationRequest
  /** DH: completa CPF/data de nascimento na ficha quando falta. */
  canFixIdentity?: boolean
}) {
  const router = useRouter()
  const [origin, setOrigin] = useState('')
  const [copied, setCopied] = useState(false)
  const [cpf, setCpf] = useState('')
  const [birth, setBirth] = useState('')
  const [busy, setBusy] = useState<'email' | 'identity' | null>(null)
  const [pending, start] = useTransition()
  useEffect(() => { setOrigin(window.location.origin) }, [])

  if (!req.formToken) return null
  const url = `${origin}/${slug}/desligamento/${req.formToken}`
  const firstName = req.personName.split(' ')[0]
  const word = req.kindLabel.toLowerCase()

  function run(kind: 'email' | 'identity', fn: () => Promise<{ ok: true } | { error: string }>, success: string) {
    setBusy(kind)
    start(async () => {
      const res = await fn()
      setBusy(null)
      if ('error' in res) { toast.error(res.error); return }
      toast.success(success)
      router.refresh()
    })
  }

  if (!req.canVerifyIdentity) {
    if (!canFixIdentity) {
      return (
        <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
          O link do formulário é pessoal: a pessoa confirma o CPF ou a data de nascimento antes de preencher, e a ficha de {firstName} não tem nenhum dos dois. Peça ao DH para completar. Enquanto isso, se tiver login, {firstName} pode preencher em Minha conta.
        </p>
      )
    }
    return (
      <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3">
        <p className="text-xs text-amber-800">
          O link é pessoal: antes de preencher, {firstName} confirma o CPF ou a data de nascimento. A ficha não tem nenhum dos dois. Informe um deles para liberar o link.
        </p>
        <div className="flex flex-wrap gap-2">
          <input value={cpf} onChange={e => setCpf(e.target.value)} inputMode="numeric" placeholder="CPF"
            className="w-40 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm" />
          <input type="date" value={birth} onChange={e => setBirth(e.target.value)} aria-label="Data de nascimento"
            className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm" />
          <button type="button" disabled={pending || (!cpf.trim() && !birth)}
            onClick={() => run('identity', () => { const fd = new FormData(); fd.set('cpf', cpf); fd.set('birth_date', birth); return salvarIdentidadeParaLink(orgId, slug, req.personId, fd) }, 'Salvo na ficha — o link está liberado.')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50">
            {busy === 'identity' && <Loader2 className="size-3.5 animate-spin" />}
            {busy === 'identity' ? 'Salvando…' : 'Salvar e liberar o link'}
          </button>
        </div>
      </div>
    )
  }

  const newLinkButton = (label: string) => (
    <ConfirmDialog variant="warning" confirmLabel="Gerar outro link"
      message={`Gerar outro link para ${firstName}? O link anterior para de funcionar.`}
      onConfirm={async () => {
        const res = await gerarNovoLinkDesligamento(orgId, slug, req.id)
        if ('error' in res) toast.error(res.error); else { toast.success('Novo link gerado.'); router.refresh() }
      }}>
      <button type="button" className="text-xs font-medium text-gray-500 underline hover:text-gray-700">{label}</button>
    </ConfirmDialog>
  )

  if (req.formLocked) {
    return (
      <div className="space-y-1 rounded-lg border border-red-200 bg-red-50 p-3">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-red-800"><Lock className="size-3.5" /> Link travado</p>
        <p className="text-xs text-red-700">Erraram o CPF ou a data de nascimento 5 vezes. Confira com {firstName} e gere outro link.</p>
        {newLinkButton('Gerar outro link')}
      </div>
    )
  }

  const message = [
    `Olá, ${firstName}! Tudo bem?`,
    `Para seguir com o seu ${word}, preencha o formulário neste link. Ele é só seu: antes de abrir, vai pedir o seu CPF ou a sua data de nascimento.`,
    url,
    req.kind === 'definitivo' ? 'Logo depois, na mesma tela, queremos ouvir como foi a sua experiência servindo aqui. As respostas são sigilosas.' : '',
  ].filter(Boolean).join('\n\n')

  return (
    <div className="space-y-2 rounded-lg border border-indigo-100 bg-indigo-50/40 p-3">
      <p className="text-xs font-semibold text-gray-700">Link do formulário para {firstName}</p>
      <p className="text-xs text-gray-500">Só {firstName} consegue abrir: o link pede o CPF ou a data de nascimento da ficha antes do formulário.</p>
      <div className="flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2">
        <span className="min-w-0 flex-1 truncate text-xs text-gray-600">{origin ? url : '…'}</span>
        <button type="button" disabled={!origin}
          onClick={async () => { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1500) }}
          className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-indigo-700">
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {copied ? 'Copiado' : 'Copiar'}
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {req.personPhone && origin && (
          <a href={`https://wa.me/${whatsappDigits(req.personPhone)}?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg bg-green-600 px-3 py-2 text-xs font-semibold text-white hover:bg-green-700">
            <MessageCircle className="size-3.5" /> Enviar por WhatsApp
          </a>
        )}
        <button type="button" disabled={pending}
          onClick={() => run('email', () => enviarLinkDesligamentoPorEmail(orgId, slug, req.id), 'Link enviado por e-mail.')}
          className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50">
          {busy === 'email' ? <Loader2 className="size-3.5 animate-spin" /> : <Mail className="size-3.5" />}
          {busy === 'email' ? 'Enviando…' : 'Enviar por e-mail'}
        </button>
        {newLinkButton('Gerar outro link')}
      </div>
    </div>
  )
}
