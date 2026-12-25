import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { Header } from '@/components/layout/Header'
import { WorkspaceTabBar } from '@/components/layout/WorkspaceTabBar'
import { notFound, redirect } from 'next/navigation'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { PROFILE_ROLES, HEALTH_ROLES, MANAGEMENT_ROLES, canSeePersonSummary } from '@/lib/auth/permissions'
import { requestEmergencyAccess } from './emergencia/actions'
import { REASON_LABELS } from './emergencia/constants'
import { EmergencyRequestForm } from './emergencia/EmergencyRequestForm'
import { AlertTriangle, FileText } from 'lucide-react'
import Link from '@/components/ui/PrefetchLink'
import { getTerminationStatus } from '@/lib/staff/termination'
import { getOpenLeave } from '@/lib/staff/leave'
import { fmtIsoDate } from '@/lib/staff/leavePolicy'

type Props = {
  children: React.ReactNode
  params: Promise<{ slug: string; personId: string }>
}

const LIDERANCA_ROLES = ['lider_ministerio', 'lider_eted']

export default async function PessoaWorkspaceLayout({ children, params }: Props) {
  const { slug, personId } = await params
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: org } = await supabase.from('organizations').select('id').eq('slug', slug).single()
  if (!org) notFound()

  const db = createAdminClient()
  // Papel e pessoa não dependem um do outro.
  const [{ role, accumulatedRoles, extraRoles }, { data: person }] = await Promise.all([
    getCurrentOrganizationRole(supabase, user.id, org.id),
    db.from('people').select('id, full_name').eq('id', personId).eq('organization_id', org.id).single(),
  ])
  if (!person) notFound()

  if (!PROFILE_ROLES.includes(role as never)) {
    // Hospitalidade não tem acesso ao perfil completo, só à aba de
    // Hospedagem (onde a pessoa está hospedada) — sem tab bar, é a única
    // tela que esse papel pode abrir.
    if (role === 'hospitalidade') {
      return (
        <>
          <Header title={person.full_name} backHref={`/${slug}/pessoas`} />
          {children}
        </>
      )
    }

    // Sem acesso ao perfil completo (isso é do DH) — só líder de
    // ministério/escola pode abrir um acesso de emergência limitado;
    // qualquer outro papel continua barrado, como já era.
    if (!LIDERANCA_ROLES.includes(role)) redirect(`/${slug}/pessoas`)

    const { data: activeGrant } = await db
      .from('person_emergency_access')
      .select('id, reason_category, reason_text, granted_at, expires_at')
      .eq('organization_id', org.id)
      .eq('person_id', personId)
      .eq('requested_by', user.id)
      .is('revoked_at', null)
      .gt('expires_at', new Date().toISOString())
      .order('granted_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (!activeGrant) {
      return (
        <>
          <Header title={person.full_name} backHref={`/${slug}/pessoas`} />
          <EmergencyRequestForm
            personName={person.full_name}
            action={requestEmergencyAccess.bind(null, personId, org.id, slug)}
          />
        </>
      )
    }

    const [{ data: contacts }, { data: docs }] = await Promise.all([
      db.from('person_contacts').select('type, value').eq('person_id', personId),
      db.from('person_documents').select('type, number').eq('person_id', personId),
    ])
    const expiresLabel = new Date(activeGrant.expires_at).toLocaleString('pt-BR')

    return (
      <>
        <Header title={person.full_name} backHref={`/${slug}/pessoas`} />
        <main className="p-4 md:p-6 max-w-2xl space-y-4">
          <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 flex items-start gap-3">
            <AlertTriangle className="size-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="text-sm text-amber-900">
              <p className="font-semibold">Acesso de emergência ativo até {expiresLabel}</p>
              <p className="text-amber-800 mt-0.5">
                Motivo: {REASON_LABELS[activeGrant.reason_category] ?? activeGrant.reason_category} — &ldquo;{activeGrant.reason_text}&rdquo;
              </p>
            </div>
          </div>
          <div className="rounded-xl border border-gray-200 bg-white p-5 space-y-2">
            <h2 className="text-sm font-semibold text-gray-700 mb-2">Dados de contato</h2>
            {(contacts ?? []).length === 0 && (docs ?? []).length === 0 && (
              <p className="text-sm text-gray-400">Nenhum contato ou documento cadastrado.</p>
            )}
            {(contacts ?? []).map((c, i) => (
              <p key={i} className="text-sm text-gray-700"><span className="text-gray-400">{c.type}:</span> {c.value}</p>
            ))}
            {(docs ?? []).map((d, i) => (
              <p key={i} className="text-sm text-gray-700"><span className="text-gray-400">{d.type}:</span> {d.number}</p>
            ))}
          </div>
        </main>
      </>
    )
  }

  type SchoolLinkRaw = { role: string; schools: { name: string } | null }
  type MinistryLinkRaw = { ministry_roles: { name: string } | null; ministries: { name: string } | null }
  const [{ data: schoolLinksRaw }, { data: ministryLinksRaw }, termination, leave] = await Promise.all([
    db.from('school_staff').select('role, schools(name)').eq('person_id', personId).eq('active', true),
    db.from('ministry_members').select('ministry_roles(name), ministries(name)').eq('person_id', personId).eq('active', true),
    getTerminationStatus(org.id, personId),
    getOpenLeave(org.id, personId),
  ])
  // Termo e entrevista de saída são só da gestão (ver desligamento/[terminationId]).
  const canOpenTermo = MANAGEMENT_ROLES.includes(role as never)
  const lastTermination = termination.currentlyTerminated ? termination.terminations[0] : null
  const serveEmLabels = [
    ...((schoolLinksRaw ?? []) as unknown as SchoolLinkRaw[])
      .filter(l => l.schools)
      .map(l => `${l.schools!.name} (${l.role})`),
    ...((ministryLinksRaw ?? []) as unknown as MinistryLinkRaw[])
      .filter(l => l.ministries)
      .map(l => `${l.ministries!.name}${l.ministry_roles ? ` (${l.ministry_roles.name})` : ''}`),
  ]

  const base = `/${slug}/pessoas/${personId}`
  // Mesmo molde das unidades (princípio 8): Geral → o dia a dia da pessoa →
  // histórico → Acesso (o ajuste da conta) por último.
  const tabs = [
    ...(MANAGEMENT_ROLES.includes(role as never) ? [{ href: `${base}/dados`, label: 'Geral', icon: 'geral' as const }] : []),
    // Resumo para reunião (avaliações, inscrição, referências, antecedentes, linha do tempo): só DH.
    ...(canSeePersonSummary([role, ...accumulatedRoles, ...extraRoles]) ? [{ href: `${base}/resumo`, label: 'Resumo', icon: 'resumo' as const }] : []),
    { href: `${base}/carteirinha`, label: 'Carteirinha', icon: 'carteirinha' as const },
    { href: `${base}/financeiro`, label: 'Financeiro', icon: 'financeiro' as const },
    { href: `${base}/hospedagem`, label: 'Hospedagem', icon: 'hospedagem' as const },
    ...(HEALTH_ROLES.includes(role as never) ? [{ href: `${base}/saude`, label: 'Saúde', icon: 'saude' as const }] : []),
    ...(MANAGEMENT_ROLES.includes(role as never) ? [{ href: `${base}/historico`, label: 'Histórico', icon: 'historico' as const }] : []),
    ...(MANAGEMENT_ROLES.includes(role as never) ? [{ href: `${base}/acesso`, label: 'Acesso', icon: 'acesso' as const }] : []),
  ]

  return (
    <>
      <Header title={person.full_name} backHref={`/${slug}/pessoas`} />
      <div className="px-4 md:px-6 pt-2.5 pb-2 bg-white border-b border-gray-100">
        <p className="text-xs text-gray-500">
          <span className="font-medium text-gray-600">Serve em:</span>{' '}
          {serveEmLabels.length > 0 ? serveEmLabels.join(' · ') : 'Nenhum vínculo com escola ou ministério ainda.'}
        </p>
      </div>
      {lastTermination && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-red-100 bg-red-50 px-4 py-2 text-xs text-red-800 md:px-6">
          <span><span className="font-semibold">Desligado em {lastTermination.date}</span>{canOpenTermo && ` · ${lastTermination.reasonLabel}`}</span>
          {canOpenTermo && (
            <Link href={`/${slug}/pessoas/${personId}/desligamento/${lastTermination.id}`}
              className="inline-flex items-center gap-1 font-semibold underline hover:text-red-900">
              <FileText className="size-3.5" /> Ver termo de desligamento
            </Link>
          )}
        </div>
      )}
      {leave && (
        <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-2 text-xs md:px-6 ${
          leave.status === 'vencido' ? 'border-red-100 bg-red-50 text-red-800'
            : leave.kind === 'afastamento' ? 'border-amber-100 bg-amber-50 text-amber-900' : 'border-orange-100 bg-orange-50 text-orange-900'}`}>
          <span>
            <span className="font-semibold">
              {leave.kind === 'afastamento' ? 'Afastado' : 'Desligado temporariamente'} até {fmtIsoDate(leave.endsOn)}
            </span>
            {leave.status === 'vencido' ? ' · prazo vencido, aguardando o DH' : leave.kind === 'afastamento' ? ' · continua ligado à base' : ' · sem taxa, login só consulta'}
          </span>
          {canOpenTermo && (
            <Link href={`/${slug}/pessoas/${personId}/acesso`} className="font-semibold underline">Ver na aba Acesso</Link>
          )}
        </div>
      )}
      <WorkspaceTabBar tabs={tabs} />
      {children}
    </>
  )
}
