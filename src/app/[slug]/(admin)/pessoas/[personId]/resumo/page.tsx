import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { notFound, redirect } from 'next/navigation'
import Link from '@/components/ui/PrefetchLink'
import { AlertTriangle, ShieldAlert } from 'lucide-react'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { canSeePersonSummary } from '@/lib/auth/permissions'
import { getProcessesForPerson, type ProcessItem } from '@/lib/processes'
import { getPersonTimeline } from '@/lib/staff/movementHistory'
import { getCrossOrgPlacesForPerson } from '@/lib/people/crossOrgHistory'
import { getStageAdvances } from '@/lib/pipelineStageAdvance'
import { loadChecksWithUrls } from '@/lib/background-checks/loadWithUrls'
import { missingCertidoes } from '@/lib/background-checks/documents'
import { REF_FIELD_ORDER, orderedRefEntries, formatRefFieldLabel, hasMinorsConductAlert, formatRefFieldValue } from '@/lib/staff/referenceDisplay'
import { SECTIONS, type FormField } from '../../../inscricoes/formulario-obreiro/[id]/formSections'
import { AntecedentesCard } from '@/components/people/AntecedentesCard'
import { CrossOrgHistoryCard } from '@/components/people/CrossOrgHistoryCard'
import { MoveItem, TimelineItem } from '@/components/people/PersonHistoryParts'
import { EmptyState } from '@/components/ui/EmptyState'
import { ResumoPages, type ResumoSection } from './ResumoPages'

// Resumo da pessoa para o DH: tudo o que ela tem no nome, numa tela só,
// para ver no celular numa reunião ou imprimir. Junta o que já existe nas
// outras abas e na inscrição (sem duplicar cadastro): visão geral, avaliações
// das lideranças, dados de entrada, referências, antecedentes, linha do
// tempo e passagens por outras instituições. Editar continua em cada lugar.

type Props = { params: Promise<{ slug: string; personId: string }> }

const APP_STATUS: Record<string, string> = {
  rascunho: 'Em preenchimento', enviado: 'Enviada', em_analise: 'Em análise', aprovado: 'Aprovada',
  reprovado: 'Recusada', cancelado: 'Cancelada', excluido: 'Excluída',
}

const REF_TYPES: { type: string; label: string; order: keyof typeof REF_FIELD_ORDER }[] = [
  { type: 'pastor', label: 'Recomendação do pastor ou líder', order: 'pastor' },
  { type: 'lideranca_experiencia', label: 'Liderança de experiência anterior', order: 'lideranca' },
  { type: 'amigo', label: 'Recomendação do amigo', order: 'amigo' },
  { type: 'responsavel', label: 'Autorização do responsável', order: 'responsavel' },
]

const fmtDate = (v: string | null | undefined) =>
  v ? new Date(v.length === 10 ? `${v}T12:00:00` : v).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : null

function timeSince(from: string) {
  const start = new Date(from.length === 10 ? `${from}T12:00:00` : from)
  const months = (new Date().getFullYear() - start.getFullYear()) * 12 + new Date().getMonth() - start.getMonth()
  if (months < 1) return 'menos de 1 mês'
  const y = Math.floor(months / 12)
  const m = months % 12
  return [y ? `${y} ano${y > 1 ? 's' : ''}` : '', m ? `${m} ${m > 1 ? 'meses' : 'mês'}` : ''].filter(Boolean).join(' e ')
}

function parseList(raw: string): string[] | null {
  if (!raw.startsWith('[')) return null
  try {
    const arr = JSON.parse(raw) as unknown[]
    if (!Array.isArray(arr)) return null
    return arr.map(item => {
      if (item && typeof item === 'object') {
        const o = item as Record<string, unknown>
        return [o.nome ?? o.name ?? o.idioma ?? o.escola ?? o.school ?? '', o.nivel ?? o.ano ?? o.year ?? ''].filter(Boolean).join(' — ')
      }
      return String(item)
    }).filter(Boolean)
  } catch {
    return null
  }
}

function fieldText(field: FormField, raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === '') return null
  if (typeof raw === 'object') {
    if (Array.isArray(raw)) return raw.length ? raw.map(String).join(', ') : null
    return 'path' in (raw as object) ? 'Documento anexado' : null
  }
  const str = String(raw).trim()
  if (!str) return null
  if (field.options) return field.options.find(o => o.value === str)?.label ?? str
  if ((field.input === 'date' || field.type === 'date_anos') && /^\d{4}-\d{2}-\d{2}/.test(str)) return fmtDate(str.slice(0, 10))
  const list = parseList(str)
  if (list) return list.length ? list.join('; ') : null
  if (str === 'sim') return 'Sim'
  if (str === 'nao') return 'Não'
  return str
}

function Card({ title, subtitle, children, action }: { title: string; subtitle?: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-gray-100 px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-gray-900">{title}</h2>
          {subtitle && <p className="mt-0.5 text-xs text-gray-500">{subtitle}</p>}
        </div>
        {action}
      </div>
      <div className="p-4">{children}</div>
    </div>
  )
}

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] uppercase tracking-wide text-gray-500">{label}</p>
      <div className="text-sm text-gray-900">{value}</div>
    </div>
  )
}

function avg(scores: { score: number }[]) {
  return scores.length ? scores.reduce((a, s) => a + s.score, 0) / scores.length : 0
}

const fmtScore = (n: number) => n.toFixed(1).replace('.', ',')

function ScoreBars({ scores }: { scores: { label: string; score: number }[] }) {
  return (
    <ul className="grid grid-cols-1 gap-x-6 gap-y-1.5 sm:grid-cols-2">
      {scores.map(s => (
        <li key={s.label} className="text-xs">
          <div className="flex justify-between gap-2 text-gray-700"><span>{s.label}</span><span className="font-semibold tabular-nums">{fmtScore(s.score)}</span></div>
          <div className="mt-0.5 h-1.5 rounded-full bg-gray-100">
            <div className={`h-1.5 rounded-full ${s.score >= 7 ? 'bg-emerald-500' : s.score >= 5 ? 'bg-amber-500' : 'bg-red-500'}`} style={{ width: `${s.score * 10}%` }} />
          </div>
        </li>
      ))}
    </ul>
  )
}

export default async function PessoaResumoPage({ params }: Props) {
  const { slug, personId } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const { data: org } = await supabase.from('organizations').select('id').eq('slug', slug).single()
  if (!org) notFound()

  const ctx = await getCurrentOrganizationRole(supabase, user.id, org.id)
  if (!canSeePersonSummary([ctx.role, ...ctx.accumulatedRoles, ...ctx.extraRoles])) redirect(`/${slug}/pessoas/${personId}`)

  const db = createAdminClient()
  const [{ data: person }, { data: application }, { data: profile }, moves, timeline, places, staffUnits] = await Promise.all([
    db.from('people').select('id, full_name').eq('id', personId).eq('organization_id', org.id).single(),
    db.from('staff_applications')
      .select('id, status, form_data, applied_at, leader_accepted_at, dh_finalized_at, leader_word, refusal_reason, pastor_reference_skip_reason, amigo_reference_skip_reason, hospedagem_skip_reason')
      .eq('organization_id', org.id).eq('person_id', personId)
      .order('applied_at', { ascending: false }).limit(1).maybeSingle(),
    db.from('staff_profiles').select('user_id, area, role_title, joined_at, left_at, active, sent_as_missionary, sent_to')
      .eq('organization_id', org.id).eq('person_id', personId)
      .order('created_at', { ascending: false }).limit(1).maybeSingle(),
    getProcessesForPerson(org.id, slug, personId),
    getPersonTimeline(org.id, slug, personId),
    getCrossOrgPlacesForPerson(org.id, personId),
    Promise.all([
      db.from('school_staff').select('role, schools(name)').eq('person_id', personId).eq('active', true),
      db.from('ministry_members').select('ministry_roles(name), ministries(name)').eq('person_id', personId).eq('active', true),
    ]),
  ])
  if (!person) notFound()

  const appId = application?.id ?? null
  const [refsRes, checks, advances, leaderships] = await Promise.all([
    appId ? db.from('reference_forms').select('type, status, form_data, reviewed_at, review_notes').eq('staff_application_id', appId) : Promise.resolve({ data: [] }),
    appId ? loadChecksWithUrls(db, appId) : Promise.resolve([]),
    appId ? getStageAdvances(db, 'obreiro', appId) : Promise.resolve([]),
    profile?.user_id
      ? Promise.all([
        db.from('school_leaders').select('schools(name)').eq('user_id', profile.user_id),
        db.from('ministry_leaders').select('ministries(name)').eq('user_id', profile.user_id),
      ])
      : Promise.resolve(null),
  ])

  const refs = (refsRes.data ?? []) as { type: string; status: string; form_data: Record<string, unknown> | null; reviewed_at: string | null; review_notes: string | null }[]
  const formData = (application?.form_data as Record<string, Record<string, unknown>> | null) ?? {}
  const base = `/${slug}/pessoas/${personId}`
  const inscricaoHref = appId ? `/${slug}/inscricoes/formulario-obreiro/${appId}` : null

  type SchoolLink = { role: string; schools: { name: string } | null }
  type MinistryLink = { ministry_roles: { name: string } | null; ministries: { name: string } | null }
  const servesIn = [
    ...((staffUnits[0].data ?? []) as unknown as SchoolLink[]).filter(l => l.schools).map(l => `${l.schools!.name} (${l.role})`),
    ...((staffUnits[1].data ?? []) as unknown as MinistryLink[]).filter(l => l.ministries).map(l => `${l.ministries!.name}${l.ministry_roles ? ` (${l.ministry_roles.name})` : ''}`),
  ]
  const leads = leaderships
    ? [
      ...((leaderships[0].data ?? []) as unknown as { schools: { name: string } | null }[]).map(l => l.schools?.name).filter(Boolean),
      ...((leaderships[1].data ?? []) as unknown as { ministries: { name: string } | null }[]).map(l => l.ministries?.name).filter(Boolean),
    ] as string[]
    : []

  const evaluated = moves.filter(m => m.evaluation?.length || m.senderReport || m.leaderNotes || m.dhNotes)
  const allScores = evaluated.flatMap(m => m.evaluation ?? [])
  const missing = missingCertidoes(checks)
  const concern = checks.some(c => c.status === 'reprovado' || c.flagged_concern)
  const approvedWithPending = advances.filter(a => a.from_stage === 'Aprovado')
  const joinedAt = profile?.joined_at ?? application?.dh_finalized_at ?? null

  // Média por critério, quando há mais de uma avaliação.
  const byCriterion = new Map<string, { label: string; total: number; n: number }>()
  for (const s of allScores) {
    const cur = byCriterion.get(s.key) ?? { label: s.label, total: 0, n: 0 }
    cur.total += s.score
    cur.n += 1
    byCriterion.set(s.key, cur)
  }
  const criterionAvg = [...byCriterion.values()].map(c => ({ label: c.label, score: c.total / c.n }))

  const situacao = profile
    ? profile.active
      ? 'Ativo'
      : profile.left_at ? `Desligado em ${fmtDate(profile.left_at)}` : 'Sem vínculo ativo'
    : 'Sem cadastro de obreiro'

  const sections: ResumoSection[] = []

  sections.push({
    id: 'visao', label: 'Visão geral',
    content: (
      <Card title="Visão geral" subtitle="Situação atual e o que pede atenção.">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          <Fact label="Situação" value={situacao} />
          <Fact label="Na instituição" value={joinedAt ? `desde ${fmtDate(joinedAt)} (${timeSince(joinedAt)})` : '—'} />
          <Fact label="Área / função" value={[profile?.area, profile?.role_title].filter(Boolean).join(' · ') || '—'} />
          <Fact label="Serve em" value={servesIn.length ? servesIn.join(', ') : '—'} />
          <Fact label="Lidera" value={leads.length ? leads.join(', ') : '—'} />
          <Fact label="Inscrição" value={application ? `${APP_STATUS[application.status] ?? application.status}${application.applied_at ? ` · ${fmtDate(application.applied_at)}` : ''}` : 'Sem inscrição registrada'} />
          <Fact label="Avaliações de liderança" value={allScores.length ? `${evaluated.filter(m => m.evaluation?.length).length} · média ${fmtScore(avg(allScores))}` : evaluated.length ? `${evaluated.length} parecer(es)` : 'Nenhuma'} />
          <Fact label="Movimentações" value={moves.length || 'Nenhuma'} />
          {profile?.sent_as_missionary && <Fact label="Enviado(a) como missionário(a)" value={profile.sent_to || 'Sim'} />}
        </div>
        {(missing.length > 0 || concern || approvedWithPending.length > 0 || (appId && checks.length === 0)) && (
          <ul className="mt-4 space-y-2">
            {(missing.length > 0 || (appId && checks.length === 0)) && (
              <li className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
                <AlertTriangle className="size-4 shrink-0" aria-hidden />
                <span>Pendência: atestado de bons antecedentes{missing.length ? ` (${missing.length} certidão${missing.length > 1 ? 'ões' : ''} a tirar ou anexar)` : ''}.</span>
              </li>
            )}
            {concern && (
              <li className="flex gap-2 rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-800">
                <ShieldAlert className="size-4 shrink-0" aria-hidden />
                <span>Verificação de antecedentes reprovada ou marcada como preocupante.</span>
              </li>
            )}
            {approvedWithPending.length > 0 && (
              <li className="flex gap-2 rounded-lg border border-gray-200 bg-gray-50 p-2.5 text-xs text-gray-700">
                <AlertTriangle className="size-4 shrink-0 text-gray-500" aria-hidden />
                <span>Aprovada com {approvedWithPending.length} pendência{approvedWithPending.length > 1 ? 's' : ''} justificada{approvedWithPending.length > 1 ? 's' : ''} (ver Inscrição).</span>
              </li>
            )}
          </ul>
        )}
      </Card>
    ),
  })

  sections.push({
    id: 'avaliacoes', label: 'Avaliações', badge: evaluated.length ? String(evaluated.length) : null,
    content: (
      <Card title="Avaliações das lideranças" subtitle="O que cada liderança registrou: na entrada, nas transferências (notas e relato de quem envia) e nos pedidos entre unidades.">
        {application?.leader_word && (
          <div className="mb-4 rounded-lg bg-gray-50 p-3">
            <p className="text-xs font-semibold text-gray-700">Palavra da liderança na entrada</p>
            <p className="mt-1 whitespace-pre-wrap text-sm text-gray-800">{application.leader_word}</p>
          </div>
        )}
        {criterionAvg.length > 0 && evaluated.filter(m => m.evaluation?.length).length > 1 && (
          <div className="mb-4">
            <p className="mb-2 text-xs font-semibold text-gray-700">Média de todas as avaliações ({fmtScore(avg(allScores))})</p>
            <ScoreBars scores={criterionAvg} />
          </div>
        )}
        {evaluated.length > 0 ? (
          <div className="space-y-4">
            {evaluated.map((m: ProcessItem) => (
              <div key={`${m.kind}-${m.id}`} className="rounded-lg border border-gray-100 p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-sm font-medium text-gray-900">{m.from.name} <span className="text-gray-400">→</span> {m.to.name}</p>
                  <span className="text-xs text-gray-500">{fmtDate(m.createdAt)}</span>
                </div>
                {m.evaluation?.length ? (
                  <div className="mt-2">
                    <p className="mb-1.5 text-xs text-gray-500">Avaliação de quem enviou · média {fmtScore(avg(m.evaluation))}</p>
                    <ScoreBars scores={m.evaluation} />
                  </div>
                ) : null}
                {m.senderReport && <p className="mt-2 whitespace-pre-wrap text-sm text-gray-700"><span className="font-medium">Relato:</span> {m.senderReport}</p>}
                {m.leaderNotes && <p className="mt-1.5 text-xs text-gray-600"><span className="font-medium">{m.kind === 'emprestimo' ? 'Líder atual' : 'Líder de destino'}:</span> {m.leaderNotes}</p>}
                {m.dhNotes && <p className="mt-1 text-xs text-gray-600"><span className="font-medium">DH:</span> {m.dhNotes}</p>}
              </div>
            ))}
          </div>
        ) : !application?.leader_word && (
          <EmptyState compact title="Nenhuma avaliação de liderança registrada"
            description="Elas aparecem quando um líder transfere a pessoa (notas e relato) ou responde a um pedido entre unidades." />
        )}
        {moves.length > evaluated.length && (
          <details className="mt-4">
            <summary className="cursor-pointer text-xs font-medium text-gray-700">Todas as movimentações ({moves.length})</summary>
            <div className="mt-2 divide-y divide-gray-100 rounded-lg border border-gray-100">
              {moves.map(m => <MoveItem key={`${m.kind}-${m.id}`} item={m} />)}
            </div>
          </details>
        )}
      </Card>
    ),
  })

  sections.push({
    id: 'inscricao', label: 'Inscrição',
    content: (
      <Card title="Dados de entrada" subtitle={application?.applied_at ? `Inscrição de ${fmtDate(application.applied_at)}${application.dh_finalized_at ? `, concluída em ${fmtDate(application.dh_finalized_at)}` : ''}.` : undefined}
        action={inscricaoHref ? <Link href={inscricaoHref} className="text-xs font-medium text-brand-700 hover:underline">Abrir inscrição completa →</Link> : undefined}>
        {!application ? (
          <EmptyState compact title="Sem inscrição registrada" description="A pessoa foi cadastrada direto, sem passar pelo formulário de obreiro." />
        ) : (
          <div className="space-y-2">
            {approvedWithPending.length > 0 && (
              <div className="mb-3 rounded-lg border border-gray-200 bg-gray-50 p-3 text-xs text-gray-700">
                <p className="font-semibold">Aprovada com pendência — justificativas</p>
                <ul className="mt-1 space-y-1">
                  {approvedWithPending.map(a => <li key={a.id}><span className="font-medium">{a.to_stage}:</span> {a.reason} <span className="text-gray-500">({fmtDate(a.advanced_at)})</span></li>)}
                </ul>
              </div>
            )}
            {application.refusal_reason && (
              <p className="mb-3 rounded-lg bg-red-50 p-3 text-xs text-red-800"><span className="font-semibold">Motivo da recusa:</span> {application.refusal_reason}</p>
            )}
            {SECTIONS.map((sec, i) => {
              const data = formData[`s${i + 1}`] ?? {}
              const rows = sec.fields
                .map(f => ({ f, text: fieldText(f, data[f.key]) }))
                .filter((r): r is { f: FormField; text: string } => !!r.text)
              if (!rows.length) return null
              return (
                <details key={sec.title} className="rounded-lg border border-gray-100" open={i === 1}>
                  <summary className="cursor-pointer px-3 py-2.5 text-sm font-medium text-gray-800">{sec.title}</summary>
                  <dl className="grid grid-cols-1 gap-x-4 gap-y-2 px-3 pb-3 sm:grid-cols-2">
                    {rows.map(({ f, text }) => (
                      <div key={f.key} className={f.type === 'textarea' || text.length > 60 ? 'sm:col-span-2' : ''}>
                        <dt className="text-[11px] text-gray-500">{f.label}</dt>
                        <dd className={`whitespace-pre-wrap text-sm ${f.type === 'warning' ? 'font-medium text-amber-800' : 'text-gray-900'}`}>{text}</dd>
                      </div>
                    ))}
                  </dl>
                </details>
              )
            })}
          </div>
        )}
      </Card>
    ),
  })

  const skipReason = (type: string): string | null =>
    (type === 'pastor' ? application?.pastor_reference_skip_reason : type === 'amigo' ? application?.amigo_reference_skip_reason : null) ?? null
  sections.push({
    id: 'referencias', label: 'Referências',
    content: (
      <Card title="Referências" subtitle="Respostas de quem conhece a pessoa, enviadas na inscrição.">
        {!application ? (
          <p className="text-sm text-gray-500">Sem inscrição, sem referências.</p>
        ) : (
          <div className="space-y-3">
            {REF_TYPES.map(rt => {
              const ref = refs.find(r => r.type === rt.type)
              const skipped = ref?.status === 'enviado' ? null : skipReason(rt.type)
              if (!ref && !skipped) return null
              const answers = ref?.status === 'enviado' && ref.form_data ? orderedRefEntries(ref.form_data, REF_FIELD_ORDER[rt.order]) : []
              const get = (k: string) => {
                const v = ref?.form_data?.[k]
                return typeof v === 'string' && v.trim() ? formatRefFieldValue(v) : null
              }
              const highlights = [
                ['Recomenda?', get('recomenda')],
                ['Dificuldades', get('dificuldades_detalhe') ?? get('areas_atencao')],
                ['Conduta com menores', get('conduta_menores_detalhe') ?? (hasMinorsConductAlert(ref?.form_data) ? 'Preocupação relatada' : null)],
              ].filter((h): h is [string, string] => !!h[1])
              return (
                <div key={rt.type} className="rounded-lg border border-gray-100 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-medium text-gray-900">{rt.label}</p>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${ref?.status === 'enviado' ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-600'}`}>
                      {ref?.status === 'enviado' ? 'Respondida' : skipped ? 'Etapa pulada' : 'Sem resposta'}
                    </span>
                  </div>
                  {skipped && <p className="mt-1 text-xs text-gray-600">Motivo: {skipped}</p>}
                  {ref?.status === 'enviado' && ref.reviewed_at && (
                    <p className="mt-1 whitespace-pre-wrap text-xs text-gray-700">
                      <span className="font-medium text-emerald-700">Conferida pelo DH em {fmtDate(ref.reviewed_at)}</span>{ref.review_notes ? `: ${ref.review_notes}` : ''}
                    </p>
                  )}
                  {highlights.length > 0 && (
                    <dl className="mt-2 space-y-1">
                      {highlights.map(([k, v]) => (
                        <div key={k} className="text-xs"><dt className="inline font-medium text-gray-700">{k}: </dt><dd className="inline whitespace-pre-wrap text-gray-800">{v}</dd></div>
                      ))}
                    </dl>
                  )}
                  {answers.length > 0 && (
                    <details className="mt-2">
                      <summary className="cursor-pointer text-xs font-medium text-brand-700">Ver todas as respostas</summary>
                      <dl className="mt-2 space-y-1.5">
                        {answers.filter(([, v]) => typeof v === 'string' && v.trim()).map(([k, v]) => (
                          <div key={k}><dt className="text-[11px] text-gray-500">{formatRefFieldLabel(k)}</dt><dd className="whitespace-pre-wrap text-sm text-gray-900">{formatRefFieldValue(String(v))}</dd></div>
                        ))}
                      </dl>
                    </details>
                  )}
                </div>
              )
            })}
            {refs.length === 0 && !skipReason('pastor') && !skipReason('amigo') && <p className="text-sm text-gray-500">Nenhuma referência pedida ainda.</p>}
          </div>
        )}
      </Card>
    ),
  })

  if (application && ['enviado', 'em_analise', 'aprovado'].includes(application.status)) {
    sections.push({
      id: 'antecedentes', label: 'Antecedentes', badge: missing.length || checks.length === 0 ? '!' : null,
      content: <AntecedentesCard checks={checks} verificacaoHref={`${inscricaoHref}#antecedentes`} approved={application.status === 'aprovado'} />,
    })
  }

  sections.push({
    id: 'linha-do-tempo', label: 'Linha do tempo',
    content: (
      <Card title="Linha do tempo" subtitle="Entrada, equipes, liderança, transferências, afastamentos e desligamentos nesta instituição."
        action={<Link href={`${base}/historico`} className="text-xs font-medium text-brand-700 hover:underline">Abrir Histórico →</Link>}>
        {timeline.length > 0 ? (
          <ol className="relative space-y-4 before:absolute before:bottom-1 before:left-[5px] before:top-1 before:w-px before:bg-gray-100">
            {timeline.map((e, i) => <TimelineItem key={`${e.at}-${i}`} entry={e} />)}
          </ol>
        ) : (
          <p className="text-sm text-gray-500">Nenhum registro ainda.</p>
        )}
      </Card>
    ),
  })

  if (places.length > 0) {
    sections.push({
      id: 'outras', label: 'Outras instituições', badge: String(places.length),
      content: <CrossOrgHistoryCard places={places} sameOrgPeople={[]} slug={slug} />,
    })
  }

  return (
    <main className="mx-auto max-w-3xl space-y-4 p-4 md:p-6">
      {/* Título só na impressão: o topo do app some no PDF. */}
      <div className="hidden print:block">
        <h1 className="text-xl font-bold text-gray-900">{person.full_name}</h1>
        <p className="text-xs text-gray-600">Resumo para o DH · gerado em {new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })} · uso interno, confidencial</p>
      </div>
      <p className="text-xs text-gray-500 print:hidden">
        Tudo o que {person.full_name.split(' ')[0]} tem no nome, num lugar só. Só o DH vê esta aba. Para corrigir algo, abra a aba ou a inscrição de onde veio.
      </p>
      <ResumoPages sections={sections} />
    </main>
  )
}
