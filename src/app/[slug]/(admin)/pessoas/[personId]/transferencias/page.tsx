import { redirect } from 'next/navigation'

// A aba virou "Histórico" (linha do tempo completa + movimentações).
export default async function TransferenciasRedirect({ params }: { params: Promise<{ slug: string; personId: string }> }) {
  const { slug, personId } = await params
  redirect(`/${slug}/pessoas/${personId}/historico`)
}
