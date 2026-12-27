// Abas de uma turma (ou edição de evento) — as mesmas onde quer que a turma
// apareça (layout da turma e painel do evento). Cada aba aponta para a tela
// que já faz aquilo: Inscrições é a lista geral já filtrada na turma, não
// uma tela nova (uma finalidade, uma tela; vários caminhos até ela).

export type ClassTab = {
  href: string
  label: string
  icon?: 'geral' | 'inscricoes' | 'alunos' | 'presencas' | 'checkin' | 'formulario' | 'configuracoes'
}

export function classTabs(slug: string, schoolId: string, classId: string, schoolType: string | null | undefined): ClassTab[] {
  const turma = `/${slug}/escolas/${schoolId}/turmas/${classId}`
  if (schoolType === 'evento') return eventTabs(slug, classId)
  return [
    { href: turma, label: 'Turma', icon: 'geral' },
    { href: `/${slug}/inscricoes?turma=${classId}`, label: 'Inscrições', icon: 'inscricoes' },
    { href: `${turma}/alunos`, label: 'Participantes', icon: 'alunos' },
    { href: `${turma}/presencas`, label: 'Presenças', icon: 'presencas' },
    { href: `${turma}/formulario`, label: 'Formulário', icon: 'formulario' },
  ]
}

/**
 * Abas de um evento (edição): tudo mora em /eventos/[classId] — evento é
 * área própria, não uma turma de escola. Check-in é a tela do leitor
 * (também usada pelo credenciador), fora do layout do evento.
 */
export function eventTabs(slug: string, classId: string): ClassTab[] {
  const ev = `/${slug}/eventos/${classId}`
  return [
    { href: ev, label: 'Painel', icon: 'geral' },
    { href: `${ev}/participantes`, label: 'Participantes', icon: 'alunos' },
    { href: `/${slug}/checkin/${classId}`, label: 'Check-in', icon: 'checkin' },
    { href: `${ev}/formulario`, label: 'Formulário', icon: 'formulario' },
    { href: `${ev}/configurar`, label: 'Configurar', icon: 'configuracoes' },
  ]
}
