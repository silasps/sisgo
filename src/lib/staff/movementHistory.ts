import { createAdminClient } from '@/lib/supabase/admin'
import { getProcessesForPerson } from '@/lib/processes'
import { getReadmission } from '@/lib/staff/obreiroPendencias'

// Linha do tempo da pessoa dentro da instituição: junta os processos (que
// já têm tabela própria: aprovação, transferência/acúmulo, afastamento,
// desligamento temporário, desligamento, matrícula) com as entradas e
// saídas de equipe e de liderança gravadas por gatilho em
// person_unit_events (migration 177). Só leitura, montada na hora.

export type TimelineTone = 'green' | 'blue' | 'violet' | 'amber' | 'orange' | 'red' | 'gray'

export type TimelineEntry = {
  at: string
  tone: TimelineTone
  title: string
  detail?: string | null
  href?: string | null
  /** Entradas/saídas de equipe e liderança causadas por este processo. */
  children?: { at: string; title: string }[]
}

type UnitEventRow = { unit_type: 'ministry' | 'school'; unit_name: string | null; event: string; occurred_at: string }

const fmt = (iso: string) => {
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso)
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'America/Sao_Paulo' })
}

function unitEventTitle(e: UnitEventRow) {
  const name = e.unit_name ?? (e.unit_type === 'school' ? 'escola removida' : 'ministério removido')
  switch (e.event) {
    case 'entrou': return `Entrou na equipe de ${name}`
    case 'saiu': return `Saiu da equipe de ${name}`
    case 'assumiu_lideranca': return `Passou a liderar ${name}`
    default: return `Deixou a liderança de ${name}`
  }
}

// Mudanças de equipe que acontecem junto com um processo (o DH conclui uma
// transferência e o sistema tira de um ministério e põe no outro) aparecem
// dentro do processo, não soltas na linha do tempo.
const GROUP_WINDOW_MS = 3 * 60 * 1000

export async function getPersonTimeline(orgId: string, slug: string, personId: string): Promise<TimelineEntry[]> {
  const db = createAdminClient()
  const [{ data: apps }, { data: unitEvents }, { data: leaves }, { data: terminations }, { data: enrollments }, moves] = await Promise.all([
    db.from('staff_applications').select('id, status, dh_finalized_at, reviewed_at, form_data, ministries(name), schools(name)')
      .eq('organization_id', orgId).eq('person_id', personId).eq('status', 'aprovado'),
    db.from('person_unit_events').select('unit_type, unit_name, event, occurred_at')
      .eq('organization_id', orgId).eq('person_id', personId),
    db.from('staff_leaves').select('kind, status, starts_on, ends_on, created_at, extensions, returned_at, expired_at')
      .eq('organization_id', orgId).eq('person_id', personId),
    db.from('staff_terminations').select('id, created_at, last_unit_label')
      .eq('organization_id', orgId).eq('person_id', personId),
    db.from('class_students').select('enrolled_at, status, school_classes!inner(name, schools!inner(name, organization_id))')
      .eq('person_id', personId).eq('school_classes.schools.organization_id', orgId),
    getProcessesForPerson(orgId, slug, personId),
  ])

  const processes: TimelineEntry[] = []

  for (const a of (apps ?? []) as unknown as Array<{ id: string; dh_finalized_at: string | null; reviewed_at: string | null; form_data: unknown; ministries: { name: string } | null; schools: { name: string } | null }>) {
    const at = a.dh_finalized_at ?? a.reviewed_at
    if (!at) continue
    const unit = a.ministries?.name ?? a.schools?.name ?? null
    processes.push({
      at, tone: 'green',
      title: getReadmission(a.form_data) ? 'Readmitido(a) como obreiro(a)' : 'Aprovado(a) como obreiro(a)',
      detail: unit ? `Destino: ${unit}` : null,
      href: `/${slug}/inscricoes/formulario-obreiro/${a.id}`,
    })
  }

  for (const m of moves) {
    if (m.status !== 'aprovado' && m.status !== 'efetivado') continue
    processes.push({
      at: m.updatedAt, tone: 'violet',
      title: m.moveType === 'transferencia' ? `Transferência: ${m.from.name} → ${m.to.name}` : `Acúmulo de funções: passou a servir também em ${m.to.name}`,
      detail: [m.role ? `Função: ${m.role}` : null, m.endsOn ? `até ${fmt(m.endsOn)}` : null].filter(Boolean).join(' · ') || null,
    })
  }

  for (const l of (leaves ?? []) as Array<{ kind: string; status: string; starts_on: string; ends_on: string; created_at: string; extensions: Array<{ to: string; at: string }> | null; returned_at: string | null; expired_at: string | null }>) {
    const isTemp = l.kind === 'desligamento_temporario'
    const word = isTemp ? 'Desligamento temporário' : 'Afastamento'
    processes.push({ at: l.created_at, tone: isTemp ? 'orange' : 'amber', title: `${word} até ${fmt(l.ends_on)}`, detail: `Início em ${fmt(l.starts_on)}` })
    for (const ext of l.extensions ?? []) {
      processes.push({ at: ext.at, tone: 'amber', title: `${word} prorrogado até ${fmt(ext.to)}` })
    }
    if (l.returned_at) processes.push({ at: l.returned_at, tone: 'green', title: `Retorno do ${word.toLowerCase()}` })
    if (l.expired_at && l.status === 'vencido') processes.push({ at: l.expired_at, tone: 'amber', title: `Prazo do ${word.toLowerCase()} venceu` })
  }

  for (const t of (terminations ?? []) as Array<{ id: string; created_at: string; last_unit_label: string | null }>) {
    processes.push({
      at: t.created_at, tone: 'red', title: 'Desligamento',
      detail: t.last_unit_label ? `Última unidade: ${t.last_unit_label}` : null,
      href: `/${slug}/pessoas/${personId}/desligamento/${t.id}`,
    })
  }

  for (const e of (enrollments ?? []) as unknown as Array<{ enrolled_at: string | null; school_classes: { name: string; schools: { name: string } } }>) {
    if (!e.enrolled_at) continue
    processes.push({ at: e.enrolled_at, tone: 'blue', title: `Aluno(a) de ${e.school_classes.schools.name}`, detail: `Turma ${e.school_classes.name}` })
  }

  const loose: TimelineEntry[] = []
  for (const e of (unitEvents ?? []) as UnitEventRow[]) {
    const t = new Date(e.occurred_at).getTime()
    let owner: TimelineEntry | null = null
    let best = Infinity
    for (const p of processes) {
      const d = Math.abs(new Date(p.at).getTime() - t)
      if (d <= GROUP_WINDOW_MS && d < best) { best = d; owner = p }
    }
    const child = { at: e.occurred_at, title: unitEventTitle(e) }
    if (owner) (owner.children ??= []).push(child)
    else loose.push({ at: e.occurred_at, tone: e.event.includes('lideranca') ? 'violet' : 'gray', title: child.title })
  }

  return [...processes, ...loose]
    .map(e => ({ ...e, children: e.children?.sort((a, b) => a.at.localeCompare(b.at)) }))
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
}

export { fmt as fmtTimelineDate }
