'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { registerReturn, extendLeave, endLeaveWithTermination } from './leave'

// Ações do DH sobre afastamento / desligamento temporário em curso (ver
// lib/staff/leave.ts). Iniciar continua sendo pelo processo de desligamento
// (terminationActions → concluirDesligamento).
const MANAGEMENT = ['superadmin', 'admin_base', 'lider_base', 'dh']

async function managementActor(orgId: string): Promise<string> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Sessão expirada — entre de novo.')
  const { role } = await getCurrentOrganizationRole(supabase, user.id, orgId)
  if (!MANAGEMENT.includes(role ?? '')) throw new Error('Só a gestão (DH) pode fazer isso.')
  return user.id
}

function revalidate(slug: string, personId: string) {
  revalidatePath(`/${slug}/processos`)
  revalidatePath(`/${slug}/conta`)
  revalidatePath(`/${slug}/pessoas/${personId}`, 'layout')
}

type Result = { ok: true } | { error: string }

/** Volta no prazo (ou depois, no afastamento vencido). */
export async function registrarRetorno(orgId: string, slug: string, personId: string, leaveId: string): Promise<Result> {
  try {
    await registerReturn(orgId, leaveId, await managementActor(orgId))
    revalidate(slug, personId)
    return { ok: true }
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'Não foi possível registrar o retorno.' }
  }
}

/** Prorroga o afastamento (até 3 meses a partir do fim atual). */
export async function prorrogarAfastamento(orgId: string, slug: string, personId: string, leaveId: string, newEnd: string): Promise<Result> {
  try {
    await extendLeave(orgId, leaveId, await managementActor(orgId), newEnd)
    revalidate(slug, personId)
    return { ok: true }
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'Não foi possível prorrogar.' }
  }
}

/** Encerra o afastamento com desligamento definitivo (gera o termo). */
export async function desligarDuranteAfastamento(
  orgId: string, slug: string, personId: string, leaveId: string, reason: string,
): Promise<{ ok: true; terminationId: string } | { error: string }> {
  try {
    const { terminationId } = await endLeaveWithTermination(orgId, leaveId, await managementActor(orgId), reason.trim() || null)
    revalidate(slug, personId)
    return { ok: true, terminationId }
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'Não foi possível desligar.' }
  }
}
