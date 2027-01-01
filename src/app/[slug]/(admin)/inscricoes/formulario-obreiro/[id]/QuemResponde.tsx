'use client'

import { useState, useTransition } from 'react'
import { Check, Copy, Mail, MessageCircle, UserPen } from 'lucide-react'
import { InternationalPhoneField } from '@/components/ui/InternationalPhoneField'
import type { LeaderSuggestion, ReferenceContact, StaffReferenceType } from '@/lib/staff/referenceContact'
import { copiarLinkReferencia, reenviarEmailReferencia, trocarQuemResponde } from './actions'

const BTN = 'inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 sm:min-h-8'
const INPUT = 'mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-400'

type Message = { kind: 'ok' | 'erro'; text: string }

// Recomendação ainda sem resposta: quem vai responder, trocar a pessoa,
// reenviar o e-mail e pegar o link para mandar por outro meio.
export function QuemResponde({ staffApplicationId, organizationId, slug, tipo, contact, suggestion, candidateName, canEdit, answered = false, answeredBy }: {
  staffApplicationId: string
  organizationId: string
  slug: string
  tipo: StaffReferenceType
  contact: ReferenceContact
  /** Atalho: a pessoa que o candidato não escolheu (liderança recente ou pastor). */
  suggestion?: LeaderSuggestion | null
  candidateName: string
  /** Trocar e reenviar: DH. Copiar o link: quem analisa a inscrição. */
  canEdit: boolean
  /** Já respondeu: só dá para trocar, e a resposta fica guardada. */
  answered?: boolean
  /** Nome que a pessoa pôs na própria resposta (cobre pedidos sem contato informado). */
  answeredBy?: string
}) {
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState({ nome: '', email: '', telefone: '' })
  // O campo de telefone guarda o próprio estado: a chave o remonta no atalho.
  const [phoneKey, setPhoneKey] = useState(0)
  const [url, setUrl] = useState<string | null>(null)
  const [message, setMessage] = useState<Message | null>(null)
  const [running, setRunning] = useState<'trocar' | 'email' | 'link' | null>(null)
  const [isPending, startTransition] = useTransition()
  const params = { staffApplicationId, organizationId, slug, tipo }

  function run(kind: 'trocar' | 'email' | 'link', action: () => Promise<void>) {
    setRunning(kind)
    startTransition(async () => {
      setMessage(null)
      try {
        await action()
      } catch {
        setMessage({ kind: 'erro', text: 'Não deu certo. Tente de novo.' })
      }
    })
  }

  const copiar = () => run('link', async () => {
    const r = await copiarLinkReferencia(params)
    if ('error' in r) return setMessage({ kind: 'erro', text: r.error })
    setUrl(r.url)
    // Sem permissão de área de transferência, o link fica visível abaixo.
    const copied = await navigator.clipboard.writeText(r.url).then(() => true, () => false)
    setMessage({ kind: 'ok', text: copied ? 'Link copiado.' : 'Copie o link abaixo.' })
  })

  const reenviar = () => run('email', async () => {
    const r = await reenviarEmailReferencia(params)
    setMessage('error' in r ? { kind: 'erro', text: r.error } : { kind: 'ok', text: `E-mail enviado para ${r.email}.` })
  })

  function trocar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const telefone = String(new FormData(e.currentTarget).get('telefone') ?? '')
    run('trocar', async () => {
      const r = await trocarQuemResponde({ ...params, nome: form.nome, email: form.email, telefone, substituirResposta: answered })
      if ('error' in r) return setMessage({ kind: 'erro', text: r.error })
      setUrl(r.url)
      setEditing(false)
      setMessage(r.emailSent === false
        ? { kind: 'erro', text: 'Pessoa trocada, mas o e-mail não saiu. Reenvie ou mande o link abaixo.' }
        : { kind: 'ok', text: r.emailSent ? 'Pessoa trocada e e-mail enviado. O link anterior não vale mais.' : 'Pessoa trocada. Mande o link abaixo; o anterior não vale mais.' })
    })
  }

  const whatsapp = url && contact.telefone
    ? `https://wa.me/${contact.telefone.replace(/\D/g, '')}?text=${encodeURIComponent(`Olá${contact.nome ? `, ${contact.nome.split(' ')[0]}` : ''}! Precisamos da sua recomendação sobre ${candidateName}, que se inscreveu para servir conosco. É rápido e as respostas são confidenciais: ${url}`)}`
    : null

  return (
    <div className="mt-2 space-y-2 rounded-lg border border-gray-200 bg-gray-50 p-3">
      <div className="text-sm">
        <p className="text-xs font-medium text-gray-500">{answered ? 'Quem respondeu' : 'Quem vai responder'}</p>
        <p className="font-medium text-gray-900">{contact.nome || (answered && answeredBy?.trim()) || 'Ainda não informado'}</p>
        {contact.origem && <p className="text-xs text-gray-600">Escolha do candidato: {contact.origem}</p>}
        {(contact.email || contact.telefone) && (
          <p className="break-words text-xs text-gray-600">{[contact.email, contact.telefone].filter(Boolean).join(' · ')}</p>
        )}
      </div>

      {!editing && (
        <div className="flex flex-wrap gap-2">
          {canEdit && (
            <button type="button" disabled={isPending} className={BTN}
              onClick={() => { setForm({ nome: '', email: '', telefone: '' }); setPhoneKey(k => k + 1); setMessage(null); setEditing(true) }}>
              <UserPen className="size-3.5" /> {contact.nome || answered ? 'Trocar quem responde' : 'Informar quem responde'}
            </button>
          )}
          {canEdit && !answered && contact.email && (
            <button type="button" disabled={isPending} onClick={reenviar} className={BTN}>
              <Mail className="size-3.5" /> {isPending && running === 'email' ? 'Enviando…' : 'Reenviar e-mail'}
            </button>
          )}
          {!answered && (
            <button type="button" disabled={isPending} onClick={copiar} className={BTN}>
              <Copy className="size-3.5" /> {isPending && running === 'link' ? 'Gerando…' : 'Copiar link'}
            </button>
          )}
          {!answered && whatsapp && (
            <a href={whatsapp} target="_blank" rel="noopener noreferrer" className={BTN}>
              <MessageCircle className="size-3.5 text-green-700" /> Mandar no WhatsApp
            </a>
          )}
        </div>
      )}

      {editing && (
        <form onSubmit={trocar} className="space-y-3 border-t border-gray-200 pt-3">
          {answered && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Esta recomendação já foi respondida. Ao trocar, a etapa volta a ficar pendente até a nova pessoa responder e o DH conferir. A resposta atual continua guardada aqui na tela.
            </p>
          )}
          {suggestion && (
            <button type="button" className={BTN} disabled={isPending}
              onClick={() => { setForm({ nome: suggestion.nome, email: suggestion.email, telefone: suggestion.telefone }); setPhoneKey(k => k + 1) }}>
              Usar {suggestion.nome} ({suggestion.origem})
            </button>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-medium text-gray-600 sm:col-span-2">Nome
              <input required value={form.nome} onChange={e => setForm(f => ({ ...f, nome: e.target.value }))} className={INPUT} />
            </label>
            <label className="block text-xs font-medium text-gray-600">E-mail (recebe o pedido na hora)
              <input type="email" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} className={INPUT} />
            </label>
            <InternationalPhoneField key={phoneKey} phoneName="telefone" countryName="telefone_country"
              label="Telefone / WhatsApp" optionalLabel="(opcional)" defaultPhone={form.telefone} />
          </div>
          <p className="text-xs text-gray-600">
            {contact.nome && !answered ? `Quem abrir o link que ${contact.nome} recebeu vai ver que não precisa mais responder. ` : ''}Sem e-mail, você manda o link por outro meio.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={isPending || !form.nome.trim()}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50 sm:min-h-0">
              <Check className="size-4" /> {isPending && running === 'trocar' ? 'Salvando…' : form.email.trim() ? 'Salvar e enviar e-mail' : 'Salvar e gerar link'}
            </button>
            <button type="button" disabled={isPending} onClick={() => setEditing(false)} className="rounded-lg px-3 py-2 text-sm text-gray-600 hover:bg-white">Cancelar</button>
          </div>
        </form>
      )}

      <div aria-live="polite">
        {message && <p className={`text-xs font-medium ${message.kind === 'ok' ? 'text-emerald-700' : 'text-red-700'}`}>{message.text}</p>}
      </div>
      {url && !editing && !answered && (
        <input readOnly value={url} aria-label="Link da recomendação" onFocus={e => e.target.select()}
          className="block w-full rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-xs text-gray-600" />
      )}
    </div>
  )
}
