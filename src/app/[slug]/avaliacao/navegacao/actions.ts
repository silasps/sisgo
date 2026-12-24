'use server'

import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { roleGroup } from '@/lib/research/usage'
import { TREES, TREE_STUDY, TREE_TASKS, ancestorIds, type TreeKey } from '@/lib/research/navTree'

export type TaskAnswer = { taskId: string; chosen: string | null; opened: string[]; seconds: number }

// Grava o teste de uma vez, no fim. Os resultados levam só uma sessão
// aleatória e o grupo de papel; o participante fica à parte
// (tree_test_participants) só para não repetir. Acerto e "foi direto" são
// calculados aqui, não no navegador.
export async function enviarTesteNavegacao(slug: string, tree: TreeKey, answers: TaskAnswer[]): Promise<{ ok: boolean; error?: string }> {
  if (tree !== 'atual' && tree !== 'proposta') return { ok: false, error: 'Árvore inválida.' }
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: 'Sessão expirada. Entre de novo.' }
  const db = createAdminClient()
  const { data: org } = await db.from('organizations').select('id').eq('slug', slug).maybeSingle()
  if (!org) return { ok: false, error: 'Organização não encontrada.' }
  const { role, preview } = await getCurrentOrganizationRole(supabase, user.id, org.id)
  if (!role || preview) return { ok: false, error: 'Sem acesso a esta organização.' }

  const { data: done } = await db.from('tree_test_participants').select('completed_at')
    .eq('organization_id', org.id).eq('study', TREE_STUDY).eq('user_id', user.id).maybeSingle()
  if (done?.completed_at) return { ok: true }

  const nodes = TREES[tree]
  const session = crypto.randomUUID()
  const group = roleGroup(role)
  const rows = TREE_TASKS.map(task => {
    const a = answers.find(x => x.taskId === task.id)
    const chosen = a?.chosen && ancestorIds(nodes, a.chosen) ? a.chosen : null
    const path = chosen ? new Set(ancestorIds(nodes, chosen) ?? []) : new Set<string>()
    const opened = (a?.opened ?? []).filter(id => typeof id === 'string')
    return {
      organization_id: org.id, study: TREE_STUDY, tree, session, role_group: group,
      task_id: task.id, chosen_node: chosen,
      success: !!chosen && task.targets.includes(chosen),
      direct: !!chosen && opened.every(id => path.has(id)),
      seconds: Math.max(0, Math.min(3600, Math.round(Number(a?.seconds) || 0))),
    }
  })
  const { error } = await db.from('tree_test_results').insert(rows)
  if (error) return { ok: false, error: 'Não foi possível salvar. Tente de novo.' }
  await db.from('tree_test_participants').upsert(
    { organization_id: org.id, study: TREE_STUDY, user_id: user.id, tree, completed_at: new Date().toISOString() },
    { onConflict: 'organization_id,study,user_id' },
  )
  return { ok: true }
}
