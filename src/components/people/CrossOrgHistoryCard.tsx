import Link from '@/components/ui/PrefetchLink'
import { Building2, Phone, Mail, Users } from 'lucide-react'
import { formatLinkPeriod, type CrossOrgPlace } from '@/lib/people/crossOrgHistory'

// Passagens por outras instituições do SISGO (só o resumo mínimo: instituição,
// vínculo, período e contato) + outros cadastros com o mesmo CPF aqui dentro.
// Ver src/lib/people/crossOrgHistory.ts.
export function CrossOrgHistoryCard({ places, sameOrgPeople, slug }: {
  places: CrossOrgPlace[]
  sameOrgPeople: { id: string; name: string }[]
  slug: string
}) {
  if (!places.length && !sameOrgPeople.length) return null
  const waLink = (phone: string) => {
    const digits = phone.replace(/\D/g, '')
    return digits.length >= 10 ? `https://wa.me/${digits.length <= 11 ? `55${digits}` : digits}` : null
  }

  return (
    <div className="space-y-3">
      {sameOrgPeople.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
          <p className="flex items-center gap-2 text-sm font-semibold text-amber-900">
            <Users className="size-4" /> Já existe outro cadastro com este CPF nesta instituição
          </p>
          <ul className="mt-2 space-y-1 text-sm">
            {sameOrgPeople.map(p => (
              <li key={p.id}>
                <Link href={`/${slug}/pessoas/${p.id}`} className="font-medium text-amber-800 underline hover:text-amber-950">{p.name}</Link>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-amber-800">Confira se é a mesma pessoa antes de aprovar, para não duplicar o histórico.</p>
        </div>
      )}

      {places.length > 0 && (
        <div className="rounded-xl border border-sky-200 bg-sky-50 p-4">
          <p className="flex items-center gap-2 text-sm font-semibold text-sky-900">
            <Building2 className="size-4" /> Passagem por outras instituições do SISGO
          </p>
          <p className="mt-1 text-xs text-sky-800">
            Por privacidade, aparecem só a instituição, o vínculo e o período. Para saber mais, fale com o contato de cada uma.
          </p>
          <ul className="mt-3 space-y-3">
            {places.map((p, i) => {
              const where = [p.city, p.state, p.country && p.country !== 'Brasil' ? p.country : null].filter(Boolean).join(' / ')
              const c = p.contact
              const wa = c.phone ? waLink(c.phone) : null
              return (
                <li key={`${p.name}-${i}`} className="rounded-lg border border-sky-100 bg-white px-3 py-2.5">
                  <p className="text-sm font-semibold text-gray-900">
                    {p.name}{where && <span className="font-normal text-gray-500"> — {where}</span>}
                  </p>
                  <ul className="mt-0.5 text-xs text-gray-700">
                    {p.links.map((l, j) => <li key={j}>{formatLinkPeriod(l)}</li>)}
                  </ul>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-600">
                    {c.name && <span className="font-medium text-gray-800">{c.name}{c.role ? ` (${c.role})` : ''}</span>}
                    {c.phone && (
                      <a href={wa ?? `tel:${c.phone}`} target={wa ? '_blank' : undefined} rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-sky-700 hover:underline">
                        <Phone className="size-3" /> {c.phone}
                      </a>
                    )}
                    {c.email && (
                      <a href={`mailto:${c.email}`} className="inline-flex items-center gap-1 text-sky-700 hover:underline">
                        <Mail className="size-3" /> {c.email}
                      </a>
                    )}
                    {!c.phone && !c.email && <span className="text-gray-400">Sem contato cadastrado</span>}
                    {!c.isReference && (c.phone || c.email) && <span className="text-gray-400">(contato geral da instituição)</span>}
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </div>
  )
}
