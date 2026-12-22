import { Sk } from '@/components/ui/Skeleton'

// Esqueleto da tela da candidatura. Sem ele, o clique em "Detalhes →" mostrava
// o esqueleto da LISTA de inscrições (loading.tsx do segmento acima).
export default function Loading() {
  return (
    <>
      <div className="bg-white border-b border-gray-100 px-4 sm:px-6 py-4">
        <div className="max-w-4xl xl:max-w-6xl mx-auto space-y-2">
          <Sk className="h-3 w-32" />
          <Sk className="h-6 w-56" />
          <Sk className="h-4 w-40" />
          <Sk className="h-3 w-64" />
        </div>
      </div>
      <main className="p-4 md:p-6 space-y-5 max-w-4xl xl:max-w-6xl mx-auto">
        {[...Array(4)].map((_, i) => <Sk key={i} className="h-32 rounded-xl" />)}
      </main>
    </>
  )
}
