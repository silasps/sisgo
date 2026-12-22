export type Stage = { label: string; status: 'done' | 'current' | 'pending' }

// flags[i] = etapa i já está concluída. Assume ordem monotônica (uma etapa
// só é considerada concluída se todas as anteriores também estão).
export function stagesFromFlags(labels: string[], flags: boolean[]): Stage[] {
  const firstPending = flags.findIndex(f => !f)
  return labels.map((label, i) => {
    if (firstPending === -1 || i < firstPending) return { label, status: 'done' as const }
    if (i === firstPending) return { label, status: 'current' as const }
    return { label, status: 'pending' as const }
  })
}

// Etapas do processo de obreiro — compartilhadas entre o card em /inscricoes
// e "Candidatos em andamento" no Quadro de Obreiros (lib/staff/unitCandidates),
// pra as duas telas contarem a mesma história.
export const OBREIRO_STAGE_LABELS = ['Pré-inscrição', 'Formulário enviado', 'Recomendação do pastor', 'Verificação de antecedentes', 'Hospedagem', 'Aprovado']

export function obreiroStagesFrom(f: {
  formSubmitted: boolean
  pastorDone: boolean
  bgDone: boolean
  hospedagemDone: boolean
  approved: boolean
}): Stage[] {
  return stagesFromFlags(OBREIRO_STAGE_LABELS, [true, f.formSubmitted, f.pastorDone, f.bgDone, f.hospedagemDone, f.approved])
}

// Seção da tela da candidatura (formulario-obreiro/[id]) onde se resolve cada
// etapa — o "Detalhes →" do card leva direto pra ela.
export const OBREIRO_STAGE_ANCHOR: Record<string, string> = {
  'Recomendação do pastor': '#referencias',
  'Verificação de antecedentes': '#antecedentes',
  'Hospedagem': '#hospitalidade',
}
