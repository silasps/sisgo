import { createAdminClient } from '@/lib/supabase/admin'
import { shareMetadata, getShareOrg } from '@/lib/shareMetadata'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { FormularioReferencia } from './FormularioReferencia'
import { CheckCircle2, UserCheck } from 'lucide-react'
import { normalizeLang, getFormDict } from '@/lib/i18n/forms'
import { findReplacedReference } from '@/lib/staff/referenceForms'
import { orgShortName } from '@/lib/orgShortName'

type Props = {
  params: Promise<{ slug: string; token: string }>
  searchParams: Promise<{ lang?: string }>
}

const REF_SHARE_TITLE: Record<string, string> = {
  pastor: 'Recomendação do pastor ou líder',
  amigo: 'Carta de recomendação',
  lideranca_experiencia: 'Recomendação de liderança',
  responsavel: 'Autorização do responsável',
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, token } = await params
  const org = await getShareOrg(slug)
  const { data: ref } = await createAdminClient().from('reference_forms').select('type').eq('token', token).maybeSingle()
  const responsavel = ref?.type === 'responsavel'
  return shareMetadata(slug, {
    title: `${REF_SHARE_TITLE[ref?.type ?? ''] ?? 'Carta de recomendação'}${org ? ` — ${org.name}` : ''}`,
    description: responsavel
      ? 'Um menor de idade sob sua responsabilidade quer participar. Confira e autorize, leva poucos minutos.'
      : 'Seu nome foi indicado como referência de um candidato. São perguntas rápidas e as respostas são confidenciais.',
    noindex: true,
  })
}

export default async function ReferenciaPage({ params, searchParams }: Props) {
  const { slug, token } = await params
  const { lang: langParam } = await searchParams
  const lang = normalizeLang(langParam)
  const d = getFormDict(lang)
  const sb = createAdminClient()

  const { data: ref } = await sb
    .from('reference_forms')
    .select(`
      id, type, status, token_expires_at,
      school_applications(
        id, organization_id,
        schools(name),
        school_interest_forms(full_name)
      ),
      staff_applications(
        id, organization_id, form_data,
        staff_interest_forms(full_name)
      )
    `)
    .eq('token', token)
    .single()

  if (!ref) {
    const replaced = await findReplacedReference(sb, token)
    if (!replaced) notFound()
    const { data: org } = await sb.from('organizations').select('slug, active, name').eq('id', replaced.organizationId).single()
    if (!org?.active || org.slug !== slug) notFound()
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-6">
        <div className="bg-white rounded-2xl shadow p-10 max-w-md text-center">
          <UserCheck className="size-12 mx-auto mb-4 text-indigo-500" />
          <h1 className="text-xl font-bold text-gray-900 mb-2">{d.ref.replaced_title}</h1>
          <p className="text-gray-600 text-sm">{d.ref.replaced_body}</p>
          <p className="text-gray-500 text-xs mt-6">{orgShortName(org.name, d.ref.org_label)}</p>
        </div>
      </div>
    )
  }

  const schoolApp = ref.school_applications as unknown as {
    id: string
    organization_id: string
    schools: { name: string } | null
    school_interest_forms: { full_name: string } | null
  } | null

  const staffApp = ref.staff_applications as unknown as {
    id: string
    organization_id: string
    form_data: Record<string, Record<string, string>> | null
    staff_interest_forms: { full_name: string } | null
  } | null

  const app = schoolApp ?? staffApp
  if (!app) notFound()

  const isStaff = !schoolApp && !!staffApp

  const { data: org } = await sb
    .from('organizations')
    .select('slug, active, name')
    .eq('id', app.organization_id)
    .single()

  if (!org?.active || org.slug !== slug) notFound()

  const s5 = staffApp?.form_data?.s5
  const experienciaNome = s5?.experiencia_recente_tipo === 'escola'
    ? s5?.escola_nome
    : s5?.experiencia_recente_tipo === 'missao'
      ? s5?.missao_organizacao
      : undefined
  const escolaNome = isStaff
    ? (ref.type === 'lideranca_experiencia' ? (experienciaNome ?? org.name ?? 'Organização') : (org.name ?? 'Organização'))
    : ((schoolApp?.schools?.name) ?? 'Organização')
  const candidatoNome = isStaff
    ? (staffApp?.staff_interest_forms?.full_name ?? 'o(a) candidato(a)')
    : (schoolApp?.school_interest_forms?.full_name ?? 'o(a) candidato(a)')
  const tipoLabel = ref.type === 'pastor'
    ? d.ref.form_type_pastor
    : ref.type === 'amigo'
      ? d.ref.form_type_amigo
      : ref.type === 'responsavel'
        ? d.ref.form_type_responsavel
        : d.ref.form_type_lideranca_experiencia

  if (new Date(ref.token_expires_at) < new Date()) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-6">
        <div className="bg-white rounded-2xl shadow p-10 max-w-md text-center">
          <p className="text-4xl mb-4">⏰</p>
          <h1 className="text-xl font-bold text-gray-900 mb-2">{d.ref.expired_title}</h1>
          <p className="text-gray-500 text-sm">{d.ref.expired_body}</p>
        </div>
      </div>
    )
  }

  if (ref.status === 'enviado') {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-6">
        <div className="bg-white rounded-2xl shadow p-10 max-w-md text-center">
          <CheckCircle2 className="size-12 mx-auto mb-4 text-green-500" />
          <h1 className="text-xl font-bold text-gray-900 mb-2">{d.ref.already_sent_title}</h1>
          <p className="text-gray-500 text-sm">{d.ref.already_sent_body}</p>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-indigo-50 via-white to-purple-50">
      <header className="bg-white border-b border-gray-100 px-4 sm:px-6 pb-4 pt-[calc(1rem+env(safe-area-inset-top))]">
        <div className="max-w-2xl mx-auto">
          <p className="text-xs font-bold text-indigo-500 uppercase tracking-widest">
            {orgShortName(org.name, d.ref.org_label)}
          </p>
          <h1 className="text-lg font-bold text-gray-900 mt-0.5">
            {d.ref.form_title_prefix} {tipoLabel}
          </h1>
          <p className="text-sm text-gray-400">{escolaNome}</p>
        </div>
      </header>

      <div className="max-w-2xl mx-auto px-4 sm:px-6 pt-5">
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 mb-6">
          <p className="text-sm text-amber-800 leading-relaxed">
            {d.ref.confidential}
          </p>
        </div>
      </div>

      <main className="max-w-2xl mx-auto px-4 sm:px-6 pb-16">
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-6 md:p-8">
          <FormularioReferencia
            token={token}
            tipo={ref.type as 'pastor' | 'amigo' | 'lideranca_experiencia' | 'responsavel'}
            candidatoNome={candidatoNome}
            escolaNome={escolaNome}
            initialLang={langParam}
            isStaff={isStaff}
          />
        </div>
        <p className="text-center text-xs text-gray-400 mt-6">
          {d.ref.footer}
        </p>
      </main>
    </div>
  )
}
