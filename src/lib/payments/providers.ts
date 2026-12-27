// Plataformas de pagamento automático e o que cada uma pede. Só dados (serve
// na tela e no servidor); as chamadas de API ficam em gateway.ts.
//
// Plataforma nova: entrada aqui + os casos em gateway.ts. A tela de
// Configurações, o "pronto ou não" e o webhook seguem este catálogo.

export type PaymentProviderId = 'asaas' | 'mercado_pago' | 'pagbank' | 'efi' | 'sicredi' | 'stripe' | 'paypal'

export type ProviderField = {
  key: string
  label: string
  /** secret e file nunca voltam para a tela depois de salvos. */
  type: 'text' | 'secret' | 'file'
  placeholder?: string
  help?: string
  accept?: string
  optional?: boolean
}

export type PaymentProvider = {
  id: PaymentProviderId
  name: string
  /** pix = QR Code dentro do formulário; checkout = a pessoa paga na página da plataforma e volta. */
  flow: 'pix' | 'checkout'
  summary: string
  /** Escolha entre produção e testes. Sem isso, quem define é a própria chave. */
  hasEnvironment: boolean
  environmentHint?: string
  fields: ProviderField[]
  steps: string[]
  /**
   * auto: o SISGO manda o endereço em cada cobrança, nada a cadastrar.
   * manual: a base cadastra o endereço no painel da plataforma.
   * register: o SISGO cadastra pela API quando a base marca a opção.
   */
  webhook: { mode: 'auto' | 'manual' | 'register'; steps?: string[]; needsToken?: boolean }
  docsUrl: string
}

export const PAYMENT_PROVIDERS: PaymentProvider[] = [
  {
    id: 'asaas',
    name: 'Asaas',
    flow: 'pix',
    summary: 'Pix com QR Code dentro do formulário.',
    hasEnvironment: true,
    fields: [
      { key: 'access_token', label: 'API Key', type: 'secret', placeholder: '$aact_...' },
      { key: 'default_customer_id', label: 'ID do cliente padrão (Customer ID)', type: 'text', placeholder: 'cus_000000000000', help: 'Um cliente genérico, como "Inscrições de eventos", usado em todas as cobranças.' },
    ],
    steps: [
      'No Asaas, abra Integrações e gere uma API Key.',
      'Cadastre um cliente genérico (ex.: "Inscrições de eventos") e copie o ID dele, que começa com cus_.',
    ],
    webhook: {
      mode: 'manual',
      needsToken: true,
      steps: ['No Asaas, em Integrações → Webhooks, crie um webhook de cobranças com o endereço e o token abaixo.'],
    },
    docsUrl: 'https://docs.asaas.com/',
  },
  {
    id: 'mercado_pago',
    name: 'Mercado Pago',
    flow: 'pix',
    summary: 'Pix com QR Code dentro do formulário.',
    hasEnvironment: false,
    environmentHint: 'Use o Access Token de produção para receber de verdade, ou o de teste para experimentar.',
    fields: [
      { key: 'access_token', label: 'Access Token', type: 'secret', placeholder: 'APP_USR-...' },
    ],
    steps: [
      'Cadastre uma chave Pix na conta do Mercado Pago.',
      'Em "Suas integrações", no site de desenvolvedores do Mercado Pago, crie uma aplicação.',
      'Nas credenciais de produção da aplicação, copie o Access Token (não a Public Key).',
    ],
    webhook: { mode: 'auto' },
    docsUrl: 'https://www.mercadopago.com.br/developers/pt/docs',
  },
  {
    id: 'pagbank',
    name: 'PagBank (PagSeguro)',
    flow: 'pix',
    summary: 'Pix com QR Code dentro do formulário. O PagBank exige o CPF de quem paga.',
    hasEnvironment: true,
    fields: [
      { key: 'access_token', label: 'Token de integração', type: 'secret' },
    ],
    steps: [
      'Cadastre uma chave Pix na conta PagBank.',
      'No PagBank, gere o token de integração da conta.',
      'Se aparecer "whitelist access required", peça ao PagBank para liberar a API de Pedidos na conta.',
    ],
    webhook: { mode: 'auto' },
    docsUrl: 'https://developer.pagbank.com.br/',
  },
  {
    id: 'efi',
    name: 'Efí (antiga Gerencianet)',
    flow: 'pix',
    summary: 'Pix com QR Code dentro do formulário. A Efí exige um certificado.',
    hasEnvironment: true,
    fields: [
      { key: 'client_id', label: 'Client ID', type: 'text', placeholder: 'Client_Id_...' },
      { key: 'client_secret', label: 'Client Secret', type: 'secret', placeholder: 'Client_Secret_...' },
      { key: 'pix_key', label: 'Chave Pix da conta Efí', type: 'text', placeholder: 'CNPJ, e-mail, telefone (+55...) ou chave aleatória' },
      { key: 'certificate', label: 'Certificado (.p12 ou .pem)', type: 'file', accept: '.p12,.pfx,.pem', help: 'O de produção e o de homologação são diferentes: use o do ambiente escolhido.' },
    ],
    steps: [
      'Na conta Efí, abra a área de API e crie uma aplicação com a API Pix ligada.',
      'Libere os escopos cob.write, cob.read e webhook.write.',
      'Copie o Client ID e o Client Secret, gere o certificado e envie o arquivo aqui.',
    ],
    webhook: { mode: 'register' },
    docsUrl: 'https://dev.efipay.com.br/docs/api-pix/credenciais/',
  },
  {
    id: 'sicredi',
    name: 'Sicredi',
    flow: 'pix',
    summary: 'Pix com QR Code dentro do formulário, direto na conta da cooperativa. O Sicredi exige certificado e adesão à API Pix.',
    hasEnvironment: true,
    fields: [
      { key: 'client_id', label: 'Client ID', type: 'text' },
      { key: 'client_secret', label: 'Client Secret', type: 'secret' },
      { key: 'pix_key', label: 'Chave Pix da conta Sicredi', type: 'text', placeholder: 'CNPJ, e-mail, telefone (+55...) ou chave aleatória' },
      { key: 'certificate', label: 'Certificado validado (.cer)', type: 'file', accept: '.cer,.crt,.pem' },
      { key: 'private_key', label: 'Chave privada (.key)', type: 'file', accept: '.key,.pem', help: 'Baixe a versão sem senha.' },
      { key: 'certificate_chain', label: 'Cadeia de certificados do Sicredi (.cer), opcional', type: 'file', accept: '.cer,.crt,.pem', optional: true, help: 'Envie se a conexão for recusada sem ela.' },
    ],
    steps: [
      'Peça à sua cooperativa a adesão à API Pix e assine o termo. O Sicredi envia um ID de Adesão por e-mail.',
      'No Portal do Desenvolvedor do Sicredi, crie a conta e abra um chamado "Acesso à API Pix" com esse ID.',
      'Com o acesso liberado, em Certificados e Credenciais, registre um novo CSR e espere a validação.',
      'Baixe o certificado e a chave privada sem senha, e gere o Client ID e o Client Secret sobre esse certificado.',
      'O certificado tem validade: renove antes de vencer e envie o novo aqui, senão o pagamento para.',
    ],
    webhook: { mode: 'register' },
    docsUrl: 'https://developers.sicredi.com.br/public/docs/getting-started-pix',
  },
  {
    id: 'stripe',
    name: 'Stripe',
    flow: 'checkout',
    summary: 'A pessoa paga na página da Stripe com os meios ligados na conta (cartão e, se liberado, Pix) e volta para o formulário.',
    hasEnvironment: false,
    environmentHint: 'A chave que começa com sk_live_ recebe de verdade; sk_test_ é só para testes.',
    fields: [
      { key: 'secret_key', label: 'Chave secreta (Secret key)', type: 'secret', placeholder: 'sk_live_...' },
    ],
    steps: [
      'No painel da Stripe, em Desenvolvedores → Chaves de API, copie a chave secreta (não a publicável, pk_).',
      'Em Configurações → Formas de pagamento, ligue o que a base quer aceitar.',
    ],
    webhook: {
      mode: 'manual',
      steps: ['Na Stripe, em Desenvolvedores → Webhooks, crie um destino com o endereço abaixo e os eventos checkout.session.completed e checkout.session.async_payment_succeeded.'],
    },
    docsUrl: 'https://docs.stripe.com/keys',
  },
  {
    id: 'paypal',
    name: 'PayPal',
    flow: 'checkout',
    summary: 'A pessoa paga na página do PayPal e volta para o formulário. Para cobrar em reais, a conta precisa ser brasileira.',
    hasEnvironment: true,
    fields: [
      { key: 'client_id', label: 'Client ID', type: 'text' },
      { key: 'client_secret', label: 'Secret', type: 'secret' },
    ],
    steps: [
      'Use uma conta PayPal Business.',
      'Em developer.paypal.com, abra Apps & Credentials, escolha Live (ou Sandbox para testes) e crie um app.',
      'Copie o Client ID e o Secret do app.',
    ],
    webhook: {
      mode: 'manual',
      steps: ['No mesmo app do PayPal, em Webhooks, adicione o endereço abaixo com os eventos Checkout order approved e Payment capture completed.'],
    },
    docsUrl: 'https://developer.paypal.com/api/rest/',
  },
]

export function getPaymentProvider(id: unknown): PaymentProvider | null {
  return PAYMENT_PROVIDERS.find(p => p.id === id) ?? null
}

export type ProviderCredentials = Record<string, string>

/** Campos obrigatórios da plataforma ainda sem valor. */
export function missingFields(provider: PaymentProvider, credentials: ProviderCredentials | null | undefined): ProviderField[] {
  return provider.fields.filter(f => !f.optional && !credentials?.[f.key])
}
