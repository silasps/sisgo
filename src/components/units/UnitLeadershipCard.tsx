'use client'

import { useEffect, useMemo, useState, useTransition } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import { Crown, Loader2, Search, UserPlus, Repeat } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { ScrollToHash } from '@/components/ui/ScrollToHash'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import type { LeaderCandidate, LeadershipUnit, UnitLeader } from '@/lib/units/leadership'
import { definirLiderUnidade, removerLiderUnidade } from '@/lib/units/leadershipActions'

type Mode = 'substituir' | 'colider'
const GROUP_LABEL = ['Da equipe', 'Outros obreiros', 'Outras pessoas da base'] as const

function Avatar({ name, photoUrl }: { name: string; photoUrl: string | null }) {
  const initials = name.split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase()
  return photoUrl
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={photoUrl} alt="" className="size-10 shrink-0 rounded-full object-cover" />
    : <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-100 text-sm font-semibold text-brand-700">{initials || '?'}</span>
}

// Bloco "Liderança" no topo da aba Equipe (escola e ministério): quem lidera,
// e para quem pode (gestão/DH) definir líder, somar colíder, trocar ou tirar.
// Qualquer pessoa da base pode virar líder na hora — a equipe aparece
// primeiro na lista. "Tornar líder" nos membros da equipe abre este mesmo
// modal pela URL (?lider=<personId>). Regras: lib/units/leadership.
export function UnitLeadershipCard({ orgId, slug, unit, unitName, leaders, candidates, canAssign }: {
  orgId: string
  slug: string
  unit: LeadershipUnit
  unitName: string
  leaders: UnitLeader[]
  candidates: LeaderCandidate[]
  canAssign: boolean
}) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<Mode>('substituir')
  const [askMode, setAskMode] = useState(false)
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<LeaderCandidate | null>(null)
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  function openModal(m: Mode, ask: boolean, person: LeaderCandidate | null = null) {
    setMode(m); setAskMode(ask); setPicked(person); setQuery(''); setEmail(''); setError(null); setOpen(true)
  }

  // "Tornar líder" na lista de membros: ?lider=<personId>
  const preselect = searchParams.get('lider')
  useEffect(() => {
    if (!preselect || !canAssign) return
    const person = candidates.find(c => c.id === preselect) ?? null
    if (person) openModal(leaders.length ? 'colider' : 'substituir', leaders.length > 0, person)
    const params = new URLSearchParams(searchParams.toString())
    params.delete('lider')
    router.replace(`${pathname}${params.size ? `?${params}` : ''}#lideranca`, { scroll: false })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preselect])

  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('pt-BR').normalize('NFD').replace(/\p{Diacritic}/gu, '')
    const list = q
      ? candidates.filter(c => c.label.toLocaleLowerCase('pt-BR').normalize('NFD').replace(/\p{Diacritic}/gu, '').includes(q))
      : candidates
    return list.slice(0, 60)
  }, [candidates, query])

  function confirm() {
    if (!picked) return
    setError(null)
    start(async () => {
      const res = await definirLiderUnidade(orgId, slug, unit, picked.id, mode, picked.needsEmail ? email : null)
      if ('error' in res) { setError(res.error); return }
      toast.success(mode === 'substituir' ? `${picked.label} agora lidera ${unitName}.` : `${picked.label} agora é colíder.`)
      setOpen(false)
      router.refresh()
    })
  }

  const current = leaders.map(l => l.name.split(' ')[0]).join(' e ')

  return (
    <section id="lideranca" className="scroll-mt-20 rounded-xl border border-gray-200 bg-white p-5">
      {/* Links "Aba Equipe →" chegam com #lideranca por navegação do Next (sem recarregar a página). */}
      <ScrollToHash />
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-gray-900"><Crown className="size-4 text-amber-500" /> Liderança</h2>
          <p className="mt-0.5 text-xs text-gray-500">Quem lidera {unitName}. Pode ser qualquer obreiro, inclusive quem já lidera outro ministério ou escola: ao virar líder, ganha o acesso de líder e entra na equipe.</p>
        </div>
        {canAssign && leaders.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => openModal('colider', false)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50">
              <UserPlus className="size-3.5" /> Adicionar colíder
            </button>
            <button type="button" onClick={() => openModal('substituir', false)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50">
              <Repeat className="size-3.5" /> Trocar líder
            </button>
          </div>
        )}
      </div>

      {leaders.length > 0 ? (
        <ul className="mt-3 divide-y divide-gray-100">
          {leaders.map(l => (
            <li key={l.userId} className="flex items-center gap-3 py-2.5">
              <Avatar name={l.name} photoUrl={l.photoUrl} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-gray-900">{l.name}</p>
                {l.alsoLeads.length > 0 && (
                  <p className="truncate text-xs text-brand-700">
                    {l.isPrimaryHere ? 'Liderança principal aqui · ' : l.primaryElsewhere ? `Liderança principal: ${l.primaryElsewhere} · ` : ''}
                    Também lidera: {l.alsoLeads.join(', ')}
                  </p>
                )}
                {l.email && <p className="truncate text-xs text-gray-400">{l.email}</p>}
              </div>
              {canAssign && (
                <ConfirmDialog variant="warning" confirmLabel="Tirar da liderança"
                  message={`Tirar ${l.name} da liderança de ${unitName}? A pessoa continua na equipe.`}
                  onConfirm={async () => {
                    const res = await removerLiderUnidade(orgId, slug, unit, l.userId)
                    if ('error' in res) toast.error(res.error); else { toast.success('Liderança atualizada.'); router.refresh() }
                  }}>
                  <button type="button" className="shrink-0 text-xs font-medium text-red-500 hover:text-red-700">Remover</button>
                </ConfirmDialog>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-amber-300 bg-amber-50 px-4 py-3">
          <p className="text-sm text-amber-900">{unitName} ainda não tem líder.</p>
          {canAssign && (
            <button type="button" onClick={() => openModal('substituir', false)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600">
              <Crown className="size-4" /> Definir líder
            </button>
          )}
        </div>
      )}

      <Modal open={open} onClose={() => setOpen(false)} hideFooter
        title={mode === 'substituir' && leaders.length === 0 ? 'Definir líder' : mode === 'substituir' && !askMode ? 'Trocar líder' : askMode ? 'Tornar líder' : 'Adicionar colíder'}
        subtitle={unitName}>
        <div className="space-y-3 p-5">
          {!picked ? (
            <>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-gray-400" />
                <input autoFocus value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar pelo nome…"
                  className="w-full rounded-lg border border-gray-200 py-2 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-brand-200" />
              </div>
              <ul className="max-h-80 overflow-y-auto">
                {filtered.map((c, i) => (
                  <li key={c.id}>
                    {(i === 0 || filtered[i - 1].group !== c.group) && (
                      <p className="sticky top-0 bg-white px-1 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-gray-400">{GROUP_LABEL[c.group]}</p>
                    )}
                    <button type="button" onClick={() => { setPicked(c); setError(null) }}
                      className="flex w-full flex-col items-start rounded-lg px-2 py-2 text-left hover:bg-gray-50">
                      <span className="text-sm font-medium text-gray-900">{c.label}</span>
                      <span className="text-xs text-gray-400">{c.sublabel}</span>
                    </button>
                  </li>
                ))}
                {filtered.length === 0 && <li className="px-2 py-3 text-sm text-gray-400">Ninguém encontrado com esse nome.</li>}
              </ul>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-gray-900">{picked.label}</p>
                  <p className="truncate text-xs text-gray-500">{picked.sublabel}</p>
                </div>
                <button type="button" onClick={() => setPicked(null)} className="shrink-0 text-xs font-medium text-brand-600 hover:underline">Trocar pessoa</button>
              </div>
              {askMode && (
                <div className="space-y-1.5">
                  {([['colider', `Somar como colíder (${current} continua)`], ['substituir', `Substituir ${current}`]] as const).map(([v, l]) => (
                    <label key={v} className="flex cursor-pointer items-center gap-2 text-sm text-gray-700">
                      <input type="radio" name="mode" checked={mode === v} onChange={() => setMode(v)} /> {l}
                    </label>
                  ))}
                </div>
              )}
              {mode === 'substituir' && leaders.length > 0 && !askMode && (
                <p className="text-xs text-gray-500">{current} {leaders.length > 1 ? 'deixam' : 'deixa'} a liderança e {leaders.length > 1 ? 'continuam' : 'continua'} na equipe.</p>
              )}
              {picked.needsEmail && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-600">E-mail de {picked.label.split(' ')[0]} *</label>
                  <input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="nome@email.com"
                    className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-200" />
                  <p className="mt-1 text-xs text-gray-400">Ainda não tem login. O login de líder é criado com este e-mail (fica salvo no cadastro).</p>
                </div>
              )}
              <p className="text-xs text-gray-500">Ao confirmar, {picked.label.split(' ')[0]} ganha o acesso de líder{picked.group === 0 ? '' : ' e entra na equipe'} de {unitName}.</p>
              {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
              <button type="button" onClick={confirm} disabled={pending || (picked.needsEmail && !email.trim())}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-50">
                {pending && <Loader2 className="size-4 animate-spin" />}
                {pending ? 'Salvando…' : mode === 'substituir' ? 'Confirmar líder' : 'Confirmar colíder'}
              </button>
            </>
          )}
        </div>
      </Modal>
    </section>
  )
}
