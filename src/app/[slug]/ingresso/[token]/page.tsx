import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import QRCode from 'qrcode'
import { CheckCircle2, AlertTriangle, XCircle, CalendarDays, MapPin, BedDouble } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { canCheckInClass } from '@/lib/events/checkinAccess'
import { checkinDay, checkinModeFor, eventDatesLabel, ticketPageUrl } from '@/lib/events/tickets'
import { readEventData } from '@/lib/school/eventForm'
import type { FormConfig } from '@/lib/school/formConfig'
import { SubmitButton } from '@/components/ui/SubmitButton'
import { checkinPeloIngresso } from '../../(admin)/checkin/actions'

export const metadata: Metadata = { title: 'Ingresso', robots: { index: false, follow: false } }

type Props = {
  params: Promise<{ slug: string; token: string }>
  searchParams: Promise<{ checkin?: string; at?: string; by?: string; msg?: string }>
}

const CATEGORY_LABEL: Record<string, string> = {
  masculina: 'Quarto masculino', feminina: 'Quarto feminino', casal: 'Quarto de casal', familia: 'Quarto de família',
}

function timeLabel(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
}

// Ingresso do participante (o QR guarda esta URL). Sem dados sensíveis: nome,
// evento, acomodação e quarto. Quem é da equipe e está logado vê o botão de
// check-in — dá para fazer o check-in até com a câmera comum do celular.
export default async function IngressoPage({ params, searchParams }: Props) {
  const { slug, token } = await params
  const sp = await searchParams
  if (!/^[A-Za-z0-9_-]{12,64}$/.test(token)) notFound()
  const db = createAdminClient()
  const { data: ticket } = await db.from('event_tickets')
    .select('id, class_id, application_id, person_id, holder_name, revoked_at, organization_id, organizations(slug, name)')
    .eq('token', token).maybeSingle()
  const org = ticket?.organizations as unknown as { slug: string; name: string } | null
  if (!ticket || !org || org.slug !== slug) notFound()

  const [{ data: turma }, { data: app }] = await Promise.all([
    db.from('school_classes').select('id, name, starts_at, ends_at, location, form_config, schools(name, form_config, hero_image_url)').eq('id', ticket.class_id).single(),
    db.from('school_applications').select('id, group_id, group_role, form_data').eq('id', ticket.application_id).maybeSingle(),
  ])
  if (!turma) notFound()
  const school = turma.schools as unknown as { name: string; form_config: FormConfig | null; hero_image_url: string | null }
  const mode = checkinModeFor(school.form_config, turma.form_config as FormConfig | null)
  const day = checkinDay(mode, turma.starts_at)
  const fd = (app?.form_data ?? {}) as Record<string, unknown>
  const s4 = (fd.s4 as Record<string, string> | undefined) ?? {}
  const ev = readEventData(fd)

  const [{ data: checkin }, { data: allocation }, familyRes] = await Promise.all([
    db.from('event_checkins').select('checked_in_at').eq('ticket_id', ticket.id).eq('day', day).maybeSingle(),
    ticket.person_id
      ? db.from('room_allocations').select('check_in, check_out, rooms(name)').eq('person_id', ticket.person_id)
        .in('status', ['confirmada', 'checkin']).lte('check_in', turma.ends_at ?? '9999-12-31').gte('check_out', turma.starts_at ?? '0001-01-01')
        .order('check_in').limit(1).maybeSingle()
      : Promise.resolve({ data: null }),
    app?.group_id
      ? db.from('school_applications').select('id').eq('group_id', app.group_id)
      : Promise.resolve({ data: null }),
  ])
  const familyAppIds = ((familyRes.data ?? []) as { id: string }[]).map(r => r.id).filter(id => id !== ticket.application_id)
  const { data: familyTickets } = familyAppIds.length
    ? await db.from('event_tickets').select('token, holder_name, revoked_at').in('application_id', familyAppIds).order('holder_name')
    : { data: [] as { token: string; holder_name: string; revoked_at: string | null }[] }
  const roomName = (allocation as unknown as { rooms: { name: string } | null } | null)?.rooms?.name ?? null

  // Equipe logada: botão de check-in.
  let canCheckin = false
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (user) {
    const { role, preview } = await getCurrentOrganizationRole(supabase, user.id, ticket.organization_id)
    canCheckin = await canCheckInClass(db, { userId: user.id, orgId: ticket.organization_id, role, preview }, ticket.class_id)
  }

  const qr = ticket.revoked_at ? null : await QRCode.toDataURL(ticketPageUrl(slug, token), { width: 640, margin: 2 })
  const accommodation = ev?.hospedagem === 'sem' ? 'Sem hospedagem' : (s4.categoria_hospedagem ? CATEGORY_LABEL[s4.categoria_hospedagem] : null)
  const action = checkinPeloIngresso.bind(null, slug, token)

  return (
    <main className="min-h-screen bg-gray-100 px-4 py-6">
      <div className="mx-auto max-w-md space-y-4">
        {canCheckin && (
          <div className="rounded-2xl bg-white p-4 shadow-sm border border-brand-200 space-y-3">
            <p className="text-xs font-bold uppercase tracking-wide text-brand-700">Você é da equipe deste evento</p>
            {sp.checkin === 'ok' && (
              <p className="flex items-center gap-2 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white"><CheckCircle2 className="size-5" /> Check-in feito: {ticket.holder_name}</p>
            )}
            {sp.checkin === 'repeat' && (
              <p className="flex items-center gap-2 rounded-lg bg-amber-400 px-3 py-2 text-sm font-semibold text-amber-950"><AlertTriangle className="size-5" /> Já tinha feito check-in{sp.at ? ` (${timeLabel(sp.at)})` : ''}{sp.by ? `, por ${sp.by}` : ''}</p>
            )}
            {sp.checkin === 'invalid' && (
              <p className="flex items-center gap-2 rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white"><XCircle className="size-5" /> {sp.msg ?? 'Ingresso inválido.'}</p>
            )}
            {!sp.checkin && !checkin && !ticket.revoked_at && (
              <form action={action}>
                <SubmitButton pendingText="Registrando…" className="w-full rounded-xl bg-emerald-600 px-4 py-3 text-base font-semibold text-white hover:bg-emerald-700">
                  Fazer check-in de {ticket.holder_name.split(' ')[0]}
                </SubmitButton>
              </form>
            )}
            <Link href={`/${slug}/checkin/${ticket.class_id}`} className="block text-center text-xs font-semibold text-brand-600 hover:text-brand-800">Abrir o leitor de QR deste evento →</Link>
          </div>
        )}

        <div className="overflow-hidden rounded-2xl bg-white shadow-sm">
          {school.hero_image_url && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={school.hero_image_url} alt="" className="h-32 w-full object-cover" />
          )}
          <div className="p-5 text-center">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">{org.name}</p>
            <h1 className="mt-1 text-lg font-bold text-gray-900">{school.name}</h1>
            {turma.name && <p className="text-sm text-gray-600">{turma.name}</p>}
          </div>
          <div className="border-t border-dashed border-gray-300 px-5 py-6 text-center">
            {ticket.revoked_at ? (
              <div className="rounded-xl bg-red-50 p-6 text-red-700">
                <XCircle className="mx-auto size-10" />
                <p className="mt-2 font-semibold">Ingresso cancelado</p>
                <p className="text-sm">Fale com a organização do evento se acha que isso é um engano.</p>
              </div>
            ) : (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={qr!} alt="QR Code do ingresso" className="mx-auto w-64 max-w-full" />
                <p className="mt-3 text-xl font-bold text-gray-900">{ticket.holder_name}</p>
                {checkin
                  ? <p className="mt-1 inline-flex items-center gap-1 text-sm font-medium text-emerald-700"><CheckCircle2 className="size-4" /> Check-in feito em {timeLabel(checkin.checked_in_at)}</p>
                  : <p className="mt-1 text-sm text-gray-500">Mostre este QR Code na chegada.</p>}
              </>
            )}
          </div>
          <div className="space-y-2 border-t border-gray-100 px-5 py-4 text-sm text-gray-700">
            {eventDatesLabel(turma.starts_at, turma.ends_at) && (
              <p className="flex items-center gap-2"><CalendarDays className="size-4 text-gray-400" /> {eventDatesLabel(turma.starts_at, turma.ends_at)}</p>
            )}
            {turma.location && <p className="flex items-center gap-2"><MapPin className="size-4 text-gray-400" /> {turma.location}</p>}
            {(accommodation || roomName) && (
              <p className="flex items-center gap-2"><BedDouble className="size-4 text-gray-400" /> {[accommodation, roomName ? `Quarto ${roomName}` : null].filter(Boolean).join(' · ')}</p>
            )}
          </div>
        </div>

        {(familyTickets ?? []).length > 0 && (
          <div className="rounded-2xl bg-white p-4 shadow-sm">
            <p className="text-sm font-semibold text-gray-900 mb-2">Ingressos da família</p>
            <ul className="divide-y divide-gray-100">
              {(familyTickets ?? []).map(f => (
                <li key={f.token} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <span className="text-gray-800">{f.holder_name}</span>
                  {f.revoked_at
                    ? <span className="text-xs text-red-600">cancelado</span>
                    : <Link href={`/${slug}/ingresso/${f.token}`} className="text-xs font-semibold text-brand-600 hover:text-brand-800">Ver QR Code →</Link>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </main>
  )
}
