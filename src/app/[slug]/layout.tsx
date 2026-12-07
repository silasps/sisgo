import { createClient } from '@/lib/supabase/server'
import { notFound } from 'next/navigation'
import { accentCssVars } from '@/lib/accent-colors'
import type { Metadata } from 'next'
import { shareMetadata, getShareOrg } from '@/lib/shareMetadata'

type Props = { children: React.ReactNode; params: Promise<{ slug: string }> }

// Prévia padrão de qualquer link da base (páginas sem metadata própria).
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const org = await getShareOrg(slug)
  // Só a prévia (og/twitter): o <title> das abas continua o de cada página
  // (ou "SISGO"), sem trocar o nome nas telas do sistema.
  const { openGraph, twitter, metadataBase } = await shareMetadata(slug, {
    title: org?.name ?? 'SISGO', description: 'Escolas, ministérios e inscrições da base.',
  })
  return { openGraph, twitter, metadataBase }
}

export default async function PublicSlugLayout({ children, params }: Props) {
  const { slug } = await params
  const supabase = await createClient()

  const { data: org } = await supabase
    .from('organizations')
    .select('id, name, slug, city, state, email, phone, website, logo_url, accent_color')
    .eq('slug', slug)
    .eq('active', true)
    .single()

  if (!org) notFound()

  return (
    <>
      <style>{`:root{${accentCssVars(org.accent_color ?? 'laranja')}}`}</style>
      {children}
    </>
  )
}
