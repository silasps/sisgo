import type { Receiver } from '@/lib/finance/receiving'

/** Exceção de quem recebe, num evento ou numa cobrança. Só para quem cuida do recebimento (lib/auth/payment-access.ts). */
export function ReceiveOverrideField({ id, value = null, hint }: { id: string; value?: Receiver | null; hint?: string }) {
  return (
    <div>
      <label htmlFor={id} className="block text-xs font-medium text-gray-500 mb-1">Quem recebe o pagamento</label>
      <select id={id} name="receive_override" defaultValue={value ?? ''}
        className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-400">
        <option value="">O padrão da escola ou ministério</option>
        <option value="base">A base recebe e repassa</option>
        <option value="own">A escola ou ministério recebe direto</option>
      </select>
      {hint && <p className="text-[11px] text-gray-500 mt-1">{hint}</p>}
    </div>
  )
}
