import { createAdminClient } from '@/lib/supabase/admin'
import { getEmailQuota } from './getEmailQuota'

type Params = {
  organizationId: string
  to: string[]
  subject: string
  title: string
  /** Parágrafos em texto puro (são escapados). */
  paragraphs: string[]
  cta?: { url: string; label: string }
  footer?: string
}

const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/**
 * Aviso simples por e-mail para quem tem login (líderes, gestão): título,
 * parágrafos e um botão. Mesmo padrão Brevo + cota + email_logs dos outros
 * e-mails. Usado pelo pedido do aluno para virar obreiro e pelo balanço de
 * fim de ano.
 */
export async function sendNoticeEmail(p: Params): Promise<{ success: boolean; error?: string }> {
  if (!p.to.length) return { success: true }
  const quota = await getEmailQuota()
  if (quota.exceeded) return { success: false, error: 'quota_atingida' }
  const apiKey = process.env.BREVO_API_KEY
  const fromEmail = process.env.BREVO_FROM_EMAIL ?? 'noreply@sisgomission.com'
  if (!apiKey) return { success: false, error: 'E-mail não configurado.' }

  const db = createAdminClient()
  const { data: org } = await db.from('organizations').select('name, email').eq('id', p.organizationId).maybeSingle()
  const orgName = (org as { name?: string } | null)?.name ?? 'Instituição'
  const replyTo = (org as { email?: string | null } | null)?.email || 'noreply@sisgomission.com'

  const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width,initial-scale=1.0" /></head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:32px 16px;"><tr><td align="center">
<table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#fff;border-radius:16px;overflow:hidden;">
  <tr><td style="background:#15343B;padding:32px 40px;text-align:center;">
    <p style="margin:0 0 8px;font-size:13px;font-weight:600;color:rgba(255,255,255,0.7);text-transform:uppercase;letter-spacing:0.1em;">${esc(orgName)}</p>
    <h1 style="margin:0;font-size:22px;font-weight:800;color:#fff;">${esc(p.title)}</h1>
  </td></tr>
  <tr><td style="padding:32px 40px;">
    ${p.paragraphs.map(t => `<p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.6;white-space:pre-line;">${esc(t)}</p>`).join('')}
    ${p.cta ? `<p style="margin:24px 0 0;text-align:center;">
      <a href="${esc(p.cta.url)}" style="display:inline-block;background:#15343B;color:#fff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 24px;border-radius:10px;">${esc(p.cta.label)}</a>
    </p>` : ''}
  </td></tr>
  ${p.footer ? `<tr><td style="background:#f9fafb;border-top:1px solid #e5e7eb;padding:20px 40px;text-align:center;">
    <p style="margin:0;font-size:12px;color:#9ca3af;">${esc(p.footer)}</p>
  </td></tr>` : ''}
</table></td></tr></table></body></html>`

  let status: 'sent' | 'failed' = 'sent'
  let errorMsg: string | undefined
  try {
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': apiKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { name: 'SISGO', email: fromEmail },
        to: p.to.map(email => ({ email })),
        replyTo: { email: replyTo },
        subject: p.subject,
        htmlContent: html,
      }),
    })
    if (!res.ok) {
      const body = await res.json().catch(() => ({}))
      status = 'failed'
      errorMsg = (body as { message?: string }).message ?? `HTTP ${res.status}`
    }
  } catch (err) {
    status = 'failed'
    errorMsg = err instanceof Error ? err.message : 'Erro desconhecido'
  }

  try {
    await db.from('email_logs').insert(p.to.map(to => ({
      organization_id: p.organizationId, to_email: to, status, error: errorMsg ?? null,
    })))
  } catch { /* log não bloqueia */ }

  return status === 'sent' ? { success: true } : { success: false, error: errorMsg }
}

/** E-mails de login dos usuários (auth), sem repetir. */
export async function emailsOfUsers(userIds: string[]): Promise<string[]> {
  const db = createAdminClient()
  const out = new Set<string>()
  for (const id of [...new Set(userIds)]) {
    const { data } = await db.auth.admin.getUserById(id)
    if (data.user?.email) out.add(data.user.email)
  }
  return [...out]
}
