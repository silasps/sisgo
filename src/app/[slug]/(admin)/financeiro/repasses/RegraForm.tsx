import { SubmitButton } from '@/components/ui/SubmitButton'
import { feeLabel, type ReceivingRule } from '@/lib/finance/receiving'
import { salvarRegra } from './actions'

const INPUT = 'w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-400'
const LABEL = 'text-xs text-gray-500 mb-1 block'
const KEY_TYPES = ['CNPJ', 'CPF', 'E-mail', 'Celular', 'Chave aleatória']

/** Regra da base (`unit` nulo) ou de uma escola/ministério: quem recebe, taxa e chave Pix. */
export function RegraForm({ slug, unit, rule, baseRule }: { slug: string; unit: string | null; rule: ReceivingRule | null; baseRule: ReceivingRule | null }) {
  const standard = feeLabel(Number(baseRule?.fee_percent ?? 0), Number(baseRule?.fee_fixed ?? 0))
  const type = rule?.pix_key_type ?? ''
  return (
    <form action={salvarRegra.bind(null, slug, unit)} className="flex flex-col items-stretch gap-5">
      {unit && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-gray-900 mb-1">Quem recebe, no padrão</legend>
          {([['base', 'A base recebe e repassa', 'O pagamento cai na conta da base e fica anotado aqui até a secretaria repassar.'],
            ['own', 'Recebe direto', 'O pagamento cai na conta da própria escola ou ministério. A base não fica com taxa.']] as const).map(([value, label, help]) => (
            <label key={value} className="flex items-start gap-3 rounded-lg border border-gray-200 px-3 py-2.5 cursor-pointer has-[:checked]:border-brand-500 has-[:checked]:bg-brand-50">
              <input type="radio" name="receiver" value={value} defaultChecked={(rule?.receiver ?? 'base') === value} className="mt-0.5 w-4 h-4 accent-brand-500" />
              <span>
                <span className="block text-sm font-medium text-gray-900">{label}</span>
                <span className="block text-xs text-gray-500">{help}</span>
              </span>
            </label>
          ))}
        </fieldset>
      )}

      <fieldset>
        <legend className="text-sm font-semibold text-gray-900">Taxa que fica com a base</legend>
        <p className="text-xs text-gray-500 mt-0.5 mb-2">
          {unit
            ? `Só quando a base recebe. Em branco, vale a taxa padrão da base (${standard}). Para não cobrar desta unidade, escreva 0.`
            : 'Descontada de cada pagamento que a base recebe por uma escola ou ministério. Em branco, a base repassa tudo.'}
        </p>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="fee_percent" className={LABEL}>Porcentagem (%)</label>
            <input id="fee_percent" name="fee_percent" inputMode="decimal" pattern="\s*\d{1,3}([.,]\d{1,2})?\s*" title="Um número de 0 a 100" defaultValue={rule?.fee_percent == null ? '' : String(rule.fee_percent).replace('.', ',')} placeholder="Ex: 10" className={INPUT} />
          </div>
          <div>
            <label htmlFor="fee_fixed" className={LABEL}>Valor fixo por pagamento (R$)</label>
            <input id="fee_fixed" name="fee_fixed" inputMode="decimal" pattern="\s*\d{1,8}([.,]\d{1,2})?\s*" title="Um valor em reais, como 5 ou 5,50" defaultValue={rule?.fee_fixed == null ? '' : String(rule.fee_fixed).replace('.', ',')} placeholder="Ex: 5,00" className={INPUT} />
          </div>
        </div>
      </fieldset>

      <fieldset>
        <legend className="text-sm font-semibold text-gray-900">Chave Pix {unit ? 'da escola ou ministério' : 'da base'}</legend>
        <p className="text-xs text-gray-500 mt-0.5 mb-2">
          {unit
            ? 'Aparece no formulário dos eventos que ela recebe direto e serve para a secretaria fazer o repasse.'
            : 'Aparece no formulário dos eventos que a base recebe por Pix com comprovante, no lugar da chave digitada no evento. Sem ela, esses pagamentos não entram no saldo a repassar.'}
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="pix_key" className={LABEL}>Chave</label>
            <input id="pix_key" name="pix_key" maxLength={140} autoComplete="off" defaultValue={rule?.pix_key ?? ''} className={INPUT} />
          </div>
          <div>
            <label htmlFor="pix_key_type" className={LABEL}>Tipo</label>
            <select id="pix_key_type" name="pix_key_type" defaultValue={type} className={INPUT}>
              <option value="">Não informar</option>
              {(type && !KEY_TYPES.includes(type) ? [type, ...KEY_TYPES] : KEY_TYPES).map(t => <option key={t}>{t}</option>)}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="pix_beneficiary" className={LABEL}>Nome que aparece no banco</label>
            <input id="pix_beneficiary" name="pix_beneficiary" maxLength={140} defaultValue={rule?.pix_beneficiary ?? ''} className={INPUT} />
          </div>
        </div>
      </fieldset>

      <SubmitButton pendingText="Salvando…" className="self-start min-h-11 px-4 py-2 bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white text-sm font-medium rounded-lg">
        Salvar
      </SubmitButton>
    </form>
  )
}
