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
  if (schoolType === 'evento') {
    return [
      { href: `/${slug}/eventos/${classId}`, label: 'Painel', icon: 'geral' },
      { href: `${turma}/alunos`, label: 'Participantes', icon: 'alunos' },
      { href: `/${slug}/checkin/${classId}`, label: 'Check-in', icon: 'checkin' },
      { href: `/${slug}/escolas/${schoolId}/formulario-evento`, label: 'Formulário', icon: 'formulario' },
      { href: turma, label: 'Configurar', icon: 'configuracoes' },
    ]
  }
  return [
    { href: turma, label: 'Turma', icon: 'geral' },
    { href: `/${slug}/inscricoes?turma=${classId}`, label: 'Inscrições', icon: 'inscricoes' },
    { href: `${turma}/alunos`, label: 'Participantes', icon: 'alunos' },
    { href: `${turma}/presencas`, label: 'Presenças', icon: 'presencas' },
    { href: `${turma}/formulario`, label: 'Formulário', icon: 'formulario' },
  ]
}
