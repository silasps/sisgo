import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { notFound, redirect } from 'next/navigation'
import Link from '@/components/ui/PrefetchLink'
import { getRolePreview } from '@/lib/role-preview'
import { canReviewStaffApplication } from '@/lib/auth/unit-access'
import { canEditStaffApplicationData } from '@/lib/auth/permissions'
import { assertCanEditStaffApplicationData, saveStaffApplicationFields } from '@/lib/staff/staffApplicationEdit'
import { AdminFileUpload } from '@/components/inscricoes/AdminFileUpload'
import { anexarDocumentoObreiroAdmin } from './actions'
import { SubmitButton } from '@/components/ui/SubmitButton'
import { ChildrenEditor } from '@/components/inscricoes/ChildrenEditor'

type Props = { params: Promise<{ slug: string; id: string }> }

const SECTION_FIELDS: { key: string; title: string; fields: { label: string; name: string; type?: 'textarea' | 'select' | 'children'; options?: string[] }[] }[] = [
  { key: 's1', title: 'E-mail', fields: [{ label: 'E-mail', name: 'email' }] },
  {
    key: 's2', title: 'Dados pessoais',
    fields: [
      { label: 'Nome completo', name: 'nome' },
      { label: 'Sexo', name: 'sexo', type: 'select', options: ['M', 'F'] },
      { label: 'Data de nascimento', name: 'data_nascimento' },
      { label: 'Estado civil', name: 'estado_civil', type: 'select', options: ['solteiro', 'casado', 'divorciado', 'viuvo'] },
      { label: 'Brasileiro(a)?', name: 'is_brasileiro', type: 'select', options: ['sim', 'nao'] },
      { label: 'Nacionalidade', name: 'nacionalidade' },
      { label: 'Escolaridade', name: 'escolaridade' },
      { label: 'Profissão', name: 'profissao' },
      { label: 'Habilidades', name: 'habilidades', type: 'textarea' },
      { label: 'RG', name: 'rg' },
      { label: 'CPF', name: 'cpf' },
      { label: 'Passaporte', name: 'passaporte' },
      { label: 'Nome da mãe', name: 'nome_mae' },
      { label: 'Países onde morou (últimos 5 anos)', name: 'paises_residencia' },
      { label: 'CEP', name: 'cep' },
      { label: 'Endereço', name: 'endereco' },
      { label: 'Bairro', name: 'bairro' },
      { label: 'Cidade', name: 'cidade' },
      { label: 'Estado', name: 'estado' },
      { label: 'País', name: 'pais' },
      { label: 'Celular', name: 'celular' },
      { label: 'Emergência — Nome', name: 'emergencia_nome' },
      { label: 'Emergência — Parentesco', name: 'emergencia_parentesco' },
      { label: 'Emergência — Telefone', name: 'emergencia_telefone' },
    ],
  },
  {
    key: 's3', title: 'Família',
    fields: [
      { label: 'Nome do cônjuge', name: 'conjuge_nome' },
      { label: 'Tem filhos?', name: 'tem_filhos', type: 'select', options: ['sim', 'nao'] },
      { label: 'Dados dos filhos', name: 'filhos_dados', type: 'children' },
    ],
  },
  {
    key: 's4', title: 'Igreja e vida espiritual',
    fields: [
      { label: 'Igreja', name: 'igreja_nome' },
      { label: 'Cidade da igreja', name: 'igreja_cidade' },
      { label: 'Tempo na igreja', name: 'tempo_igreja' },
      { label: 'Nome do pastor/líder', name: 'pastor_nome' },
      { label: 'Cargo', name: 'pastor_cargo' },
      { label: 'E-mail do pastor', name: 'pastor_email' },
      { label: 'Telefone do pastor', name: 'pastor_telefone' },
      { label: 'Nome do amigo', name: 'amigo_nome' },
      { label: 'E-mail do amigo', name: 'amigo_email' },
      { label: 'Telefone do amigo', name: 'amigo_telefone' },
      { label: 'Conversou com o pastor?', name: 'conversou_pastor', type: 'select', options: ['sim', 'nao'] },
      { label: 'Igreja está ciente?', name: 'igreja_ciente', type: 'select', options: ['sim', 'nao', 'parcialmente'] },
    ],
  },
  {
    key: 's5', title: 'Experiência recente',
    fields: [
      { label: 'Tipo de experiência', name: 'experiencia_recente_tipo', type: 'select', options: ['escola', 'missao', 'nenhuma'] },
      { label: 'Nome da escola', name: 'escola_nome' },
      { label: 'Descrição do projeto missionário', name: 'missao_descricao', type: 'textarea' },
    ],
  },
  {
    key: 's6', title: 'Servir na base',
    fields: [
      { label: 'Modalidade', name: 'modalidade_servico', type: 'select', options: ['integral', 'parcial', 'temporario'] },
      { label: 'Tempo pretendido', name: 'tempo_servico' },
      { label: 'Data prevista de chegada', name: 'data_chegada' },
      { label: 'Motivação', name: 'motivacao', type: 'textarea' },
    ],
  },
  {
    key: 's7', title: 'Saúde',
    fields: [
      { label: 'Possui problema de saúde?', name: 'problema_saude', type: 'select', options: ['sim', 'nao'] },
      { label: 'Descrição do problema', name: 'problema_saude_descricao', type: 'textarea' },
      { label: 'Possui limitação física?', name: 'limitacao_fisica', type: 'select', options: ['sim', 'nao'] },
      { label: 'Descrição da limitação', name: 'limitacao_fisica_descricao', type: 'textarea' },
      { label: 'Toma remédio controlado?', name: 'remedio_controlado', type: 'select', options: ['sim', 'nao'] },
      { label: 'Descrição do remédio', name: 'remedio_controlado_descricao', type: 'textarea' },
    ],
  },
  {
    key: 's8', title: 'Questões jurídicas',
    fields: [
      { label: 'Possui pendência judicial?', name: 'pendencia_judicial', type: 'select', options: ['sim', 'nao'] },
      { label: 'Descrição da pendência', name: 'pendencia_judicial_descricao', type: 'textarea' },
    ],
  },
  {
    key: 's9', title: 'Finanças',
    fields: [
      { label: 'Possui apoio financeiro?', name: 'tem_apoio_financeiro', type: 'select', options: ['sim', 'parcialmente', 'nao'] },
      { label: 'Descrição do apoio', name: 'apoio_financeiro_descricao', type: 'textarea' },
      { label: 'Situação financeira atual', name: 'situacao_financeira', type: 'textarea' },
    ],
  },
]

function get(data: Record<string, unknown>, section: string, field: string): string {
  const sec = data[section] as Record<string, string> | undefined
  return sec?.[field] ?? ''
}

export default async function EditarFormularioObreiroPage({ params }: Props) {
  const { slug, id } = await params
  const supabase = await createClient()
  const sb = createAdminClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) notFound()

  const { data: org } = await supabase.from('organizations').select('id').eq('slug', slug).single()
  if (!org) notFound()

  const { data: orgUsers } = await supabase
    .from('organization_users')
    .select('organization_id, roles(name)')
    .eq('user_id', user.id)
    .eq('active', true)
  const memberships = (orgUsers ?? []) as unknown as Array<{ organization_id: string | null; roles: { name: string } | null }>
  const superadminRow = memberships.find(r => r.roles?.name === 'superadmin')
  const currentOrgRow = memberships.find(r => r.organization_id === org.id)
  const realRole = superadminRow?.roles?.name ?? currentOrgRow?.roles?.name ?? ''
  const preview = await getRolePreview(realRole)
  const userRole = preview?.role ?? realRole
  // Só o DH corrige o formulário; os demais com acesso à candidatura só visualizam.
  if (!canEditStaffApplicationData(userRole)) redirect(`/${slug}/inscricoes/formulario-obreiro/${id}`)

  const { data: app } = await sb
    .from('staff_applications')
    .select('id, organization_id, school_id, ministry_id, form_data, people(full_name)')
    .eq('id', id)
    .eq('organization_id', org.id)
    .single()

  if (!app) notFound()

  // Acesso é por VÍNCULO com a escola/ministério de destino da candidatura,
  // não pelo papel principal — ver comentário em lib/auth/unit-access.ts.
  const allowed = await canReviewStaffApplication({ userId: user.id, orgId: org.id, role: userRole, preview }, app.school_id, app.ministry_id)
  if (!allowed) notFound()

  const nomeCandidato = (app.people as unknown as { full_name?: string } | null)?.full_name ?? 'Obreiro'
  const formData = (app.form_data as Record<string, unknown>) ?? {}

  const DOCUMENT_UPLOADS = [
    { key: 'doc_foto', label: 'Foto pessoal' },
    { key: 'doc_rg_frente', label: 'RG — Frente' },
    { key: 'doc_rg_verso', label: 'RG — Verso' },
    { key: 'doc_passaporte', label: 'Passaporte' },
    { key: 'doc_antecedentes_exterior', label: 'Certidão de antecedentes (exterior)' },
    { key: 'doc_antecedentes_pf', label: 'Certidão de antecedentes (Polícia Federal)' },
    { key: 'doc_certidao_casamento_s10', label: 'Certidão de casamento' },
  ]
  const s3Docs = (formData.s3 as Record<string, { path?: string; name?: string; type?: string }> | undefined) ?? {}
  const s10Docs = (formData.s10 as Record<string, { path?: string; name?: string; type?: string }> | undefined) ?? {}
  const documentUploadEntries = await Promise.all(
    DOCUMENT_UPLOADS.map(async doc => {
      // Certidão pode ter sido anexada pelo próprio candidato na Seção 03
      // (doc_certidao_casamento) antes de existir o slot fixo da Seção 10 —
      // mostra a que existir, sem "perder de vista" o que já foi enviado.
      const meta = s10Docs[doc.key] ?? (doc.key === 'doc_certidao_casamento_s10' ? s3Docs.doc_certidao_casamento : undefined)
      let url: string | null = null
      if (meta?.path) {
        const { data } = await sb.storage.from('staff-application-documents').createSignedUrl(meta.path, 60 * 60)
        url = data?.signedUrl ?? null
      }
      return { ...doc, meta, url }
    })
  )

  async function salvar(fd: FormData) {
    'use server'
    const actingUserId = await assertCanEditStaffApplicationData(org!.id)

    const updated: Record<string, Record<string, string>> = {}
    for (const [rawKey, rawVal] of fd.entries()) {
      if (!rawKey.includes('.')) continue
      const dot = rawKey.indexOf('.')
      const section = rawKey.slice(0, dot)
      const field = rawKey.slice(dot + 1)
      if (!updated[section]) updated[section] = {}
      updated[section][field] = (rawVal as string).trim()
    }

    const result = await saveStaffApplicationFields({ organizationId: org!.id, applicationId: id, userId: actingUserId, updates: updated })
    if (result.error) throw new Error(result.error)

    redirect(`/${slug}/inscricoes/formulario-obreiro/${id}`)
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b border-gray-100 px-4 sm:px-6 py-4 sticky top-0 z-10">
        <div className="max-w-3xl mx-auto">
          <Link href={`/${slug}/inscricoes/formulario-obreiro/${id}`} className="text-xs text-gray-400 hover:text-gray-600">
            ← Voltar ao formulário
          </Link>
          <h1 className="text-lg font-bold text-gray-900 mt-0.5">Editar formulário — {nomeCandidato}</h1>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Documentos — fora do <form> de texto de propósito: upload é
            enviado na hora, por action própria, não pelo botão "Salvar
            correções" (um <input type=file> dentro desse <form> quebraria
            o parser de FormData da action de texto). */}
        <div className="bg-white rounded-2xl border border-gray-100 p-5">
          <h2 className="text-sm font-bold text-gray-900 mb-1">Documentos</h2>
          <p className="text-xs text-gray-400 mb-4">Anexe (ou substitua) direto aqui caso o candidato não tenha conseguido enviar pelo próprio formulário.</p>
          <div className="space-y-2">
            {documentUploadEntries.map(doc => (
              <AdminFileUpload
                key={doc.key}
                label={doc.label}
                currentName={doc.meta?.name ?? null}
                currentUrl={doc.url}
                currentType={doc.meta?.type ?? null}
                onUpload={anexarDocumentoObreiroAdmin.bind(null, { slug, organizationId: app.organization_id, applicationId: id, key: doc.key })}
              />
            ))}
          </div>
        </div>

        <form action={salvar} className="space-y-6">
          {SECTION_FIELDS.map(section => (
            <div key={section.key} className="bg-white rounded-2xl border border-gray-100 p-5">
              <h2 className="text-sm font-bold text-gray-900 mb-4">{section.title}</h2>
              <div className="grid sm:grid-cols-2 gap-4">
                {section.fields.map(field => (
                  <div key={field.name} className={field.type === 'textarea' || field.type === 'children' ? 'sm:col-span-2' : ''}>
                    <label className="block text-xs font-medium text-gray-500 mb-1">{field.label}</label>
                    {field.type === 'children' ? (
                      <ChildrenEditor name={`${section.key}.${field.name}`} defaultValue={get(formData, section.key, field.name)}
                        inputClassName="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-amber-400" />
                    ) : field.type === 'textarea' ? (
                      <textarea name={`${section.key}.${field.name}`} defaultValue={get(formData, section.key, field.name)} rows={3}
                        className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-amber-400" />
                    ) : field.type === 'select' ? (
                      <select name={`${section.key}.${field.name}`} defaultValue={get(formData, section.key, field.name)}
                        className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-amber-400">
                        <option value="">—</option>
                        {field.options?.map(o => <option key={o} value={o}>{o}</option>)}
                      </select>
                    ) : (
                      <input name={`${section.key}.${field.name}`} defaultValue={get(formData, section.key, field.name)}
                        className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-amber-400" />
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
          <SubmitButton
            className="w-full py-3 bg-amber-600 hover:bg-amber-700 text-white font-semibold rounded-xl transition-colors">
            Salvar correções
          </SubmitButton>
        </form>
      </main>
    </div>
  )
}
