import { createAdminClient } from '@/lib/supabase/admin'
import { sendStaffLeaveEmail } from '@/lib/email/sendStaffLeaveEmail'
import { sendPushToUsers } from '@/lib/notifications/push'
import { endLeaveWithTermination } from './leave'
import { LEAVE_REMINDER_DAYS, addDaysIso, todayIso, fmtIsoDate, type LeaveKind } from './leavePolicy'

// Rotina diária (cron /api/cron/staff-leaves) do afastamento / desligamento
// temporário (lib/staff/leave):
//   • 15 dias antes do fim: lembrete por e-mail (+ push, que hoje só chega a
//     quem usa o app — quando o app sair, passa a valer sozinho);
//   • passou do fim sem retorno:
//       desligamento temporário → vira desligamento definitivo (termo, login
//         encerrado; volta só readmitindo) + aviso à pessoa;
//       afastamento → "vencido": pendência do DH (push p/ gestão) + aviso à pessoa.
// Idempotente: reminder_sent_at e o status impedem repetir.

type DueRow = { id: string; organization_id: string; person_id: string; kind: LeaveKind; ends_on: string }

type Contact = { name: string; email: string | null; userId: string | null; orgName: string; replyTo: string }

async function loadContact(db: ReturnType<typeof createAdminClient>, orgId: string, personId: string): Promise<Contact> {
  const [{ data: person }, { data: email }, { data: profile }, { data: org }] = await Promise.all([
    db.from('people').select('full_name').eq('id', personId).maybeSingle(),
    db.from('person_contacts').select('value').eq('person_id', personId).eq('type', 'email')
      .order('is_primary', { ascending: false }).limit(1).maybeSingle(),
    db.from('staff_profiles').select('user_id').eq('organization_id', orgId).eq('person_id', personId)
      .not('user_id', 'is', null).limit(1).maybeSingle(),
    db.from('organizations').select('name, email').eq('id', orgId).maybeSingle(),
  ])
  return {
    name: person?.full_name ?? 'Obreiro',
    email: email?.value ?? null,
    userId: profile?.user_id ?? null,
    orgName: org?.name ?? 'sua base',
    replyTo: org?.email || 'noreply@sisgomission.com',
  }
}

async function notifyPerson(c: Contact, row: DueRow, event: 'reminder' | 'ended', slug: string | null): Promise<boolean> {
  const date = fmtIsoDate(row.ends_on)
  const what = row.kind === 'afastamento' ? 'afastamento' : 'desligamento temporário'
  if (c.userId) {
    await sendPushToUsers([c.userId], {
      title: event === 'reminder' ? `Seu ${what} termina em ${date}` : `Seu ${what} terminou`,
      body: event === 'reminder'
        ? 'Converse com a sua liderança para combinar a sua volta.'
        : row.kind === 'afastamento'
        ? 'Converse com a sua liderança — o DH vai registrar o seu retorno.'
        : 'O desligamento passou a ser definitivo. Para voltar, fale com a liderança.',
      data: slug ? { url: `/${slug}/conta` } : undefined,
    }).catch(() => {})
  }
  if (!c.email) return true
  const res = await sendStaffLeaveEmail({
    to: c.email, recipientName: c.name, organizationName: c.orgName, organizationId: row.organization_id,
    replyTo: c.replyTo, kind: row.kind, event, endsOn: date,
  })
  // Cota de e-mail estourada: não marca como enviado — tenta de novo amanhã.
  return res.success || res.error !== 'quota_atingida'
}

export async function processStaffLeaves(): Promise<{ reminded: number; converted: number; expired: number; errors: string[] }> {
  const db = createAdminClient()
  const today = todayIso()
  const out = { reminded: 0, converted: 0, expired: 0, errors: [] as string[] }
  const slugs = new Map<string, string | null>()
  const slugOf = async (orgId: string) => {
    if (!slugs.has(orgId)) {
      const { data } = await db.from('organizations').select('slug').eq('id', orgId).maybeSingle()
      slugs.set(orgId, data?.slug ?? null)
    }
    return slugs.get(orgId) ?? null
  }

  // 1) Vencidos (fim antes de hoje — "até dd/mm" vale o dia inteiro).
  const { data: due } = await db.from('staff_leaves').select('id, organization_id, person_id, kind, ends_on')
    .eq('status', 'ativo').lt('ends_on', today)
  for (const row of (due ?? []) as DueRow[]) {
    try {
      const contact = await loadContact(db, row.organization_id, row.person_id)
      if (row.kind === 'desligamento_temporario') {
        await endLeaveWithTermination(row.organization_id, row.id, null)
        out.converted++
      } else {
        const now = new Date().toISOString()
        await db.from('staff_leaves').update({ status: 'vencido', expired_at: now, updated_at: now }).eq('id', row.id).eq('status', 'ativo')
        await db.from('notification_events').insert({
          event_type: 'staff_leave_expired',
          payload: {
            table_name: 'staff_leaves', operation: 'UPDATE', record_id: row.id, organization_id: row.organization_id,
            person_name: contact.name, new_status: 'vencido', ends_on: row.ends_on,
          },
        })
        out.expired++
      }
      await notifyPerson(contact, row, 'ended', await slugOf(row.organization_id))
    } catch (e) {
      out.errors.push(`${row.id}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  // 2) Lembrete: termina entre hoje e daqui a 15 dias, ainda sem lembrete.
  const { data: soon } = await db.from('staff_leaves').select('id, organization_id, person_id, kind, ends_on')
    .eq('status', 'ativo').is('reminder_sent_at', null)
    .gte('ends_on', today).lte('ends_on', addDaysIso(today, LEAVE_REMINDER_DAYS))
  for (const row of (soon ?? []) as DueRow[]) {
    try {
      const contact = await loadContact(db, row.organization_id, row.person_id)
      if (await notifyPerson(contact, row, 'reminder', await slugOf(row.organization_id))) {
        await db.from('staff_leaves').update({ reminder_sent_at: new Date().toISOString() }).eq('id', row.id)
        out.reminded++
      }
    } catch (e) {
      out.errors.push(`${row.id}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  return out
}
