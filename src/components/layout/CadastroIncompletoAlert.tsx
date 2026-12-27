'use client'

import { useEffect, useState } from 'react'
import Link from '@/components/ui/PrefetchLink'
import { usePathname } from 'next/navigation'
import { AlertTriangle, Loader2, X } from 'lucide-react'
import { PROFILE_COMPLETION_BLOCK_AFTER } from '@/lib/profile-completion'

// O mesmo aviso serve para o cadastro em rascunho e para documentos por assinar.
const VARIANTS = {
  cadastro: {
    dismissKey: 'sisgo:cadastro-incompleto-dismissed',
    title: 'Cadastro incompleto',
    blocking: 'Pra continuar usando o sistema, complete seu cadastro agora — é rápido.',
    body: 'Seu cadastro ainda não foi concluído. Você pode continuar usando o sistema por enquanto, mas complete assim que puder — dá pra fazer aos poucos, em várias visitas.',
    lastChance: 'Essa é a última vez que dá pra adiar — no próximo acesso, vamos pedir pra concluir o cadastro antes de continuar.',
    cta: 'Completar cadastro',
  },
  documentos: {
    dismissKey: 'sisgo:documentos-dismissed',
    title: 'Documentos para assinar',
    blocking: 'Para continuar usando o sistema, leia e assine os documentos da instituição.',
    body: 'A instituição tem documentos que você precisa ler e assinar. Pode deixar para depois, mas faça assim que puder.',
    lastChance: 'Esta é a última vez que dá para adiar. No próximo acesso, a assinatura vem antes de continuar.',
    cta: 'Ler e assinar',
  },
} as const

// Fechável até estourar PROFILE_COMPLETION_BLOCK_AFTER (a pessoa pode adiar e seguir usando o
// sistema), mas volta a aparecer a cada novo login/sessão — por isso
// sessionStorage só controla "já vi nesta sessão"; a contagem de quantas
// vezes já adiou (`skipsUsed`) vem do banco, vinculada à candidatura da
// pessoa (não ao navegador), pra não se perder ao trocar de dispositivo.
export function CadastroIncompletoAlert({ variant = 'cadastro', href, skipsUsed, onSkip }: {
  variant?: keyof typeof VARIANTS
  href: string
  skipsUsed: number
  onSkip: () => Promise<void>
}) {
  const t = VARIANTS[variant]
  const pathname = usePathname()
  const [visible, setVisible] = useState(false)
  const [navigating, setNavigating] = useState(false)

  const blocking = skipsUsed >= PROFILE_COMPLETION_BLOCK_AFTER

  useEffect(() => {
    if (!blocking) {
      try {
        if (sessionStorage.getItem(t.dismissKey) === '1') return
      } catch { /* sessionStorage indisponível — mostra normalmente */ }
    }
    setVisible(true)
  }, [blocking, t.dismissKey])

  // Chegou à tela de destino sem sair do sistema: o aviso já cumpriu o papel nesta sessão.
  useEffect(() => {
    if (!pathname.startsWith(href)) return
    setNavigating(false)
    if (blocking) return
    try { sessionStorage.setItem(t.dismissKey, '1') } catch { /* ok ignorar */ }
    setVisible(false)
  }, [pathname, href, blocking, t.dismissKey])

  function dismiss() {
    try { sessionStorage.setItem(t.dismissKey, '1') } catch { /* ok ignorar */ }
    setVisible(false)
    void onSkip()
  }

  // Na própria tela de destino o aviso cobriria o que a pessoa veio fazer.
  if (!visible || pathname.startsWith(href)) return null

  const lastChance = !blocking && skipsUsed === PROFILE_COMPLETION_BLOCK_AFTER - 1

  return (
    <div className="fixed inset-0 z-[9998] flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-sm bg-white rounded-xl shadow-xl p-6 relative">
        {!blocking && (
          <button
            type="button"
            onClick={dismiss}
            aria-label="Fechar"
            className="absolute top-3 right-3 p-1 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100"
          >
            <X className="size-4" />
          </button>
        )}
        <div className="flex items-center gap-2 text-amber-600 mb-2">
          <AlertTriangle className="size-5" />
          <h2 className="font-semibold text-gray-900">{t.title}</h2>
        </div>
        <p className="text-sm text-gray-600 mb-4">
          {blocking ? t.blocking : t.body}
        </p>
        {lastChance && (
          <p className="text-xs text-amber-600 mb-4">
            {t.lastChance}
          </p>
        )}
        <div className="flex gap-2">
          <Link
            href={href}
            onClick={() => setNavigating(true)}
            className={`flex-1 flex items-center justify-center gap-2 text-center px-4 py-2 bg-brand-500 text-white text-sm font-medium rounded-lg transition-colors ${
              navigating ? 'opacity-80 pointer-events-none' : 'hover:bg-brand-600'
            }`}
          >
            {navigating ? (
              <>
                <Loader2 className="size-4 animate-spin" /> Redirecionando...
              </>
            ) : (
              t.cta
            )}
          </Link>
          {!blocking && (
            <button
              type="button"
              onClick={dismiss}
              className="px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50 rounded-lg"
            >
              Depois
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
