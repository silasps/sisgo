import { SkHeader, Sk } from '@/components/ui/Skeleton'

export default function Loading() {
  return (
    <>
      <SkHeader />
      <div className="max-w-3xl space-y-3 p-4 md:p-6">
        {[1, 2, 3, 4].map(i => (
          <div key={i} className="space-y-3 rounded-xl border border-gray-200 bg-white p-5">
            <Sk className="h-5 w-56" />
            <Sk className="h-4 w-full" />
          </div>
        ))}
      </div>
    </>
  )
}
