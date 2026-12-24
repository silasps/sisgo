import { cookies } from 'next/headers'

// Link público de matrícula direta (/escola/.../turma/[classId]/matricula)
// cria um rascunho novo a cada visita. Para quem fecha e abre o link de
// novo no mesmo aparelho não perder o que já preencheu, o rascunho
// começado fica lembrado num cookie por turma (só neste navegador,
// httpOnly) e a página /matricula volta para ele — "?nova=1" ignora.

const MAX_AGE = 60 * 60 * 24 * 30

function cookieName(classId: string): string {
  return `sisgo_rascunho_${classId.replace(/[^a-zA-Z0-9-]/g, '')}`
}

/** Lembra o rascunho desta turma (chamar de Server Action — page não grava cookie). */
export async function rememberDraft(slug: string, classId: string, token: string) {
  const store = await cookies()
  // Gravar cookie numa Server Action faz o Next renderizar a página de novo
  // no servidor: só na primeira etapa salva, não a cada "Continuar".
  if (store.get(cookieName(classId))?.value === token) return
  store.set(cookieName(classId), token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: `/${slug}`,
    maxAge: MAX_AGE,
  })
}

/** Token do rascunho lembrado para a turma, se houver (quem chama confere se ainda é rascunho). */
export async function rememberedDraftToken(classId: string): Promise<string | null> {
  const store = await cookies()
  const value = store.get(cookieName(classId))?.value ?? ''
  return /^[A-Za-z0-9_-]{8,128}$/.test(value) ? value : null
}
