import { type NextRequest } from 'next/server'

export async function GET(request: NextRequest) {
  const params = new URL(request.url).searchParams
  const code = params.get('code')
  const semConta = params.get('error_code') === 'signup_disabled'

  if (!code && !semConta) {
    return new Response('Missing code', { status: 400 })
  }

  const query = code ? `code=${encodeURIComponent(code)}` : 'error=sem-conta'

  return new Response(
    `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>
<script>window.location.replace("sisgo://auth/callback?${query}");</script>
<p style="font-family:system-ui;text-align:center;margin-top:40vh">Voltando ao SISGO…</p>
</body></html>`,
    { headers: { 'Content-Type': 'text/html' } },
  )
}
