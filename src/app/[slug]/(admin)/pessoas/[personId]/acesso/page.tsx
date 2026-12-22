import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { notFound, redirect } from 'next/navigation'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { MANAGEMENT_ROLES, isOperationalManager, canAssignLeadership } from '@/lib/auth/permissions'
import { loadStaffRoleOptions } from '@/lib/staff/roleOptions'
import { ObreiroCard } from '../../../obreiros/ObreirosClientForms'
import { criarAcessoComEmail, adicionarTelefonePessoa, marcarCredencialEnviada, removerAcesso, redefinirSenha, atualizarEmailLogin } from './actions'
import { CriarAcessoForm } from './CriarAcessoForm'
import { SetAsLeaderCard, type Leadership } from './SetAsLeaderCard'
import { getPrimaryLeadership } from '@/lib/units/primaryLeadership'
import { PrimaryLeadershipPicker } from '@/components/units/PrimaryLeadershipPicker'
import { ResetPasswordCard } from './ResetPasswordCard'
import { UpdateEmailCard } from './UpdateEmailCard'
import { DesligarObreiroCard } from '../desligamento/DesligarObreiroCard'
import { concluirDesligamento } from '@/lib/staff/terminationActions'
import { getOpenTerminationForPerson, getTerminationChecklist, getLeaderOptions, getTerminationStatus } from '@/lib/staff/termination'
import { getIdentityOptions } from '@/lib/staff/terminationLink'
import Link from '@/components/ui/PrefetchLink'
import { FileText } from 'lucide-react'
import { getOpenLeave } from '@/lib/staff/leave'
import { LeaveManageCard } from '@/components/staff/termination/LeaveManageCard'
import { revalidatePath } from 'next/cache'
import { lookupPersonPhone } from '@/lib/staff/accountCredentials'
import { sendDirectStaffInvite } from '@/lib/staff/staffApplicationInvite'
import { EnviarFormularioObreiroDiretoButton } from '@/components/inscricoes/EnviarFormularioObreiroDiretoButton'
import { ConfirmSubmitButton } from '@/components/ui/ConfirmSubmitButton'
import { addSchoolCoLeaderByPerson, removeSchoolLeader } from '../../../escolas/[id]/actions'
import { addMinistryCoLeaderByPerson, removeMinistryLeader } from '../../../ministerios/[id]/actions'

type Props = { params: Promise<{ slug: string; personId: string }> }

export default async function PessoaAcessoPage({ params }: Props) {
  const { slug, personId } = await params
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: org } = await supabase.from('organizations').select('id, name, role_accumulations').eq('slug', slug).single()
  if (!org) notFound()

  const { role } = await getCurrentOrganizationRole(supabase, user.id, org.id)
  if (!MANAGEMENT_ROLES.includes(role as never)) redirect(`/${slug}/pessoas/${personId}/carteirinha`)

  const db = createAdminClient()
  const { data: person } = await db.from('people').select('id, full_name').eq('id', personId).eq('organization_id', org.id).single()
  if (!person) notFound()

  const base = `/${slug}/pessoas/${personId}/acesso`
  // Desligada = cadastro só de consulta: some tudo que mexe na situação dela
  // (função, liderança, login, e-mail, remover acesso). Fica o registro, os
  // termos e um único caminho de volta — a readmissão. As actions também
  // barram no servidor (TERMINATED_LOCK_ERROR).
  const [terminationStatus, leave] = await Promise.all([
    getTerminationStatus(org.id, personId),
    getOpenLeave(org.id, personId),
  ])
  const terminated = terminationStatus.currentlyTerminated
  // Desligamento temporário: também só consulta (volta por "Registrar retorno").
  const onTempLeave = leave?.kind === 'desligamento_temporario'
  const canAssignLeader = canAssignLeadership(role) && !terminated && !onTempLeave

  const handleSetAsLeader = async (formData: FormData) => {
    'use server'
    const unitType = formData.get('unit_type') as string
    const unitId = formData.get('unit_id') as string
    if (!unitId) return
    const result = unitType === 'school'
      ? await addSchoolCoLeaderByPerson(org.id, unitId, personId)
      : await addMinistryCoLeaderByPerson(org.id, unitId, personId)
    if (result.error) redirect(`${base}?flash_error=${encodeURIComponent(result.error)}`)
    redirect(`${base}?flash_success=${encodeURIComponent('Líder atribuído com sucesso.')}`)
  }

  const { data: staffProfile } = await db
    .from('staff_profiles')
    .select('id, user_id, role_title, area, active')
    .eq('organization_id', org.id)
    .eq('person_id', personId)
    .maybeSingle()

  const handleRemoverLideranca = async (formData: FormData) => {
    'use server'
    const unitType = formData.get('unit_type') as string
    const unitId = formData.get('unit_id') as string
    if (!unitId || !staffProfile?.user_id) return
    if (unitType === 'school') await removeSchoolLeader(unitId, staffProfile.user_id, org.id)
    else await removeMinistryLeader(unitId, staffProfile.user_id, org.id)
    redirect(`${base}?flash_success=${encodeURIComponent('Liderança removida.')}`)
  }

  // Readmissão: manda de novo o formulário definitivo de obreiro, já ligado a
  // esta pessoa. Ela passa pelo processo normal (formulário → recomendações →
  // aprovação do DH) e finalizarObreiro reativa login, perfil e vínculo.
  const handleReadmitir = async (formData: FormData) => {
    'use server'
    const authClient = await createClient()
    const { data: { user: actor } } = await authClient.auth.getUser()
    const destination = (formData.get('destination') as string) || ''
    const [destType, destId] = destination.includes(':') ? destination.split(':') : [null, null]
    const result = await sendDirectStaffInvite({
      slug,
      organizationId: org.id,
      ministryId: destType === 'ministry' ? destId : null,
      schoolId: destType === 'school' ? destId : null,
      fullName: ((formData.get('full_name') as string) ?? '').trim() || person.full_name,
      email: (formData.get('email') as string) || null,
      phone: (formData.get('phone') as string) || null,
      message: null,
      createdBy: actor?.id ?? null,
      personId,
    })
    revalidatePath(`/${slug}/inscricoes`)
    return result
  }

  if (leave && onTempLeave) {
    const authEmail = staffProfile?.user_id
      ? (await db.auth.admin.getUserById(staffProfile.user_id)).data.user?.email ?? null
      : null
    return (
      <main className="p-4 md:p-6 max-w-2xl mx-auto space-y-4">
        <LeaveManageCard orgId={org.id} slug={slug} personId={personId} fullName={person.full_name} leave={leave} canDecide />
        {authEmail && (
          <div className="bg-white rounded-xl border border-gray-200 p-5">
            <h2 className="font-semibold text-gray-900 mb-2">Login</h2>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-gray-400">E-mail</dt>
              <dd className="text-gray-900 break-all">{authEmail}</dd>
              <dt className="text-gray-400">Situação</dt>
              <dd className="text-gray-900">Só consulta durante o desligamento temporário</dd>
            </dl>
          </div>
        )}
      </main>
    )
  }

  if (terminated) {
    const [{ schools, ministries }, phone, { data: emailContact }, authEmail] = await Promise.all([
      loadStaffRoleOptions(supabase, org.id),
      lookupPersonPhone(db, personId),
      db.from('person_contacts').select('value').eq('person_id', personId).eq('type', 'email')
        .order('is_primary', { ascending: false }).limit(1).maybeSingle(),
      staffProfile?.user_id
        ? db.auth.admin.getUserById(staffProfile.user_id).then(r => r.data.user?.email ?? null)
        : Promise.resolve(null),
    ])
    const last = terminationStatus.terminations[0]
    return (
      <main className="p-4 md:p-6 max-w-2xl mx-auto space-y-4">
        <div className="space-y-3 rounded-xl border border-red-100 bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold text-gray-900">Desligamento</h2>
            <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">Concluído</span>
          </div>
          <p className="text-xs text-gray-500">
            Desligado em {last.date} · {last.reasonLabel}. O acesso foi encerrado e a pessoa saiu das escolas,
            ministérios e da hospedagem. O cadastro fica guardado só para consulta — sem troca de função,
            liderança ou acesso.
          </p>
          <div className="space-y-1.5">
            {terminationStatus.terminations.map(t => (
              <Link key={t.id} href={`/${slug}/pessoas/${personId}/desligamento/${t.id}`}
                className="flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50">
                <FileText className="size-4 text-gray-400" />
                Termo de desligamento — {t.date}
              </Link>
            ))}
          </div>
        </div>

        {authEmail && (
          <div className="bg-white rounded-xl border border-gray-200 p-5">
            <h2 className="font-semibold text-gray-900 mb-2">Login</h2>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-gray-400">E-mail</dt>
              <dd className="text-gray-900 break-all">{authEmail}</dd>
              <dt className="text-gray-400">Situação</dt>
              <dd className="text-gray-900">Acesso encerrado no desligamento</dd>
            </dl>
          </div>
        )}

        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <h2 className="font-semibold text-gray-900 mb-1">Readmissão</h2>
          <p className="text-xs text-gray-500 mb-3">
            Se {person.full_name.split(' ')[0]} for voltar a servir, envie de novo o formulário de obreiro. Ela passa pelo
            processo normal (formulário, recomendações e aprovação do DH) e, aprovada, o acesso e o perfil voltam —
            o histórico e os termos continuam aqui.
          </p>
          <EnviarFormularioObreiroDiretoButton
            slug={slug}
            action={handleReadmitir}
            ministries={ministries}
            schools={schools}
            defaults={{ fullName: person.full_name, email: emailContact?.value ?? authEmail ?? '', phone: phone ?? '' }}
            modalTitle={`Readmitir ${person.full_name}`}
            modalSubtitle="Envia o formulário definitivo de obreiro para essa pessoa — ela passa de novo pela aprovação do DH."
            buttonLabel="Readmitir"
            alwaysShowLabel
            buttonClassName="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50"
          />
        </div>
      </main>
    )
  }

  if (!staffProfile?.user_id) {
    const { schools, ministries } = canAssignLeader
      ? await loadStaffRoleOptions(supabase, org.id)
      : { schools: [], ministries: [] }
    return (
      <main className="p-4 md:p-6 max-w-2xl mx-auto space-y-4">
        {staffProfile ? (
          <CriarAcessoForm
            action={criarAcessoComEmail.bind(null, personId, org.id, slug)}
            addPhoneAction={adicionarTelefonePessoa.bind(null, personId)}
            markSentAction={marcarCredencialEnviada}
          />
        ) : (
          <div className="rounded-xl border border-dashed border-gray-300 bg-white p-8 text-center">
            <p className="text-sm text-gray-400">Essa pessoa ainda não tem perfil de obreiro.</p>
          </div>
        )}
        {canAssignLeader && (
          <SetAsLeaderCard
            action={handleSetAsLeader}
            removeAction={handleRemoverLideranca}
            schools={schools}
            ministries={ministries}
            currentLeaderships={[]}
          />
        )}
      </main>
    )
  }

  type OrgUserRow = { id: string; active: boolean; extra_roles: string[] | null; roles: { id: string; name: string; label: string } | null }
  type MinistryLinkRaw = { ministries: { name: string } | null }
  type SchoolLeaderRow = { school_id: string; schools: { name: string } | null }
  type MinistryLeaderRow = { ministry_id: string; ministries: { name: string } | null }

  const [
    { data: orgUserRaw }, { roles, schools, ministries }, { data: authUser }, { data: ministryLinksRaw },
    { data: schoolLeaderRows }, { data: ministryLeaderRows },
  ] = await Promise.all([
    db.from('organization_users').select('id, active, extra_roles, roles(id, name, label)').eq('organization_id', org.id).eq('user_id', staffProfile.user_id).maybeSingle(),
    loadStaffRoleOptions(supabase, org.id),
    db.auth.admin.getUserById(staffProfile.user_id),
    db.from('ministry_members').select('ministries(name)').eq('person_id', personId).eq('active', true),
    db.from('school_leaders').select('school_id, schools(name)').eq('organization_id', org.id).eq('user_id', staffProfile.user_id),
    db.from('ministry_leaders').select('ministry_id, ministries(name)').eq('organization_id', org.id).eq('user_id', staffProfile.user_id),
  ])

  const orgUser = orgUserRaw as unknown as OrgUserRow | null
  if (!orgUser) notFound()

  const ministryNames = ((ministryLinksRaw ?? []) as unknown as MinistryLinkRaw[])
    .filter(l => l.ministries)
    .map(l => l.ministries!.name)
    .join(', ')
  const effectiveArea = staffProfile.area ?? (ministryNames || null)

  const orgAccumulations = (org.role_accumulations as Record<string, string[]> | null) ?? {}
  const viewerIsDH = role === 'dh'

  // Onde essa pessoa já é líder/colíder de verdade (school_leaders/
  // ministry_leaders) — separado do que ela só "serve em" (school_staff/
  // ministry_members, já mostrado em "Serve em:" no topo da página).
  const currentLeaderships: Leadership[] = [
    ...((schoolLeaderRows ?? []) as unknown as SchoolLeaderRow[])
      .filter(r => r.schools)
      .map(r => ({ type: 'school' as const, id: r.school_id, name: r.schools!.name })),
    ...((ministryLeaderRows ?? []) as unknown as MinistryLeaderRow[])
      .filter(r => r.ministries)
      .map(r => ({ type: 'ministry' as const, id: r.ministry_id, name: r.ministries!.name })),
  ]

  const [terminationRequest, terminationChecklist, leaderOptions, identityOptions, primaryLeadership] = await Promise.all([
    getOpenTerminationForPerson(org.id, personId),
    getTerminationChecklist(org.id, personId),
    getLeaderOptions(org.id, personId),
    getIdentityOptions(personId),
    getPrimaryLeadership(org.id, staffProfile.user_id),
  ])

  const handleRemoverAcesso = async () => {
    'use server'
    await removerAcesso(personId, org.id)
    redirect(`${base}?flash_success=${encodeURIComponent('Acesso removido.')}`)
  }

  return (
    <main className="p-4 md:p-6 max-w-2xl mx-auto space-y-4">
      {leave && <LeaveManageCard orgId={org.id} slug={slug} personId={personId} fullName={person.full_name} leave={leave} canDecide />}
      <ObreiroCard
        orgUserId={orgUser.id}
        userId={staffProfile.user_id}
        currentRoleId={orgUser.roles?.id ?? ''}
        currentRoleName={orgUser.roles?.name ?? ''}
        currentArea={effectiveArea}
        currentRoleTitle={staffProfile.role_title}
        roles={roles}
        schools={schools}
        ministries={ministries}
        slug={slug}
        orgId={org.id}
        fullName={person.full_name}
        email={authUser.user?.email ?? '—'}
        active={orgUser.active}
        isCurrentUser={staffProfile.user_id === user.id}
        accumulatedRoleLabels={(orgAccumulations[orgUser.roles?.name ?? ''] ?? []).map(r => roles.find(role => role.name === r)?.label ?? r)}
        currentExtraRoles={orgUser.extra_roles ?? []}
        viewerIsDH={viewerIsDH}
        readOnly={!isOperationalManager(role)}
        redirectTo={base}
      />
      {canAssignLeader && (
        <SetAsLeaderCard
          action={handleSetAsLeader}
          removeAction={handleRemoverLideranca}
          schools={schools}
          ministries={ministries}
          currentLeaderships={currentLeaderships}
          primaryKey={primaryLeadership.explicit && primaryLeadership.primary ? `${primaryLeadership.primary.type}:${primaryLeadership.primary.id}` : null}
        />
      )}
      {/* Liderança principal: a gestão marca, e a pessoa vê em Minha conta quem mudou. */}
      {canAssignLeader && primaryLeadership.leaderships.length > 1 && (
        <PrimaryLeadershipPicker orgId={org.id} slug={slug} targetUserId={staffProfile.user_id} info={primaryLeadership}
          self={staffProfile.user_id === user.id} firstName={person.full_name.split(' ')[0]} />
      )}
      {/* Recuperação de acesso — redefinir senha, trocar e-mail, ou (último
          caso) apagar e recriar do zero — liberado pras mesmas 4 funções que
          já chegam nesta página (MANAGEMENT_ROLES já barrou o resto lá em
          cima): superadmin, admin_base, lider_base e dh. */}
      <div className="bg-white rounded-xl border border-gray-200 p-5">
        <h2 className="font-semibold text-gray-900 mb-2">Login</h2>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-gray-400">E-mail</dt>
          <dd className="text-gray-900 break-all">{authUser.user?.email ?? '—'}</dd>
          <dt className="text-gray-400">Último acesso</dt>
          <dd className="text-gray-900">
            {authUser.user?.last_sign_in_at
              ? new Date(authUser.user.last_sign_in_at).toLocaleString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })
              : 'Nunca entrou'}
          </dd>
        </dl>
        {(authUser.user?.user_metadata as Record<string, unknown> | undefined)?.must_change_password === true && (
          <p className="mt-2 text-xs font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
            Ainda não trocou a senha provisória — se disser que não consegue entrar, reenvie o acesso abaixo.
          </p>
        )}
      </div>
      <ResetPasswordCard
        fullName={person.full_name}
        action={redefinirSenha.bind(null, staffProfile.user_id, personId, org.id, slug)}
        addPhoneAction={adicionarTelefonePessoa.bind(null, personId)}
      />
      <UpdateEmailCard
        currentEmail={authUser.user?.email ?? ''}
        action={atualizarEmailLogin.bind(null, staffProfile.user_id, personId, org.id)}
      />
      {!leave && <DesligarObreiroCard
        fullName={person.full_name}
        slug={slug}
        orgId={org.id}
        personId={personId}
        request={terminationRequest}
        checklist={terminationChecklist}
        leaders={leaderOptions}
        action={concluirDesligamento.bind(null, org.id, slug, personId)}
        identity={identityOptions}
      />}
      <form action={handleRemoverAcesso} className="bg-white rounded-xl border border-red-100 p-5">
        <h2 className="font-semibold text-gray-900 mb-1">Remover acesso</h2>
        <p className="text-xs text-gray-400 mb-3">
          Apaga o login e o e-mail cadastrado dessa pessoa — ela volta pro estado &ldquo;sem login&rdquo;,
          pronta pra recriar o acesso do zero (útil se o e-mail foi digitado errado, por exemplo).
        </p>
        <ConfirmSubmitButton
          confirmMessage={`Remover o acesso de ${person.full_name}? Isso apaga o login (${authUser.user?.email ?? 'sem e-mail'}) e o e-mail cadastrado — não dá pra desfazer.`}
          className="px-4 py-2 text-sm font-medium rounded-lg border border-red-200 text-red-600 hover:bg-red-50 transition-colors"
        >
          Remover acesso
        </ConfirmSubmitButton>
      </form>
    </main>
  )
}
