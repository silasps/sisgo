import { requireMinistryAccess } from '@/lib/auth/page-access'
import { MarkMuralRead } from '@/components/units/MarkMuralRead'
import { LinkedEventsCard } from '@/components/events/LinkedEventsCard'
import { createAdminClient } from '@/lib/supabase/admin'
import Link from '@/components/ui/PrefetchLink'
import { redirect, notFound } from 'next/navigation'
import { Suspense } from 'react'
import { updateMinistry } from './actions'
import { isManagementRole, isOperationalManager, canAssignLeadership } from '@/lib/auth/permissions'
import { getOrgAndUser, getWorkspaceRole, getWorkspaceMinistry, getWorkspaceMinistryLink } from './_data'
import { Users, ClipboardList, GraduationCap } from 'lucide-react'
import { MuralClient } from './mural/MuralClient'
import { LeaderPanel } from './LeaderPanel'
import { LocaleContentTabs } from '@/components/ui/LocaleContentTabs'
import { SubmitButton } from '@/components/ui/SubmitButton'

type Props = {
  params: Promise<{ slug: string; id: string }>
  searchParams: Promise<{ msg?: string; erro?: string }>
}

// Aba principal do ministério: mural (post-its) + resumo/config ao lado.
// O mural chegou a morar dentro do Chat institucional como "grupo", mas
// voltou pra cá — o Chat (/[slug]/chat) ficou só com as conversas.
export default async function MinisterioOverviewPage({ params, searchParams }: Props) {
  const { slug, id } = await params
  await requireMinistryAccess(slug, id)
  const { msg, erro } = await searchParams

  const sbAdmin = createAdminClient()

  const { user, orgId } = await getOrgAndUser(slug)
  if (!user || !orgId) notFound()

  const { role, preview } = await getWorkspaceRole(user.id, orgId)
  const isManagement = isManagementRole(role)
  const canWrite = isOperationalManager(role)
    || (await getWorkspaceMinistryLink(user.id, orgId, role, preview, id)) === 'lider'

  const ministry = await getWorkspaceMinistry(orgId, id)
  if (!ministry) notFound()

  // Escola vinculada a este ministério (ver lib/auth/unit-access.ts,
  // migration 147) — alguns ministérios (ex.: ETED Louvor, Seminário SOS)
  // também gerenciam uma escola de verdade (turmas, matrícula).
  const { data: linkedSchool } = await sbAdmin.from('schools').select('id, name')
    .eq('linked_ministry_id', id).eq('organization_id', orgId).maybeSingle()

  const { data: profile } = await sbAdmin
    .from('staff_profiles')
    .select('person_id, people(full_name)')
    .eq('organization_id', orgId)
    .eq('user_id', user.id)
    .limit(1)
    .maybeSingle()
  const authorName = (profile?.people as unknown as { full_name: string } | null)?.full_name ?? user.email ?? 'Anônimo'

  const [{ count: memberCount }, { count: pendingCount }, { data: messagesRaw }, { data: membersRaw }] = await Promise.all([
    sbAdmin.from('ministry_members').select('*', { count: 'exact', head: true }).eq('ministry_id', id).eq('active', true),
    // Só gestão/líder vê pendências (mesmo recorte da RLS). Admin porque a RLS
    // exige o papel lider_ministerio, e aqui quem decide é o vínculo.
    isManagement || canWrite
      ? sbAdmin.from('ministry_pending_requests').select('*', { count: 'exact', head: true }).eq('ministry_id', id).eq('status', 'pendente')
      : Promise.resolve({ count: 0 }),
    sbAdmin.from('ministry_messages')
      .select('id, author_name, author_id, content, mentions, color, font, text_color, font_size, created_at, edited_at')
      .eq('ministry_id', id)
      .order('created_at', { ascending: true })
      .limit(30),
    sbAdmin.from('ministry_members')
      .select('person_id, people(full_name)')
      .eq('ministry_id', id)
      .eq('active', true),
  ])

  const messages = (messagesRaw ?? []).map(m => ({
    ...m,
    mentions: (m.mentions as string[] | null) ?? [],
    font: (m as unknown as { font: number }).font ?? 0,
    text_color: (m as unknown as { text_color: number }).text_color ?? 0,
    font_size: (m as unknown as { font_size: number }).font_size ?? 1,
  }))

  const members = (membersRaw ?? []).map(m => ({
    person_id: m.person_id,
    name: (m.people as unknown as { full_name: string } | null)?.full_name ?? '—',
  }))

  let nextColor = 0
  if (messages.length > 0) nextColor = (messages[messages.length - 1].color + 1) % 6

  // "Lido" agora é marcado no navegador, depois que a tela aparece (<MarkMuralRead />).

  const handleUpdate = async (formData: FormData) => {
    'use server'
    const parseTranslations = (key: string) => {
      try { return JSON.parse((formData.get(key) as string) || '{}') } catch { return {} }
    }
    await updateMinistry(ministry.id, {
      name: (formData.get('name') as string).trim(),
      long_name: (formData.get('long_name') as string)?.trim() || null,
      description: (formData.get('description') as string).trim() || null,
      description_translations: parseTranslations('description_translations'),
      active: formData.get('active') === 'on',
      is_dh_unit: formData.get('is_dh_unit') === 'on',
      slug: (formData.get('slug') as string)?.trim() || null,
      subtitle: (formData.get('subtitle') as string)?.trim() || null,
      subtitle_translations: parseTranslations('subtitle_translations'),
      hero_image_url: (formData.get('hero_image_url') as string)?.trim() || null,
      is_public: formData.get('is_public') === 'on',
    })
    redirect(`/${slug}/ministerios/${id}?msg=atualizado`)
  }

  async function postMessage(formData: FormData) {
    'use server'
    if (!user) return
    const content = (formData.get('content') as string).trim()
    if (!content) return
    const mentionMatches = content.match(/@[\w\s]+/g) ?? []
    const mentionedIds: string[] = []
    for (const match of mentionMatches) {
      const name = match.slice(1).trim().toLowerCase()
      const member = members.find(m => m.name.toLowerCase().startsWith(name))
      if (member) mentionedIds.push(member.person_id)
    }
    const db = createAdminClient()
    await db.from('ministry_messages').insert({
      organization_id: orgId, ministry_id: id, author_id: user.id,
      author_name: authorName, content, mentions: mentionedIds,
      color: Number(formData.get('color') ?? nextColor),
      font: Number(formData.get('font') ?? 0),
      text_color: Number(formData.get('text_color') ?? 0),
      font_size: Number(formData.get('font_size') ?? 1),
    })
    const { data: excess } = await db.from('ministry_messages')
      .select('id').eq('ministry_id', id)
      .order('created_at', { ascending: false })
      .range(30, 999)
    if (excess?.length) await db.from('ministry_messages').delete().in('id', excess.map(e => e.id))
  }

  async function deleteMessage(formData: FormData) {
    'use server'
    const messageId = formData.get('message_id') as string
    if (!messageId) return
    const db = createAdminClient()
    await db.from('ministry_messages').delete().eq('id', messageId).eq('ministry_id', id)
  }

  async function editMessage(formData: FormData) {
    'use server'
    const messageId = formData.get('message_id') as string
    const content = (formData.get('content') as string)?.trim()
    if (!messageId || !content || !user) return
    const db = createAdminClient()
    await db.from('ministry_messages')
      .update({ content, edited_at: new Date().toISOString() })
      .eq('id', messageId)
      .eq('ministry_id', id)
      .eq('author_id', user.id)
  }

  const msgs: Record<string, { text: string; cls: string }> = {
    criado:           { text: 'Ministério criado com sucesso.', cls: 'bg-green-50 border-green-200 text-green-700' },
    atualizado:       { text: 'Informações atualizadas.', cls: 'bg-green-50 border-green-200 text-green-700' },
    lider_atribuido:  { text: 'Líder atribuído com sucesso.', cls: 'bg-green-50 border-green-200 text-green-700' },
  }
  const msgInfo = msg ? msgs[msg] : null
  const INPUT = 'w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400'
  const base = `/${slug}/ministerios/${id}`

  return (
    <main className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
      <MarkMuralRead kind="ministry" unitId={id} />
      {/* Coluna lateral — mobile: faixa com os números no topo / desktop: coluna à direita */}
      <aside className="order-first lg:order-last w-full lg:w-72 shrink-0 border-b lg:border-b-0 lg:border-l border-gray-200 bg-gray-50/50 overflow-y-auto p-3 lg:p-4 space-y-2 lg:space-y-3">
        <div className="flex lg:grid lg:grid-cols-2 gap-2">
          <Link href={`${base}/equipe`} className="flex-1 group bg-white rounded-xl border border-gray-200 p-2.5 lg:p-3 transition-all hover:shadow-md hover:-translate-y-0.5">
            <div className="flex items-center gap-2">
              <div className="rounded-lg bg-brand-50 p-1.5"><Users size={14} className="text-brand-600" /></div>
              <div>
                <p className="text-base lg:text-lg font-bold text-gray-900 leading-none">{memberCount ?? 0}</p>
                <p className="text-[10px] text-gray-500">Membros</p>
              </div>
            </div>
          </Link>
          <Link href={`/${slug}/pendentes`} className="flex-1 group bg-white rounded-xl border border-gray-200 p-2.5 lg:p-3 transition-all hover:shadow-md hover:-translate-y-0.5">
            <div className="flex items-center gap-2">
              <div className="rounded-lg bg-amber-50 p-1.5"><ClipboardList size={14} className="text-amber-600" /></div>
              <div>
                <p className="text-base lg:text-lg font-bold text-gray-900 leading-none">{pendingCount ?? 0}</p>
                <p className="text-[10px] text-gray-500">Pendências</p>
              </div>
            </div>
          </Link>
        </div>

        {linkedSchool ? (
          <Link href={`/${slug}/escolas/${linkedSchool.id}`}
            className="group hidden lg:flex items-center gap-3 bg-white rounded-xl border border-gray-200 p-3 transition-all hover:shadow-md hover:-translate-y-0.5">
            <div className="rounded-lg bg-indigo-50 p-1.5"><GraduationCap size={14} className="text-indigo-600" /></div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-gray-900 truncate">{linkedSchool.name}</p>
              <p className="text-[10px] text-gray-500">Escola vinculada a este ministério — turmas e matrícula</p>
            </div>
          </Link>
        ) : isManagement ? (
          <Link href={`/${slug}/escolas/nova?ministry_id=${id}`}
            className="hidden lg:flex items-center gap-3 bg-white rounded-xl border border-dashed border-gray-300 p-3 text-gray-500 transition-all hover:border-indigo-300 hover:text-indigo-600">
            <div className="rounded-lg bg-gray-50 p-1.5"><GraduationCap size={14} /></div>
            <p className="text-xs font-medium">Criar escola vinculada a este ministério</p>
          </Link>
        ) : null}

        <div className="hidden lg:block bg-white rounded-xl border border-gray-200 p-4">
          {canWrite ? (
            <>
              <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">Informações</h3>
              {ministry.linked_role && (
                <p className="text-[10px] text-indigo-600 font-medium mb-2 bg-indigo-50 inline-block px-1.5 py-0.5 rounded capitalize">Função: {ministry.linked_role}</p>
              )}
              <form action={handleUpdate} className="space-y-2">
                <input name="name" defaultValue={ministry.name} required placeholder="Nome curto (ex: CM)" className={`${INPUT} text-xs`} />
                <input name="long_name" defaultValue={ministry.long_name ?? ''} placeholder="Nome por extenso (ex: Comunicação e Mobilização)" className={`${INPUT} text-xs`} />
                <LocaleContentTabs label="Descrição" name="description" rows={2}
                  defaultValue={ministry.description ?? ''} placeholder="Descrição..."
                  translationsName="description_translations"
                  defaultTranslations={(ministry as unknown as { description_translations: Partial<Record<'en' | 'es', string>> | null }).description_translations ?? {}} />
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" name="active" defaultChecked={ministry.active} className="rounded border-gray-300 text-brand-500 h-3.5 w-3.5" />
                  <span className="text-xs text-gray-600">Ativo</span>
                </label>
                <label className="flex items-start gap-2 cursor-pointer">
                  <input type="checkbox" name="is_dh_unit" defaultChecked={ministry.is_dh_unit} className="mt-0.5 rounded border-gray-300 text-brand-500 h-3.5 w-3.5" />
                  <span className="text-xs text-gray-600">
                    É o ministério do DH
                    <span className="block text-[10px] text-gray-400">Transferência para cá vale com o aceite do líder, sem o OK final do DH. Não dá acesso de DH a ninguém.</span>
                  </span>
                </label>

                <div className="border-t border-gray-100 pt-2 mt-2 space-y-2">
                  <h4 className="text-[10px] font-semibold text-gray-400 uppercase tracking-wide">Página pública</h4>
                  <input name="slug" defaultValue={ministry.slug ?? ''} placeholder="Slug (URL pública)" className={`${INPUT} text-xs`} />
                  <LocaleContentTabs label="Subtítulo" name="subtitle" rows={2}
                    defaultValue={ministry.subtitle ?? ''} placeholder="Subtítulo"
                    translationsName="subtitle_translations"
                    defaultTranslations={(ministry as unknown as { subtitle_translations: Partial<Record<'en' | 'es', string>> | null }).subtitle_translations ?? {}} />
                  <input name="hero_image_url" defaultValue={ministry.hero_image_url ?? ''} placeholder="URL da imagem hero" className={`${INPUT} text-xs`} />
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" name="is_public" defaultChecked={ministry.is_public} className="rounded border-gray-300 text-brand-500 h-3.5 w-3.5" />
                    <span className="text-xs text-gray-600">Página pública ativa</span>
                  </label>
                  {ministry.is_public && ministry.slug && (
                    <a
                      href={`/${slug}/servir/${ministry.slug}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block text-[10px] text-brand-600 hover:text-brand-700 truncate"
                    >
                      Ver página pública →
                    </a>
                  )}
                </div>

                <SubmitButton className="w-full px-3 py-1.5 text-xs font-medium rounded-lg bg-brand-500 hover:bg-brand-600 text-white transition-colors">
                  Salvar
                </SubmitButton>
              </form>
            </>
          ) : (
            <>
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-sm font-semibold text-gray-900">{ministry.name}</h3>
                <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium ${ministry.active ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                  {ministry.active ? 'Ativo' : 'Inativo'}
                </span>
              </div>
              {ministry.linked_role && (
                <p className="text-[10px] text-indigo-600 font-medium mt-1 bg-indigo-50 inline-block px-1.5 py-0.5 rounded capitalize">Função: {ministry.linked_role}</p>
              )}
              {ministry.description && <p className="text-xs text-gray-500 mt-1">{ministry.description}</p>}
            </>
          )}
        </div>

        {/* Líder — carrega à parte: a lista de usuários da organização é a
            consulta mais cara da tela e não pode segurar o mural. */}
        {isManagement && (
          <Suspense fallback={<div className="hidden lg:block bg-white rounded-xl border border-gray-200 p-4 h-24 animate-pulse" />}>
            <LeaderPanel slug={slug} ministryId={id} orgId={orgId} canAssignLeader={canAssignLeadership(role)} />
          </Suspense>
        )}

        {/* Eventos que o ministério organiza (quem lidera o ministério gerencia o evento). */}
        {canWrite && <LinkedEventsCard slug={slug} by="ministerio" unitId={id} createHref={`/${slug}/eventos/novo?ministerio=${id}`} />}
      </aside>

      {/* Coluna principal — mural */}
      <div className="flex-1 flex flex-col min-h-0 min-w-0 order-last lg:order-first">
        {msgInfo && (
          <div className={`border rounded-lg px-4 py-3 text-sm mx-3 mt-3 md:mx-6 md:mt-6 ${msgInfo.cls}`}>
            {msgInfo.text}
          </div>
        )}
        {erro && (
          <div className="border rounded-lg px-4 py-3 text-sm mx-3 mt-3 md:mx-6 md:mt-6 bg-red-50 border-red-200 text-red-700">
            {erro}
          </div>
        )}
        <MuralClient
          messages={messages}
          members={members}
          currentUserId={user.id}
          currentUserName={authorName}
          canDelete={canWrite || isManagement}
          nextColor={nextColor}
          postAction={postMessage}
          deleteAction={deleteMessage}
          editAction={editMessage}
        />
      </div>
    </main>
  )
}
