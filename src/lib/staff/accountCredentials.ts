import { createAdminClient } from '@/lib/supabase/admin'

type AdminClient = ReturnType<typeof createAdminClient>

// Forma mínima que o AccountCredentialsCard precisa pra mostrar e-mail/senha
// e montar o botão de WhatsApp — cada action que cria/redefine acesso
// devolve isso (mais o que mais precisar, tipo orgUserId, à parte).
export type AccountCredentials = {
  email: string
  password: string
  phone: string | null
  whatsappMessage: string
}

// Mesma ordem de preferência usada em escolas/[id]/configuracoes/page.tsx
// pro botão de WhatsApp: whatsapp primário > whatsapp > phone primário > phone.
export async function lookupPersonPhone(db: AdminClient, personId: string): Promise<string | null> {
  const { data: contacts } = await db.from('person_contacts')
    .select('type, value, is_primary').eq('person_id', personId).in('type', ['whatsapp', 'phone'])
  const rows = contacts ?? []
  return rows.find(c => c.type === 'whatsapp' && c.is_primary)?.value
    ?? rows.find(c => c.type === 'whatsapp')?.value
    ?? rows.find(c => c.type === 'phone' && c.is_primary)?.value
    ?? rows.find(c => c.type === 'phone')?.value
    ?? null
}

// Sem emoji de propósito: o WhatsApp Desktop (link wa.me → app do
// computador) troca emoji vindo pelo link por "�". Só formatação do próprio
// WhatsApp: *asterisco* = negrito, \n\n separa parágrafos. Primeiro nome na
// saudação (o nome completo soava formal demais).
const firstName = (fullName: string) => fullName.trim().split(/\s+/)[0] || fullName

export function buildWelcomeWhatsappMessage(p: {
  fullName: string; orgName: string; loginUrl: string; email: string; password: string
  /** Pessoa já tinha login (ex.: ex-aluno aprovado como obreiro): mantém a senha atual. */
  existingAccount?: boolean
}): string {
  return [
    `Olá, ${firstName(p.fullName)}! Tudo bem?`,
    `Seu acesso ao SISGO, o sistema da *${p.orgName}*, já está pronto.`,
    p.existingAccount
      ? `*Seus dados de acesso*\nLink: ${p.loginUrl}\nE-mail: ${p.email}\nSenha: a mesma que você já usa no SISGO`
      : `*Seus dados de acesso*\nLink: ${p.loginUrl}\nE-mail: ${p.email}\nSenha provisória: *${p.password}*`,
    ...(p.existingAccount ? [] : ['No primeiro acesso, o sistema vai pedir para você criar uma senha nova.']),
    'Qualquer dúvida, é só responder esta mensagem.',
  ].join('\n\n')
}

export function buildResetWhatsappMessage(p: { fullName: string; orgName: string; loginUrl: string; email: string; password: string }): string {
  return [
    `Olá, ${firstName(p.fullName)}! Tudo bem?`,
    `Sua senha de acesso ao SISGO, o sistema da *${p.orgName}*, foi redefinida.`,
    `*Seus dados de acesso*\nLink: ${p.loginUrl}\nE-mail: ${p.email}\nNova senha provisória: *${p.password}*`,
    'No próximo acesso, o sistema vai pedir para você criar uma senha nova.',
    'Qualquer dúvida, é só responder esta mensagem.',
  ].join('\n\n')
}
