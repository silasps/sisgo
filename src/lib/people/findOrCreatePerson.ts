import type { createAdminClient } from '@/lib/supabase/admin'
import { resolvePerson } from '@/lib/people/resolvePerson'

type Db = ReturnType<typeof createAdminClient>

// Matrícula direta (seminário/evento, sem pré-inscrição prévia): resolve ou
// cria a pessoa a partir do que ela mesma preencheu no formulário.
// Reconhece quem já passou pelo sistema antes (CPF, e-mail ou telefone),
// ativa ou não, em vez de duplicar — ver resolvePerson.
//
// `email` pode faltar (filho inscrito pelo responsável no formulário de
// evento): aí só reconhece por CPF/telefone e, sem match, cria a pessoa sem
// contato de e-mail.
export async function findOrCreatePerson(sb: Db, params: {
  organizationId: string
  fullName: string
  email?: string | null
  phone?: string | null
  cpf?: string | null
  birthDate?: string | null
  gender?: string | null
}): Promise<{ personId: string; fullName: string } | null> {
  const fullName = params.fullName.trim()
  const email = (params.email ?? '').trim().toLowerCase() || null
  // O campo de celular manda só o DDI ("+55") quando fica vazio.
  const phone = (params.phone ?? '').replace(/\D/g, '').length >= 8 ? params.phone!.trim() : null
  const cpf = (params.cpf ?? '').replace(/\D/g, '') || null
  if (!fullName) return null

  if (email || phone || cpf) {
    const resolved = await resolvePerson({ organizationId: params.organizationId, email, phone, cpf })
    if (resolved) return { personId: resolved.personId, fullName }
  }

  const { data: newPerson } = await sb
    .from('people')
    .insert({
      organization_id: params.organizationId,
      full_name: fullName,
      birth_date: params.birthDate?.slice(0, 10) || null,
      gender: params.gender || null,
    })
    .select('id')
    .single()
  if (!newPerson) return null

  const contacts: { person_id: string; type: string; value: string; is_primary: boolean }[] = []
  if (email) contacts.push({ person_id: newPerson.id, type: 'email', value: email, is_primary: true })
  if (phone) contacts.push({ person_id: newPerson.id, type: 'phone', value: phone, is_primary: !email })
  if (contacts.length) await sb.from('person_contacts').insert(contacts)
  if (cpf) await sb.from('person_documents').insert({ person_id: newPerson.id, type: 'cpf', number: cpf })

  return { personId: newPerson.id, fullName }
}

// Formato do formulário de inscrição (s1.nome, s5.email/celular/cpf...).
export async function findOrCreatePersonFromApplication(
  sb: Db,
  organizationId: string,
  formData: Record<string, unknown>,
): Promise<{ personId: string; fullName: string } | null> {
  const s1 = (formData.s1 as Record<string, string> | undefined) ?? {}
  const s5 = (formData.s5 as Record<string, string> | undefined) ?? {}
  const email = (s5.email ?? '').trim().toLowerCase()
  const fullName = (s1.nome ?? '').trim()
  if (!email || !fullName) return null
  return findOrCreatePerson(sb, {
    organizationId,
    fullName,
    email,
    phone: s5.celular,
    cpf: s5.cpf,
    birthDate: s5.data_nascimento,
    gender: s5.sexo,
  })
}
