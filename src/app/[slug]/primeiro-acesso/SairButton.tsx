'use client'

import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'

// Saída do primeiro acesso: sem isso, quem não conseguia trocar a senha ficava
// preso aqui (o login manda direto de volta para esta tela).
export function SairButton() {
  const [pending, setPending] = useState(false)
  return (
    <button type="button" disabled={pending}
      onClick={async () => { setPending(true); await createClient().auth.signOut(); window.location.href = '/login' }}
      className="mx-auto mt-4 flex items-center gap-1.5 text-xs text-gray-400 underline hover:text-gray-600 disabled:opacity-60">
      {pending && <Loader2 className="size-3 animate-spin" />}
      {pending ? 'Saindo…' : 'Sair e entrar com outra conta'}
    </button>
  )
}
