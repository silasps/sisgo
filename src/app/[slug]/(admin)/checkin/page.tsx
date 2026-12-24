import { redirect } from 'next/navigation'

type Props = { params: Promise<{ slug: string }> }

// A lista de eventos para check-in virou parte de /eventos (uma tela por
// finalidade): lá cada evento tem o botão Check-in, e quem só credencia vê
// só os eventos em que foi marcado — com um só, cai direto no leitor.
// Mantido para links e favoritos antigos; o leitor continua em /checkin/[classId].
export default async function CheckinIndexPage({ params }: Props) {
  const { slug } = await params
  redirect(`/${slug}/eventos`)
}
