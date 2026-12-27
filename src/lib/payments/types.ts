export type PixChargeInput = {
  accessToken: string
  environment: 'sandbox' | 'production'
  customerId: string
  amount: number
  dueDate: string
  description: string
  externalReference: string
  /** Validade exata do QR (ISO); sem ela, vale até o fim do `dueDate`. */
  expiresAt?: string
  /** Endereço que a plataforma avisa quando o pagamento cai. */
  notificationUrl?: string
  payer?: ChargePayer
}

export type ChargePayer = { name: string; email: string; taxId: string }

export type PixChargeResult = {
  providerChargeId: string
  pixCopyPaste: string | null
  pixQrCodeBase64: string | null
  invoiceUrl: string | null
  expiresAt: string | null
  rawResponse: Record<string, unknown>
}
