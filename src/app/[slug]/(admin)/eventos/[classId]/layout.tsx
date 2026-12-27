import { Header } from '@/components/layout/Header'
import { WorkspaceTabBar } from '@/components/layout/WorkspaceTabBar'
import { eventTabs } from '@/lib/classTabs'
import { loadEventArea } from '@/lib/events/eventArea'

type Props = {
  children: React.ReactNode
  params: Promise<{ slug: string; classId: string }>
}

// Área do evento: nome no topo, "Eventos" na trilha e só as abas do evento
// (Painel, Participantes, Check-in, Formulário, Configurar) — nada de abas de
// escola. O acesso é conferido aqui (lib/events/eventArea.ts).
export default async function EventoLayout({ children, params }: Props) {
  const { slug, classId } = await params
  const area = await loadEventArea(slug, classId)
  return (
    <>
      <Header title={area.title} trail={[{ label: 'Eventos', href: `/${slug}/eventos?todos=1` }]} />
      <WorkspaceTabBar tabs={eventTabs(slug, classId).filter(t => area.canConfigure || !t.href.endsWith('/formulario'))} />
      {children}
    </>
  )
}
