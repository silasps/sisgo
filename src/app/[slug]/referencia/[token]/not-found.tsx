import { Link2Off } from 'lucide-react'

// Link que não existe mais. Inclui as trocas de pessoa feitas antes de o
// sistema guardar os links trocados (ver findReplacedReference).
export default function ReferenciaNotFound() {
  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-6">
      <div className="bg-white rounded-2xl shadow p-10 max-w-md text-center">
        <Link2Off className="size-12 mx-auto mb-4 text-gray-500" />
        <h1 className="text-xl font-bold text-gray-900 mb-2">Este link não vale mais</h1>
        <p className="text-gray-600 text-sm">
          O pedido de recomendação pode ter sido passado para outra pessoa. Nesse caso, você não precisa fazer nada.
          Se ainda espera responder, peça um link novo a quem enviou este.
        </p>
      </div>
    </div>
  )
}
