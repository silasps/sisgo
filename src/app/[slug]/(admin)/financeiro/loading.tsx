import { SkTable } from '@/components/ui/Skeleton'

export default function Loading() {
  return (
    <>
      <div className="p-4 md:p-6"><SkTable rows={8} cols={5} /></div>
    </>
  )
}
