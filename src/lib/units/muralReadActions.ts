'use server'

import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'

// "Lido" = abriu o mural da escola/ministério — alimenta o aviso de mensagem
// nova no menu. Roda depois que a tela aparece no navegador (MarkMuralRead),
// não durante a renderização: o pré-carregamento de links (hover) renderiza a
// tela sem a pessoa ter entrado e marcaria como lido à toa.
export async function marcarMuralLido(kind: 'school' | 'ministry', unitId: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user || !unitId) return
  const db = createAdminClient()
  const last_read_at = new Date().toISOString()
  if (kind === 'school') {
    await db.from('school_message_reads').upsert({ user_id: user.id, school_id: unitId, last_read_at }, { onConflict: 'user_id,school_id' })
  } else {
    await db.from('ministry_message_reads').upsert({ user_id: user.id, ministry_id: unitId, last_read_at }, { onConflict: 'user_id,ministry_id' })
  }
}
