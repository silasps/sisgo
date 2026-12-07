'use client'

import { useState } from 'react'
import { Copy, Check, MessageCircle } from 'lucide-react'
import { whatsappDigits } from '@/lib/phone'

// Link da entrevista de saída (sem login): copiar, mandar por WhatsApp ou
// abrir para preencher junto com a pessoa. Mensagem sem emoji (o WhatsApp
// Desktop estraga emoji vindo pelo link — ver lib/staff/accountCredentials).
export function ExitInterviewLinkBox({ url, phone, firstName, orgName }: { url: string; phone: string | null; firstName: string; orgName: string }) {
  const [copied, setCopied] = useState(false)
  const message = [
    `Olá, ${firstName}! Tudo bem?`,
    `Obrigado pelo seu tempo servindo em *${orgName}*. Queremos ouvir você: como foi a sua experiência aqui? São perguntas rápidas, e as respostas são sigilosas, só a liderança da base vê.`,
    url,
    'Desejamos o melhor nos seus próximos passos!',
  ].join('\n\n')

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2">
        <span className="min-w-0 flex-1 truncate text-xs text-gray-600">{url}</span>
        <button type="button" onClick={async () => { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1500) }}
          className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-indigo-700">
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {copied ? 'Copiado' : 'Copiar'}
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        {phone && (
          <a href={`https://wa.me/${whatsappDigits(phone)}?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg bg-green-600 px-3 py-2 text-xs font-semibold text-white hover:bg-green-700">
            <MessageCircle className="size-3.5" /> Enviar por WhatsApp
          </a>
        )}
        <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center rounded-lg border border-gray-200 px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50">
          Preencher junto com a pessoa
        </a>
      </div>
    </div>
  )
}
