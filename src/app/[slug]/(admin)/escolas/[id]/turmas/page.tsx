import { requireSchoolAccess } from '@/lib/auth/page-access'
import { notFound } from 'next/navigation'
import Link from '@/components/ui/PrefetchLink'
import { Pencil } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { isManagementRole } from '@/lib/auth/permissions'
import { canLeadSchool } from '@/lib/auth/unit-access'
import { participantNoun } from '@/lib/schools'
import { DeleteTurmaButton } from '../DeleteTurmaButton'
import { NovaTurmaModal } from '../configuracoes/NovaTurmaModal'
import { TurmaActiveToggle } from '../configuracoes/TurmaActiveToggle'
import { criarTurma, excluirTurma } from './actions'

type Props = {
  params: Promise<{ slug: string; id: string }>
  searchParams: Promise<{ erro?: string }>
}

// Aba Turmas da escola: o único lugar das turmas (antes havia esta lista
// simples e outra, com criar/excluir, escondida em Configurações). Cada
// turma mostra quantos participantes e inscrições em andamento tem, para
// ninguém abrir uma turma "zerada" sem saber por quê.
export default async function TurmasPage({ params, searchParams }: Props) {
  const { slug, id } = await params
  await requireSchoolAccess(slug, id)
  const { erro } = await searchParams
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) notFound()
  const db = createAdminClient()
  const [{ data: org }, { data: escola }] = await Promise.all([
    db.from('organizations').select('id').eq('slug', slug).maybeSingle(),
    db.from('schools').select('id, name, school_type, organization_id').eq('id', id).maybeSingle(),
  ])
  if (!org || !escola || escola.organization_id !== org.id) notFound()
  const { role, preview } = await getCurrentOrganizationRole(supabase, user.id, org.id)
  const isManagement = isManagementRole(role)
  const canLead = await canLeadSchool({ userId: user.id, orgId: org.id, role, preview }, id)

  const { data } = await db.from('school_classes')
    .select('id, name, year, semester, starts_at, ends_at, active')
    .eq('school_id', id)
    .order('active', { ascending: false })
    .order('starts_at', { ascending: false, nullsFirst: false })
  const turmas = data ?? []
  const ids = turmas.map(t => t.id)
  const isEvent = escola.school_type === 'evento'
  const noun = isEvent ? 'edição' : 'turma'

  const [{ data: students }, { data: apps }, deleteInfo] = await Promise.all([
    ids.length ? db.from('class_students').select('class_id').in('class_id', ids).eq('status', 'ativo') : Promise.resolve({ data: [] }),
    ids.length ? db.from('school_applications').select('class_id').in('class_id', ids).in('status', ['enviado', 'em_analise']) : Promise.resolve({ data: [] }),
    isManagement
      ? (async () => {
        const { turmaDeleteBlockReason } = await import('@/lib/school/turmaDelete')
        return new Map(await Promise.all(turmas.map(async t => {
          const [blockReason, { count: drafts }] = await Promise.all([
            turmaDeleteBlockReason(db, t.id),
            db.from('school_applications').select('id', { count: 'exact', head: true }).eq('class_id', t.id).eq('status', 'rascunho'),
          ])
          return [t.id, { blockReason, drafts: drafts ?? 0 }] as const
        })))
      })()
      : Promise.resolve(new Map<string, { blockReason: string | null; drafts: number }>()),
  ])
  const countBy = (rows: { class_id: string }[] | null) => {
    const m = new Map<string, number>()
    for (const r of rows ?? []) m.set(r.class_id, (m.get(r.class_id) ?? 0) + 1)
    return m
  }
  const studentCount = countBy(students as { class_id: string }[] | null)
  const pendingCount = countBy(apps as { class_id: string }[] | null)
  const nounPlural = participantNoun(escola.school_type, { plural: true, lowercase: true })
  const fmt = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString('pt-BR')

  return (
    <main className="p-4 md:p-6 max-w-4xl space-y-4">
      {erro && <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{erro}</p>}
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold text-gray-900">{isEvent ? 'Edições' : 'Turmas'} ({turmas.length})</h2>
        {canLead && <NovaTurmaModal action={criarTurma.bind(null, slug, id)} noun={noun} />}
      </div>
      {turmas.length === 0 ? (
        <p className="rounded-xl border border-gray-200 bg-white p-5 text-sm text-gray-500">
          Nenhuma {noun} cadastrada ainda.{canLead ? ` Use "Nova ${noun}" para criar a primeira.` : ''}
        </p>
      ) : (
        <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
          {turmas.map(t => {
            const students = studentCount.get(t.id) ?? 0
            const pending = pendingCount.get(t.id) ?? 0
            const info = deleteInfo.get(t.id)
            return (
              <li key={t.id} className="group relative flex items-center gap-3 px-4 py-3 transition-colors hover:bg-brand-50">
                <Link href={`/${slug}/escolas/${id}/turmas/${t.id}`} className="absolute inset-0" aria-label={`Abrir ${noun} ${t.name}`} />
                <div className="pointer-events-none min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate text-sm font-medium text-gray-900 group-hover:text-brand-700">{t.name}</p>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${t.active ? 'bg-green-50 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                      {t.active ? 'Ativa' : 'Encerrada'}
                    </span>
                  </div>
                  <p className="text-xs text-gray-500">
                    {[t.year, t.semester ? `${t.semester}º sem.` : null, t.starts_at ? `${fmt(t.starts_at)}${t.ends_at ? ` a ${fmt(t.ends_at)}` : ''}` : null].filter(Boolean).join(' · ') || 'Sem datas'}
                    {' · '}{students} {nounPlural}{pending > 0 && <> · <span className="font-medium text-blue-700">{pending} {pending === 1 ? 'inscrição' : 'inscrições'} em análise</span></>}
                  </p>
                </div>
                {canLead && (
                  <div className="relative z-10 flex shrink-0 items-center gap-1">
                    <TurmaActiveToggle classId={t.id} active={t.active} organizationId={org.id} />
                    <Link href={`/${slug}/escolas/${id}/turmas/${t.id}`} title={`Editar ${noun}`}
                      className="rounded-lg p-1.5 text-gray-400 transition-colors hover:bg-brand-50 hover:text-brand-600">
                      <Pencil className="size-4" />
                    </Link>
                    {isManagement && (
                      <DeleteTurmaButton classId={t.id} className={t.name} blockReason={info?.blockReason ?? null}
                        draftCount={info?.drafts ?? 0} action={excluirTurma.bind(null, slug, id)} />
                    )}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </main>
  )
}
