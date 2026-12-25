'use client'

import { useMemo, useState, useTransition } from 'react'
import { toast } from 'sonner'
import { ChevronDown, Loader2, X } from 'lucide-react'
import { useSidebarLeftClass } from '@/components/layout/account-context'
import { useRouter } from 'next/navigation'
import Link from '@/components/ui/PrefetchLink'
import { changeRole, createStaffUser, toggleActive, updateExtraRoles, type CreatedStaffUser } from './actions'
import { AccountCredentialsCard } from '@/components/staff/AccountCredentialsCard'
import { adicionarTelefonePessoa, marcarCredencialEnviada } from '../pessoas/[personId]/acesso/actions'
import { SubmitButton } from '@/components/ui/SubmitButton'

type RoleRow = { id: string; name: string; label: string }
type OptionRow = { id: string; name: string }

const ROLES_WITH_SCHOOL = ['lider_eted', 'obreiro_eted']
const ROLES_WITH_MINISTRY = ['lider_ministerio', 'obreiro_ministerio']
const SPECIAL_MINISTRIES: Record<string, { label: string; leaderRole: string }> = {
  dh: { label: 'DH', leaderRole: 'dh' },
  secretaria: { label: 'Secretaria', leaderRole: 'secretaria' },
  hospitalidade: { label: 'Hospitalidade', leaderRole: 'hospitalidade' },
  cozinha: { label: 'Cozinha', leaderRole: 'cozinha' },
}

function normalize(value: string) {
  return value.trim().toLowerCase()
}

function specialMinistryByName(name: string) {
  return Object.values(SPECIAL_MINISTRIES).find(ministry => normalize(ministry.label) === normalize(name))
}

function roleForScope(scope: string, assignmentRole: string) {
  if (scope.startsWith('school:')) return assignmentRole === 'lider' ? 'lider_eted' : 'obreiro_eted'
  if (scope.startsWith('ministry:')) {
    const ministryName = scope.replace('ministry:', '')
    const special = specialMinistryByName(ministryName)
    if (special && assignmentRole !== 'voluntario') return special.leaderRole
    if (assignmentRole === 'lider') return 'lider_ministerio'
    return 'obreiro_ministerio'
  }
  return ''
}

function areaForScope(scope: string, fallbackArea?: string | null) {
  if (scope.startsWith('school:')) return scope.replace('school:', '')
  if (scope.startsWith('ministry:')) return scope.replace('ministry:', '')
  return fallbackArea ?? ''
}

// Líder de escola/ministério não se escolhe em "Área e função": liderança se
// define só no Quadro de Obreiros (lib/units/leadership promove e devolve o
// papel sozinho). Quem já é líder vê a função fixa, e salvar a área mantém o
// papel de líder.
function isUnitLeaderRole(roleName: string) {
  return roleName === 'lider_eted' || roleName === 'lider_ministerio'
}

function assignmentForRole(roleName: string, roleTitle?: string | null) {
  if (isUnitLeaderRole(roleName)) return 'lider'
  const title = roleTitle?.trim().toLowerCase()
  if (title === 'voluntário' || title === 'voluntario') return 'voluntario'
  if (title === 'obreiro') return 'obreiro'
  if (Object.values(SPECIAL_MINISTRIES).some(ministry => ministry.leaderRole === roleName)) return 'lider'
  return 'obreiro'
}

function scopeForRole(roleName: string, area?: string | null) {
  if (ROLES_WITH_SCHOOL.includes(roleName)) return area ? `school:${area}` : ''
  if (ROLES_WITH_MINISTRY.includes(roleName)) return area ? `ministry:${area}` : ''
  const specialMinistry = Object.values(SPECIAL_MINISTRIES).find(ministry => ministry.leaderRole === roleName)
  if (specialMinistry) return `ministry:${specialMinistry.label}`
  return ''
}

function roleIdForName(roles: RoleRow[], roleName: string) {
  return roles.find(role => role.name === roleName)?.id ?? (roleName ? `role:${roleName}` : '')
}

function ministryOptions(ministries: OptionRow[]) {
  const special = Object.values(SPECIAL_MINISTRIES).map(ministry => ({ id: `special:${ministry.label}`, name: ministry.label }))
  const seen = new Set(special.map(ministry => normalize(ministry.name)))
  return [
    ...special,
    ...ministries.filter(ministry => {
      const key = normalize(ministry.name)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    }),
  ]
}

function AreaSelector({
  schools,
  ministries,
  scope,
  setScope,
  compact,
  formId,
}: {
  schools: OptionRow[]
  ministries: OptionRow[]
  scope: string
  setScope: (value: string) => void
  compact?: boolean
  formId?: string
}) {
  const selectClassName = compact
    ? 'rounded-lg border border-gray-200 bg-white px-2 py-1 text-xs text-gray-700 focus:outline-none focus:ring-2 focus:ring-brand-400'
    : 'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-brand-400'

  return (
    <select
      value={scope}
      onChange={event => setScope(event.target.value)}
      className={selectClassName}
      form={formId}
      required
    >
      <option value="">Selecionar área...</option>
        <optgroup label="Escolas">
          {schools.map(school => (
            <option key={school.id} value={`school:${school.name}`}>{school.name}</option>
        ))}
        </optgroup>
        <optgroup label="Ministérios">
          {ministryOptions(ministries).map(ministry => (
            <option key={ministry.id} value={`ministry:${ministry.name}`}>{ministry.name}</option>
          ))}
        </optgroup>
    </select>
  )
}

function FunctionSelector({
  scope,
  assignmentRole,
  setAssignmentRole,
  compact,
  formId,
  leaderLocked = false,
}: {
  scope: string
  assignmentRole: string
  setAssignmentRole: (value: string) => void
  compact?: boolean
  formId?: string
  /** a pessoa já tem papel de líder de unidade: função fixa, muda no Quadro de Obreiros */
  leaderLocked?: boolean
}) {
  const isScoped = scope.startsWith('school:') || scope.startsWith('ministry:')
  const selectClassName = compact
    ? 'rounded-lg border border-gray-200 bg-white px-2 py-1 text-xs text-gray-700 focus:outline-none focus:ring-2 focus:ring-brand-400'
    : 'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-brand-400'

  if (!isScoped) {
    return (
      <select className={`${selectClassName} text-gray-400`} disabled>
        <option>Selecione a área primeiro</option>
      </select>
    )
  }

  if (leaderLocked && assignmentRole === 'lider') {
    return (
      <div className={compact ? 'text-xs text-gray-700' : 'rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-700'}>
        Líder
        <span className="block text-xs text-gray-500">Muda no Quadro de Obreiros</span>
      </div>
    )
  }

  // "lider" que sobra fora do caso acima é o de ministério especial (DH,
  // Secretaria…), onde o papel é o mesmo do obreiro: mostra "Obreiro" e,
  // sem mexer, salva igual a antes (mantém a função descritiva).
  return (
    <div>
      <select
        value={assignmentRole === 'lider' ? 'obreiro' : assignmentRole}
        onChange={event => setAssignmentRole(event.target.value)}
        className={selectClassName}
        form={formId}
        required
      >
        <option value="obreiro">Obreiro</option>
        <option value="voluntario">Voluntário</option>
      </select>
      {!compact && <p className="mt-1 text-xs text-gray-500">Líder se define no Quadro de Obreiros da unidade.</p>}
    </div>
  )
}

export function ChangeRoleCells({
  orgUserId,
  userId,
  currentRoleId,
  currentRoleName,
  currentArea,
  currentRoleTitle,
  roles,
  schools,
  ministries,
  slug,
  orgId,
}: {
  orgUserId: string
  userId: string
  currentRoleId: string
  currentRoleName: string
  currentArea?: string | null
  currentRoleTitle?: string | null
  roles: RoleRow[]
  schools: OptionRow[]
  ministries: OptionRow[]
  slug: string
  orgId: string
}) {
  const [scope, setScope] = useState(scopeForRole(currentRoleName, currentArea))
  const [assignmentRole, setAssignmentRole] = useState(assignmentForRole(currentRoleName, currentRoleTitle))
  const area = areaForScope(scope, currentArea)
  const isSpecialMinistry = scope.startsWith('ministry:') && Boolean(specialMinistryByName(area))
  const leaderLocked = isUnitLeaderRole(currentRoleName)
  // "lider" só vale para quem já é líder (função fixa) ou em ministério
  // especial, onde o papel é o mesmo do obreiro. Trocar a área de quem está
  // no DH para outro ministério não pode promover a líder sem querer.
  const effectiveAssignment = assignmentRole === 'lider' && !leaderLocked && !isSpecialMinistry ? 'obreiro' : assignmentRole
  const roleName = roleForScope(scope, effectiveAssignment)
  const roleId = useMemo(() => roleIdForName(roles, roleName), [roleName, roles])
  const roleTitle = assignmentRole === 'voluntario'
    ? 'Voluntário'
    : isSpecialMinistry && assignmentRole === 'obreiro'
      ? 'Obreiro'
      : currentRoleTitle?.trim().toLowerCase() === 'voluntário' || currentRoleTitle?.trim().toLowerCase() === 'voluntario' || currentRoleTitle?.trim().toLowerCase() === 'obreiro'
      ? ''
      : currentRoleTitle ?? ''
  const formId = `change-role-${orgUserId}`

  return (
    <>
      <td className="hidden px-4 py-3 text-gray-500 md:table-cell">
        <AreaSelector
          schools={schools}
          ministries={ministries}
          scope={scope}
          setScope={setScope}
          compact
          formId={formId}
        />
      </td>
      <td className="hidden px-4 py-3 md:table-cell">
        {/* Seletor de função e Salvar DENTRO do form (o de área, na outra célula, segue
            ligado por form=) — botão fora do form não tem como mostrar "salvando". */}
        <form id={formId} action={changeRole}>
          <input type="hidden" name="org_user_id" value={orgUserId} />
          <input type="hidden" name="user_id" value={userId} />
          <input type="hidden" name="current_role_id" value={currentRoleId} />
          <input type="hidden" name="role_id" value={roleId} />
          <input type="hidden" name="area" value={area} />
          <input type="hidden" name="unit_type" value={scope.startsWith('school:') ? 'school' : scope.startsWith('ministry:') ? 'ministry' : ''} />
          <input type="hidden" name="role_title" value={roleTitle} />
          <input type="hidden" name="slug" value={slug} />
          <input type="hidden" name="org_id" value={orgId} />
          <div className="flex flex-wrap items-center gap-2">
            <FunctionSelector
              scope={scope}
              assignmentRole={assignmentRole}
              setAssignmentRole={setAssignmentRole}
              compact
              formId={formId}
              leaderLocked={leaderLocked}
            />
            <SubmitButton className="rounded-lg bg-brand-50 px-2 py-1 text-xs font-medium text-brand-700 transition-colors hover:bg-brand-100 disabled:opacity-60">
              Salvar
            </SubmitButton>
          </div>
        </form>
      </td>
    </>
  )
}

export function ToggleActiveForm({
  orgUserId,
  active,
  slug,
  disabled,
  redirectTo,
}: {
  orgUserId: string
  active: boolean
  slug: string
  disabled: boolean
  redirectTo?: string
}) {
  const [showDesligamento, setShowDesligamento] = useState(false)

  // Reativar não precisa de confirmação extra — some direto.
  if (active && showDesligamento) {
    return (
      <form action={toggleActive} className="flex flex-col gap-1.5 rounded-lg border border-red-100 bg-red-50/60 p-2">
        <input type="hidden" name="org_user_id" value={orgUserId} />
        <input type="hidden" name="active" value={String(active)} />
        <input type="hidden" name="slug" value={slug} />
        {redirectTo && <input type="hidden" name="redirect_to" value={redirectTo} />}
        <label className="flex items-center gap-1.5 text-xs text-gray-700">
          <input type="checkbox" name="sent_as_missionary" />
          Foi enviado(a) como missionário(a)?
        </label>
        <input
          type="text"
          name="sent_to"
          placeholder="Enviado para onde? (opcional)"
          className="rounded-md border border-gray-200 px-2 py-1 text-xs"
        />
        <div className="flex items-center gap-2">
          <SubmitButton className="rounded-lg bg-red-600 px-3 py-1 text-xs font-medium text-white hover:bg-red-700">
            Confirmar desligamento
          </SubmitButton>
          <button type="button" onClick={() => setShowDesligamento(false)} className="text-xs text-gray-500 hover:text-gray-700">
            Cancelar
          </button>
        </div>
      </form>
    )
  }

  return (
    <form
      action={active ? undefined : toggleActive}
      onSubmit={(e) => {
        if (active) {
          e.preventDefault()
          setShowDesligamento(true)
        }
      }}
    >
      <input type="hidden" name="org_user_id" value={orgUserId} />
      <input type="hidden" name="active" value={String(active)} />
      <input type="hidden" name="slug" value={slug} />
      {redirectTo && <input type="hidden" name="redirect_to" value={redirectTo} />}
      <SubmitButton
        disabled={disabled}
        className={`rounded-lg px-3 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
          active
            ? 'bg-red-50 text-red-600 hover:bg-red-100'
            : 'bg-green-50 text-green-700 hover:bg-green-100'
        }`}
      >
        {active ? 'Desativar' : 'Reativar'}
      </SubmitButton>
    </form>
  )
}

export function ObreiroCard({
  orgUserId, userId, currentRoleId, currentRoleName, currentArea, currentRoleTitle,
  roles, schools, ministries, slug, orgId, fullName, email, active, isCurrentUser,
  accumulatedRoleLabels = [], currentExtraRoles = [], viewerIsDH = false, readOnly = false,
  redirectTo, personId,
}: {
  orgUserId: string; userId: string; currentRoleId: string; currentRoleName: string
  currentArea?: string | null; currentRoleTitle?: string | null
  roles: RoleRow[]; schools: OptionRow[]; ministries: OptionRow[]
  slug: string; orgId: string; fullName: string; email: string; active: boolean; isCurrentUser: boolean
  accumulatedRoleLabels?: string[]
  currentExtraRoles?: string[]
  viewerIsDH?: boolean
  readOnly?: boolean
  /** pra onde voltar depois de salvar — se omitido, mantém o comportamento padrão (lista de obreiros) */
  redirectTo?: string
  /** pessoa do cadastro: o link para o Quadro de Obreiros já abre "Definir líder" com ela */
  personId?: string
}) {
  const isPending = currentRoleName === 'pendente_alocacao'
  const [open, setOpen] = useState(isPending)
  const [scope, setScope] = useState(scopeForRole(currentRoleName, currentArea))
  const [assignmentRole, setAssignmentRole] = useState(assignmentForRole(currentRoleName, currentRoleTitle))
  const area = areaForScope(scope, currentArea)
  const isSpecialMinistry = scope.startsWith('ministry:') && Boolean(specialMinistryByName(area))
  const leaderLocked = isUnitLeaderRole(currentRoleName)
  // "lider" só vale para quem já é líder (função fixa) ou em ministério
  // especial, onde o papel é o mesmo do obreiro. Trocar a área de quem está
  // no DH para outro ministério não pode promover a líder sem querer.
  const effectiveAssignment = assignmentRole === 'lider' && !leaderLocked && !isSpecialMinistry ? 'obreiro' : assignmentRole
  const roleName = roleForScope(scope, effectiveAssignment)
  const roleId = useMemo(() => roleIdForName(roles, roleName), [roleName, roles])
  const roleTitle = assignmentRole === 'voluntario'
    ? 'Voluntário'
    : isSpecialMinistry && assignmentRole === 'obreiro'
      ? 'Obreiro'
      : ['voluntário', 'voluntario', 'obreiro'].includes(currentRoleTitle?.trim().toLowerCase() ?? '')
        ? ''
        : currentRoleTitle ?? ''
  const roleLabel = roles.find(r => r.name === currentRoleName)?.label ?? currentRoleName

  return (
    <div className={`w-full rounded-xl border bg-white overflow-hidden transition-all duration-200 hover:shadow-md hover:-translate-y-0.5 ${
      isPending ? 'border-amber-300 ring-1 ring-amber-200 bg-amber-50/30' : 'border-gray-200'
    } ${!active ? 'opacity-60' : ''}`}>
      {/* Cabeçalho clicável */}
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        className="w-full text-left p-4"
      >
        <div className="flex items-start gap-3">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <p className={`font-semibold leading-snug transition-colors ${open ? 'text-brand-600' : 'text-gray-900'}`}>{fullName}</p>
              <ChevronDown size={13} className={`shrink-0 text-gray-400 transition-transform duration-200 ${open ? 'rotate-180 text-brand-400' : ''}`} />
            </div>
            <p className="text-xs text-gray-400 truncate mt-0.5">{email}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {currentArea && (
                <span className="rounded-md bg-gray-100 px-2 py-0.5 text-xs text-gray-600">{currentArea}</span>
              )}
              <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${
                isPending ? 'bg-amber-100 text-amber-800' : 'bg-brand-50 text-brand-700'
              }`}>{roleLabel}</span>
              {currentRoleTitle && !['voluntário', 'voluntario', 'obreiro'].includes(currentRoleTitle.toLowerCase()) && (
                <span className="rounded-md border border-gray-200 bg-gray-50 px-2 py-0.5 text-xs text-gray-500">{currentRoleTitle}</span>
              )}
              {(accumulatedRoleLabels.length > 0 || currentExtraRoles.length > 0) && (
                <span className="rounded-md bg-amber-50 border border-amber-100 px-2 py-0.5 text-xs text-amber-700">
                  +{[
                    ...accumulatedRoleLabels,
                    ...currentExtraRoles.map(r => roles.find(role => role.name === r)?.label ?? r),
                  ].join(', ')}
                </span>
              )}
            </div>
            {isPending && (
              <p className="mt-1.5 text-xs font-medium text-amber-700">
                Atribuído pelo super admin — defina a área e função abaixo
              </p>
            )}
          </div>
          <span className={`shrink-0 mt-0.5 rounded-full px-2 py-0.5 text-xs font-medium ${active ? 'bg-green-50 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
            {active ? 'Ativo' : 'Inativo'}
          </span>
        </div>
      </button>

      {/* Rodapé */}
      {!readOnly && (
        <div className="flex items-center gap-2 border-t border-gray-100 bg-gray-50/60 px-4 py-2.5">
          <button
            type="button"
            onClick={() => setOpen(v => !v)}
            className="flex flex-1 items-center justify-between gap-1 rounded-lg px-2 py-1 text-xs font-medium text-brand-600 transition-colors hover:bg-brand-50"
          >
            <span>{open ? 'Fechar edição' : 'Editar função'}</span>
            <ChevronDown size={13} className={`transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
          </button>
          <ToggleActiveForm orgUserId={orgUserId} active={active} slug={slug} disabled={isCurrentUser} redirectTo={redirectTo} />
        </div>
      )}

      {/* Formulário expandível */}
      {open && !readOnly && (
        <>
          <form action={changeRole} className="border-t border-gray-100 p-4 space-y-3 bg-white">
            <input type="hidden" name="org_user_id" value={orgUserId} />
            <input type="hidden" name="user_id" value={userId} />
            <input type="hidden" name="current_role_id" value={currentRoleId} />
            <input type="hidden" name="role_id" value={roleId} />
            <input type="hidden" name="area" value={area} />
            <input type="hidden" name="unit_type" value={scope.startsWith('school:') ? 'school' : scope.startsWith('ministry:') ? 'ministry' : ''} />
            <input type="hidden" name="role_title" value={roleTitle} />
            <input type="hidden" name="slug" value={slug} />
            <input type="hidden" name="org_id" value={orgId} />
            {redirectTo && <input type="hidden" name="redirect_to" value={redirectTo} />}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-600">Área</label>
                <AreaSelector schools={schools} ministries={ministries} scope={scope} setScope={setScope} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-600">Função</label>
                <FunctionSelector scope={scope} assignmentRole={assignmentRole} setAssignmentRole={setAssignmentRole} leaderLocked={leaderLocked} />
              </div>
            </div>
            <SubmitButton className="w-full rounded-lg bg-brand-500 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-600">
              Salvar alterações
            </SubmitButton>
          </form>

          {viewerIsDH && (
            <ExtraRolesForm
              orgUserId={orgUserId}
              orgId={orgId}
              slug={slug}
              redirectTo={redirectTo}
              roles={roles}
              ministries={ministries}
              currentRoleName={currentRoleName}
              currentExtraRoles={currentExtraRoles}
              personId={personId}
            />
          )}
        </>
      )}
    </div>
  )
}

// Papéis de líder de unidade não entram como função adicional: liderança se
// define só no bloco "Liderança" do Quadro de Obreiros (princípio 1, ver
// SYSTEM_ARCHITECTURE.md seções 1-ter e 5-sexies). Daqui só há o link.
const LEADER_ROLE_NAMES = ['lider_ministerio', 'lider_eted']

function ExtraRolesForm({
  orgUserId, orgId, slug, redirectTo, roles, ministries, currentRoleName, currentExtraRoles, personId,
}: {
  orgUserId: string; orgId: string; slug: string; redirectTo?: string
  roles: RoleRow[]; ministries: OptionRow[]; currentRoleName: string; currentExtraRoles: string[]
  personId?: string
}) {
  const [checked, setChecked] = useState<Set<string>>(new Set(currentExtraRoles))
  const [leaderMinistryId, setLeaderMinistryId] = useState('')
  const quadroHref = leaderMinistryId
    ? `/${slug}/ministerios/${leaderMinistryId}/equipe${personId ? `?lider=${personId}` : ''}#lideranca`
    : null

  function toggle(name: string, on: boolean) {
    setChecked(prev => {
      const next = new Set(prev)
      if (on) next.add(name); else next.delete(name)
      return next
    })
  }

  return (
    <form action={updateExtraRoles} className="border-t border-dashed border-amber-200 bg-amber-50/40 p-4 space-y-3">
      <input type="hidden" name="org_user_id" value={orgUserId} />
      <input type="hidden" name="org_id" value={orgId} />
      <input type="hidden" name="slug" value={slug} />
      {redirectTo && <input type="hidden" name="redirect_to" value={redirectTo} />}
      <p className="text-xs font-semibold text-gray-700">Funções adicionais</p>
      <p className="text-xs text-gray-400 -mt-2">Áreas extras que esta pessoa também cobre individualmente.</p>
      <div className="flex flex-wrap gap-2">
        {roles
          .filter(r => r.name !== currentRoleName && !['superadmin', 'admin_base', 'lider_base', 'pendente_alocacao', ...LEADER_ROLE_NAMES].includes(r.name))
          .map(r => (
            <label key={r.name} className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs hover:border-amber-300 hover:bg-amber-50">
              <input
                type="checkbox"
                name="extra_roles"
                value={r.name}
                checked={checked.has(r.name)}
                onChange={e => toggle(r.name, e.target.checked)}
                className="h-3.5 w-3.5 rounded border-gray-300 text-amber-500 focus:ring-amber-400"
              />
              <span className="text-gray-700">{r.label}</span>
            </label>
          ))}
      </div>
      <div className="rounded-lg border border-gray-200 bg-white p-3 space-y-2">
        <p className="text-xs text-gray-600">
          <span className="font-medium text-gray-700">Líder de ministério?</span> Liderança se define no Quadro de Obreiros do ministério.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={leaderMinistryId}
            onChange={e => setLeaderMinistryId(e.target.value)}
            aria-label="Ministério"
            className="min-h-[36px] rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-xs text-gray-700 focus:outline-none focus:ring-2 focus:ring-amber-400"
          >
            <option value="">Escolher ministério...</option>
            {ministries.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          {quadroHref ? (
            <Link href={quadroHref} className="inline-flex min-h-[36px] items-center rounded-lg border border-brand-200 px-3 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-50">
              Abrir Quadro de Obreiros →
            </Link>
          ) : (
            <span className="text-xs text-gray-400">Escolha o ministério para abrir o Quadro.</span>
          )}
        </div>
      </div>
      <SubmitButton className="rounded-lg bg-amber-500 hover:bg-amber-600 px-4 py-1.5 text-xs font-semibold text-white transition-colors">
        Salvar funções adicionais
      </SubmitButton>
    </form>
  )
}

// Valores reais mais comuns em staff_profiles.role_title hoje — texto livre
// deixava o dado inconsistente ("Líder de Ministério" vs "líder de
// ministério" vs frases inteiras). Depende da Área escolhida: ministério só
// oferece funções de ministério, escola só de escola — não faz sentido
// "Líder de Escola" aparecer pra alguém sendo cadastrado num ministério.
// "Outra" mantém a flexibilidade pro caso que não encaixa em nenhuma opção.
const MINISTRY_ROLE_TITLES = ['Obreiro de Ministério', 'Líder de Ministério', 'Voluntário em Ministério', 'Funcionário']
const SCHOOL_ROLE_TITLES = ['Obreiro de Escola', 'Líder de Escola', 'Instrutor', 'Funcionário']

function RoleTitleSelector({ scope, defaultValue }: { scope: string; defaultValue: string }) {
  const presets = scope.startsWith('ministry:') ? MINISTRY_ROLE_TITLES : scope.startsWith('school:') ? SCHOOL_ROLE_TITLES : []
  const [preset, setPreset] = useState(() => (presets.includes(defaultValue) ? defaultValue : defaultValue ? 'outra' : ''))
  const [custom, setCustom] = useState(() => (presets.includes(defaultValue) ? '' : defaultValue))
  const value = preset === 'outra' ? custom : preset
  const SELECT = 'w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400'

  if (presets.length === 0) {
    return (
      <div>
        <label className="mb-1 block text-sm font-medium text-gray-700">Função descritiva</label>
        <input type="hidden" name="role_title" value="" />
        <select disabled className={`${SELECT} text-gray-400`}>
          <option>Selecione a área primeiro</option>
        </select>
      </div>
    )
  }

  return (
    <div>
      <label className="mb-1 block text-sm font-medium text-gray-700">Função descritiva</label>
      <input type="hidden" name="role_title" value={value} />
      <select value={preset} onChange={e => setPreset(e.target.value)} className={SELECT}>
        <option value="">Selecionar função...</option>
        {presets.map(p => <option key={p} value={p}>{p}</option>)}
        <option value="outra">Outra (digitar)</option>
      </select>
      {preset === 'outra' && (
        <input
          value={custom}
          onChange={e => setCustom(e.target.value)}
          placeholder="Instrutor, monitor, administrativo..."
          className={`${SELECT} mt-2`}
        />
      )}
    </div>
  )
}

export function CreateStaffUserForm({
  roles,
  schools,
  ministries,
  orgId,
  slug,
  onCreated,
}: {
  roles: RoleRow[]
  schools: OptionRow[]
  ministries: OptionRow[]
  orgId: string
  slug: string
  onCreated: (result: CreatedStaffUser) => void
}) {
  const [scope, setScope] = useState('')
  const [assignmentRole, setAssignmentRole] = useState('obreiro')
  const [isPending, startTransition] = useTransition()
  const roleName = roleForScope(scope, assignmentRole)
  const roleId = useMemo(() => roleIdForName(roles, roleName), [roleName, roles])
  const area = areaForScope(scope)
  const isSpecialMinistry = scope.startsWith('ministry:') && Boolean(specialMinistryByName(area))
  const defaultRoleTitle = assignmentRole === 'voluntario' ? 'Voluntário' : isSpecialMinistry && assignmentRole === 'obreiro' ? 'Obreiro' : ''

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    fd.set('org_id', orgId)
    fd.set('slug', slug)
    fd.set('role_id', roleId)
    fd.set('area', area)
    fd.set('unit_type', scope.startsWith('school:') ? 'school' : scope.startsWith('ministry:') ? 'ministry' : '')
    startTransition(async () => {
      const res = await createStaffUser(fd)
      if ('error' in res) { toast.error(res.error); return }
      onCreated(res)
    })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Nome completo" name="full_name" type="text" placeholder="João da Silva" required />
        <Field label="E-mail" name="email" type="email" placeholder="joao@exemplo.com" required />
        <Field label="Senha temporária" name="password" type="password" placeholder="Mínimo 6 caracteres" required />

        <div>
          <label className="mb-1 block text-sm font-medium text-gray-700">Área</label>
          <AreaSelector
            schools={schools}
            ministries={ministries}
            scope={scope}
            setScope={setScope}
          />
        </div>

        <div>
          <label className="mb-1 block text-sm font-medium text-gray-700">Função</label>
          <FunctionSelector
            scope={scope}
            assignmentRole={assignmentRole}
            setAssignmentRole={setAssignmentRole}
          />
        </div>

        <RoleTitleSelector key={scope} scope={scope} defaultValue={defaultRoleTitle} />
      </div>

      <div className="pt-2">
        <button
          type="submit"
          disabled={isPending}
          className="flex items-center gap-2 rounded-lg bg-brand-500 px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-600 disabled:opacity-60"
        >
          {isPending && <Loader2 className="size-4 animate-spin" />}
          {isPending ? 'Criando…' : 'Criar obreiro'}
        </button>
        <p className="mt-2 text-xs text-gray-400">
          Se o e-mail já existir, o usuário será vinculado a esta base e reativado com a função selecionada.
        </p>
      </div>
    </form>
  )
}

export function CreateObreiroModal({
  roles, schools, ministries, orgId, slug,
  open: openProp, onOpenChange, hideTrigger = false,
}: {
  roles: RoleRow[]; schools: OptionRow[]; ministries: OptionRow[]; orgId: string; slug: string
  open?: boolean
  onOpenChange?: (open: boolean) => void
  hideTrigger?: boolean
}) {
  const [openState, setOpenState] = useState(false)
  const open = openProp ?? openState
  const setOpen = (value: boolean) => {
    if (!value) setCreated(null) // fecha e reseta — próxima abertura começa do formulário de novo
    if (onOpenChange) onOpenChange(value); else setOpenState(value)
  }
  const sidebarLeftClass = useSidebarLeftClass()
  const router = useRouter()
  const [created, setCreated] = useState<CreatedStaffUser | null>(null)

  function handleAddPhone(phone: string) {
    if (!created?.personId) return Promise.resolve({ error: 'Pessoa não encontrada.' })
    const fd = new FormData()
    fd.append('phone', phone)
    return adicionarTelefonePessoa(created.personId, fd)
  }

  return (
    <>
      {!hideTrigger && (
        <button
          onClick={() => setOpen(true)}
          className="rounded-lg bg-brand-500 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-600"
        >
          + Novo obreiro
        </button>
      )}

      {open && (
        <div
          className={`fixed inset-0 ${sidebarLeftClass} z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 pt-[max(4rem,env(safe-area-inset-top))]`}
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-xl bg-white shadow-xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4">
              <h2 className="font-semibold text-gray-900">Novo obreiro</h2>
              <button
                onClick={() => setOpen(false)}
                className="rounded-lg p-1 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
              >
                <X size={18} />
              </button>
            </div>
            <div className="p-6">
              {created ? (
                <AccountCredentialsCard
                  title="Obreiro criado com sucesso."
                  credentials={created}
                  onAddPhone={handleAddPhone}
                  onSent={() => marcarCredencialEnviada(created.orgUserId)}
                  onDone={() => { setOpen(false); router.refresh() }}
                />
              ) : (
                <CreateStaffUserForm roles={roles} schools={schools} ministries={ministries} orgId={orgId} slug={slug} onCreated={setCreated} />
              )}
            </div>
          </div>
        </div>
      )}
    </>
  )
}

function Field({ label, name, type, placeholder, required, defaultValue }: {
  label: string
  name: string
  type: string
  placeholder?: string
  required?: boolean
  defaultValue?: string
}) {
  return (
    <div>
      <label className="mb-1 block text-sm font-medium text-gray-700">{label}</label>
      <input
        type={type}
        name={name}
        placeholder={placeholder}
        required={required}
        defaultValue={defaultValue}
        className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-brand-400"
      />
    </div>
  )
}
