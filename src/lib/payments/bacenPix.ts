import crypto from 'node:crypto'
import https from 'node:https'
import tls from 'node:tls'
import { cachedToken } from './tokenCache'
import type { ProviderCredentials } from './providers'

// API Pix no padrão do Banco Central (Efí e Sicredi): OAuth + certificado do
// cliente (mTLS) em toda chamada, que o fetch não aceita — por isso
// https.request. Banco novo com o mesmo padrão = uma entrada em BANKS.

export type BacenBankId = 'efi' | 'sicredi'

type Bank = {
  name: string
  hosts: { production: string; sandbox: string }
  apiPath: string
  /** Escopos pedidos no token; sem isso, valem os da aplicação. */
  scope?: string
  tls: (c: ProviderCredentials) => tls.SecureContextOptions
  certificateHelp: string
  accessHelp: string
  webhookHeaders?: Record<string, string>
}

const file = (value: string | undefined) => Buffer.from(value ?? '', 'base64')
const isPem = (content: Buffer) => content.includes('-----BEGIN')
/** O Sicredi às vezes entrega o .cer em DER (binário); o Node só lê PEM. */
const certPem = (content: Buffer) => (isPem(content) ? content.toString('utf8') : new crypto.X509Certificate(content).toString())

const BANKS: Record<BacenBankId, Bank> = {
  efi: {
    name: 'Efí',
    hosts: { production: 'pix.api.efipay.com.br', sandbox: 'pix-h.api.efipay.com.br' },
    apiPath: '/v2',
    tls: c => {
      const cert = file(c.certificate)
      return isPem(cert) ? { cert, key: cert } : { pfx: cert, passphrase: '' }
    },
    certificateHelp: 'Envie o arquivo .p12 baixado da Efí, ou um .pem com o certificado e a chave juntos.',
    accessHelp: 'Confira se o certificado, o Client ID e o Client Secret são da mesma aplicação e do ambiente escolhido, e se os escopos estão liberados.',
    // Sem isto a Efí exige que o servidor do SISGO também valide certificado.
    webhookHeaders: { 'x-skip-mtls-checking': 'true' },
  },
  sicredi: {
    name: 'Sicredi',
    hosts: { production: 'api-pix.sicredi.com.br', sandbox: 'api-pix-h.sicredi.com.br' },
    apiPath: '/api/v2',
    scope: 'cob.write cob.read webhook.write webhook.read',
    tls: c => ({
      cert: [certPem(file(c.certificate)), ...(c.certificate_chain ? [certPem(file(c.certificate_chain))] : [])].join('\n'),
      key: file(c.private_key),
    }),
    certificateHelp: 'Envie o certificado validado (.cer) e a chave privada (.key) do mesmo pedido, com a chave na versão sem senha.',
    accessHelp: 'Confira se o certificado, a chave privada e as credenciais são do mesmo pedido e do ambiente escolhido.',
  },
}

function certificateError(bank: Bank, c: ProviderCredentials): string | null {
  try {
    tls.createSecureContext(bank.tls(c))
    return null
  } catch {
    return `${bank.name}: não foi possível ler o certificado. ${bank.certificateHelp}`
  }
}

function request<T>(bank: Bank, c: ProviderCredentials, method: string, path: string, headers: Record<string, string>, payload?: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const req = https.request({
      host: bank.hosts[c.environment === 'sandbox' ? 'sandbox' : 'production'],
      method, path, timeout: 12000, ...bank.tls(c),
      headers: {
        accept: 'application/json',
        ...(payload === undefined ? {} : { 'content-length': String(Buffer.byteLength(payload)) }),
        ...headers,
      },
    }, res => {
      const chunks: Buffer[] = []
      res.on('data', chunk => chunks.push(chunk))
      res.on('error', reject)
      res.on('end', () => {
        let json: Record<string, unknown> = {}
        try { json = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') } catch { /* resposta sem JSON */ }
        const status = res.statusCode ?? 0
        if (status >= 200 && status < 300) return resolve(json as T)
        if (status === 401 || status === 403) return reject(new Error(`${bank.name}: acesso recusado. ${bank.accessHelp}`))
        const message = [json.mensagem, json.error_description, json.detail, json.title].find(m => typeof m === 'string')
        reject(new Error(`${bank.name}: ${message ?? `falha na chamada (${status})`}`))
      })
    })
    req.on('timeout', () => req.destroy(new Error(`${bank.name}: o banco demorou para responder.`)))
    req.on('error', reject)
    if (payload !== undefined) req.write(payload)
    req.end()
  })
}

function accessToken(bank: Bank, c: ProviderCredentials) {
  return cachedToken([bank.name, c.environment, c.client_id, c.client_secret, c.certificate], async () => {
    const form = new URLSearchParams({ grant_type: 'client_credentials', ...(bank.scope ? { scope: bank.scope } : {}) })
    const r = await request<{ access_token?: string; expires_in?: number }>(bank, c, 'POST', '/oauth/token', {
      authorization: `Basic ${Buffer.from(`${c.client_id}:${c.client_secret}`).toString('base64')}`,
      'content-type': 'application/x-www-form-urlencoded',
    }, form.toString())
    if (!r.access_token) throw new Error(`${bank.name}: o banco não devolveu o token de acesso.`)
    return { token: r.access_token, expiresIn: Number(r.expires_in ?? 600) }
  })
}

async function api<T>(bank: Bank, c: ProviderCredentials, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const authorization = `Bearer ${await accessToken(bank, c)}`
  return request<T>(bank, c, method, `${bank.apiPath}${path}`, {
    authorization, ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers,
  }, body === undefined ? undefined : JSON.stringify(body))
}

export async function createBacenPixCharge(id: BacenBankId, c: ProviderCredentials, input: {
  paymentId: string; amount: number; description: string; expiresInSeconds: number
}) {
  // txid: 26 a 35 letras e números. O id do pagamento sem os traços tem 32.
  const txid = input.paymentId.replace(/-/g, '')
  const cob = await api<{ txid?: string; pixCopiaECola?: string }>(BANKS[id], c, 'PUT', `/cob/${txid}`, {
    calendario: { expiracao: input.expiresInSeconds },
    valor: { original: input.amount.toFixed(2) },
    chave: c.pix_key,
    solicitacaoPagador: input.description.slice(0, 140),
  })
  if (!cob.pixCopiaECola) throw new Error(`${BANKS[id].name}: o banco não devolveu o Pix da cobrança.`)
  return { chargeId: cob.txid ?? txid, copyPaste: cob.pixCopiaECola }
}

export async function isBacenChargePaid(id: BacenBankId, c: ProviderCredentials, txid: string): Promise<boolean> {
  const cob = await api<{ status?: string }>(BANKS[id], c, 'GET', `/cob/${encodeURIComponent(txid)}`)
  return cob.status === 'CONCLUIDA'
}

export async function testBacenPix(id: BacenBankId, c: ProviderCredentials): Promise<void> {
  const error = certificateError(BANKS[id], c)
  if (error) throw new Error(error)
  await accessToken(BANKS[id], c)
}

/** O banco guarda um endereço por chave Pix: cadastrar substitui o que estiver lá. */
export async function registerBacenWebhook(id: BacenBankId, c: ProviderCredentials, url: string): Promise<void> {
  // `ignorar=` engole o "/pix" que o banco pode acrescentar no fim do endereço.
  await api(BANKS[id], c, 'PUT', `/webhook/${encodeURIComponent(c.pix_key)}`, { webhookUrl: `${url}&ignorar=` }, BANKS[id].webhookHeaders)
}
