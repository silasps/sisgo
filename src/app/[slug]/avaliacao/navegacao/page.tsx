import { notFound, redirect } from 'next/navigation'
import Link from '@/components/ui/PrefetchLink'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { TREES, TREE_STUDY, TREE_TASKS, type TreeKey } from '@/lib/research/navTree'
import { TreeTest } from './TreeTest'

type Props = { params: Promise<{ slug: string }> }

// Teste de navegação do menu (lib/research/navTree). Fora do (admin) de
// propósito: o menu de verdade ao lado entregaria as respostas. Cada pessoa
// faz uma vez; a árvore (atual ou proposta) vai para a que tem menos gente.
export default async function NavegacaoPage({ params }: Props) {
  const { slug } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const db = createAdminClient()
  const { data: org } = await db.from('organizations').select('id').eq('slug', slug).maybeSingle()
  if (!org) notFound()
  const { role, preview } = await getCurrentOrganizationRole(supabase, user.id, org.id)
  if (!role) redirect('/login')

  const [{ data: mine }, { data: all }] = await Promise.all([
    db.from('tree_test_participants').select('tree, completed_at').eq('organization_id', org.id).eq('study', TREE_STUDY).eq('user_id', user.id).maybeSingle(),
    db.from('tree_test_participants').select('tree').eq('organization_id', org.id).eq('study', TREE_STUDY).not('completed_at', 'is', null),
  ])
  const count = (k: TreeKey) => (all ?? []).filter(r => r.tree === k).length
  const tree: TreeKey = (mine?.tree as TreeKey | undefined) ?? (count('proposta') < count('atual') ? 'proposta' : 'atual')

  return (
    <main className="min-h-dvh bg-gray-50 px-4 py-6">
      <div className="mx-auto max-w-xl space-y-4">
        <Link href={`/${slug}/dashboard`} className="text-sm text-gray-500 hover:text-gray-800">← Voltar ao Início</Link>
        {mine?.completed_at ? (
          <div className="rounded-xl border border-green-200 bg-white p-6 text-center">
            <h1 className="text-lg font-semibold text-gray-900">Você já participou. Obrigado!</h1>
            <p className="mt-1 text-sm text-gray-600">Cada pessoa faz o teste uma vez só.</p>
          </div>
        ) : preview ? (
          <p className="rounded-xl border border-gray-200 bg-white p-6 text-sm text-gray-600">Saia da visualização como outro papel para fazer o teste.</p>
        ) : (
          <TreeTest slug={slug} tree={tree} nodes={TREES[tree]} tasks={TREE_TASKS.map(t => ({ id: t.id, text: t.text }))} />
        )}
      </div>
    </main>
  )
}
