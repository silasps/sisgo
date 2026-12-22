import QRCode from 'qrcode'
import { createAdminClient } from '@/lib/supabase/admin'
import { normalizeLang } from '@/lib/i18n/forms'

type Lang = 'pt' | 'en' | 'es'

export type TicketEmailItem = { holderName: string; pageUrl: string; qrImageUrl: string }

type Params = {
  to: string
  recipientName: string
  organizationName: string
  schoolName: string
  className: string
  dates: string | null
  location: string | null
  /** E-mail do evento (ou da base) para resposta; sem ele, o e-mail sai sem "responder para". */
  replyTo: string | null
  /** Telefone/WhatsApp da organização (Configurações da escola). */
  contactPhone?: string | null
  organizationId: string
  schoolId: string
  tickets: TicketEmailItem[]
  language?: string | null
}

const DICT: Record<Lang, {
  subject: string; title: string; hello: string; body: string; bodyMany: string
  open: string; when: string; where: string; tip: string; contact: string
}> = {
  pt: {
    subject: 'Inscrição confirmada: seu ingresso para {event}',
    title: 'Inscrição confirmada',
    hello: 'Olá, {name}!',
    body: 'Sua inscrição está confirmada. Na chegada, mostre o QR Code abaixo para a equipe fazer o seu check-in.',
    bodyMany: 'A inscrição está confirmada. Cada pessoa tem o seu QR Code: mostre todos na chegada para a equipe fazer o check-in.',
    open: 'Abrir ingresso',
    when: 'Quando',
    where: 'Onde',
    tip: 'Dica: salve este e-mail ou tire um print do QR Code. Ele também vai anexo.',
    contact: 'Dúvidas? Responda este e-mail ou escreva para',
  },
  en: {
    subject: 'Registration confirmed: your ticket for {event}',
    title: 'Registration confirmed',
    hello: 'Hi, {name}!',
    body: 'Your registration is confirmed. When you arrive, show the QR code below so the team can check you in.',
    bodyMany: 'The registration is confirmed. Each person has their own QR code: show them all when you arrive so the team can check you in.',
    open: 'Open ticket',
    when: 'When',
    where: 'Where',
    tip: 'Tip: keep this e-mail or take a screenshot of the QR code. It is also attached.',
    contact: 'Questions? Reply to this e-mail or write to',
  },
  es: {
    subject: 'Inscripción confirmada: tu entrada para {event}',
    title: 'Inscripción confirmada',
    hello: '¡Hola, {name}!',
    body: 'Tu inscripción está confirmada. Al llegar, muestra el código QR de abajo para que el equipo haga tu check-in.',
    bodyMany: 'La inscripción está confirmada. Cada persona tiene su propio código QR: muéstralos todos al llegar para que el equipo haga el check-in.',
    open: 'Abrir entrada',
    when: 'Cuándo',
    where: 'Dónde',
    tip: 'Consejo: guarda este correo o haz una captura del código QR. También va adjunto.',
    contact: '¿Dudas? Responde este correo o escribe a',
  },
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
}

function buildHtml(p: Params, lang: Lang): string {
  const d = DICT[lang]
  const event = `${p.schoolName}${p.className ? ` — ${p.className}` : ''}`
  const tickets = p.tickets.map(t => `
            <table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e4e4e7;border-radius:12px;margin-bottom:16px;">
              <tr>
                <td style="padding:20px;text-align:center;">
                  <p style="margin:0 0 12px;font-size:17px;font-weight:700;color:#18181b;">${escapeHtml(t.holderName)}</p>
                  <img src="${t.qrImageUrl}" width="220" height="220" alt="QR Code" style="display:block;margin:0 auto 12px;width:220px;height:220px;" />
                  <a href="${t.pageUrl}" style="display:inline-block;background:#4f46e5;color:#fff;text-decoration:none;font-size:14px;font-weight:600;padding:10px 20px;border-radius:8px;">${d.open}</a>
                </td>
              </tr>
            </table>`).join('')
  const info = [
    p.dates ? `<p style="margin:0 0 4px;font-size:14px;color:#3f3f46;"><strong>${d.when}:</strong> ${escapeHtml(p.dates)}</p>` : '',
    p.location ? `<p style="margin:0;font-size:14px;color:#3f3f46;"><strong>${d.where}:</strong> ${escapeHtml(p.location)}</p>` : '',
  ].join('')
  return `<!DOCTYPE html>
<html lang="${lang}">
<head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width,initial-scale=1.0" /></head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:32px 16px;">
    <tr><td align="center">
      <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.08);">
        <tr>
          <td style="background:linear-gradient(135deg,#059669 0%,#047857 100%);padding:36px 40px 28px;text-align:center;">
            <p style="margin:0 0 8px;font-size:13px;font-weight:600;color:rgba(255,255,255,0.75);text-transform:uppercase;letter-spacing:0.1em;">${escapeHtml(p.organizationName)}</p>
            <h1 style="margin:0;font-size:26px;font-weight:800;color:#fff;line-height:1.2;">${d.title}</h1>
            <p style="margin:12px 0 0;font-size:14px;color:rgba(255,255,255,0.9);">${escapeHtml(event)}</p>
          </td>
        </tr>
        <tr>
          <td style="padding:32px 40px;">
            <p style="margin:0 0 8px;font-size:16px;font-weight:600;color:#18181b;">${d.hello.replace('{name}', escapeHtml(p.recipientName.split(' ')[0] ?? p.recipientName))}</p>
            <p style="margin:0 0 20px;font-size:15px;color:#3f3f46;line-height:1.6;">${p.tickets.length > 1 ? d.bodyMany : d.body}</p>
            ${info ? `<div style="background:#f4f4f5;border-radius:10px;padding:14px 18px;margin-bottom:24px;">${info}</div>` : ''}
            ${tickets}
            <p style="margin:8px 0 0;font-size:13px;color:#71717a;line-height:1.6;">${d.tip}</p>
            ${p.replyTo ? `<p style="margin:16px 0 0;font-size:13px;color:#71717a;">${d.contact} <a href="mailto:${p.replyTo}" style="color:#4f46e5;">${p.replyTo}</a>${p.contactPhone ? ` · ${escapeHtml(p.contactPhone)}` : ''}</p>` : ''}
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`
}

function fileName(name: string, i: number): string {
  const base = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase()
  return `ingresso-${base || i + 1}.png`
}

/** E-mail "Inscrição confirmada" com o QR de cada ingresso (imagem por URL + PNG anexo). */
export async function sendEventTicketEmail(params: Params): Promise<boolean> {
  const apiKey = process.env.BREVO_API_KEY
  const fromEmail = process.env.BREVO_FROM_EMAIL ?? 'noreply@sisgomission.com'
  if (!apiKey || params.tickets.length === 0) return false

  const lang = normalizeLang(params.language) as Lang
  const d = DICT[lang] ?? DICT.pt
  const subject = d.subject.replace('{event}', params.schoolName)

  let status: 'sent' | 'failed' = 'sent'
  let errorMsg: string | undefined
  try {
    const attachment = await Promise.all(params.tickets.map(async (t, i) => ({
      name: fileName(t.holderName, i),
      content: (await QRCode.toBuffer(t.pageUrl, { width: 600, margin: 2 })).toString('base64'),
    })))
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': apiKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { name: params.schoolName, email: fromEmail },
        to: [{ email: params.to, name: params.recipientName }],
        ...(params.replyTo ? { replyTo: { email: params.replyTo } } : {}),
        subject,
        htmlContent: buildHtml(params, DICT[lang] ? lang : 'pt'),
        attachment,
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
    const db = createAdminClient()
    await db.from('email_logs').insert({
      organization_id: params.organizationId,
      school_id: params.schoolId,
      to_email: params.to,
      status,
      error: errorMsg ?? null,
    })
  } catch { /* log failure não bloqueia */ }
  return status === 'sent'
}
