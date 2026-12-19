import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { shareMetadata, getShareOrg } from '@/lib/shareMetadata'
import { resolveInviteLink } from '@/lib/staff/inviteLinks'
import { InviteLinkStartForm } from './InviteLinkStartForm'

// Link fixo de inscrição de obreiro de uma unidade (lib/staff/inviteLinks):
// quem abre se candidata pra ela e segue direto pro formulário definitivo.
// Aqui só pede nome, WhatsApp e e-mail — nada é criado só por abrir a página.
type Props = { params: Promise<{ slug: string; code: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, code } = await params
  const [org, link] = await Promise.all([getShareOrg(slug), resolveInviteLink(slug, code)])
  return shareMetadata(slug, {
    title: link && !link.revoked
      ? `Inscrição para servir em ${link.unitLabel}${org ? ` · ${org.name}` : ''}`
      : `Inscrição de obreiro${org ? ` · ${org.name}` : ''}`,
    description: 'Preencha seus dados e siga direto para o formulário de inscrição.',
    noindex: true,
  })
}

export default async function InscricaoObreiroPorLinkPage({ params }: Props) {
  const { slug, code } = await params
  const link = await resolveInviteLink(slug, code)
  if (!link) notFound()

  return (
    <div className="min-h-dvh bg-gray-50 px-4 py-8">
      <div className="mx-auto w-full max-w-md space-y-5">
        <div className="text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-gray-400">{link.orgName}</p>
          <h1 className="mt-1 text-2xl font-bold text-gray-900">Inscrição para servir</h1>
          <p className="mt-1 text-sm font-medium text-violet-700">{link.unitLabel}</p>
        </div>

        {link.revoked ? (
          <div className="rounded-xl border border-gray-200 bg-white p-6 text-center text-sm text-gray-600">
            Este link não está mais ativo. Peça um novo a quem te enviou.
          </div>
        ) : (
          <InviteLinkStartForm slug={slug} code={code} unitLabel={link.unitLabel} />
        )}
      </div>
    </div>
  )
}
