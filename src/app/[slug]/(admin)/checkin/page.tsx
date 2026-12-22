import { notFound, redirect } from 'next/navigation'
import Link from '@/components/ui/PrefetchLink'
import { QrCode } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { listCheckinClasses } from '@/lib/events/checkinAccess'
import { eventDatesLabel } from '@/lib/events/tickets'

type Props = { params: Promise<{ slug: string }> }

// Eventos de hoje e dos próximos dias em que a pessoa pode ler ingressos.
// Com um só, vai direto para o leitor (caso comum do credenciador).
export default async function CheckinIndexPage({ params }: Props) {
  const { slug } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) notFound()
  const db = createAdminClient()
  const { data: org } = await db.from('organizations').select('id').eq('slug', slug).maybeSingle()
  if (!org) notFound()
  const { role, preview } = await getCurrentOrganizationRole(supabase, user.id, org.id)
  const classes = await listCheckinClasses(db, { userId: user.id, orgId: org.id, role, preview })
  if (classes.length === 1) redirect(`/${slug}/checkin/${classes[0].id}`)

  return (
    <main className="p-4 md:p-6 max-w-2xl mx-auto space-y-4">
      <div>
        <h1 className="text-xl font-bold text-gray-900">Check-in de eventos</h1>
        <p className="text-sm text-gray-500 mt-1">Escolha o evento para abrir o leitor de QR Code.</p>
      </div>
      {classes.length === 0 ? (
        <p className="text-sm text-gray-500 bg-white rounded-xl border border-gray-200 p-5">
          Nenhum evento acontecendo agora ou nos próximos dias em que você possa fazer check-in.
        </p>
      ) : (
        <ul className="space-y-2">
          {classes.map(c => (
            <li key={c.id}>
              <Link href={`/${slug}/checkin/${c.id}`} className="flex items-center gap-3 bg-white rounded-xl border border-gray-200 p-4 hover:border-brand-300 hover:bg-brand-50/40">
                <QrCode className="size-6 text-brand-600 shrink-0" />
                <div className="min-w-0">
                  <p className="font-semibold text-gray-900 truncate">{c.school_name} — {c.name}</p>
                  <p className="text-xs text-gray-500">{[eventDatesLabel(c.starts_at, c.ends_at), c.location].filter(Boolean).join(' · ')}</p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}
