import QRCode from 'qrcode'
import { createAdminClient } from '@/lib/supabase/admin'
import { ticketPageUrl } from '@/lib/events/tickets'

// PNG do QR Code do ingresso, para o e-mail (o Gmail bloqueia imagem data:).
// O QR guarda só a URL da página do ingresso — nenhum dado pessoal.
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (!/^[A-Za-z0-9_-]{12,64}$/.test(token)) return new Response('Not found', { status: 404 })
  const db = createAdminClient()
  const { data: ticket } = await db.from('event_tickets').select('organizations(slug)').eq('token', token).maybeSingle()
  const slug = (ticket?.organizations as unknown as { slug: string } | null)?.slug
  if (!slug) return new Response('Not found', { status: 404 })
  const png = await QRCode.toBuffer(ticketPageUrl(slug, token), { width: 600, margin: 2 })
  return new Response(new Uint8Array(png), {
    headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=604800, immutable' },
  })
}
