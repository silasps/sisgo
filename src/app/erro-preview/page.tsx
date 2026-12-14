import type { Metadata } from 'next'
import Link from 'next/link'
import { ErrorScreen } from '@/components/ErrorScreen'

export const metadata: Metadata = { title: 'Pré-visualização da tela de erro — SISGO', robots: { index: false, follow: false } }

type Props = { searchParams: Promise<{ modo?: string }> }

// Pré-visualização da tela de erro (error.tsx / global-error.tsx) sem
// precisar provocar um erro de verdade. ?modo=sem-internet mostra o estado
// offline. Cada recarga sorteia outro versículo.
export default async function ErroPreviewPage({ searchParams }: Props) {
  const { modo } = await searchParams
  const offline = modo === 'sem-internet'
  const tab = (active: boolean) =>
    `rounded-full px-3 py-1 font-semibold transition-colors ${active ? 'bg-white text-[#15343B]' : 'text-white/80 hover:bg-white/10'}`
  return (
    <>
      <div className="fixed inset-x-0 top-0 z-50 flex flex-wrap items-center justify-center gap-2 bg-black/40 px-3 py-2 text-xs text-white backdrop-blur">
        <span className="text-white/60">Pré-visualização:</span>
        <Link href="/erro-preview" className={tab(!offline)}>Com erro</Link>
        <Link href="/erro-preview?modo=sem-internet" className={tab(offline)}>Sem internet</Link>
      </div>
      <ErrorScreen key={offline ? 'off' : 'on'} preview={offline ? 'offline' : 'online'} />
    </>
  )
}
