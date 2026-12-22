'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Mail, Copy, MessageCircle, Pencil, QrCode, Loader2 } from 'lucide-react'
import { reenviarIngresso, corrigirEmailParticipante } from './actions'

// Ingresso do evento na tela da inscrição. Como nos sistemas de evento
// (Sympla, Eventbrite, Even3): ver se e quando foi enviado, reenviar,
// corrigir o e-mail (o QR continua o mesmo) e mandar o link pelo WhatsApp
// quando o e-mail não chega.
export function EventTicketPanel({
  slug, organizationId, applicationId, ticketUrl, revoked, emailedAt, email, phone, holderName, eventName,
  accepted, canManage, lastFailure, isFamilyMember,
}: {
  slug: string
  organizationId: string
  applicationId: string
  ticketUrl: string | null
  revoked: boolean
  emailedAt: string | null
  email: string
  phone: string
  holderName: string
  eventName: string
  accepted: boolean
  canManage: boolean
  lastFailure: { at: string; error: string | null } | null
  isFamilyMember: boolean
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [busy, setBusy] = useState<'send' | 'email' | null>(null)
  const [result, setResult] = useState<{ ok?: string; error?: string } | null>(null)
  const [editing, setEditing] = useState(false)
  const [newEmail, setNewEmail] = useState(email)
  const [resend, setResend] = useState(true)
  const [copied, setCopied] = useState(false)

  const fmt = (iso: string) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })

  function send() {
    setBusy('send'); setResult(null)
    startTransition(async () => {
      const r = await reenviarIngresso(slug, organizationId, applicationId)
      setResult(r); setBusy(null)
      if (r.ok) router.refresh()
    })
  }

  function saveEmail() {
    setBusy('email'); setResult(null)
    startTransition(async () => {
      const r = await corrigirEmailParticipante(slug, organizationId, applicationId, newEmail, resend)
      setResult(r); setBusy(null)
      if (r.ok) { setEditing(false); router.refresh() }
    })
  }

  async function copy() {
    if (!ticketUrl) return
    await navigator.clipboard.writeText(ticketUrl).catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 2500)
  }

  const digits = phone.replace(/\D/g, '')
  const waPhone = digits.length === 10 || digits.length === 11 ? `55${digits}` : digits
  const waText = encodeURIComponent(`Olá, ${holderName.split(' ')[0]}! Este é o seu ingresso para ${eventName}. Mostre o QR Code na chegada: ${ticketUrl ?? ''}`)

  const btn = 'inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50'

  return (
    <div className="space-y-3 text-sm">
      <div className="flex items-start gap-3">
        <div className={`rounded-lg p-2 ${revoked ? 'bg-red-50 text-red-500' : ticketUrl ? 'bg-indigo-50 text-indigo-600' : 'bg-gray-100 text-gray-400'}`}>
          <QrCode className="size-5" aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          {revoked ? (
            <p className="font-semibold text-red-600">Ingresso cancelado</p>
          ) : ticketUrl ? (
            <>
              <p className="font-semibold text-gray-900">Ingresso emitido</p>
              <p className="text-xs text-gray-500">
                {emailedAt ? <>Último envio por e-mail: {fmt(emailedAt)}</> : 'Ainda não foi enviado por e-mail.'}
              </p>
            </>
          ) : accepted ? (
            <>
              <p className="font-semibold text-gray-900">Sem ingresso ainda</p>
              <p className="text-xs text-gray-500">A inscrição foi aceita antes do ingresso existir. Emita e envie abaixo.</p>
            </>
          ) : (
            <>
              <p className="font-semibold text-gray-900">Ingresso pendente</p>
              <p className="text-xs text-gray-500">O ingresso com QR Code é enviado por e-mail quando a inscrição é aceita.</p>
            </>
          )}
          <p className="mt-1 text-xs text-gray-500">
            E-mail: <span className="font-medium text-gray-800">{email || 'não informado'}</span>
            {isFamilyMember && ' · o ingresso também vai para o e-mail do responsável'}
          </p>
          {lastFailure && (
            <p className="mt-1 text-xs text-red-600">
              O último e-mail para este endereço falhou em {fmt(lastFailure.at)}{lastFailure.error ? ` (${lastFailure.error.slice(0, 120)})` : ''}. Confira se o e-mail está certo.
            </p>
          )}
        </div>
      </div>

      {canManage && !revoked && (
        <div className="flex flex-wrap gap-2">
          {(ticketUrl || accepted) && (
            <button type="button" onClick={send} disabled={pending || !email} className={btn}>
              {busy === 'send' ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Mail className="size-3.5" aria-hidden />}
              {busy === 'send' ? 'Enviando…' : ticketUrl ? 'Reenviar e-mail do ingresso' : 'Emitir e enviar ingresso'}
            </button>
          )}
          {ticketUrl && (
            <>
              <button type="button" onClick={copy} className={btn}>
                <Copy className="size-3.5" aria-hidden /> {copied ? 'Link copiado!' : 'Copiar link do ingresso'}
              </button>
              {waPhone.length >= 12 && (
                <a href={`https://wa.me/${waPhone}?text=${waText}`} target="_blank" rel="noreferrer" className={btn}>
                  <MessageCircle className="size-3.5" aria-hidden /> Enviar pelo WhatsApp
                </a>
              )}
              <a href={ticketUrl} target="_blank" rel="noreferrer" className={btn}>
                <QrCode className="size-3.5" aria-hidden /> Abrir ingresso
              </a>
            </>
          )}
          {!editing && (
            <button type="button" onClick={() => { setEditing(true); setNewEmail(email); setResult(null) }} className={btn}>
              <Pencil className="size-3.5" aria-hidden /> Corrigir e-mail
            </button>
          )}
        </div>
      )}

      {canManage && editing && (
        <div className="space-y-2 rounded-lg border border-gray-200 bg-gray-50 p-3">
          <label className="block text-xs font-medium text-gray-600">E-mail correto do participante</label>
          <input
            type="email" value={newEmail} onChange={e => setNewEmail(e.target.value)} disabled={pending} autoFocus
            className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300"
          />
          {ticketUrl && (
            <label className="flex items-center gap-2 text-xs text-gray-700">
              <input type="checkbox" checked={resend} onChange={e => setResend(e.target.checked)} disabled={pending} />
              Enviar o ingresso para o e-mail novo (o QR Code continua o mesmo)
            </label>
          )}
          <div className="flex gap-2">
            <button type="button" onClick={saveEmail} disabled={pending || !newEmail.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">
              {busy === 'email' && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
              {busy === 'email' ? 'Salvando…' : 'Salvar e-mail'}
            </button>
            <button type="button" onClick={() => setEditing(false)} disabled={pending} className={btn}>Cancelar</button>
          </div>
        </div>
      )}

      {result?.ok && <p className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-xs text-green-700">{result.ok}</p>}
      {result?.error && <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{result.error}</p>}
    </div>
  )
}
