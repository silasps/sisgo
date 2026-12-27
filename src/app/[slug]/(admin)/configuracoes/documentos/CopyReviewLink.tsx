'use client'

import { useState } from 'react'
import { Check, Copy } from 'lucide-react'

export function CopyReviewLink({ path }: { path: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  return (
    <div>
      <button type="button" className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-brand-50 px-4 text-sm font-medium text-brand-700 hover:bg-brand-100"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(`${window.location.origin}${path}`)
            setState('copied')
            setTimeout(() => setState('idle'), 2000)
          } catch { setState('failed') }
        }}>
        {state === 'copied' ? <><Check className="size-4" aria-hidden /> Link copiado</> : <><Copy className="size-4" aria-hidden /> Copiar link</>}
      </button>
      {state === 'failed' && <p role="alert" className="mt-1 text-xs text-red-700">Não deu para copiar. Abra o link e copie o endereço.</p>}
    </div>
  )
}
