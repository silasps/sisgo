import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { isManagementRole } from '@/lib/auth/permissions'
import { Header } from '@/components/layout/Header'
import { getOrCreateShortLink } from '@/lib/shortLinks'
import { CopyEnrollLink } from '../../eventos/[classId]/CopyEnrollLink'
import {
  MIN_GROUP_SIZE, ROLE_GROUP_LABEL, currentPeriod, periodLabel, susVerdict, type RoleGroup,
} from '@/lib/research/usage'
import { TREES, TREE_LABEL, TREE_STUDY, TREE_TASKS, nodePath, type TreeKey } from '@/lib/research/navTree'

type Props = { params: Promise<{ slug: string }> }

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—')
const median = (xs: number[]) => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)]
}
const TONE = { good: 'text-green-700', ok: 'text-blue-700', bad: 'text-amber-700' }

// Resultados da medição de uso (migration 194): questionário SUS dos líderes,
// telas mais abertas e teste de navegação do menu. Tudo agregado, sem nomes.
export default async function UsoDoSistemaPage({ params }: Props) {
  const { slug } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const db = createAdminClient()
  const { data: org } = await db.from('organizations').select('id').eq('slug', slug).maybeSingle()
  if (!org) notFound()
  const { role } = await getCurrentOrganizationRole(supabase, user.id, org.id)
  if (!isManagementRole(role)) redirect(`/${slug}/configuracoes`)

  const since = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10)
  const [{ data: susRows }, { data: viewRows }, { data: participants }, { data: treeRows }, shortUrl] = await Promise.all([
    db.from('usability_survey_answers').select('period, role_group, score, comment').eq('organization_id', org.id),
    db.from('screen_view_counts').select('route, role_group, views').eq('organization_id', org.id).gte('day', since),
    db.from('tree_test_participants').select('tree').eq('organization_id', org.id).eq('study', TREE_STUDY).not('completed_at', 'is', null),
    db.from('tree_test_results').select('tree, task_id, chosen_node, success, direct, seconds').eq('organization_id', org.id).eq('study', TREE_STUDY),
    getOrCreateShortLink({ organizationId: org.id, targetPath: `/${slug}/avaliacao/navegacao`, createdBy: user.id }).catch(() => null),
  ])

  // ── SUS por trimestre ──
  const sus = (susRows ?? []) as { period: string; role_group: RoleGroup; score: number; comment: string | null }[]
  const periods = [...new Set(sus.map(r => r.period))].sort().reverse()
  const thisPeriod = currentPeriod()
  const comments = sus.filter(r => r.period === (periods[0] ?? thisPeriod) && r.comment).map(r => r.comment as string).sort()

  // ── Telas mais abertas (30 dias) ──
  const views = (viewRows ?? []) as { route: string; role_group: RoleGroup; views: number }[]
  const byRoute = new Map<string, { total: number; groups: Partial<Record<RoleGroup, number>> }>()
  for (const v of views) {
    const r = byRoute.get(v.route) ?? { total: 0, groups: {} }
    r.total += v.views
    r.groups[v.role_group] = (r.groups[v.role_group] ?? 0) + v.views
    byRoute.set(v.route, r)
  }
  const topRoutes = [...byRoute.entries()].sort((a, b) => b[1].total - a[1].total).slice(0, 25)
  const groupsSeen = (Object.keys(ROLE_GROUP_LABEL) as RoleGroup[]).filter(g => views.some(v => v.role_group === g))
  const totalViews = views.reduce((s, v) => s + v.views, 0)

  // ── Teste de navegação ──
  const people = (k: TreeKey) => (participants ?? []).filter(p => p.tree === k).length
  const results = (treeRows ?? []) as { tree: TreeKey; task_id: string; chosen_node: string | null; success: boolean; direct: boolean; seconds: number }[]
  const cell = (k: TreeKey, taskId: string) => {
    const rows = results.filter(r => r.tree === k && r.task_id === taskId)
    const wrong = new Map<string, number>()
    for (const r of rows) if (!r.success) wrong.set(r.chosen_node ?? '(pulou)', (wrong.get(r.chosen_node ?? '(pulou)') ?? 0) + 1)
    const top = [...wrong.entries()].sort((a, b) => b[1] - a[1])[0]
    return {
      n: rows.length,
      success: rows.filter(r => r.success).length,
      direct: rows.filter(r => r.success && r.direct).length,
      seconds: median(rows.map(r => r.seconds)),
      wrong: top ? `${top[0] === '(pulou)' ? 'pulou' : nodePath(TREES[k], top[0]) ?? top[0]} (${top[1]})` : null,
    }
  }

  return (
    <>
      <Header title="Uso do sistema" backHref={`/${slug}/configuracoes`} />
      <main className="mx-auto max-w-5xl space-y-6 p-4 md:p-6">
        <p className="text-sm text-gray-600">
          Medição sem dados pessoais para decidir o que melhorar no SISGO: nada aqui mostra quem respondeu ou quem abriu uma tela.
        </p>

        <section className="space-y-3 rounded-xl border border-gray-200 bg-white p-5">
          <div>
            <h2 className="font-semibold text-gray-900">Questionário dos líderes (SUS)</h2>
            <p className="text-sm text-gray-500">
              10 frases a cada trimestre, nota de 0 a 100. A média de mercado é 68; acima de 80 está entre os melhores.
              O convite aparece no Início de quem lidera alguma área.
            </p>
          </div>
          {periods.length === 0 ? (
            <p className="text-sm text-gray-500">Ainda sem respostas no {periodLabel(thisPeriod)}.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-gray-200 text-left text-xs text-gray-500">
                  <tr><th className="py-2 pr-4 font-medium">Trimestre</th><th className="py-2 pr-4 font-medium">Respostas</th><th className="py-2 pr-4 font-medium">Nota média</th><th className="py-2 font-medium">Por grupo (com {MIN_GROUP_SIZE}+ respostas)</th></tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {periods.map(p => {
                    const rows = sus.filter(r => r.period === p)
                    const avg = rows.reduce((s, r) => s + Number(r.score), 0) / rows.length
                    const verdict = susVerdict(avg)
                    const groups = (Object.keys(ROLE_GROUP_LABEL) as RoleGroup[])
                      .map(g => ({ g, rows: rows.filter(r => r.role_group === g) }))
                      .filter(x => x.rows.length >= MIN_GROUP_SIZE)
                    return (
                      <tr key={p}>
                        <td className="py-2 pr-4 text-gray-900">{periodLabel(p)}</td>
                        <td className="py-2 pr-4">{rows.length}</td>
                        <td className="py-2 pr-4"><strong className={TONE[verdict.tone]}>{avg.toFixed(1)}</strong> <span className="text-xs text-gray-500">{verdict.label}</span></td>
                        <td className="py-2 text-xs text-gray-600">
                          {groups.length === 0 ? '—' : groups.map(x => `${ROLE_GROUP_LABEL[x.g]}: ${(x.rows.reduce((s, r) => s + Number(r.score), 0) / x.rows.length).toFixed(1)}`).join(' · ')}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
          {comments.length > 0 && (
            <div>
              <h3 className="mt-2 text-sm font-medium text-gray-900">Comentários do último trimestre</h3>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-gray-700">
                {comments.map((c, i) => <li key={i}>{c}</li>)}
              </ul>
            </div>
          )}
        </section>

        <section className="space-y-3 rounded-xl border border-gray-200 bg-white p-5">
          <div>
            <h2 className="font-semibold text-gray-900">Teste de navegação do menu</h2>
            <p className="text-sm text-gray-500">
              Mande o link para 5 a 10 pessoas (líderes, DH e obreiros). Cada uma faz {TREE_TASKS.length} tarefas num menu só de texto,
              metade no menu atual e metade no proposto, para decidir se o menu muda.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="w-full sm:w-72"><CopyEnrollLink path={`/${slug}/avaliacao/navegacao`} shortUrl={shortUrl} label="Copiar link do teste" /></div>
            <p className="text-sm text-gray-600">
              Participaram: <strong>{people('atual')}</strong> no menu atual · <strong>{people('proposta')}</strong> no proposto
            </p>
          </div>
          {results.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-gray-200 text-left text-xs text-gray-500">
                  <tr>
                    <th className="py-2 pr-4 font-medium">Tarefa</th>
                    {(['atual', 'proposta'] as TreeKey[]).map(k => <th key={k} className="py-2 pr-4 font-medium">{TREE_LABEL[k]}</th>)}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 align-top">
                  {TREE_TASKS.map(t => (
                    <tr key={t.id}>
                      <td className="py-2 pr-4 text-gray-900">{t.text}</td>
                      {(['atual', 'proposta'] as TreeKey[]).map(k => {
                        const c = cell(k, t.id)
                        return (
                          <td key={k} className="py-2 pr-4 text-xs text-gray-600">
                            {c.n === 0 ? '—' : (
                              <>
                                <span className="text-sm font-semibold text-gray-900">{pct(c.success, c.n)}</span> acharam · {pct(c.direct, c.n)} direto · {c.seconds ?? 0}s
                                {c.wrong && <span className="block text-amber-700">Erro mais comum: {c.wrong}</span>}
                              </>
                            )}
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="space-y-3 rounded-xl border border-gray-200 bg-white p-5">
          <div>
            <h2 className="font-semibold text-gray-900">Telas mais abertas nos últimos 30 dias</h2>
            <p className="text-sm text-gray-500">
              {totalViews.toLocaleString('pt-BR')} aberturas em {byRoute.size} telas. Contamos por grupo de papel, sem guardar quem abriu; [id] é qualquer escola, turma ou pessoa.
            </p>
          </div>
          {topRoutes.length === 0 ? (
            <p className="text-sm text-gray-500">A contagem começou agora; os números aparecem conforme as pessoas usam o sistema.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-gray-200 text-left text-xs text-gray-500">
                  <tr>
                    <th className="py-2 pr-4 font-medium">Tela</th>
                    <th className="py-2 pr-4 text-right font-medium">Total</th>
                    {groupsSeen.map(g => <th key={g} className="py-2 pr-4 text-right font-medium">{ROLE_GROUP_LABEL[g]}</th>)}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {topRoutes.map(([route, r]) => (
                    <tr key={route}>
                      <td className="py-1.5 pr-4 font-mono text-xs text-gray-800">{route}</td>
                      <td className="py-1.5 pr-4 text-right font-semibold tabular-nums">{r.total}</td>
                      {groupsSeen.map(g => <td key={g} className="py-1.5 pr-4 text-right tabular-nums text-gray-600">{r.groups[g] ?? ''}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </>
  )
}
