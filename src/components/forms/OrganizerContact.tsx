import { Mail, MessageCircle, Phone } from 'lucide-react'

export type OrganizerContactInfo = { email: string | null; phone: string | null }

// E-mail e telefone da organização (Configurações da escola/evento), onde o
// formulário manda "falar com a organização". Telefone brasileiro vira link
// do WhatsApp; outro formato, link de ligação.
/** "+55 41999999999" → "+55 (41) 99999-9999"; outros países ficam como vieram. */
export function formatContactPhone(phone: string): string {
  const m = phone.trim().match(/^\+55\s?(\d{2})(\d{4,5})(\d{4})$/)
  return m ? `+55 (${m[1]}) ${m[2]}-${m[3]}` : phone.trim()
}

export function OrganizerContact({ contact, className = '' }: { contact: OrganizerContactInfo | null | undefined; className?: string }) {
  if (!contact?.email && !contact?.phone) return null
  const digits = (contact.phone ?? '').replace(/\D/g, '')
  // Com "+DDI" os dígitos já trazem o país; sem, é número brasileiro (DDD + número).
  const wa = (contact.phone ?? '').trim().startsWith('+')
    ? (digits.length >= 10 && digits.length <= 15 ? digits : null)
    : (digits.length === 10 || digits.length === 11 ? `55${digits}` : null)
  return (
    <span className={`inline-flex flex-wrap items-center gap-x-3 gap-y-1 ${className}`}>
      {contact.email && (
        <a href={`mailto:${contact.email}`} className="inline-flex items-center gap-1 font-semibold underline underline-offset-2 break-all">
          <Mail className="size-3.5 shrink-0" aria-hidden /> {contact.email}
        </a>
      )}
      {contact.phone && (
        <a href={wa ? `https://wa.me/${wa}` : `tel:${digits}`} target={wa ? '_blank' : undefined} rel="noreferrer"
          className="inline-flex items-center gap-1 font-semibold underline underline-offset-2">
          {wa ? <MessageCircle className="size-3.5 shrink-0" aria-hidden /> : <Phone className="size-3.5 shrink-0" aria-hidden />} {formatContactPhone(contact.phone)}
        </a>
      )}
    </span>
  )
}
