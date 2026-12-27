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
export const OBREIRO_STAGE_LABELS = ['Pré-inscrição', 'Formulário enviado', 'Recomendação do pastor', 'Recomendação do amigo', 'Verificação de antecedentes', 'Hospedagem', 'Aprovado']

export const AMIGO_STAGE = 'Recomendação do amigo'

export function obreiroStagesFrom(f: {
  /** A instituição pede recomendação de amigo? Se não, a etapa nem aparece. */
  amigoRequired: boolean
  formSubmitted: boolean
  pastorDone: boolean
  amigoDone: boolean
  bgDone: boolean
  hospedagemDone: boolean
  approved: boolean
}): Stage[] {
  // Recomendação = respondida E conferida pelo DH. Quem foi aprovado antes
  // dessa regra não pode aparecer parado nessas etapas.
  const flags = [true, f.formSubmitted, f.pastorDone || f.approved, f.amigoDone || f.approved, f.bgDone, f.hospedagemDone, f.approved]
  return obreiroStagesFromFlags(flags, f.amigoRequired)
}

/** flags na ordem de OBREIRO_STAGE_LABELS. */
export function obreiroStagesFromFlags(flags: boolean[], amigoRequired: boolean): Stage[] {
  const steps = OBREIRO_STAGE_LABELS.map((label, i) => ({ label, done: flags[i] }))
    .filter(s => amigoRequired || s.label !== AMIGO_STAGE)
  return stagesFromFlags(steps.map(s => s.label), steps.map(s => s.done))
}

// Seção da tela da candidatura (formulario-obreiro/[id]) onde se resolve cada
// etapa — o "Detalhes →" do card leva direto pra ela.
export const OBREIRO_STAGE_ANCHOR: Record<string, string> = {
  'Recomendação do pastor': '#referencias',
  'Recomendação do amigo': '#referencias',
  'Verificação de antecedentes': '#antecedentes',
  'Hospedagem': '#hospitalidade',
}
