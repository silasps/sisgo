'use client'

import { useEffect, useState } from 'react'
import Image from 'next/image'
import { WifiOff, RotateCw, Home, Globe } from 'lucide-react'
import { SisgoSymbol } from '@/components/marketing/SisgoWordmark'
import { MISSION_VERSES, type MissionVerse } from '@/lib/missionVerses'

type Props = {
  error?: Error & { digest?: string }
  /** Só para /erro-preview: força o estado e não recarrega sozinha. */
  preview?: 'online' | 'offline'
}

// Rostos de várias nações em volta do logo. Sem internet as fotos não
// carregam — cada uma some sozinha (onError) e fica só o logo (SVG inline).
const FACES_LEFT = ['people-africa', 'people-asia']
const FACES_RIGHT = ['people-india', 'people-arab']

function Face({ name, className }: { name: string; className: string }) {
  const [failed, setFailed] = useState(false)
  if (failed) return null
  return (
    <Image src={`/images/${name}.jpg`} alt="" width={48} height={48} sizes="48px" onError={() => setFailed(true)}
      className={`size-12 shrink-0 rounded-full object-cover ring-4 ring-[#15343B] ${className}`} />
  )
}

// "Início" de quem está dentro de uma base é o painel dela, não a landing.
// Páginas públicas da base (formulários, carteirinha…) voltam pra página da
// base; rotas de topo (login, superadmin…) pra própria raiz.
const PANEL_ROOTS = new Set(['superadmin', 'supervisor'])
const TOP_LEVEL = new Set(['api', 'auth', 'bases', 'cadastro', 'erro-preview', 'l', 'login', 'oportunidades', 'pricing', 'privacidade', 'verificar-cadastro'])
const PUBLIC_ORG_PAGES = new Set([
  'carteirinha', 'entrevista-saida', 'escola', 'formulario', 'formulario-obreiro', 'lavanderia',
  'pesquisa-hospitalidade', 'primeiro-acesso', 'privacidade', 'referencia', 'servir', 'verificar-email',
])
function homeHref(pathname: string) {
  const [first, second] = pathname.split('/').filter(Boolean)
  if (!first || TOP_LEVEL.has(first)) return '/'
  if (PANEL_ROOTS.has(first)) return `/${first}`
  return second && !PUBLIC_ORG_PAGES.has(second) ? `/${first}/dashboard` : `/${first}`
}

// Tela de erro do app inteiro (error.tsx / global-error.tsx), no lugar do
// "Application error: a client-side exception" cru do Next. Sem internet é
// o caso mais comum (chunk que não carrega): avisa e recarrega sozinha
// quando a conexão volta. Funciona offline: versículo vem do bundle e as
// fotos são só enfeite (somem se não carregarem).
export function ErrorScreen({ error, preview }: Props) {
  const [online, setOnline] = useState(preview !== 'offline')
  // Sorteado só no cliente: a tela também pode vir renderizada do servidor,
  // e um Math.random() no render quebraria a hidratação.
  const [verse, setVerse] = useState<MissionVerse | null>(null)

  useEffect(() => {
    setVerse(MISSION_VERSES[Math.floor(Math.random() * MISSION_VERSES.length)])
    if (preview) return
    setOnline(navigator.onLine)
    const goOffline = () => setOnline(false)
    // Voltou a conexão: recarrega a página inteira (reset() não resolve
    // chunk que falhou ao baixar).
    const goOnline = () => window.location.reload()
    window.addEventListener('offline', goOffline)
    window.addEventListener('online', goOnline)
    return () => {
      window.removeEventListener('offline', goOffline)
      window.removeEventListener('online', goOnline)
    }
  }, [preview])

  useEffect(() => {
    if (error) console.error(error)
  }, [error])

  return (
    <main className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-[#15343B] px-5 py-10 text-white">
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(47,160,155,0.25),transparent_60%)]" />
      <Globe aria-hidden strokeWidth={0.6} className="pointer-events-none absolute -bottom-40 -right-40 size-[34rem] text-white/[0.05]" />

      <section className="relative w-full max-w-lg text-center">
        <p className="mb-8 text-xs font-semibold tracking-[0.35em] text-teal-200/70">SISGO</p>

        <div className="mb-6 flex items-center justify-center">
          {FACES_LEFT.map((f, i) => <Face key={f} name={f} className={i === 0 ? 'opacity-70' : '-ml-3'} />)}
          <div className="relative z-10 -mx-3 flex size-[72px] shrink-0 items-center justify-center rounded-full bg-[#102a30] ring-4 ring-[#15343B]">
            <SisgoSymbol size={62} />
            {!online && (
              <span className="absolute -bottom-0.5 -right-0.5 flex size-6 items-center justify-center rounded-full bg-amber-400 ring-2 ring-[#15343B]">
                <WifiOff className="size-3.5 text-[#15343B]" strokeWidth={2.5} />
              </span>
            )}
          </div>
          {FACES_RIGHT.map((f, i) => <Face key={f} name={f} className={i === 1 ? '-ml-3 opacity-70' : ''} />)}
        </div>

        <h1 className="text-2xl font-semibold">
          {online ? 'Algo saiu do caminho' : 'Sem conexão no momento'}
        </h1>
        <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-teal-50/75">
          {online
            ? 'Essa tela não carregou como deveria. Tente de novo — se continuar, avise a equipe da base.'
            : 'Parece que a internet caiu. Assim que ela voltar, a página recarrega sozinha.'}
        </p>

        <figure className={`mt-8 rounded-2xl border border-white/10 bg-white/[0.06] px-6 py-5 text-left transition-opacity duration-500 ${verse ? 'opacity-100' : 'opacity-0'}`}>
          <blockquote className="font-serif text-[15px] italic leading-relaxed text-teal-50/90">
            &ldquo;{verse?.text}&rdquo;
          </blockquote>
          <figcaption className="mt-3 text-xs font-semibold tracking-wide text-teal-200/80">
            {verse?.reference} <span className="font-normal text-teal-200/50">· ARC</span>
          </figcaption>
        </figure>

        <div className="mt-8 flex flex-col items-center justify-center gap-2 sm:flex-row">
          <button type="button" onClick={() => window.location.reload()} disabled={!online}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-white px-5 py-2.5 text-sm font-semibold text-[#15343B] transition-colors hover:bg-teal-50 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto">
            <RotateCw className={`size-4 ${online ? '' : 'animate-spin'}`} />
            {online ? 'Tentar de novo' : 'Aguardando conexão…'}
          </button>
          {online && (
            // Navegação completa (não <Link>): sem depender do router que acabou de falhar.
            <button type="button" onClick={() => { window.location.href = homeHref(window.location.pathname) }}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-white/20 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-white/10 sm:w-auto">
              <Home className="size-4" /> Ir para o início
            </button>
          )}
        </div>

        {online && error?.digest && (
          <p className="mt-6 text-[11px] text-teal-100/40">Código para o suporte: {error.digest}</p>
        )}
      </section>
    </main>
  )
}
