import type { SupabaseClient } from '@supabase/supabase-js'

/** A instituição exige recomendação de amigo do obreiro? (Configurações; padrão: sim) */
export async function isFriendReferenceRequired(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: SupabaseClient<any, any, any>,
  organizationId: string,
): Promise<boolean> {
  const { data } = await db.from('organizations').select('staff_friend_reference_required').eq('id', organizationId).maybeSingle()
  return data?.staff_friend_reference_required !== false
}
