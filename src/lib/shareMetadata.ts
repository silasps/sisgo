import { cache } from 'react'
import type { Metadata } from 'next'
import { createAdminClient } from '@/lib/supabase/admin'

// Prévia de link (WhatsApp, Telegram, e-mail…) das páginas públicas da base.
// Padrão de Google Forms / Typeform / Calendly: o título diz O QUE é o link
// ("Formulário de inscrição — ETED X"), a descrição diz de QUEM é e o que a
// pessoa vai fazer, e a imagem é a logo de quem enviou (a base; sem logo
// cadastrada, a do SISGO). Nunca dados pessoais — a prévia aparece para
// qualquer um que veja a conversa.
const SITE = (process.env.NEXT_PUBLIC_SITE_URL || 'https://sisgomission.com').replace(/\/$/, '')

export const getShareOrg = cache(async (slug: string) => {
  const { data } = await createAdminClient().from('organizations')
    .select('id, name, logo_url').eq('slug', slug).eq('active', true).maybeSingle()
  return data as { id: string; name: string; logo_url: string | null } | null
})

export async function shareMetadata(slug: string, opts: { title: string; description: string; noindex?: boolean }): Promise<Metadata> {
  const org = await getShareOrg(slug)
  const siteName = org?.name ?? 'SISGO'
  const image = org?.logo_url
    ? { url: org.logo_url, alt: siteName }
    : { url: `${SITE}/icons/icon-512x512.png`, width: 512, height: 512, alt: 'SISGO' }
  return {
    metadataBase: new URL(SITE),
    title: opts.title,
    description: opts.description,
    openGraph: { title: opts.title, description: opts.description, siteName, images: [image], locale: 'pt_BR', type: 'website' },
    twitter: { card: 'summary', title: opts.title, description: opts.description, images: [image.url] },
    ...(opts.noindex ? { robots: { index: false, follow: false } } : {}),
  }
}

/** Texto padrão dos formulários longos (inscrição de aluno/obreiro). */
export const FORM_SHARE_HINT = 'Preencha com calma: suas respostas ficam salvas e dá para continuar depois.'
