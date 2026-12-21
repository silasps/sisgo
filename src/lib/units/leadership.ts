import { createAdminClient } from '@/lib/supabase/admin'

// Liderança de escola/ministério (school_leaders / ministry_leaders, por
// login). Qualquer pessoa da base pode virar líder na hora: quem ainda não
// tem login ganha um (resolvePersonToUserId, precisa de e-mail), o papel
// principal vira líder (só para quem é obreiro/aluno/pendente — gestão e
// serviços mantêm o papel e lideram pelo vínculo) e a pessoa entra na equipe
// da unidade. Lugar principal na tela: bloco "Liderança" no topo da aba
// Equipe (components/units/UnitLeadershipCard). Os caminhos antigos
// (Configurações da escola, painel do ministério, Funções adicionais em
// Obreiros) continuam e usam as mesmas regras.

type Admin = ReturnType<typeof createAdminClient>
export type LeadershipUnit = { type: 'school' | 'ministry'; id: string }

/** Papéis que viram "líder" ao assumir uma liderança; os demais (gestão, serviços) ficam como estão. */
const PROMOTABLE_ROLES = ['obreiro_ministerio', 'pendente_alocacao', 'aluno', 'lider_eted', 'lider_ministerio']

/**
 * Quem lidera o ministério do DH (`ministries.is_dh_unit`) tem o papel `dh`
 * ("Líder de Ministério (DH)"): vê e faz exatamente o que o DH faz. Os
 * membros desse ministério continuam obreiros comuns. Decidido em 2026-12-21.
 */
export async function promoteLeaderRole(sb: Admin, orgId: string, userId: string, roleName: 'lider_eted' | 'lider_ministerio' | 'dh') {
  const [{ data: role }, { data: orgUser }] = await Promise.all([
    sb.from('roles').select('id').eq('name', roleName).single(),
    sb.from('organization_users').select('id, roles(name)').eq('user_id', userId).eq('organization_id', orgId).maybeSingle(),
  ])
  const current = (orgUser?.roles as unknown as { name: string } | null)?.name
  if (!role || !orgUser || (current && !PROMOTABLE_ROLES.includes(current))) return
  await sb.from('organization_users').update({ role_id: role.id, updated_at: new Date().toISOString() }).eq('id', orgUser.id)
}

/** Quem vira líder entra na equipe da unidade (reativa se já tinha saído). */
export async function ensureLeaderInTeam(sb: Admin, orgId: string, unit: LeadershipUnit, userId: string) {
  const { data: profiles } = await sb.from('staff_profiles').select('person_id').eq('organization_id', orgId).eq('user_id', userId).limit(1)
  const personId = profiles?.[0]?.person_id as string | undefined
  if (!personId) return
  const now = new Date().toISOString()
  if (unit.type === 'school') {
    const { data: existing } = await sb.from('school_staff').select('id, active').eq('school_id', unit.id).eq('person_id', personId).maybeSingle()
    if (!existing) await sb.from('school_staff').insert({ school_id: unit.id, person_id: personId, role: 'Obreiro' })
    else if (!existing.active) await sb.from('school_staff').update({ active: true, joined_at: now }).eq('id', existing.id)
  } else {
    const { data: existing } = await sb.from('ministry_members').select('id, active').eq('ministry_id', unit.id).eq('person_id', personId).maybeSingle()
    if (!existing) await sb.from('ministry_members').insert({ ministry_id: unit.id, person_id: personId, active: true, joined_at: now })
    else if (!existing.active) await sb.from('ministry_members').update({ active: true, left_at: null, joined_at: now }).eq('id', existing.id)
  }
}

/** Tudo o que cada login lidera na base (uma pessoa pode liderar vários ministérios e escolas). */
async function leadershipsByUser(sb: Admin, orgId: string): Promise<Map<string, { key: string; name: string }[]>> {
  const [{ data: sl }, { data: ml }] = await Promise.all([
    sb.from('school_leaders').select('user_id, school_id, schools(name)').eq('organization_id', orgId),
    sb.from('ministry_leaders').select('user_id, ministry_id, ministries(name)').eq('organization_id', orgId),
  ])
  const out = new Map<string, { key: string; name: string }[]>()
  const add = (userId: string, key: string, name: string | undefined) => {
    if (!name) return
    out.set(userId, [...(out.get(userId) ?? []), { key, name }])
  }
  for (const r of (sl ?? []) as unknown as { user_id: string; school_id: string; schools: { name: string } | null }[]) add(r.user_id, `school:${r.school_id}`, r.schools?.name)
  for (const r of (ml ?? []) as unknown as { user_id: string; ministry_id: string; ministries: { name: string } | null }[]) add(r.user_id, `ministry:${r.ministry_id}`, r.ministries?.name)
  return out
}

export type UnitLeader = {
  userId: string; personId: string | null; name: string; email: string | null; photoUrl: string | null
  /** Outras escolas/ministérios que essa pessoa também lidera. */
  alsoLeads: string[]
  /** Liderança principal marcada (lib/units/primaryLeadership) é esta unidade. */
  isPrimaryHere: boolean
  /** Nome da liderança principal quando é outra unidade. */
  primaryElsewhere: string | null
}

export async function getUnitLeaders(orgId: string, unit: LeadershipUnit): Promise<UnitLeader[]> {
  const sb = createAdminClient()
  const { data: rows } = unit.type === 'school'
    ? await sb.from('school_leaders').select('user_id').eq('school_id', unit.id)
    : await sb.from('ministry_leaders').select('user_id').eq('ministry_id', unit.id)
  const userIds = (rows ?? []).map(r => r.user_id as string)
  if (!userIds.length) return []
  const { data: profiles } = await sb.from('staff_profiles')
    .select('user_id, person_id, people(full_name, photo_url)').eq('organization_id', orgId).in('user_id', userIds)
  const byUser = new Map(((profiles ?? []) as unknown as { user_id: string; person_id: string; people: { full_name: string; photo_url: string | null } | null }[])
    .map(p => [p.user_id, p]))
  const [led, { data: orgUsers }] = await Promise.all([
    leadershipsByUser(sb, orgId),
    sb.from('organization_users').select('user_id, primary_leadership_type, primary_leadership_id').eq('organization_id', orgId).in('user_id', userIds),
  ])
  const primaryByUser = new Map(((orgUsers ?? []) as { user_id: string; primary_leadership_type: string | null; primary_leadership_id: string | null }[])
    .filter(o => o.primary_leadership_type && o.primary_leadership_id)
    .map(o => [o.user_id, `${o.primary_leadership_type}:${o.primary_leadership_id}`]))
  const thisKey = `${unit.type}:${unit.id}`
  return Promise.all(userIds.map(async userId => {
    const p = byUser.get(userId)
    const { data } = await sb.auth.admin.getUserById(userId)
    const meta = data.user?.user_metadata as { full_name?: string } | undefined
    return {
      userId,
      personId: p?.person_id ?? null,
      name: p?.people?.full_name ?? meta?.full_name ?? data.user?.email ?? 'Sem nome',
      email: data.user?.email ?? null,
      photoUrl: p?.people?.photo_url ?? null,
      alsoLeads: (led.get(userId) ?? []).filter(l => l.key !== thisKey).map(l => l.name),
      isPrimaryHere: primaryByUser.get(userId) === thisKey,
      primaryElsewhere: (led.get(userId) ?? []).find(l => l.key !== thisKey && l.key === primaryByUser.get(userId))?.name ?? null,
    }
  }))
}

export type LeaderCandidate = {
  id: string
  label: string
  /** Onde serve hoje, ou "Ainda não é obreiro". */
  sublabel: string
  /** 0 = da equipe, 1 = outros obreiros, 2 = demais pessoas (ordem da lista). */
  group: 0 | 1 | 2
  /** Sem login e sem e-mail no cadastro: o e-mail é pedido na hora. */
  needsEmail: boolean
}

/** Pessoas que podem virar líder: a equipe primeiro, depois os obreiros, depois o resto da base. */
export async function getLeaderCandidates(orgId: string, unit: LeadershipUnit, leaderUserIds: string[]): Promise<LeaderCandidate[]> {
  const sb = createAdminClient()
  const [{ data: people }, { data: profiles }, { data: schoolStaff }, { data: members }, { data: emails }] = await Promise.all([
    sb.from('people').select('id, full_name').eq('organization_id', orgId).order('full_name'),
    sb.from('staff_profiles').select('person_id, user_id, active').eq('organization_id', orgId),
    sb.from('school_staff').select('person_id, school_id, schools!inner(name, organization_id)').eq('active', true).eq('schools.organization_id', orgId),
    sb.from('ministry_members').select('person_id, ministry_id, ministries!inner(name, organization_id)').eq('active', true).eq('ministries.organization_id', orgId),
    sb.from('person_contacts').select('person_id, people!inner(organization_id)').eq('type', 'email').eq('people.organization_id', orgId),
  ])
  const leaderSet = new Set(leaderUserIds)
  const led = await leadershipsByUser(sb, orgId)
  const withEmail = new Set(((emails ?? []) as unknown as { person_id: string }[]).map(e => e.person_id))
  const userByPerson = new Map<string, string>()
  const activeStaff = new Set<string>()
  for (const p of (profiles ?? []) as { person_id: string; user_id: string | null; active: boolean }[]) {
    if (p.user_id) userByPerson.set(p.person_id, p.user_id)
    if (p.active) activeStaff.add(p.person_id)
  }
  const unitsByPerson = new Map<string, string[]>()
  const inTeam = new Set<string>()
  for (const s of (schoolStaff ?? []) as unknown as { person_id: string; school_id: string; schools: { name: string } }[]) {
    unitsByPerson.set(s.person_id, [...(unitsByPerson.get(s.person_id) ?? []), s.schools.name])
    if (unit.type === 'school' && s.school_id === unit.id) inTeam.add(s.person_id)
  }
  for (const m of (members ?? []) as unknown as { person_id: string; ministry_id: string; ministries: { name: string } }[]) {
    unitsByPerson.set(m.person_id, [...(unitsByPerson.get(m.person_id) ?? []), m.ministries.name])
    if (unit.type === 'ministry' && m.ministry_id === unit.id) inTeam.add(m.person_id)
  }
  return ((people ?? []) as { id: string; full_name: string }[])
    .filter(p => !leaderSet.has(userByPerson.get(p.id) ?? ''))
    .map(p => {
      const group: 0 | 1 | 2 = inTeam.has(p.id) ? 0 : activeStaff.has(p.id) ? 1 : 2
      const units = unitsByPerson.get(p.id)
      const leads = (led.get(userByPerson.get(p.id) ?? '') ?? []).map(l => l.name)
      const where = group === 0 ? 'Já está na equipe' : units?.length ? `Serve em: ${units.join(', ')}` : group === 1 ? 'Obreiro sem equipe' : 'Ainda não é obreiro'
      return {
        id: p.id,
        label: p.full_name,
        sublabel: leads.length ? `Já lidera: ${leads.join(', ')} · ${where}` : where,
        group,
        needsEmail: !userByPerson.has(p.id) && !withEmail.has(p.id),
      }
    })
    .sort((a, b) => a.group - b.group || a.label.localeCompare(b.label, 'pt-BR'))
}
