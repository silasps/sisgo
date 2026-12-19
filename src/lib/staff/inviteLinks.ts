import { randomBytes } from 'crypto'
import { headers as nextHeaders } from 'next/headers'
import type { User } from '@supabase/supabase-js'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { getOrCreateShortLink } from '@/lib/shortLinks'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { canLeadMinistry, canLeadSchool } from '@/lib/auth/unit-access'
import type { UnitRef } from '@/lib/staff-loans'

// Link fixo de inscrição de obreiro por unidade (migration 183). O líder (ou a
// gestão/DH) gera um link e manda pra quantas pessoas quiser; quem abre se
// candidata obrigatoriamente pra aquela unidade e vai direto pro formulário
// definitivo — sem pré-inscrição (regra de 2026-12-18 em
// FLUXO_INSCRICAO_OBREIROS.md: líder não manda pré-inscrição).
//
// A página pública (/[slug]/inscricao-obreiro/[code]) pede nome, WhatsApp e
// e-mail antes de criar qualquer coisa: abrir o link (inclusive a prévia que
// o WhatsApp gera ao colar) não cria inscrição, e a pessoa recebe por e-mail
// o link pessoal do formulário pra continuar depois.

export type InviteLinkInfo = {
  url?: string
  createdAt?: string
  /** Quantas inscrições já entraram por este link. */
  uses?: number
  /** Quem gerou o link atual. */
  createdByName?: string | null
  unitLabel?: string
  error?: string
}

const CODE_ALPHABET = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'

function newCode(length = 10): string {
  const bytes = randomBytes(length)
  let out = ''
  for (let i = 0; i < length; i++) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length]
  return out
}

export const inviteLinkPath = (slug: string, code: string) => `/${slug}/inscricao-obreiro/${code}`

export function parseDestination(destination: string): UnitRef | null {
  const [type, id] = destination.split(':')
  if (!id) return null
  if (type === 'ministry') return { type: 'ministry', id }
  if (type === 'school') return { type: 'school', id }
  return null
}

function displayName(user: Pick<User, 'email' | 'user_metadata'> | null | undefined): string | null {
  const meta = user?.user_metadata ?? {}
  const name = meta.full_name ?? meta.name
  return typeof name === 'string' && name.trim() ? name.trim() : user?.email ?? null
}

async function userDisplayName(userId: string | null): Promise<string | null> {
  if (!userId) return null
  const { data } = await createAdminClient().auth.admin.getUserById(userId)
  return displayName(data.user)
}

const unitColumn = (unit: UnitRef) => (unit.type === 'ministry' ? 'ministry_id' : 'school_id')

async function unitName(orgId: string, unit: UnitRef): Promise<string | null> {
  const db = createAdminClient()
  const { data } = await db.from(unit.type === 'ministry' ? 'ministries' : 'schools')
    .select('name').eq('id', unit.id).eq('organization_id', orgId).maybeSingle()
  return (data?.name as string | undefined) ?? null
}

/** Quem pode gerar/ver o link da unidade: gestão, DH ou líder dela. */
async function authorizedUser(orgId: string, unit: UnitRef): Promise<User | null> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { role, preview, allRoles } = await getCurrentOrganizationRole(supabase, user.id, orgId)
  if (allRoles.includes('dh')) return user
  const ctx = { userId: user.id, orgId, role, preview }
  const ok = unit.type === 'ministry' ? await canLeadMinistry(ctx, unit.id) : await canLeadSchool(ctx, unit.id)
  return ok ? user : null
}

async function shortLinkOrigin(): Promise<string> {
  const host = (await nextHeaders()).get('host') ?? 'localhost:3000'
  return `${host.startsWith('localhost') ? 'http' : 'https'}://${host}`
}

const destinationKey = (unit: UnitRef) => `${unit.type}:${unit.id}`

/**
 * Só leitura, pra página já mandar pronto o link que existe (o painel abre
 * na hora em vez de ir ao servidor). Não cria nada nem confere permissão:
 * quem chama é a página que já mostra o botão de convite só pra quem pode.
 * Nunca rejeita — sem link aqui, o painel gera pela action.
 */
export async function getActiveInviteLinks(slug: string, orgId: string, units: UnitRef[]): Promise<Record<string, InviteLinkInfo>> {
  const ministryIds = units.filter(u => u.type === 'ministry').map(u => u.id)
  const schoolIds = units.filter(u => u.type === 'school').map(u => u.id)
  if (!ministryIds.length && !schoolIds.length) return {}
  try {
    const db = createAdminClient()
    const filters = [
      ministryIds.length ? `ministry_id.in.(${ministryIds.join(',')})` : null,
      schoolIds.length ? `school_id.in.(${schoolIds.join(',')})` : null,
    ].filter(Boolean).join(',')
    const { data: links } = await db.from('staff_invite_links')
      .select('id, code, created_at, created_by, ministry_id, school_id')
      .eq('organization_id', orgId).is('revoked_at', null).or(filters)
    if (!links?.length) return {}

    const creatorIds = [...new Set(links.map(l => l.created_by as string | null).filter((id): id is string => !!id))]
    const [{ data: shorts }, { data: forms }, names, origin] = await Promise.all([
      db.from('short_links').select('code, target_url')
        .eq('organization_id', orgId).in('target_url', links.map(l => inviteLinkPath(slug, l.code))),
      db.from('staff_interest_forms').select('invite_link_id').in('invite_link_id', links.map(l => l.id)),
      Promise.all(creatorIds.map(async id => [id, await userDisplayName(id)] as const)),
      shortLinkOrigin(),
    ])
    const shortByPath = new Map((shorts ?? []).map(s => [s.target_url as string, s.code as string]))
    const nameById = new Map(names)
    const uses = new Map<string, number>()
    for (const f of forms ?? []) uses.set(f.invite_link_id, (uses.get(f.invite_link_id) ?? 0) + 1)

    const out: Record<string, InviteLinkInfo> = {}
    for (const l of links) {
      const short = shortByPath.get(inviteLinkPath(slug, l.code))
      if (!short) continue
      const unit: UnitRef = l.ministry_id ? { type: 'ministry', id: l.ministry_id } : { type: 'school', id: l.school_id }
      out[destinationKey(unit)] = {
        url: `${origin}/l/${short}`,
        createdAt: l.created_at as string,
        createdByName: l.created_by ? nameById.get(l.created_by) ?? null : null,
        uses: uses.get(l.id) ?? 0,
      }
    }
    return out
  } catch {
    return {}
  }
}

/**
 * Link ativo da unidade (cria na primeira vez). `regenerate` desativa o atual
 * e cria outro — o antigo passa a mostrar "link desativado".
 */
export async function getUnitInviteLink(slug: string, orgId: string, unit: UnitRef, opts: { regenerate?: boolean } = {}): Promise<InviteLinkInfo> {
  const [label, user] = await Promise.all([unitName(orgId, unit), authorizedUser(orgId, unit)])
  if (!label) return { error: 'Ministério ou escola não encontrado.' }
  if (!user) return { error: 'Você não tem permissão para gerar o link desta unidade.' }
  const userId = user.id

  const db = createAdminClient()
  const col = unitColumn(unit)
  let { data: link } = await db.from('staff_invite_links')
    .select('id, code, created_at, created_by')
    .eq('organization_id', orgId).eq(col, unit.id).is('revoked_at', null)
    .maybeSingle()

  if (link && opts.regenerate) {
    await db.from('staff_invite_links').update({ revoked_at: new Date().toISOString() }).eq('id', link.id)
    link = null
  }
  if (!link) {
    const { data: created, error } = await db.from('staff_invite_links')
      .insert({ organization_id: orgId, [col]: unit.id, code: newCode(), created_by: userId })
      .select('id, code, created_at, created_by')
      .single()
    if (error || !created) {
      // Corrida com outro clique (índice único de link ativo): usa o que ganhou.
      const { data: existing } = await db.from('staff_invite_links')
        .select('id, code, created_at, created_by')
        .eq('organization_id', orgId).eq(col, unit.id).is('revoked_at', null)
        .maybeSingle()
      if (!existing) return { error: 'Não foi possível gerar o link.' }
      link = existing
    } else {
      link = created
    }
  }

  const [url, { count }, createdByName] = await Promise.all([
    getOrCreateShortLink({ organizationId: orgId, targetPath: inviteLinkPath(slug, link.code), createdBy: userId }),
    db.from('staff_interest_forms').select('id', { count: 'exact', head: true }).eq('invite_link_id', link.id),
    link.created_by === userId ? displayName(user) : userDisplayName(link.created_by as string | null),
  ])
  return { url, createdAt: link.created_at as string, createdByName, uses: count ?? 0, unitLabel: label }
}

export type ResolvedInviteLink = {
  id: string
  organizationId: string
  orgName: string
  unit: UnitRef
  unitLabel: string
  createdBy: string | null
  revoked: boolean
}

/** Resolve o código da página pública (sem login). */
export async function resolveInviteLink(slug: string, code: string): Promise<ResolvedInviteLink | null> {
  const db = createAdminClient()
  const { data: org } = await db.from('organizations').select('id, name').eq('slug', slug).maybeSingle()
  if (!org) return null
  const { data: link } = await db.from('staff_invite_links')
    .select('id, ministry_id, school_id, created_by, revoked_at')
    .eq('organization_id', org.id).eq('code', code)
    .maybeSingle()
  if (!link) return null
  const unit: UnitRef = link.ministry_id ? { type: 'ministry', id: link.ministry_id } : { type: 'school', id: link.school_id }
  const label = await unitName(org.id, unit)
  if (!label) return null
  return {
    id: link.id,
    organizationId: org.id,
    orgName: org.name,
    unit,
    unitLabel: label,
    createdBy: link.created_by ?? null,
    revoked: !!link.revoked_at,
  }
}
