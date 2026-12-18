import { createHmac, timingSafeEqual } from 'crypto'
import { cookies } from 'next/headers'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'

// Links pessoais sem login: formulário de desligamento
// (/[slug]/desligamento/[token]) e entrevista de saída avulsa
// (/[slug]/entrevista-saida/[token]). O token identifica o pedido/entrevista,
// mas só abre depois que a pessoa confirma quem é com um dado da ficha (CPF
// ou data de nascimento).
// Quem está logado como a própria pessoa, ou como gestão (DH preenchendo
// junto), passa direto. A confirmação fica num cookie httpOnly assinado,
// preso ao token, por 2 horas.

export { MAX_VERIFY_ATTEMPTS } from './terminationPolicy'
const COOKIE_MAX_AGE = 2 * 60 * 60
const MANAGEMENT = ['superadmin', 'admin_base', 'lider_base', 'dh']

export const onlyDigits = (v: string) => v.replace(/\D/g, '')

/** CPF com dígitos verificadores válidos (11 dígitos, não todos iguais). */
export function isValidCpf(raw: string): boolean {
  const d = onlyDigits(raw)
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false
  const check = (len: number) => {
    let sum = 0
    for (let i = 0; i < len; i++) sum += Number(d[i]) * (len + 1 - i)
    const r = (sum * 10) % 11
    return r === 10 ? 0 : r
  }
  return check(9) === Number(d[9]) && check(10) === Number(d[10])
}

/** O que a ficha tem para a pessoa confirmar quem é. */
export async function getIdentityData(personId: string): Promise<{ cpf: string | null; birthDate: string | null }> {
  const db = createAdminClient()
  const [{ data: docs }, { data: person }] = await Promise.all([
    db.from('person_documents').select('number').eq('person_id', personId).eq('type', 'cpf'),
    db.from('people').select('birth_date').eq('id', personId).maybeSingle(),
  ])
  const cpf = ((docs ?? []) as { number: string }[]).map(d => onlyDigits(d.number)).find(n => n.length === 11) ?? null
  return { cpf, birthDate: (person as { birth_date: string | null } | null)?.birth_date ?? null }
}

export async function getIdentityOptions(personId: string): Promise<{ cpf: boolean; birth: boolean }> {
  const d = await getIdentityData(personId)
  return { cpf: !!d.cpf, birth: !!d.birthDate }
}

/** form = formulário de desligamento; interview = entrevista de saída avulsa. */
export type LinkScope = 'form' | 'interview'
const SCOPE_PATH: Record<LinkScope, string> = { form: 'desligamento', interview: 'entrevista-saida' }

const cookieName = (scope: LinkScope, token: string) => `sisgo_${scope === 'form' ? 'term' : 'exit'}_${token.slice(0, 12)}`
const sign = (scope: LinkScope, token: string) =>
  createHmac('sha256', process.env.SUPABASE_SERVICE_ROLE_KEY ?? 'sisgo')
    .update(`${scope === 'form' ? 'termination-form' : 'exit-interview'}:${token}`).digest('hex')

export async function markLinkVerified(scope: LinkScope, slug: string, token: string) {
  const jar = await cookies()
  jar.set(cookieName(scope, token), sign(scope, token), {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production',
    path: `/${slug}/${SCOPE_PATH[scope]}`, maxAge: COOKIE_MAX_AGE,
  })
}

/** A pessoa já confirmou quem é (cookie), ou está logada como ela mesma ou como gestão. */
export async function isLinkVerified(scope: LinkScope, orgId: string, token: string, personId: string): Promise<boolean> {
  const jar = await cookies()
  const got = jar.get(cookieName(scope, token))?.value
  if (got) {
    const want = sign(scope, token)
    if (got.length === want.length && timingSafeEqual(Buffer.from(got), Buffer.from(want))) return true
  }
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return false
  const [{ data: own }, { role }] = await Promise.all([
    createAdminClient().from('staff_profiles').select('id').eq('organization_id', orgId).eq('person_id', personId).eq('user_id', user.id).limit(1),
    getCurrentOrganizationRole(supabase, user.id, orgId),
  ])
  if (own?.length) return true
  return !!role && MANAGEMENT.includes(role)
}

/** Confere o CPF / a data de nascimento digitados com a ficha. */
export async function checkIdentity(personId: string, fd: FormData): Promise<'ok' | 'vazio' | 'errado'> {
  const identity = await getIdentityData(personId)
  const cpf = onlyDigits((fd.get('cpf') as string | null) ?? '')
  const birth = ((fd.get('birth_date') as string | null) ?? '').trim()
  if (!cpf && !birth) return 'vazio'
  return (!!cpf && cpf === identity.cpf) || (!!birth && birth === identity.birthDate) ? 'ok' : 'errado'
}

export function wrongAttemptMessage(attempts: number, max: number): string {
  const left = max - attempts
  return left > 0
    ? `Não confere com o cadastro. ${left === 1 ? 'Resta 1 tentativa' : `Restam ${left} tentativas`}.`
    : 'Não confere com o cadastro. O link foi travado — peça um novo ao DH.'
}

/**
 * Guarda na ficha o CPF / a data de nascimento que o DH informou ao gerar o
 * link (só o que ainda não existe). Devolve erro se o valor for inválido.
 */
export async function saveIdentityData(personId: string, fd: FormData): Promise<{ ok: true } | { error: string }> {
  const db = createAdminClient()
  const current = await getIdentityData(personId)
  const cpfRaw = ((fd.get('cpf') as string | null) ?? '').trim()
  const birthRaw = ((fd.get('birth_date') as string | null) ?? '').trim()
  if (cpfRaw && !current.cpf) {
    if (!isValidCpf(cpfRaw)) return { error: 'CPF inválido — confira os números.' }
    const { error } = await db.from('person_documents').insert({ person_id: personId, type: 'cpf', number: onlyDigits(cpfRaw) })
    if (error) return { error: 'Não foi possível salvar o CPF.' }
  }
  if (birthRaw && !current.birthDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(birthRaw) || birthRaw >= new Date().toISOString().slice(0, 10)) return { error: 'Data de nascimento inválida.' }
    const { error } = await db.from('people').update({ birth_date: birthRaw }).eq('id', personId)
    if (error) return { error: 'Não foi possível salvar a data de nascimento.' }
  }
  return { ok: true }
}
