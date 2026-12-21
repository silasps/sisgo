'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { canAssignLeadership } from '@/lib/auth/permissions'
import {
  assignSchoolLeaderByPerson, addSchoolCoLeaderByPerson, removeSchoolLeader,
} from '@/app/[slug]/(admin)/escolas/[id]/actions'
import {
  assignMinistryLeaderByPerson, addMinistryCoLeaderByPerson, removeMinistryLeader,
} from '@/app/[slug]/(admin)/ministerios/[id]/actions'
import type { LeadershipUnit } from './leadership'

// Bloco "Liderança" da aba Equipe (components/units/UnitLeadershipCard).
// Mesmas regras dos caminhos antigos (lib/units/leadership), com checagem de
// permissão (canAssignLeadership) e o e-mail pedido na hora para quem ainda
// não tem login nem e-mail no cadastro.
type Result = { ok: true } | { error: string }

async function assertCanAssign(orgId: string): Promise<string | null> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return 'Sessão expirada — entre de novo.'
  const { role } = await getCurrentOrganizationRole(supabase, user.id, orgId)
  return role && canAssignLeadership(role) ? null : 'Você não tem permissão para definir líderes.'
}

function revalidateUnit(slug: string, unit: LeadershipUnit) {
  const base = `/${slug}/${unit.type === 'school' ? 'escolas' : 'ministerios'}/${unit.id}`
  revalidatePath(base)
  revalidatePath(`${base}/equipe`)
  revalidatePath(`/${slug}/ministerios`)
}

/** Define o líder (substitui quem estava) ou soma como colíder. */
export async function definirLiderUnidade(
  orgId: string, slug: string, unit: LeadershipUnit, personId: string, mode: 'substituir' | 'colider', email: string | null,
): Promise<Result> {
  const denied = await assertCanAssign(orgId)
  if (denied) return { error: denied }
  const sb = createAdminClient()
  const { data: person } = await sb.from('people').select('id, full_name').eq('id', personId).eq('organization_id', orgId).maybeSingle()
  if (!person) return { error: 'Pessoa não encontrada.' }

  // Sem login e sem e-mail: o e-mail informado aqui vai para o cadastro (é
  // com ele que o login é criado).
  const typed = (email ?? '').trim().toLowerCase()
  if (typed) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(typed)) return { error: 'E-mail inválido.' }
    const { data: existing } = await sb.from('person_contacts').select('id').eq('person_id', personId).eq('type', 'email').limit(1)
    if (!existing?.length) {
      const { error } = await sb.from('person_contacts').insert({ person_id: personId, type: 'email', value: typed, is_primary: true })
      if (error) return { error: 'Não foi possível salvar o e-mail.' }
    }
  }

  try {
    const res = unit.type === 'school'
      ? mode === 'substituir' ? await assignSchoolLeaderByPerson(orgId, unit.id, personId) : await addSchoolCoLeaderByPerson(orgId, unit.id, personId)
      : mode === 'substituir' ? await assignMinistryLeaderByPerson(orgId, unit.id, personId) : await addMinistryCoLeaderByPerson(orgId, unit.id, personId)
    if (res.error) return { error: res.error }
  } catch (e) {
    const msg = e instanceof Error ? e.message : ''
    return { error: msg.includes('duplicate') ? `${person.full_name} já é líder aqui.` : 'Não foi possível definir o líder agora.' }
  }
  revalidateUnit(slug, unit)
  return { ok: true }
}

/** Tira a liderança (a pessoa continua na equipe). */
export async function removerLiderUnidade(orgId: string, slug: string, unit: LeadershipUnit, userId: string): Promise<Result> {
  const denied = await assertCanAssign(orgId)
  if (denied) return { error: denied }
  if (unit.type === 'school') await removeSchoolLeader(unit.id, userId, orgId)
  else await removeMinistryLeader(unit.id, userId, orgId)
  revalidateUnit(slug, unit)
  return { ok: true }
}
