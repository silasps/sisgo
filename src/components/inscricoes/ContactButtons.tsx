import { Mail, MessageCircle } from 'lucide-react'
import { whatsappDigits } from '@/lib/phone'

// Atalhos de contato (e-mail / WhatsApp) com o candidato — os mesmos do card
// da lista de Inscrições, repetidos no cabeçalho dos Detalhes.
export function ContactButtons({ name, email, phone, subject }: { name: string; email?: string | null; phone?: string | null; subject?: string }) {
  const digits = phone ? whatsappDigits(phone) : ''
  if (!email && digits.length < 10) return null
  const firstName = name.split(' ')[0]
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      {email && (
        <a href={`mailto:${email}?subject=${encodeURIComponent(subject ?? 'Sua inscrição')}&body=${encodeURIComponent(`Olá, ${firstName}!\n\n`)}`}
          title={`Enviar e-mail (${email})`} aria-label="Enviar e-mail"
          className="rounded-lg border border-gray-200 bg-white p-1.5 text-gray-500 transition-colors hover:bg-gray-50">
          <Mail className="size-4" />
        </a>
      )}
      {digits.length >= 10 && (
        <a href={`https://wa.me/${digits}`} target="_blank" rel="noopener noreferrer"
          title={`WhatsApp (${phone})`} aria-label="WhatsApp"
          className="rounded-lg border border-green-200 bg-white p-1.5 text-green-700 transition-colors hover:bg-green-50">
          <MessageCircle className="size-4" />
        </a>
      )}
    </div>
  )
}
