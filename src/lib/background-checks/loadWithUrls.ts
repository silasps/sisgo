import type { SupabaseClient } from '@supabase/supabase-js'
import { fillMissingPfCodes } from './certidaoCode'

// Verificações de antecedentes de uma inscrição, com a certidão e a
// miniatura já assinadas (1 h). Só chamar em tela de quem gerencia
// antecedentes: a certidão é dado sensível.

export type AntecedenteCheck = {
  id: string
  check_type: string
  country: string | null
  status: string
  flagged_concern: boolean
  expires_at: string | null
  document_path: string | null
  document_name: string | null
  document_mime: string | null
  document_size: number | null
  document_code: string | null
  document_url: string | null
  document_thumb_url: string | null
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function loadChecksWithUrls(db: SupabaseClient<any, any, any>, staffApplicationId: string): Promise<AntecedenteCheck[]> {
  const { data: checks } = await db.from('background_checks')
    .select('id, check_type, country, status, flagged_concern, expires_at, document_path, document_thumb_path, document_name, document_mime, document_size, document_code')
    .eq('staff_application_id', staffApplicationId)
    .order('created_at', { ascending: true })
  const rows = (checks ?? []) as (Omit<AntecedenteCheck, 'document_url' | 'document_thumb_url'> & { document_thumb_path: string | null })[]
  await fillMissingPfCodes(db, rows)
  const paths = rows.flatMap(c => [c.document_path, c.document_thumb_path]).filter((p): p is string => !!p)
  const urls = new Map<string, string>()
  if (paths.length) {
    const { data: signed } = await db.storage.from('staff-application-documents').createSignedUrls(paths, 60 * 60)
    for (const row of signed ?? []) if (row.path && row.signedUrl) urls.set(row.path, row.signedUrl)
  }
  return rows.map(({ document_thumb_path, ...c }) => ({
    ...c,
    document_url: c.document_path ? urls.get(c.document_path) ?? null : null,
    document_thumb_url: document_thumb_path ? urls.get(document_thumb_path) ?? null : null,
  }))
}
