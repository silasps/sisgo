import { createAdminClient } from '@/lib/supabase/admin'
import { getEmailQuota } from './getEmailQuota'
import { formatLinkPeriod, type CrossOrgPlace } from '@/lib/people/crossOrgHistory'

type Params = {
  to: string[]
  organizationId: string
  organizationName: string
  replyTo: string
  personName: string
  applicationLabel: string
  url: string
  places: CrossOrgPlace[]
}

const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function placeHtml(p: CrossOrgPlace) {
  const where = [p.city, p.state, p.country && p.country !== 'Brasil' ? p.country : null].filter(Boolean).join(' / ')
  const c = p.contact
  const contact = [
    c.name ? `${esc(c.name)}${c.role ? ` (${esc(c.role)})` : ''}` : null,
    c.phone ? esc(c.phone) : null,
    c.email ? `<a href="mailto:${esc(c.email)}" style="color:#15343B;">${esc(c.email)}</a>` : null,
  ].filter(Boolean).join(' · ') || 'sem contato cadastrado'
  return `<tr><td style="padding:12px 0;border-bottom:1px solid #e5e7eb;">
    <p style="margin:0;font-size:15px;font-weight:700;color:#111827;">${esc(p.name)}${where ? ` <span style="font-weight:400;color:#6b7280;">— ${esc(where)}</span>` : ''}</p>
    <p style="margin:4px 0 0;font-size:13px;color:#374151;">${p.links.map(l => esc(formatLinkPeriod(l))).join('<br/>')}</p>
    <p style="margin:6px 0 0;font-size:13px;color:#6b7280;">Contato: ${contact}</p>
  </td></tr>`
}

// Aviso à gestão da instituição que recebeu a inscrição: a pessoa já passou
// por outras instituições do SISGO (ver lib/people/crossOrgHistory.ts). Mesmo
// padrão Brevo + email_logs + cota dos outros e-mails.
export async function sendCrossOrgHistoryEmail(p: Params): Promise<{ success: boolean; error?: string }> {
  const quota = await getEmailQuota()
  if (quota.exceeded) return { success: false, error: 'quota_atingida' }
  const apiKey = process.env.BREVO_API_KEY
  const fromEmail = process.env.BREVO_FROM_EMAIL ?? 'noreply@sisgomission.com'
  if (!apiKey) return { success: false, error: 'E-mail não configurado.' }

  const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width,initial-scale=1.0" /></head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:32px 16px;"><tr><td align="center">
<table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#fff;border-radius:16px;overflow:hidden;">
  <tr><td style="background:#15343B;padding:32px 40px;text-align:center;">
    <p style="margin:0 0 8px;font-size:13px;font-weight:600;color:rgba(255,255,255,0.7);text-transform:uppercase;letter-spacing:0.1em;">${esc(p.organizationName)}</p>
    <h1 style="margin:0;font-size:22px;font-weight:800;color:#fff;">Passagem por outras instituições</h1>
  </td></tr>
  <tr><td style="padding:32px 40px;">
    <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.6;">
      <strong>${esc(p.personName)}</strong> enviou uma ${esc(p.applicationLabel)} e já passou por outras instituições que usam o SISGO.
      Por privacidade, mostramos só a instituição, o vínculo e o período. Para saber mais, fale com o contato de cada uma.
    </p>
    <table width="100%" cellpadding="0" cellspacing="0">${p.places.map(placeHtml).join('')}</table>
    <p style="margin:24px 0 0;text-align:center;">
      <a href="${esc(p.url)}" style="display:inline-block;background:#15343B;color:#fff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 24px;border-radius:10px;">Abrir a inscrição</a>
    </p>
  </td></tr>
  <tr><td style="background:#f9fafb;border-top:1px solid #e5e7eb;padding:20px 40px;text-align:center;">
    <p style="margin:0;font-size:12px;color:#9ca3af;">A pessoa autorizou essa consulta no formulário de inscrição.</p>
  </td></tr>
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
        replyTo: { email: p.replyTo },
        subject: `${p.personName} já passou por outra instituição do SISGO`,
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
    await createAdminClient().from('email_logs').insert(p.to.map(to => ({
      organization_id: p.organizationId, to_email: to, status, error: errorMsg ?? null,
    })))
  } catch { /* log não bloqueia */ }

  return status === 'sent' ? { success: true } : { success: false, error: errorMsg }
}
