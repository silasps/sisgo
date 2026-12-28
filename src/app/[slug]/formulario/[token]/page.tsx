import { createAdminClient } from '@/lib/supabase/admin'
import { shareMetadata, getShareOrg, FORM_SHARE_HINT } from '@/lib/shareMetadata'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import { FormularioInscricao } from './FormularioInscricao'
import { CheckCircle2 } from 'lucide-react'
import { getFormDict, normalizeLang } from '@/lib/i18n/forms'
import { PROFILE_COMPLETION_BLOCK_AFTER } from '@/lib/profile-completion'
import { incompleteStudentSections, studentCompletionContext } from '@/lib/school/applicationCompletion'
import { getRequiredDocuments } from '@/lib/org-documents/pending'
import { audienceForSchoolType } from '@/lib/org-documents/catalog'
import { SignOnlyPanel } from '@/components/org-documents/SignOnlyPanel'
import { isMinorByBirthDate } from '@/lib/staff/obreiroPendencias'
import { resolveFormConfig, type FormConfig } from '@/lib/school/formConfig'
import { fullCategories, getSubmittedOccupancy, hasCategoryQuota } from '@/lib/students/classCapacity'
import { isDirectEnrollmentType } from '@/lib/schools'
import { priceForFormData, readEventData, resolveEventFormConfig } from '@/lib/school/eventForm'
import { automaticPaymentReady } from '@/lib/school/eventPayments'
import { eventReceiving } from '@/lib/finance/receiving'
import { FormularioEvento } from './evento/FormularioEvento'
import { OrganizerContact } from '@/components/forms/OrganizerContact'
import { getEventFormDict } from '@/lib/i18n/eventForm'
import { packagesFull, packageUsage } from '@/lib/school/eventFormServer'
import type { EvFormData } from './evento/types'

type Props = {
  params: Promise<{ slug: string; token: string }>
  searchParams: Promise<{ print?: string; lang?: string }>
}

// Sem isso o Next trata a rota como estática (nenhum dynamic API é usado —
// createAdminClient não lê cookies) e guarda o HTML da primeira visita de
// cada token, servindo essa versão velha pra sempre depois — inclusive com
// Ctrl+Shift+R, que só limpa cache do navegador, não o do servidor. Config
// de formulário mudada depois (ex.: modelo aplicado numa turma) nunca
// aparecia pra quem já tinha aberto o link.
export const dynamic = 'force-dynamic'

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, token } = await params
  const org = await getShareOrg(slug)
  const { data: app } = await createAdminClient().from('school_applications')
    .select('schools(name)').eq('token', token).maybeSingle()
  const school = (app?.schools as unknown as { name: string } | null)?.name
  return shareMetadata(slug, {
    title: `Formulário de inscrição${school ? ` — ${school}` : ''}`,
    description: `${org?.name ?? ''} · ${FORM_SHARE_HINT}`.replace(/^ · /, ''),
    noindex: true,
  })
}

export default async function FormularioPage({ params, searchParams }: Props) {
  const { slug, token } = await params
  const { print, lang } = await searchParams
  const printMode = print === '1'
  const sb = createAdminClient()

  const { data: app } = await sb
    .from('school_applications')
    .select(`
      id, status, current_section, form_data, token_expires_at,
      organization_id, reminder_skips, person_id,
      schools(id, name, organization_id, school_type, form_config, hero_image_url, contact_email, contact_phone),
      school_classes(id, name, form_config, max_students, quota_homens, quota_mulheres, quota_casais, quota_familias, daily_rate, base_cost, starts_at, ends_at, location),
      school_interest_forms(full_name, email, phone, language, person_id)
    `)
    .eq('token', token)
    .single()

  if (!app) notFound()

  // Quem já tem perfil ativo de aluno tá só confirmando/atualizando o
  // cadastro (ex.: importado em massa, ver CadastroIncompletoAlert) — não é
  // uma inscrição nova, então o texto de boas-vindas muda (ver banner
  // abaixo).
  const { data: existingProfile } = await sb
    .from('student_profiles')
    .select('id')
    .eq('person_id', app.person_id)
    .eq('active', true)
    .maybeSingle()
  const isUpdatingExisting = !!existingProfile

  const { data: org } = await sb
    .from('organizations')
    .select('slug, active, name, email, student_communication_languages')
    .eq('id', app.organization_id)
    .single()

  if (!org?.active || org.slug !== slug) notFound()

  // Sem `?lang=` na URL e sem idioma salvo no formulário, o padrão segue os
  // idiomas de comunicação configurados pela organização (pt se disponível,
  // senão o primeiro da lista) em vez de cair direto para 'pt' fixo.
  const orgStudentLanguages = (org.student_communication_languages as string[] | null) ?? []
  const orgDefaultLang = orgStudentLanguages.includes('pt') ? 'pt' : (orgStudentLanguages[0] ?? 'pt')

  const preform = app.school_interest_forms as unknown as {
    full_name?: string; email?: string; phone?: string; language?: string; person_id?: string | null
  } | null
  const formData = (app.form_data as Record<string, unknown>) ?? {}
  const prefillFromForm = (formData.prefill as Record<string, string | undefined>) ?? {}

  // Documentos da seção 15 (bucket application-documents) já enviados em
  // visitas anteriores — bucket privado, então precisam de URL assinada pra
  // mostrar a miniatura de volta no formulário em vez de "nenhum arquivo
  // escolhido" de novo. (O comprovante de pagamento não entra aqui: a tela
  // que pede ele só aparece quando ainda não existe um salvo.)
  type DocMeta = { path: string; name: string; type: string; size?: number }
  const documentUrls: Record<string, { url: string; name: string; type: string; size?: number }> = {}
  const s15Entries = Object.entries((formData.s15 as Record<string, unknown>) ?? {})
    .filter((entry): entry is [string, DocMeta] => {
      const doc = entry[1] as DocMeta | undefined
      return !!doc?.path && !!doc.name && !!doc.type
    })
  if (s15Entries.length) {
    const signedUrls = await Promise.all(
      s15Entries.map(([, doc]) => sb.storage.from('application-documents').createSignedUrl(doc.path, 3600))
    )
    s15Entries.forEach(([key, doc], i) => {
      const url = signedUrls[i].data?.signedUrl
      if (url) documentUrls[key] = { url, name: doc.name, type: doc.type, size: doc.size }
    })
  }
  const prefill = {
    nome:     preform?.full_name  ?? prefillFromForm.nome,
    email:    preform?.email      ?? prefillFromForm.email,
    telefone: preform?.phone      ?? prefillFromForm.telefone,
    idioma:   preform?.language   ?? prefillFromForm.idioma,
  }

  const pageLang = normalizeLang(lang ?? prefill.idioma ?? orgDefaultLang)
  const d = getFormDict(pageLang).bigFormChrome
  const isEventoType = (app.schools as unknown as { school_type: string | null } | null)?.school_type === 'evento'

  // Valida expiração
  if (new Date(app.token_expires_at) < new Date()) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-6">
        <div className="bg-white rounded-2xl shadow p-10 max-w-md text-center">
          <p className="text-4xl mb-4">⏰</p>
          <h1 className="text-xl font-bold text-gray-900 mb-2">{d.link_expired_title}</h1>
          <p className="text-gray-500 text-sm">{isEventoType ? d.link_expired_body_evento : d.link_expired_body}</p>
        </div>
      </div>
    )
  }

  const escola = app.schools as unknown as {
    id: string; name: string; organization_id: string; school_type: string | null; form_config: FormConfig | null; hero_image_url: string | null
    contact_email: string | null; contact_phone: string | null
  } | null
  // Onde o formulário manda "falar com a organização": e-mail do evento (ou o da base) e o telefone, se houver.
  const contact = { email: escola?.contact_email || (org as { email?: string | null }).email || null, phone: escola?.contact_phone || null }
  const turma  = app.school_classes as unknown as {
    id: string; name: string; form_config: FormConfig | null
    max_students: number | null; quota_homens: number | null; quota_mulheres: number | null; quota_casais: number | null
    quota_familias: number | null
    daily_rate: number | null; base_cost: number | null
    starts_at: string | null; ends_at: string | null; location: string | null
  } | null

  // Config da turma (se já tiver sido revisada) vence sobre o default da
  // escola — ver resolveFormConfig.
  const { hiddenFields, paymentInfo, eventInfo, eventInfoPdf, pix: formPix, lodgingGuidelines, requiredOverrides } = resolveFormConfig(escola?.form_config, turma?.form_config)

  // Formulário de evento por blocos (lib/school/eventForm.ts) — sem
  // event_form o evento continua no formulário de escola de 16 seções.
  const eventConfig = escola?.school_type === 'evento' ? resolveEventFormConfig(escola.form_config, turma?.form_config) : null
  // Conta de quem recebe (lib/finance/receiving.ts) vence a chave digitada no formulário do evento.
  const pix = eventConfig && escola ? (await eventReceiving(sb, app.organization_id, escola.id)).pix ?? formPix : formPix
  const eventPricing = {
    dailyRate: turma?.daily_rate == null ? null : Number(turma.daily_rate),
    packagePrice: turma?.base_cost == null ? null : Number(turma.base_cost),
    dayUsePrice: eventConfig?.day_use_price ?? null,
    ageBands: eventConfig?.age_bands ?? [],
    eventStart: turma?.starts_at ?? null,
  }

  // Já enviada: só volta a abrir se a escola exige comprovante e ele nunca
  // foi anexado (ex: enviada antes de o pagamento ser configurado) — é o link
  // que a equipe reenvia pelo card "comprovante ainda não anexado". No
  // formulário de evento, só se a inscrição tem valor a pagar (gratuita não).
  const isSubmitted = app.status === 'enviado' || app.status === 'em_analise' || app.status === 'aprovado'
  const hasAmountDue = eventConfig ? priceForFormData(eventConfig, eventPricing, formData).total > 0 : true
  // Pago pelo Pix automático (ev.pagamento): nunca pede comprovante.
  const paidByGateway = !!readEventData(formData)?.pagamento
  // Na lista de espera não paga até a equipe oferecer a vaga.
  const onWaitlist = !!readEventData(formData)?.lista_espera
  const receiptOnly = isSubmitted && (!!paymentInfo || !!pix) && hasAmountDue && !paidByGateway && !onWaitlist
    && !(formData.payment_receipt as { path?: string } | undefined)?.path
  const automaticPix = !!eventConfig && !!escola && !isSubmitted && await automaticPaymentReady(sb, app.organization_id, escola.id, eventConfig)
  const docAudience = audienceForSchoolType(escola?.school_type)
  const documents = docAudience
    ? await getRequiredDocuments(sb, {
      organizationId: app.organization_id, audiences: [docAudience],
      personIds: [app.person_id, preform?.person_id], schoolApplicationId: app.id,
    })
    : []
  // Já enviou antes de existir (ou de mudar) um documento: o mesmo link abre só as assinaturas.
  if (isSubmitted && !receiptOnly && documents.some(doc => doc.status !== 'assinado')) {
    const s1 = (formData.s1 as Record<string, string> | undefined) ?? {}
    const s5 = (formData.s5 as Record<string, string> | undefined) ?? {}
    return (
      <SignOnlyPanel orgName={org.name} lang={pageLang} tone="indigo" source={{ tipo: 'aluno', slug, token }} documents={documents}
        defaultName={s1.nome ?? s5.nome ?? prefill.nome} defaultCpf={s5.cpf} foreigner={s5.is_brasileiro === 'nao'} isMinor={isMinorByBirthDate(s5.data_nascimento)} />
    )
  }
  if (isSubmitted && !receiptOnly) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-6">
        <div className="bg-white rounded-2xl shadow p-10 max-w-md text-center">
          <CheckCircle2 className="size-12 mx-auto mb-4 text-green-500" />
          {onWaitlist ? (() => {
            const ed = getEventFormDict(pageLang)
            return (<>
              <h1 className="text-xl font-bold text-gray-900 mb-2">{ed.enviado.waitlist_title}</h1>
              <p className="text-gray-500 text-sm">{ed.enviado.waitlist_body}</p>
              <p className="mt-4 text-xs text-gray-500">{ed.contato.label} <OrganizerContact contact={contact} className="text-indigo-700" /></p>
            </>)
          })() : (<>
            <h1 className="text-xl font-bold text-gray-900 mb-2">{d.already_sent_title}</h1>
            <p className="text-gray-500 text-sm">{d.already_sent_body}</p>
          </>)}
        </div>
      </div>
    )
  }

  // Matrícula direta com cota por categoria (ex: hospedagem de evento): o
  // formulário pede a categoria e já mostra quais estão esgotadas.
  const occupancy = turma && isDirectEnrollmentType(escola?.school_type) && (hasCategoryQuota(turma) || turma.max_students != null)
    ? await getSubmittedOccupancy(sb, turma.id, app.id)
    : null
  const lodgingCategories = turma && occupancy && hasCategoryQuota(turma) ? fullCategories(turma, occupancy) : null
  const eventFull = !!turma && !!occupancy && turma.max_students != null && occupancy.total >= turma.max_students
  const eventPackagesFull = eventConfig && turma && eventConfig.packages.some(p => p.capacity != null)
    ? packagesFull(eventConfig, await packageUsage(sb, turma.id, eventConfig, app.id))
    : {}
  // Reabre na primeira seção incompleta, mesmo que a pessoa já tenha passado
  // dela (o formulário de evento por blocos tem o próprio fluxo).
  const [firstIncomplete] = eventConfig || isSubmitted ? [] : incompleteStudentSections(formData, studentCompletionContext(escola, turma))
  const reopenAt = firstIncomplete && firstIncomplete.section < (app.current_section ?? 1) ? firstIncomplete.section : null
  const pricing = turma?.daily_rate != null
    ? { dailyRate: Number(turma.daily_rate), packageCap: turma.base_cost == null ? null : Number(turma.base_cost) }
    : null
  const eventInfoPdfUrl = eventInfoPdf?.path
    ? sb.storage.from('school-event-info').getPublicUrl(eventInfoPdf.path).data.publicUrl
    : null

  return (
    <div className="min-h-screen bg-gradient-to-br from-indigo-50 via-white to-purple-50">

      {/* Header */}
      <header className="bg-white border-b border-gray-100 px-4 sm:px-6 pb-4 pt-[calc(1rem+env(safe-area-inset-top))]">
        <div className="max-w-2xl mx-auto">
          <p className="text-xs font-bold text-indigo-500 uppercase tracking-widest">
            {org.name ?? d.org_label}
          </p>
          <h1 className="text-lg font-bold text-gray-900 mt-0.5">
            {escola?.name ?? d.fallback_title}
          </h1>
          {turma && <p className="text-sm text-gray-400">{turma.name}</p>}
        </div>
      </header>

      {/* Orientação */}
      <div className={`print:hidden max-w-2xl mx-auto px-4 sm:px-6 pt-5 sm:pt-6 ${receiptOnly || eventConfig ? 'hidden' : ''}`}>
        <div className="bg-indigo-600 text-white rounded-2xl p-5 mb-6">
          <h2 className="font-bold text-base mb-1">
            {isUpdatingExisting ? d.welcome_title_update : d.welcome_title}
          </h2>
          <p className="text-sm text-indigo-100 leading-relaxed">
            {printMode ? d.welcome_body_print : isUpdatingExisting ? d.welcome_body_update : d.welcome_body_online}
          </p>
        </div>
      </div>

      {/* Form */}
      <main className="max-w-2xl mx-auto px-4 sm:px-6 pb-28 sm:pb-24">
        <div className={`bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-6 md:p-8 ${eventConfig ? 'mt-5 sm:mt-6' : ''}`}>
          {eventConfig ? (
            <FormularioEvento
              slug={slug}
              token={token}
              config={eventConfig}
              pricing={eventPricing}
              event={{ start: turma?.starts_at ?? null, end: turma?.ends_at ?? null, location: turma?.location ?? null, imageUrl: escola?.hero_image_url ?? null, name: escola?.name ?? '' }}
              initialStep={app.current_section ?? 1}
              initialData={formData as EvFormData}
              categoriesFull={lodgingCategories}
              packagesFull={eventPackagesFull}
              contact={contact}
              pix={pix}
              paymentInfo={paymentInfo}
              automaticPix={automaticPix}
              lodgingGuidelines={lodgingGuidelines}
              eventInfo={eventInfo}
              eventInfoPdfUrl={eventInfoPdfUrl}
              initialLang={pageLang}
              receiptOnly={receiptOnly}
              full={eventFull}
              // Rascunho do link público (sem pré-inscrição): "Não é você?" começa outro.
              newRegistrationUrl={!preform && escola && turma ? `/${slug}/escola/${escola.id}/turma/${turma.id}/matricula?nova=1` : null}
            />
          ) : (
          <FormularioInscricao
            slug={slug}
            token={token}
            applicationId={app.id}
            schoolName={escola?.name ?? ''}
            orgName={org.name}
            className={turma?.name}
            schoolType={escola?.school_type}
            prefill={prefill}
            initialSection={reopenAt ?? app.current_section ?? 1}
            sectionIncomplete={!!reopenAt}
            initialData={formData}
            hiddenFields={hiddenFields}
            requiredOverrides={requiredOverrides}
            paymentInfo={paymentInfo}
            eventInfo={eventInfo}
            eventInfoPdfUrl={eventInfoPdfUrl}
            initialLang={pageLang}
            printMode={printMode}
            documentUrls={documentUrls}
            documents={documents}
            lodgingCategories={lodgingCategories}
            pricing={pricing}
            pix={pix}
            lodgingGuidelines={lodgingGuidelines}
            receiptOnly={receiptOnly}
            canExit={(app.reminder_skips ?? 0) < PROFILE_COMPLETION_BLOCK_AFTER}
          />
          )}
        </div>

        <p className="text-center text-xs text-gray-400 mt-6">
          {isEventoType ? d.footer_contact_evento : d.footer_contact}
          {isEventoType && (contact.email || contact.phone) && (<><br /><OrganizerContact contact={contact} className="mt-1 justify-center text-gray-500" /></>)}
        </p>
        <p className="text-center text-xs text-gray-400 mt-1.5">
          <Link href={`/${slug}/privacidade`} target="_blank" className="underline hover:text-gray-600">{d.privacy_notice}</Link>
        </p>
      </main>
    </div>
  )
}
