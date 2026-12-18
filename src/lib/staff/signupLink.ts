import { getOrCreateShortLink } from '@/lib/shortLinks'
import type { UnitRef } from '@/lib/staff-loans'

/**
 * Caminho do formulário de inscrição de obreiro que o líder divulga (Quadro de
 * Obreiros, Inscrições). Sempre o formulário geral /servir com a unidade de
 * quem mandou já escolhida — a pessoa pode trocar se quiser. Não usa a página
 * pública do ministério (/servir/<slug>/inscricao) porque lá o ministério vem
 * travado. Escola também vai pro geral: a inscrição chega pra ela, não pro
 * ministério vinculado.
 */
export function getStaffSignupPath(slug: string, unit: UnitRef): string {
  return `/${slug}/servir?destino=${unit.type}:${unit.id}`
}

/** Link curto (o mesmo sempre, pra mesma unidade) do formulário de inscrição. */
export async function getStaffSignupLink(params: {
  orgId: string
  slug: string
  unit: UnitRef
  createdBy: string | null
}): Promise<string> {
  return getOrCreateShortLink({
    organizationId: params.orgId,
    targetPath: getStaffSignupPath(params.slug, params.unit),
    createdBy: params.createdBy,
  })
}
