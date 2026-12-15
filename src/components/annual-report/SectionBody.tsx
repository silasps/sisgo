import type { Consolidated } from '@/lib/annual-report/consolidate'
import type { FixedSectionKey, ReportItem, SectionKind } from '@/lib/annual-report/data'
import { CONTINENT_LABELS } from '@/lib/annual-report/geo'

type Variant = 'screen' | 'print'

const n = (v: number) => v.toLocaleString('pt-BR')

function joinPt(list: string[]): string {
  if (list.length <= 1) return list.join('')
  return `${list.slice(0, -1).join(', ')} e ${list[list.length - 1]}`
}

function StatCard({ value, label, detail, variant }: { value: string; label: string; detail?: string | null; variant: Variant }) {
  return (
    <div className={variant === 'print'
      ? 'rounded-2xl border border-gray-200 bg-white p-6'
      : 'rounded-xl border border-gray-200 bg-gray-50/50 p-4'}>
      <p className={variant === 'print' ? 'text-6xl font-black text-brand-700 leading-none' : 'text-3xl font-black text-brand-700 leading-none'}>{value}</p>
      <p className={variant === 'print' ? 'mt-3 text-xl font-semibold text-gray-900' : 'mt-2 text-sm font-semibold text-gray-900'}>{label}</p>
      {detail && <p className={variant === 'print' ? 'mt-1 text-base text-gray-600' : 'mt-1 text-xs text-gray-500'}>{detail}</p>}
    </div>
  )
}

function ListBox({ title, items, variant }: { title?: string; items: string[]; variant: Variant }) {
  return (
    <div className={variant === 'print' ? 'rounded-2xl border border-gray-200 bg-white p-6' : 'rounded-xl border border-gray-200 bg-gray-50/50 p-4'}>
      {title && <p className={variant === 'print' ? 'text-2xl font-black uppercase text-brand-700 mb-3' : 'text-sm font-bold uppercase text-brand-700 mb-2'}>{title}</p>}
      <ul className={`list-disc pl-5 ${variant === 'print' ? 'text-lg space-y-1' : 'text-sm space-y-0.5'} text-gray-800`}>
        {items.map(i => <li key={i}>{i}</li>)}
      </ul>
    </div>
  )
}

const grid = (variant: Variant, cols = 3) => variant === 'print'
  ? `grid gap-5 ${cols === 4 ? 'grid-cols-4' : cols === 2 ? 'grid-cols-2' : 'grid-cols-3'}`
  : `grid gap-3 sm:grid-cols-2 ${cols >= 3 ? 'lg:grid-cols-3' : ''}`

/** Dados manuais (mini formulário) de uma seção, no formato do tipo dela. */
function Items({ items, kind, variant }: { items: ReportItem[]; kind: SectionKind; variant: Variant }) {
  if (!items.length) return null
  if (kind === 'lista') {
    return <ListBox items={items.map(i => [i.value != null ? `${n(i.value)}${i.value_suffix ?? ''}` : null, i.label, i.detail ? `— ${i.detail}` : null].filter(Boolean).join(' '))} variant={variant} />
  }
  if (kind === 'texto') {
    return (
      <div className={variant === 'print' ? 'space-y-3 text-2xl text-gray-900' : 'space-y-2 text-sm text-gray-800'}>
        {items.map(i => (
          <div key={i.id}>
            <p className={variant === 'print' ? 'font-bold' : 'font-medium'}>{i.label}</p>
            {i.detail && <p className="text-gray-600">{i.detail}</p>}
          </div>
        ))}
      </div>
    )
  }
  return (
    <div className={grid(variant)}>
      {items.map(i => (
        <StatCard key={i.id} variant={variant}
          value={i.value != null ? `${n(i.value)}${i.value_suffix ?? ''}` : i.label}
          label={i.value != null ? i.label : (i.detail ?? '')}
          detail={i.value != null ? i.detail : null} />
      ))}
    </div>
  )
}

/** Se a seção tem algo para mostrar (na impressão, seção vazia não sai). */
export function sectionHasContent(key: FixedSectionKey | null, items: ReportItem[], data: Consolidated): boolean {
  if (items.length) return true
  switch (key) {
    case 'alunos': return data.students.escolas + data.students.seminarios + data.students.eventos > 0 || data.impacts.length > 0
    case 'brasil': return data.brazil.impactos.length + data.brazil.praticos.length > 0
    case 'mundo': return data.world.length > 0
    case 'ministerios': return data.units.length > 0
    case 'perguntas': return data.answers.some(a => a.rows.length > 0)
    default: return false
  }
}

export function SectionBody({ sectionKey, kind, items, data, variant, year }: {
  sectionKey: FixedSectionKey | null
  kind: SectionKind
  items: ReportItem[]
  data: Consolidated
  variant: Variant
  year: number
}) {
  const gap = variant === 'print' ? 'space-y-5' : 'space-y-3'

  if (sectionKey === 'alunos') {
    const [top, ...rest] = data.impacts.filter(i => i.people != null)
    const others = [...rest, ...data.impacts.filter(i => i.people == null)].map(i => i.title)
    return (
      <div className={gap}>
        <div className={grid(variant)}>
          <StatCard variant={variant} value={n(data.students.escolas)} label="Alunos das escolas" />
          <StatCard variant={variant} value={n(data.students.seminarios)} label="Alunos de seminário" />
          {data.students.eventos > 0 && <StatCard variant={variant} value={n(data.students.eventos)} label="Participantes de eventos" />}
          {top && (
            <StatCard variant={variant} value={n(top.people!)} label={`Pessoas no ${top.title.replace(/^impacto\s+/i, 'impacto ')}`}
              detail={others.length ? `Também estivemos em: ${joinPt(others)}` : null} />
          )}
          {!top && others.length > 0 && <ListBox title="Impactos" items={others} variant={variant} />}
        </div>
        <Items items={items} kind={kind} variant={variant} />
      </div>
    )
  }

  if (sectionKey === 'brasil') {
    return (
      <div className={gap}>
        <div className={grid(variant, 2)}>
          {data.brazil.impactos.length > 0 && <ListBox title="Impactos evangelísticos" items={data.brazil.impactos} variant={variant} />}
          {data.brazil.praticos.length > 0 && <ListBox title="Escolas, equipes e igrejas" items={data.brazil.praticos} variant={variant} />}
        </div>
        <Items items={items} kind={kind} variant={variant} />
      </div>
    )
  }

  if (sectionKey === 'mundo') {
    return (
      <div className={gap}>
        {data.countryCount > 0 && (
          <p className={variant === 'print' ? 'text-3xl font-black text-gray-900' : 'text-base font-bold text-gray-900'}>
            Presença em {data.countryCount} {data.countryCount === 1 ? 'país' : 'países'}
          </p>
        )}
        <div className={grid(variant, 4)}>
          {data.world.map(g => <ListBox key={g.continent} title={CONTINENT_LABELS[g.continent]} items={g.countries} variant={variant} />)}
        </div>
        <Items items={items} kind={kind} variant={variant} />
      </div>
    )
  }

  if (sectionKey === 'ministerios') {
    return (
      <div className={gap}>
        {data.units.map(u => (
          <div key={u.key} className={gap}>
            <p className={variant === 'print' ? 'text-3xl font-black uppercase text-gray-900' : 'text-sm font-bold text-gray-900'}>{u.name} {year}</p>
            <div className={grid(variant, 2)}>
              {u.peopleServed != null && (
                <StatCard variant={variant} value={n(u.peopleServed)} label="Atendidos durante o ano" detail={u.activitiesOffered} />
              )}
              {u.peopleServed == null && u.activitiesOffered && <ListBox title="Atividades" items={[u.activitiesOffered]} variant={variant} />}
              {u.events.map((e, i) => (
                <StatCard key={i} variant={variant} value={e.people != null ? n(e.people) : '—'}
                  label={e.title} detail={[e.people != null ? 'de público' : null, e.notes].filter(Boolean).join(' · ') || null} />
              ))}
            </div>
          </div>
        ))}
        <Items items={items} kind={kind} variant={variant} />
      </div>
    )
  }

  if (sectionKey === 'perguntas') {
    return (
      <div className={gap}>
        {data.answers.filter(a => a.rows.length > 0).map(a => (
          <div key={a.question.id}>
            <p className={variant === 'print' ? 'text-xl font-bold text-gray-900' : 'text-sm font-semibold text-gray-900'}>
              {a.question.label}{a.total != null ? ` — total: ${n(a.total)}` : ''}
            </p>
            <ul className={`mt-1 ${variant === 'print' ? 'text-base' : 'text-sm'} text-gray-700 space-y-0.5`}>
              {a.rows.map(r => <li key={r.unitName}><span className="font-medium">{r.unitName}:</span> <span className="whitespace-pre-line">{r.value}</span></li>)}
            </ul>
          </div>
        ))}
        <Items items={items} kind={kind} variant={variant} />
      </div>
    )
  }

  // pioneiras, futuros, novidades e seções criadas pela base: só os dados manuais.
  return <Items items={items} kind={kind} variant={variant} />
}
