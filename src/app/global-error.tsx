'use client'

import './globals.css'
import { ErrorScreen } from '@/components/ErrorScreen'

// Erro no próprio layout raiz: substitui o documento inteiro, por isso tem
// <html>/<body> e importa o CSS global. Ver ErrorScreen.
export default function GlobalError({ error }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="pt-BR">
      <body>
        <ErrorScreen error={error} />
      </body>
    </html>
  )
}
