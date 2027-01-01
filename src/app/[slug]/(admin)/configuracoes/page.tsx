import { getRolePreview, ROLE_PREVIEW_OPTIONS } from '@/lib/role-preview'
import { isManagementRole } from '@/lib/auth/permissions'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { canManagePayments, getPaymentAccessRules } from '@/lib/auth/payment-access'
import Link from '@/components/ui/PrefetchLink'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { Header } from '@/components/layout/Header'
import { notFound, redirect } from 'next/navigation'
import { BrandingForm } from './BrandingForm'
import { ConfigForm } from './ConfigForm'
import { updateAreaCashScopes, updateRoleAccumulations, updateIdCardEnabled, updateStaffCommunicationLanguages, updateStudentCommunicationLanguages, addSchoolCreationDelegate, removeSchoolCreationDelegate, updateChatPolicy, blockChatUser, unblockChatUser, updateOrgEmail, updateReferenceContact, updateFriendReferenceRequired, updatePaymentAccessRoles, addPaymentAccessUser, removePaymentAccessUser } from './actions'
import { asLooseClient } from '@/lib/supabase/loose-client'
import { schoolDisplayType } from '@/lib/schools'
import { LANGUAGES } from '@/lib/i18n/phoneCountries'
import { SearchableSelectModal } from '@/components/ui/SearchableSelectModal'
import { ChatBlocksSection } from './ChatBlocksSection'
import { resolveNames } from '../chat/_data'
import { SubmitButton } from '@/components/ui/SubmitButton'

type Props = { params: Promise<{ slug: string }> }

const BRANDING_ROLES = ['superadmin', 'lider_base']
const ORG_EMAIL_ROLES = ['superadmin', 'lider_base', 'admin_base']
const REFERENCE_CONTACT_ROLES = ['superadmin', 'lider_base', 'admin_base', 'dh']
const CASH_SCOPE_ROLES = ['superadmin', 'lider_base']
const ACCUMULATION_ROLES = ['superadmin', 'lider_base']
const SCHOOL_DELEGATE_ROLES = ['superadmin', 'lider_base']
// Quem define quem cuida do recebimento (lib/auth/payment-access.ts)
const PAYMENT_ACCESS_ROLES = ['superadmin', 'lider_base']
const CHAT_CONFIG_ROLES = ['superadmin', 'lider_base']

const ACCUMULATION_OPTIONS = [
  { role: 'dh',           label: 'DH',           canAccumulate: ['secretaria', 'hospitalidade', 'cozinha'] },
  { role: 'secretaria',   label: 'Secretaria',    canAccumulate: ['hospitalidade', 'cozinha'] },
  { role: 'lider_eted',   label: 'Líder ETED',    canAccumulate: ['secretaria', 'hospitalidade', 'cozinha'] },
  { role: 'hospitalidade', label: 'Hospitalidade', canAccumulate: ['cozinha'] },
] as const

const EXTRA_ROLE_LABELS: Record<string, string> = {
  secretaria: 'Secretaria',
  hospitalidade: 'Hospitalidade',
  cozinha: 'Cozinha',
}

export default async function ConfiguracoesPage({ params }: Props) {
  const { slug } = await params
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: org } = await supabase
    .from('organizations')
    .select('id, name, slug, email, phone, reference_contact_name, reference_contact_role, reference_contact_phone, reference_contact_email, city, state, logo_url, accent_color, role_accumulations, id_card_enabled, staff_friend_reference_required, staff_communication_languages, student_communication_languages')
    .eq('slug', slug)
    .single()

  if (!org) notFound()

  const { data: orgUsers } = await supabase
    .from('organization_users')
    .select('organization_id, roles(name, label)')
    .eq('user_id', user.id)
    .eq('active', true)

  const userOrgRows   = (orgUsers ?? []) as unknown as Array<{ organization_id: string | null; roles: { name: string; label: string } | null }>
  const superadminRow = userOrgRows.find(row => row.roles?.name === 'superadmin')
  const currentOrgRow = userOrgRows.find(row => row.organization_id === org.id)
  const roles         = superadminRow?.roles ?? currentOrgRow?.roles ?? null
  const preview = await getRolePreview(roles?.name ?? '')
  const roleName  = preview?.role ?? roles?.name ?? ''
  const roleLabel = preview ? ROLE_PREVIEW_OPTIONS.find(o => o.value === preview.role)?.label ?? '' : roles?.label ?? ''

  const canBrand = BRANDING_ROLES.includes(roleName)
  const canEditOrgEmail = ORG_EMAIL_ROLES.includes(roleName)
  const canEditReferenceContact = REFERENCE_CONTACT_ROLES.includes(roleName)
  const canConfigureCashScopes = CASH_SCOPE_ROLES.includes(roleName)
  const canConfigureAccumulations = ACCUMULATION_ROLES.includes(roleName)
  const canManageSchoolDelegates = SCHOOL_DELEGATE_ROLES.includes(roleName)
  const canDefinePaymentAccess = PAYMENT_ACCESS_ROLES.includes(roleName)
  const canConfigureChat = CHAT_CONFIG_ROLES.includes(roleName)
  const currentAccumulations = (org?.role_accumulations as Record<string, string[]> | null) ?? {}
  const currentStaffLanguages = ((org?.staff_communication_languages as string[] | null) ?? [])
  const currentStudentLanguages = ((org?.student_communication_languages as string[] | null) ?? [])

  const currentRole = await getCurrentOrganizationRole(supabase, user.id, org.id)
  const canConfigurePayments = await canManagePayments(createAdminClient(), { userId: user.id, orgId: org.id, role: currentRole.role, allRoles: currentRole.allRoles })

  // Delegados pontuais que podem criar escola sem ter papel de gestão
  // (school_creation_delegates, migration 137) — só líder_base gerencia.
  let schoolDelegates: Array<{ id: string; userId: string; email: string }> = []
  let orgUsersForDelegation: Array<{ id: string; email: string }> = []
  let paymentAccess = { allowSecretaria: true, allowAdminBase: true, userIds: [] as string[] }
  let paymentPeople: Array<{ id: string; label: string }> = []
  if (canManageSchoolDelegates || canDefinePaymentAccess) {
    const sbAdmin = createAdminClient()
    const [{ data: delegateRows }, { data: orgUsersData }] = await Promise.all([
      supabase.from('school_creation_delegates').select('id, user_id').eq('organization_id', org.id),
      supabase.from('organization_users').select('user_id').eq('organization_id', org.id).eq('active', true),
    ])
    const delegateUserIds = new Set((delegateRows ?? []).map(d => d.user_id))
    if (delegateRows?.length || orgUsersData?.length) {
      const { data: { users: authUsers } } = await sbAdmin.auth.admin.listUsers({ perPage: 1000 })
      const emailById = new Map(authUsers.map(u => [u.id, u.email ?? u.id]))
      schoolDelegates = (delegateRows ?? []).map(d => ({ id: d.id, userId: d.user_id, email: emailById.get(d.user_id) ?? d.user_id }))
      const orgUserSet = new Set((orgUsersData ?? []).map(u => u.user_id))
      orgUsersForDelegation = authUsers
        .filter(u => orgUserSet.has(u.id) && !delegateUserIds.has(u.id))
        .map(u => ({ id: u.id, email: u.email ?? u.id }))
        .sort((a, b) => a.email.localeCompare(b.email))

      paymentAccess = await getPaymentAccessRules(sbAdmin, org.id)
      const names = await resolveNames(sbAdmin, org.id, [...orgUserSet])
      paymentPeople = [...orgUserSet].map(id => {
        const email = emailById.get(id) ?? ''
        const name = names.get(id)
        return { id, label: name ? `${name}${email ? ` (${email})` : ''}` : email || id }
      }).sort((a, b) => a.label.localeCompare(b.label))
    }
  }

  const [{ data: schools }, { data: ministries }, { data: cashScopes }] = canConfigureCashScopes
    ? await Promise.all([
      supabase.from('schools').select('id, name, acronym, school_type, type_name, active').eq('organization_id', org.id).eq('active', true).order('name'),
      supabase.from('ministries').select('id, name, active').eq('organization_id', org.id).eq('active', true).order('name'),
      asLooseClient(supabase).from('finance_cash_scopes').select('id, entity_type, school_id, ministry_id, enabled').eq('organization_id', org.id),
    ])
    : [{ data: [] }, { data: [] }, { data: [] }]

  const enabledScopes = new Set(((cashScopes ?? []) as Array<{
    entity_type: string
    school_id: string | null
    ministry_id: string | null
    enabled: boolean
  }>)
    .filter(scope => scope.enabled)
    .map(scope => scope.entity_type === 'school' ? `school:${scope.school_id}` : `ministry:${scope.ministry_id}`))

  let chatPolicy = { aluno_pode_iniciar: true, aluno_escopo: 'qualquer_um' }
  let chatBlocked: Array<{ id: string; name: string; reason: string | null }> = []
  if (canConfigureChat) {
    const sbAdmin = createAdminClient()
    const [{ data: policyRow }, { data: blockRows }] = await Promise.all([
      supabase.from('chat_policies').select('aluno_pode_iniciar, aluno_escopo').eq('organization_id', org.id).maybeSingle(),
      supabase.from('chat_blocks').select('id, blocked_user_id, reason').eq('organization_id', org.id).not('blocked_user_id', 'is', null),
    ])
    if (policyRow) chatPolicy = policyRow
    const blockedUserIds = (blockRows ?? []).map(b => b.blocked_user_id).filter((id): id is string => !!id)
    const nameByUserId = await resolveNames(sbAdmin, org.id, blockedUserIds)
    chatBlocked = (blockRows ?? []).map(b => ({
      id: b.id,
      name: nameByUserId.get(b.blocked_user_id ?? '') ?? 'Pessoa',
      reason: b.reason,
    }))
  }

  return (
    <>
      <Header title="Configurações" />
      <main className="p-4 md:p-6 space-y-8 max-w-4xl mx-auto">

        <Section title="Minha conta">
          <Row label="E-mail" value={user.email} />
          <Row label="Papel"  value={roleLabel} />
        </Section>

        <Section title="Base">
          <Row label="Nome"        value={org.name} />
          <Row label="Slug"        value={org.slug} />
          <Row label="Localização" value={[org.city, org.state].filter(Boolean).join(', ')} />

          {canEditOrgEmail ? (
            <div className="pt-2">
              {!org.email && (
                <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  <strong className="font-semibold">Pendência:</strong> cadastre um e-mail de
                  contato da base — ele aparece como contato na Política de Privacidade
                  mostrada a alunos e obreiros nos formulários de inscrição.
                </div>
              )}
              <ConfigForm
                action={async (formData) => { 'use server'; await updateOrgEmail(org.id, slug, formData) }}
                buttonLabel="Salvar e-mail"
                className="space-y-2"
              >
                <label className="block text-xs font-medium text-gray-500 mb-1">E-mail de contato</label>
                <input
                  type="email"
                  name="email"
                  defaultValue={org.email ?? ''}
                  placeholder="contato@suabase.org"
                  className="w-full max-w-sm rounded-lg border border-gray-300 px-3 py-2 text-sm mb-2"
                />
              </ConfigForm>
            </div>
          ) : (
            <Row label="E-mail" value={org.email} />
          )}
        </Section>

        {isManagementRole(roleName) && (
          <Link href={`/${slug}/configuracoes/uso-do-sistema`} className="block bg-white rounded-xl border border-gray-200 p-5 hover:border-brand-300">
            <h2 className="font-semibold text-gray-900 mb-1">Uso do sistema →</h2>
            <p className="text-sm text-gray-500">Questionário trimestral dos líderes, teste de navegação do menu e telas mais abertas — sem dados pessoais.</p>
          </Link>
        )}

        {isManagementRole(roleName) && (
          <Link href={`/${slug}/configuracoes/documentos`} className="block bg-white rounded-xl border border-gray-200 p-5 hover:border-brand-300">
            <h2 className="font-semibold text-gray-900 mb-1">Documentos e termos →</h2>
            <p className="text-sm text-gray-500">Termo de voluntariado, manual, proteção à criança e regras que obreiros e alunos leem e assinam.</p>
          </Link>
        )}

        {canConfigurePayments && (
          <Link href={`/${slug}/configuracoes/pagamentos-inscricoes`} className="block bg-white rounded-xl border border-gray-200 p-5 hover:border-brand-300">
            <h2 className="font-semibold text-gray-900 mb-1">Pagamento automático nas inscrições →</h2>
            <p className="text-sm text-gray-500">Escolha a plataforma (Asaas, Mercado Pago, PagBank, Efí, Sicredi, Stripe ou PayPal) que recebe e confirma sozinha o pagamento dos eventos.</p>
          </Link>
        )}

        {canDefinePaymentAccess && (
          <div className="bg-white rounded-xl border border-gray-200 p-5 space-y-5">
            <div>
              <h2 className="font-semibold text-gray-900 mb-1">Quem cuida do recebimento das inscrições</h2>
              <p className="text-sm text-gray-500">
                Só estas pessoas abrem a tela da plataforma de pagamento, onde ficam as chaves que recebem o dinheiro da base.
                O líder da base sempre tem acesso.
              </p>
            </div>

            <ConfigForm action={updatePaymentAccessRoles.bind(null, org.id, slug)} buttonLabel="Salvar funções" className="space-y-3">
              <label className="flex items-center gap-3 text-sm text-gray-900 cursor-pointer">
                <input type="checkbox" name="allow_secretaria" defaultChecked={paymentAccess.allowSecretaria} className="h-4 w-4 rounded border-gray-300 text-brand-500 focus:ring-brand-400" />
                Todos da secretaria
              </label>
              <label className="flex items-center gap-3 text-sm text-gray-900 cursor-pointer">
                <input type="checkbox" name="allow_admin_base" defaultChecked={paymentAccess.allowAdminBase} className="h-4 w-4 rounded border-gray-300 text-brand-500 focus:ring-brand-400" />
                Administradores da base
              </label>
            </ConfigForm>

            <div className="border-t border-gray-100 pt-4">
              <h3 className="text-sm font-semibold text-gray-900">Pessoas liberadas uma a uma</h3>
              <p className="text-xs text-gray-500 mt-0.5 mb-3">
                Para liberar só algumas pessoas da secretaria, desmarque &ldquo;Todos da secretaria&rdquo; acima e adicione cada uma aqui.
              </p>
              {paymentAccess.userIds.length > 0 && (
                <ul className="divide-y divide-gray-100 mb-4">
                  {paymentAccess.userIds.map(id => (
                    <li key={id} className="py-2 flex items-center justify-between gap-2">
                      <span className="text-sm text-gray-800">{paymentPeople.find(p => p.id === id)?.label ?? 'Pessoa sem acesso ativo à base'}</span>
                      <form action={removePaymentAccessUser.bind(null, org.id, slug)}>
                        <input type="hidden" name="user_id" value={id} />
                        <SubmitButton className="min-h-6 px-1 text-xs text-red-600 hover:text-red-700">Remover</SubmitButton>
                      </form>
                    </li>
                  ))}
                </ul>
              )}
              <ConfigForm action={addPaymentAccessUser.bind(null, org.id, slug)} buttonLabel="Adicionar" className="space-y-2">
                <SearchableSelectModal
                  name="user_id"
                  options={paymentPeople.filter(p => !paymentAccess.userIds.includes(p.id))}
                  placeholder="Selecionar pessoa..."
                  searchPlaceholder="Buscar por nome ou e-mail..."
                  title="Quem cuida do recebimento"
                />
              </ConfigForm>
            </div>
          </div>
        )}

        {canEditReferenceContact && (
          <div className="bg-white rounded-xl border border-gray-200 p-5">
            <h2 className="font-semibold text-gray-900 mb-1">Contato para referências</h2>
            <p className="text-sm text-gray-500 mb-4">
              Quando alguém que passou por aqui se inscrever em outra instituição que usa o SISGO,
              ela vê que a pessoa passou por esta base (só o nome da base, o vínculo e o período)
              e este contato, para pedir referência. Sem ele, vai o telefone/e-mail geral da base.
            </p>
            <ConfigForm
              action={async (formData) => { 'use server'; await updateReferenceContact(org.id, slug, formData) }}
              buttonLabel="Salvar contato"
              className="space-y-3"
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-xs font-medium text-gray-500">Nome
                  <input name="reference_contact_name" defaultValue={org.reference_contact_name ?? ''} placeholder="Ex.: Maria Souza"
                    className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900" />
                </label>
                <label className="block text-xs font-medium text-gray-500">Função
                  <input name="reference_contact_role" defaultValue={org.reference_contact_role ?? ''} placeholder="Ex.: DH"
                    className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900" />
                </label>
                <label className="block text-xs font-medium text-gray-500">Telefone / WhatsApp
                  <input name="reference_contact_phone" defaultValue={org.reference_contact_phone ?? ''} placeholder="(41) 99999-9999" inputMode="tel"
                    className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900" />
                </label>
                <label className="block text-xs font-medium text-gray-500">E-mail
                  <input type="email" name="reference_contact_email" defaultValue={org.reference_contact_email ?? ''} placeholder="dh@suabase.org"
                    className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900" />
                </label>
              </div>
            </ConfigForm>
          </div>
        )}

        {canEditReferenceContact && (
          <div className="bg-white rounded-xl border border-gray-200 p-5">
            <h2 className="font-semibold text-gray-900 mb-1">Recomendações na inscrição de obreiro</h2>
            <p className="text-sm text-gray-500 mb-4">A recomendação do pastor ou do líder da escola mais recente (o candidato escolhe) é sempre pedida. Aqui você define se a de um amigo também é.</p>
            <ConfigForm action={updateFriendReferenceRequired.bind(null, org.id, slug)} buttonLabel="Salvar" className="space-y-4">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  name="staff_friend_reference_required"
                  defaultChecked={(org as { staff_friend_reference_required?: boolean }).staff_friend_reference_required !== false}
                  className="mt-1 h-4 w-4 rounded border-gray-300 text-brand-500 focus:ring-brand-400"
                />
                <span>
                  <span className="block text-sm font-medium text-gray-900">Exigir recomendação de um amigo</span>
                  <span className="block text-xs text-gray-500 mt-0.5">
                    O candidato informa nome e e-mail do amigo, que recebe o pedido por e-mail. A resposta vira uma etapa da análise.
                    Desligado, o amigo não é pedido e a etapa some, inclusive de quem já está em andamento.
                  </span>
                </span>
              </label>
            </ConfigForm>
          </div>
        )}

        {canBrand ? (
          <BrandingForm
            orgId={org.id}
            orgSlug={slug}
            orgName={org.name}
            currentLogoUrl={(org as { logo_url?: string | null }).logo_url ?? null}
            currentAccentColor={(org as { accent_color?: string }).accent_color ?? 'laranja'}
          />
        ) : (
          <div className="rounded-xl border border-dark-800 bg-dark-900 p-6 opacity-60">
            <p className="text-sm font-semibold text-white uppercase tracking-widest mb-1">Identidade Visual</p>
            <p className="text-xs text-gray-500">Apenas o líder da base pode personalizar a logo e a cor de destaque.</p>
          </div>
        )}

        {canBrand && (
          <Section title="Carteirinha digital">
            <ConfigForm action={updateIdCardEnabled.bind(null, org.id, slug)} buttonLabel="Salvar" className="space-y-4">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  name="id_card_enabled"
                  defaultChecked={(org as { id_card_enabled?: boolean }).id_card_enabled ?? false}
                  className="mt-1 h-4 w-4 rounded border-gray-300 text-brand-500 focus:ring-brand-400"
                />
                <span>
                  <span className="block text-sm font-medium text-gray-900">Ativar carteirinha para esta base</span>
                  <span className="block text-xs text-gray-400 mt-0.5">
                    Libera a geração de carteirinha digital (com QR de verificação) e a versão imprimível para alunos e obreiros no perfil de cada pessoa.
                  </span>
                </span>
              </label>
            </ConfigForm>
          </Section>
        )}

        {canConfigureCashScopes && (
          <Section title="Caixas próprios por área">
            <ConfigForm action={updateAreaCashScopes.bind(null, org.id, slug)} buttonLabel="Salvar caixas próprios" className="space-y-5">
              <p className="text-sm text-gray-500">
                Ative caixa próprio para uma escola ou ministério quando aquela área deve controlar entradas e saídas separadas do caixa geral da base.
                Para escolas, a configuração é feita por escola cadastrada, não por turma.
              </p>

              <div className="grid gap-5 md:grid-cols-2">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-widest text-gray-400 mb-3">Escolas</h3>
                  <div className="space-y-2">
                    {(schools ?? []).length === 0 ? (
                      <p className="rounded-lg border border-dashed border-gray-200 p-4 text-sm text-gray-500">Nenhuma escola cadastrada. <Link href={`/${slug}/escolas/nova`} className="font-medium text-brand-600 hover:underline">Criar escola →</Link></p>
                    ) : (schools ?? []).map(school => (
                      <CashScopeOption
                        key={school.id}
                        name="cash_scopes"
                        value={`school:${school.id}`}
                        checked={enabledScopes.has(`school:${school.id}`)}
                        title={school.name}
                        subtitle={`${school.acronym ? `${school.acronym} · ` : ''}${schoolDisplayType(school)}`}
                      />
                    ))}
                  </div>
                </div>

                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-widest text-gray-400 mb-3">Ministérios</h3>
                  <div className="space-y-2">
                    {(ministries ?? []).length === 0 ? (
                      <p className="rounded-lg border border-dashed border-gray-200 p-4 text-sm text-gray-500">Nenhum ministério cadastrado. <Link href={`/${slug}/ministerios/nova`} className="font-medium text-brand-600 hover:underline">Criar ministério →</Link></p>
                    ) : (ministries ?? []).map(ministry => (
                      <CashScopeOption
                        key={ministry.id}
                        name="cash_scopes"
                        value={`ministry:${ministry.id}`}
                        checked={enabledScopes.has(`ministry:${ministry.id}`)}
                        title={ministry.name}
                        subtitle="Caixa ministerial separado"
                      />
                    ))}
                  </div>
                </div>
              </div>
            </ConfigForm>
          </Section>
        )}

        {canManageSchoolDelegates && (
          <Section title="Quem pode criar escola">
            <p className="text-sm text-gray-500 mb-4">
              Além da gestão (líder da base, DH, administrador), você pode liberar pessoas específicas pra criar escola sem
              mudar o papel delas — evita que qualquer obreiro crie escola por conta própria e a organização fique bagunçada.
            </p>

            {schoolDelegates.length > 0 && (
              <ul className="divide-y divide-gray-100 mb-4">
                {schoolDelegates.map(d => (
                  <li key={d.id} className="py-2 flex items-center justify-between gap-2">
                    <span className="text-sm text-gray-800">{d.email}</span>
                    <form action={removeSchoolCreationDelegate.bind(null, org.id, slug)}>
                      <input type="hidden" name="delegate_id" value={d.id} />
                      <SubmitButton className="text-xs text-red-400 hover:text-red-600 transition-colors">Remover</SubmitButton>
                    </form>
                  </li>
                ))}
              </ul>
            )}

            {orgUsersForDelegation.length > 0 ? (
              <ConfigForm action={addSchoolCreationDelegate.bind(null, org.id, slug)} buttonLabel="Adicionar" className="space-y-2">
                <SearchableSelectModal
                  name="user_id"
                  options={orgUsersForDelegation.map(u => ({ id: u.id, label: u.email }))}
                  placeholder="Selecionar pessoa..."
                  searchPlaceholder="Buscar por e-mail..."
                  title="Selecionar pessoa"
                />
              </ConfigForm>
            ) : (
              <p className="text-xs text-gray-400">Nenhum outro usuário disponível.</p>
            )}
          </Section>
        )}

        {canConfigureAccumulations && (
          <div className="bg-white rounded-xl border border-gray-200 p-5">
            <h2 className="font-semibold text-gray-900 mb-1">Acúmulo de funções</h2>
            <p className="text-sm text-gray-500 mb-5">
              Configure quais funções adicionais uma pessoa cobre nesta base. O acúmulo vale para todos com aquela função.
            </p>
            <ConfigForm action={updateRoleAccumulations.bind(null, org.id, slug)} buttonLabel="Salvar acúmulo de funções" className="space-y-5">
              {ACCUMULATION_OPTIONS.map(option => (
                <div key={option.role} className="rounded-lg border border-gray-100 bg-gray-50 p-4">
                  <p className="text-sm font-semibold text-gray-800 mb-3">
                    <span className="text-brand-600">{option.label}</span> acumula também:
                  </p>
                  <div className="flex flex-wrap gap-3">
                    {option.canAccumulate.map(extra => (
                      <label key={extra} className="flex cursor-pointer items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 hover:border-brand-300 hover:bg-brand-50/40">
                        <input
                          type="checkbox"
                          name={`acc_${option.role}_${extra}`}
                          defaultChecked={(currentAccumulations[option.role] ?? []).includes(extra)}
                          className="h-4 w-4 rounded border-gray-300 text-brand-500 focus:ring-brand-400"
                        />
                        <span className="text-sm text-gray-700">{EXTRA_ROLE_LABELS[extra]}</span>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </ConfigForm>
          </div>
        )}

        {canConfigureAccumulations && (
          <div className="bg-white rounded-xl border border-gray-200 p-5">
            <h2 className="font-semibold text-gray-900 mb-1">Idiomas de atendimento — Obreiros</h2>
            <p className="text-sm text-gray-500 mb-5">
              Marque os idiomas em que a base consegue atender candidatos a obreiro. Essas opções aparecem
              no formulário público de pré-inscrição (/servir).
            </p>
            <ConfigForm action={updateStaffCommunicationLanguages.bind(null, org.id, slug)} buttonLabel="Salvar idiomas — Obreiros" className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {LANGUAGES.map(l => (
                  <label key={l.code} className="flex cursor-pointer items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 hover:border-brand-300 hover:bg-brand-50/40">
                    <input
                      type="checkbox"
                      name="languages"
                      value={l.code}
                      defaultChecked={currentStaffLanguages.includes(l.code)}
                      className="h-4 w-4 rounded border-gray-300 text-brand-500 focus:ring-brand-400"
                    />
                    <span className="text-sm text-gray-700">{l.label}</span>
                  </label>
                ))}
              </div>
            </ConfigForm>
          </div>
        )}

        {canConfigureAccumulations && (
          <div className="bg-white rounded-xl border border-gray-200 p-5">
            <h2 className="font-semibold text-gray-900 mb-1">Idiomas de atendimento — Alunos</h2>
            <p className="text-sm text-gray-500 mb-5">
              Marque os idiomas em que a base consegue atender candidatos a aluno. Essas opções aparecem no
              formulário público de pré-inscrição de cada escola.
            </p>
            <ConfigForm action={updateStudentCommunicationLanguages.bind(null, org.id, slug)} buttonLabel="Salvar idiomas — Alunos" className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {LANGUAGES.map(l => (
                  <label key={l.code} className="flex cursor-pointer items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 hover:border-brand-300 hover:bg-brand-50/40">
                    <input
                      type="checkbox"
                      name="languages"
                      value={l.code}
                      defaultChecked={currentStudentLanguages.includes(l.code)}
                      className="h-4 w-4 rounded border-gray-300 text-brand-500 focus:ring-brand-400"
                    />
                    <span className="text-sm text-gray-700">{l.label}</span>
                  </label>
                ))}
              </div>
            </ConfigForm>
          </div>
        )}

        {canConfigureChat && (
          <>
            <div className="bg-white rounded-xl border border-gray-200 p-5">
              <h2 className="font-semibold text-gray-900 mb-1">Chat institucional — quem pode falar com quem</h2>
              <p className="text-sm text-gray-500 mb-5">
                Por padrão, todo mundo (obreiro ou aluno com conta) tem acesso a todo mundo. Restrinja aqui se
                fizer sentido pra sua base.
              </p>
              <ConfigForm action={updateChatPolicy.bind(null, org.id, slug)} buttonLabel="Salvar política" className="space-y-4">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    name="aluno_pode_iniciar"
                    defaultChecked={chatPolicy.aluno_pode_iniciar}
                    className="mt-1 h-4 w-4 rounded border-gray-300 text-brand-500 focus:ring-brand-400"
                  />
                  <span>
                    <span className="block text-sm font-medium text-gray-900">Alunos podem iniciar conversa</span>
                    <span className="block text-xs text-gray-400 mt-0.5">Se desativado, um aluno só responde quando um obreiro chama primeiro — nunca inicia.</span>
                  </span>
                </label>
                <div>
                  <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">Com quem um aluno pode iniciar conversa</label>
                  <select
                    name="aluno_escopo"
                    defaultValue={chatPolicy.aluno_escopo}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400"
                  >
                    <option value="qualquer_um">Qualquer obreiro ou aluno da base</option>
                    <option value="proprio_grupo">Só quem está no mesmo ministério ou turma</option>
                    <option value="ninguem">Ninguém (só responde)</option>
                  </select>
                </div>
              </ConfigForm>
            </div>

            <div className="bg-white rounded-xl border border-gray-200 p-5">
              <h2 className="font-semibold text-gray-900 mb-4">Chat institucional — bloqueios</h2>
              <ChatBlocksSection
                orgId={org.id}
                blocked={chatBlocked}
                blockAction={blockChatUser.bind(null, org.id, slug)}
                unblockAction={unblockChatUser.bind(null, org.id, slug)}
              />
            </div>
          </>
        )}

      </main>
    </>
  )
}

function CashScopeOption({
  name,
  value,
  checked,
  title,
  subtitle,
}: {
  name: string
  value: string
  checked: boolean
  title: string
  subtitle: string
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-gray-200 p-3 hover:border-brand-200 hover:bg-brand-50/40">
      <input name={name} value={value} type="checkbox" defaultChecked={checked} className="mt-1 h-4 w-4 rounded border-gray-300 text-brand-500 focus:ring-brand-400" />
      <span className="min-w-0">
        <span className="block text-sm font-medium text-gray-900">{title}</span>
        <span className="block text-xs text-gray-400">{subtitle}</span>
      </span>
    </label>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5">
      <h2 className="font-semibold text-gray-900 mb-4">{title}</h2>
      <dl className="space-y-3">{children}</dl>
    </div>
  )
}

function Row({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="flex justify-between gap-4 text-sm">
      <dt className="text-gray-500 shrink-0">{label}</dt>
      <dd className="font-medium text-gray-900 text-right break-all min-w-0">{value || '—'}</dd>
    </div>
  )
}
