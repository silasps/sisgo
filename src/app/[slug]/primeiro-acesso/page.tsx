import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { redirect } from 'next/navigation'
import { Toaster } from 'sonner'
import { isMissingPhone } from '@/lib/profile-completion'
import { TrocarSenhaInicialForm } from './TrocarSenhaInicialForm'
import { CompletarCadastroInicialForm } from './CompletarCadastroInicialForm'
import { SairButton } from './SairButton'

type Props = { params: Promise<{ slug: string }> }

export default async function PrimeiroAcessoPage({ params }: Props) {
  const { slug } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const mustChangePassword = (user.user_metadata as Record<string, unknown> | null)?.must_change_password === true
  const missingPhone = !mustChangePassword && await isMissingPhone(createAdminClient(), user.id)

  if (!mustChangePassword && !missingPhone) redirect(`/${slug}/dashboard`)

  return (
    <div className="min-h-dvh flex items-center justify-center bg-gray-50 px-4">
      <div className="w-full max-w-sm bg-white rounded-xl border border-gray-200 p-6">
        {mustChangePassword ? (
          <>
            <h1 className="text-lg font-semibold text-gray-900">Defina sua senha</h1>
            <p className="text-sm text-gray-500 mt-1 mb-5">
              Antes de continuar, defina uma senha nova, só sua.
            </p>
            <TrocarSenhaInicialForm slug={slug} />
          </>
        ) : (
          <>
            <h1 className="text-lg font-semibold text-gray-900">Complete seu cadastro</h1>
            <p className="text-sm text-gray-500 mt-1 mb-5">
              Falta só o seu telefone — é rápido e o resto do cadastro dá pra completar depois, aos poucos.
            </p>
            <CompletarCadastroInicialForm slug={slug} />
          </>
        )}
        <SairButton />
      </div>
      {/* Esta tela fica fora do layout do admin — sem isso os toasts não aparecem. */}
      <Toaster position="top-center" richColors closeButton />
    </div>
  )
}
