'use client'

import { useActionState, useEffect, useRef, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { SubmitButton } from '@/components/ui/SubmitButton'
import { getPaymentProvider, PAYMENT_PROVIDERS, type PaymentProviderId } from '@/lib/payments/providers'
import { salvarPlataforma, type SaveState } from './actions'

/** O que já está salvo de cada plataforma. Segredo nunca vem: só o nome do campo em `secrets`. */
export type SavedProvider = { environment: string; values: Record<string, string>; secrets: string[] }

const INPUT = 'w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-400'
const LABEL = 'text-xs text-gray-500 mb-1 block'
const CODE = 'mt-1 font-mono text-[11px] bg-gray-100 rounded px-2 py-1.5 break-all'

const TONE = {
  success: 'text-green-800 bg-green-50 border-green-200',
  warning: 'text-amber-800 bg-amber-50 border-amber-200',
  error: 'text-red-800 bg-red-50 border-red-200',
}

export function PlataformaForm({ slug, unit = null, owner = 'a base', activeProvider, enabled, saved, webhookUrls, webhookToken }: {
  slug: string
  /** Escola/ministério dono da plataforma (unitKey); nulo = a base. */
  unit?: string | null
  /** Com artigo ou nome: "a base", "Louvor". */
  owner?: string
  activeProvider: string
  enabled: boolean
  saved: Partial<Record<PaymentProviderId, SavedProvider>>
  webhookUrls: Record<PaymentProviderId, string>
  webhookToken: string | null
}) {
  const [state, action] = useActionState<SaveState, FormData>(salvarPlataforma.bind(null, slug, unit), null)
  const [selected, setSelected] = useState(activeProvider)
  const formRef = useRef<HTMLFormElement>(null)
  const provider = getPaymentProvider(selected)
  const current = provider ? saved[provider.id] : undefined
  const switching = enabled && !!provider && selected !== activeProvider

  // O React limpa o form depois da action, e a lista voltaria para a plataforma
  // antiga com os campos da nova na tela. Sem a limpeza, também dá para corrigir
  // um dado recusado sem digitar tudo de novo. Listener nativo: o onReset do
  // React não dispara nessa limpeza.
  useEffect(() => {
    const form = formRef.current
    const keep = (e: Event) => e.preventDefault()
    form?.addEventListener('reset', keep)
    return () => form?.removeEventListener('reset', keep)
  }, [])

  return (
    <form action={action} ref={formRef} className="space-y-5">
      {state && <p role="status" className={`text-sm rounded-lg px-3 py-2 border ${TONE[state.tone]}`}>{state.message}</p>}

      <div className="bg-white rounded-xl border border-gray-200 p-5 space-y-4">
        <div>
          <label htmlFor="provider" className="text-sm font-semibold text-gray-900 mb-1 block">Qual plataforma {owner} usa para receber?</label>
          <select id="provider" name="provider" required value={selected} onChange={e => setSelected(e.target.value)} className={INPUT}>
            <option value="" disabled>Selecione a plataforma</option>
            <optgroup label="Pix com QR Code no formulário">
              {PAYMENT_PROVIDERS.filter(p => p.flow === 'pix').map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </optgroup>
            <optgroup label="Pagamento na página da plataforma">
              {PAYMENT_PROVIDERS.filter(p => p.flow === 'checkout').map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </optgroup>
          </select>
          <p className="text-xs text-gray-500 mt-1.5">
            {provider ? provider.summary : 'Escolha para ver o que ela pede. Se a sua não está na lista, os eventos continuam recebendo pelo Pix manual com comprovante.'}
          </p>
        </div>

        {switching && (
          <p className={`text-sm rounded-lg px-3 py-2 border ${TONE.warning}`}>
            Hoje {owner} recebe por {getPaymentProvider(activeProvider)?.name}. Ao salvar, os novos pagamentos passam para {provider.name}. Os dados da anterior continuam guardados.
          </p>
        )}

        {provider && (
          // A key troca os campos inteiros ao mudar de plataforma: nada digitado numa vai para a outra.
          <div key={provider.id} className="space-y-4 border-t border-gray-100 pt-4">
            <div className="text-sm text-gray-700">
              <h2 className="font-semibold text-gray-900">Onde encontrar os dados</h2>
              <ol className="list-decimal pl-5 mt-1 space-y-1 text-xs text-gray-600">
                {provider.steps.map(step => <li key={step}>{step}</li>)}
              </ol>
              <a href={provider.docsUrl} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-brand-700 underline">
                Ajuda oficial: {provider.name} <ExternalLink className="size-3" aria-hidden />
              </a>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {provider.hasEnvironment && (
                <div className="sm:col-span-2">
                  <label htmlFor="environment" className={LABEL}>Ambiente</label>
                  <select id="environment" name="environment" defaultValue={current?.environment ?? 'production'} className={INPUT}>
                    <option value="production">Produção (recebe de verdade)</option>
                    <option value="sandbox">Testes (ninguém paga de verdade)</option>
                  </select>
                </div>
              )}
              {provider.environmentHint && <p className="sm:col-span-2 text-xs text-gray-500">{provider.environmentHint}</p>}
              {provider.fields.map(field => {
                const kept = current?.secrets.includes(field.key)
                return (
                  <div key={field.key} className="sm:col-span-2">
                    <label htmlFor={field.key} className={LABEL}>
                      {field.label} {kept && <span className="text-green-700">({field.type === 'file' ? 'já salvo, envie outro só para trocar' : 'já salvo, deixe em branco para manter'})</span>}
                    </label>
                    {field.type === 'file' ? (
                      <input id={field.key} name={field.key} type="file" accept={field.accept} className={INPUT} />
                    ) : (
                      <input id={field.key} name={field.key} type={field.type === 'secret' ? 'password' : 'text'} autoComplete="off"
                        defaultValue={current?.values[field.key] ?? ''} placeholder={kept ? '••••••••••••' : field.placeholder}
                        className={`${INPUT} font-mono`} />
                    )}
                    {field.help && <p className="text-xs text-gray-500 mt-1">{field.help}</p>}
                  </div>
                )
              })}
            </div>

            <div className="border-t border-gray-100 pt-4 text-sm text-gray-700">
              <h2 className="font-semibold text-gray-900">Aviso de pagamento (webhook)</h2>
              {provider.webhook.mode === 'auto' && (
                <p className="text-xs text-gray-600 mt-1">Nada a cadastrar: o SISGO envia o endereço do aviso em cada cobrança.</p>
              )}
              {provider.webhook.mode === 'register' && (
                <label className="mt-2 flex items-start gap-2 text-sm text-gray-700">
                  <input type="checkbox" name="register_webhook" className="mt-0.5 w-4 h-4 accent-brand-500" />
                  <span>
                    Cadastrar o aviso do SISGO nesta chave Pix
                    <span className="block text-xs text-gray-500">{provider.name} aceita um endereço por chave: se outro sistema já recebe os avisos desta chave, ele deixa de receber.</span>
                  </span>
                </label>
              )}
              {provider.webhook.mode === 'manual' && (
                <div className="mt-1 space-y-2 text-xs text-gray-600">
                  {provider.webhook.steps?.map(step => <p key={step}>{step}</p>)}
                  <div>Endereço:<div className={CODE}>{webhookUrls[provider.id]}</div></div>
                  {provider.webhook.needsToken && (
                    <div>Token de autenticação:<div className={CODE}>{webhookToken ?? 'salve a configuração para gerar'}</div></div>
                  )}
                </div>
              )}
              <p className="text-xs text-gray-500 mt-2">
                Com a tela de pagamento aberta, o SISGO também confere sozinho a cada poucos segundos. O aviso garante o envio da
                inscrição mesmo se a pessoa fechar a tela depois de pagar.
              </p>
            </div>

            <label className="flex items-center gap-2 px-3 py-2 rounded-lg border border-gray-200 bg-gray-50 text-sm text-gray-700">
              <input type="checkbox" name="enabled" defaultChecked={enabled} className="w-4 h-4 accent-brand-500" />
              Usar o pagamento automático nas inscrições de evento
            </label>
            <SubmitButton pendingText="Salvando e testando…" className="min-h-11 px-4 py-2 bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white text-sm font-medium rounded-lg">
              Salvar e testar conexão
            </SubmitButton>
          </div>
        )}
      </div>
    </form>
  )
}
