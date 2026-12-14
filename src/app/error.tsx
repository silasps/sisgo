'use client'

import { ErrorScreen } from '@/components/ErrorScreen'

// Erro em qualquer página/layout abaixo do layout raiz (inclui ficar sem
// internet no meio do uso). Ver ErrorScreen.
export default function Error({ error }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorScreen error={error} />
}
