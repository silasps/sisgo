'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { UserX, AlertTriangle, Loader2, Link2 } from 'lucide-react'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { TERMINATION_REASON_LABELS } from '@/lib/staff/terminationPolicy'
import type { TerminationRequest, TerminationChecklist, LeaderOption } from '@/lib/staff/termination'
import { cancelarDesligamento, iniciarDesligamentoDH } from '@/lib/staff/terminationActions'
import { TerminationFormLinkBox } from '@/components/staff/termination/TerminationFormLinkBox'
import { TerminationSummary } from '@/components/staff/termination/TerminationSummary'
import { SearchableSelectModal } from '@/components/ui/SearchableSelectModal'
import { LeaveKindFields, defaultKindValue, appendKind } from '@/components/staff/termination/LeaveKindFields'
import { REQUEST_KIND_LABEL } from '@/lib/staff/leavePolicy'

const OTHER_LEADER = '__outro__'

type Props = {
  fullName: string
  slug: string
  orgId: string
  personId: string
  request: TerminationRequest | null
  checklist: TerminationChecklist
  /** Líderes da base (papel de liderança ou líder de escola/ministério). */
  leaders: LeaderOption[]
  action: (formData: FormData) => Promise<{ error: string } | { ok: true; terminationId?: string }>
  /** A ficha tem CPF / data de nascimento (o link pessoal pede um deles). */
  identity: { cpf: boolean; birth: boolean }
}

// Desligamento na ficha da pessoa (DH). Com processo em andamento (pedido do
// obreiro / iniciado pelo líder ou pelo DH) mostra o formulário enviado, o OK
// do líder e as pendências de saída, e o DH conclui. Sem processo, o DH manda
// um link pessoal para a pessoa preencher o formulário (e a entrevista de
// saída em seguida) ou desliga direto (casos excepcionais: disciplinar,
// pessoa inacessível).
// Concluir revoga o acesso, tira das unidades/lideranças, libera o quarto na
// Hospedagem e gera o termo +
// a entrevista de saída. Diferente de "Remover acesso": o cadastro continua.
export function DesligarObreiroCard({ fullName, slug, orgId, personId, request, checklist, leaders, action, identity }: Props) {
  const router = useRouter()
  const [direct, setDirect] = useState(false)
  const [linkMode, setLinkMode] = useState(false)
  const [cpf, setCpf] = useState('')
  const [birth, setBirth] = useState('')
  const needsIdentity = !identity.cpf && !identity.birth
  const firstName = fullName.split(' ')[0]
  const [reasonCategory, setReasonCategory] = useState('')
  const [reasonText, setReasonText] = useState('')
  const [hadPriorConversation, setHadPriorConversation] = useState(false)
  // Líder já vem escolhido quando só um lidera a unidade onde a pessoa serve.
  const [leaderPick, setLeaderPick] = useState(() => {
    const own = leaders.filter(l => l.leadsPersonUnit)
    return own.length === 1 ? own[0].userId : ''
  })
  const [customLeader, setCustomLeader] = useState('')
  const [isPending, startTransition] = useTransition()
  const useRequestForm = !!request?.formSubmittedAt
  // Tipo: o do pedido (o DH confirma a data e o quarto) ou, no direto, escolhido aqui.
  const [kindValue, setKindValue] = useState(() => defaultKindValue(request?.kind ?? 'definitivo', request?.leaveEndsOn, request?.keepRoom))
  const kind = kindValue.kind
  const kindLabel = REQUEST_KIND_LABEL[kind]

  function conclude() {
    const fd = new FormData()
    appendKind(fd, kindValue)
    fd.set('reason_text', reasonText)
    if (!useRequestForm) {
      fd.set('reason_category', reasonCategory)
      if (hadPriorConversation) fd.set('had_prior_conversation', 'on')
    }
    // Iniciado pelo DH não tem OK de líder: o DH diz quem é o líder no termo.
    if (!useRequestForm || request?.origin === 'dh') {
      fd.set('leader_name', leaderPick === OTHER_LEADER ? customLeader.trim() : leaders.find(l => l.userId === leaderPick)?.name ?? '')
    }
    startTransition(async () => {
      const res = await action(fd)
      if ('error' in res) { toast.error(res.error); return }
      if (res.terminationId) { router.push(`/${slug}/pessoas/${personId}/desligamento/${res.terminationId}`); return }
      toast.success(`${kindLabel} registrado.`)
      router.refresh()
    })
  }

  function generateLink() {
    const fd = new FormData()
    appendKind(fd, kindValue)
    if (needsIdentity) { fd.set('cpf', cpf); fd.set('birth_date', birth) }
    startTransition(async () => {
      const res = await iniciarDesligamentoDH(orgId, slug, personId, fd)
      if ('error' in res) { toast.error(res.error); return }
      toast.success('Link gerado — mande para a pessoa.')
      setLinkMode(false)
      router.refresh()
    })
  }

  const leaderPicker = (
    <div>
      <label className="mb-1 block text-xs font-medium text-gray-500">Nome do líder</label>
      <SearchableSelectModal
        name="leader_pick"
        defaultValue={leaderPick}
        onChange={setLeaderPick}
        placeholder="Selecionar líder..."
        searchPlaceholder="Buscar por nome ou unidade..."
        title="Líder responsável"
        emptyLabel="Nenhum líder encontrado."
        options={[
          ...leaders.map(l => ({
            id: l.userId,
            label: l.name,
            sublabel: l.leadsPersonUnit ? `${l.detail} · onde a pessoa serve` : l.detail,
          })),
          { id: OTHER_LEADER, label: 'Outra pessoa (digitar o nome)', sublabel: 'Só em caso excepcional, ex.: líder que não está no sistema' },
        ]}
      />
      {leaderPick === OTHER_LEADER && (
        <input autoFocus value={customLeader} onChange={e => setCustomLeader(e.target.value)} placeholder="Nome do líder"
          className="mt-2 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400" />
      )}
    </div>
  )

  const pendingItems = [
    checklist.financePending && `Financeiro: ${checklist.financeLabel}`,
  ].filter((x): x is string => !!x)
  // Cascata de cada tipo: isso tudo é feito sozinho ao concluir.
  const cascadeItems = (kind === 'definitivo' ? [
    checklist.activeRoom && `Sai da Hospedagem: ${checklist.activeRoom} fica livre`,
    checklist.units.length > 0 && `Sai de: ${checklist.units.join(', ')}`,
    checklist.leaderships.length > 0 && `Deixa de liderar: ${checklist.leaderships.join(', ')}`,
  ] : kind === 'desligamento_temporario' ? [
    'Sem taxa de ligação e sem os termos de obreiro ligado; o login vira só consulta',
    checklist.activeRoom && `Sai da Hospedagem: ${checklist.activeRoom} fica livre`,
    checklist.units.length > 0 && `Sai de: ${checklist.units.join(', ')} (volta se retornar no prazo)`,
    checklist.leaderships.length > 0 && `Deixa de liderar: ${checklist.leaderships.join(', ')} (volta se retornar no prazo)`,
    'Se não voltar até o fim do prazo, vira desligamento definitivo automaticamente',
  ] : [
    'Continua ligado: taxa de ligação, acesso, termos, equipe e liderança seguem como estão',
    checklist.activeRoom && (kindValue.keepRoom ? `Mantém o quarto: ${checklist.activeRoom}` : `Libera o quarto: ${checklist.activeRoom} fica livre`),
    'No fim do prazo, vira pendência do DH: registrar o retorno, prorrogar ou desligar',
  ]).filter((x): x is string => !!x)

  const confirmMessage = kind === 'definitivo'
    ? `Concluir o desligamento de ${fullName}? O acesso é encerrado na hora, a pessoa sai das escolas/ministérios e da hospedagem, e um termo é gerado.`
    : kind === 'desligamento_temporario'
    ? `Registrar o desligamento temporário de ${fullName} até ${kindValue.endsOn.split('-').reverse().join('/')}? A pessoa sai da hospedagem e da equipe e o login vira só consulta.`
    : `Registrar o afastamento de ${fullName} até ${kindValue.endsOn.split('-').reverse().join('/')}?`

  const confirmButton = (label: string, disabled: boolean) => (
    <ConfirmDialog variant={kind === 'afastamento' ? 'warning' : 'danger'} confirmLabel={label} onConfirm={conclude}
      message={confirmMessage}>
      <button type="button" disabled={disabled || isPending}
        className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-700 disabled:opacity-50">
        {isPending && <Loader2 className="size-4 animate-spin" />}
        {isPending ? 'Concluindo…' : label}
      </button>
    </ConfirmDialog>
  )

  return (
    <div className="space-y-3 rounded-xl border border-red-100 bg-white p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold text-gray-900">Desligamento e afastamento</h2>
        {request && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">{request.statusLabel}</span>}
      </div>

      {request ? (
        <TerminationSummary req={request} />
      ) : (
        <p className="text-xs text-gray-400">
          O caminho normal é a própria pessoa preencher o formulário: mande o link para {firstName} (ou o obreiro pede em Minha conta, ou o líder inicia no Quadro de Obreiros).
          Registrar direto daqui é para casos excepcionais.
        </p>
      )}

      {pendingItems.length > 0 && (
        <div className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 p-3">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-900"><AlertTriangle className="size-3.5" /> Pendências de saída (não impedem concluir)</p>
          {pendingItems.map(i => <p key={i} className="text-xs text-amber-800">• {i}</p>)}
        </div>
      )}

      {cascadeItems.length > 0 && (
        <div className="space-y-1 rounded-lg border border-gray-200 bg-gray-50 p-3">
          <p className="text-xs font-semibold text-gray-700">Ao concluir, automaticamente:</p>
          {cascadeItems.map(i => <p key={i} className="text-xs text-gray-600">• {i}</p>)}
        </div>
      )}

      {request?.status === 'aguardando_formulario' && (
        <TerminationFormLinkBox orgId={orgId} slug={slug} req={request} canFixIdentity />
      )}

      {request?.status === 'aguardando_dh' && (
        <div className="space-y-2">
          {kind !== 'definitivo' && <LeaveKindFields value={kindValue} onChange={setKindValue} fixedKind />}
          {request.origin === 'dh' && leaderPicker}
          <textarea value={reasonText} onChange={e => setReasonText(e.target.value)} rows={2} placeholder="Observação do DH (opcional, vai no termo)"
            className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-200" />
          {confirmButton(kind === 'definitivo' ? 'Concluir desligamento' : `Registrar ${kindLabel.toLowerCase()}`, false)}
        </div>
      )}

      {request && request.status !== 'aguardando_dh' && !direct && (
        <button type="button" onClick={() => setDirect(true)} className="text-xs font-medium text-red-700 underline">
          Concluir agora, sem esperar {request.status === 'aguardando_lider' ? 'o líder' : 'o formulário'}
        </button>
      )}

      {!request && !direct && !linkMode && (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setLinkMode(true)}
            className="flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-700">
            <Link2 size={15} /> Enviar link para {firstName} preencher
          </button>
          <button type="button" onClick={() => setDirect(true)}
            className="flex items-center gap-2 rounded-lg border border-red-200 px-4 py-2 text-sm font-medium text-red-600 transition-colors hover:bg-red-50">
            <UserX size={15} /> Desligar ou afastar direto
          </button>
        </div>
      )}

      {linkMode && (
        <div className="space-y-3">
          <p className="text-xs text-gray-500">
            {firstName} recebe um link pessoal: confirma o CPF ou a data de nascimento, preenche o formulário
            {kind === 'definitivo' ? ' e, na mesma tela, a entrevista de saída' : ''}. Depois o pedido vem direto para você concluir. O líder da unidade só é avisado.
          </p>
          <LeaveKindFields value={kindValue} onChange={setKindValue} />
          {needsIdentity && (
            <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3">
              <p className="text-xs text-amber-800">A ficha de {firstName} não tem CPF nem data de nascimento. Informe um deles: é o que garante que só {firstName} consiga abrir o link (fica salvo na ficha).</p>
              <div className="flex flex-wrap gap-2">
                <input value={cpf} onChange={e => setCpf(e.target.value)} inputMode="numeric" placeholder="CPF"
                  className="w-40 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm" />
                <input type="date" value={birth} onChange={e => setBirth(e.target.value)} aria-label="Data de nascimento"
                  className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm" />
              </div>
            </div>
          )}
          <div className="flex gap-2">
            <button type="button" onClick={() => setLinkMode(false)} className="rounded-lg border border-gray-200 px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50">Voltar</button>
            <button type="button" onClick={generateLink} disabled={isPending || (needsIdentity && !cpf.trim() && !birth)}
              className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-700 disabled:opacity-50">
              {isPending && <Loader2 className="size-4 animate-spin" />}
              {isPending ? 'Gerando…' : 'Gerar link'}
            </button>
          </div>
        </div>
      )}

      {direct && (
        <div className="space-y-3">
          <LeaveKindFields value={kindValue} onChange={setKindValue} fixedKind={!!request} />
          {!useRequestForm && (
            <>
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-500">Motivo *</label>
                <select value={reasonCategory} onChange={e => setReasonCategory(e.target.value)}
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400">
                  <option value="">Selecionar motivo...</option>
                  {Object.entries(TERMINATION_REASON_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </div>
              {leaderPicker}
              <label className="flex cursor-pointer items-center gap-2 text-sm text-gray-700">
                <input type="checkbox" checked={hadPriorConversation} onChange={e => setHadPriorConversation(e.target.checked)} className="rounded border-gray-300" />
                Houve conversa prévia com a liderança
              </label>
            </>
          )}
          <textarea value={reasonText} onChange={e => setReasonText(e.target.value)} rows={3}
            placeholder={useRequestForm ? 'Observação do DH (opcional, vai no termo)' : 'Detalhes (opcional)'}
            className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400" />
          <div className="flex gap-2">
            <button type="button" onClick={() => setDirect(false)} className="rounded-lg border border-gray-200 px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50">Voltar</button>
            {confirmButton(kind === 'definitivo' ? 'Concluir desligamento' : `Registrar ${kindLabel.toLowerCase()}`, !useRequestForm && !reasonCategory)}
          </div>
        </div>
      )}

      {request && (
        <ConfirmDialog variant="warning" message={`Cancelar o processo (${request.kindLabel.toLowerCase()}) de ${fullName}? A pessoa continua servindo normalmente.`}
          confirmLabel="Cancelar processo"
          onConfirm={async () => {
            const res = await cancelarDesligamento(orgId, slug, request.id, 'Cancelado pelo DH')
            if ('error' in res) toast.error(res.error); else { toast.success('Processo cancelado.'); router.refresh() }
          }}>
          <button type="button" className="block text-xs text-gray-400 underline hover:text-gray-600">Cancelar processo</button>
        </ConfirmDialog>
      )}
    </div>
  )
}
