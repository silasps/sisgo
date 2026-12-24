'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { currentPeriod, roleGroup, susScore } from '@/lib/research/usage'
import { isSurveyEligible } from '@/lib/research/eligibility'

async function context(slug: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const db = createAdminClient()
  const { data: org } = await db.from('organizations').select('id').eq('slug', slug).maybeSingle()
  if (!org) redirect('/login')
  const { role, preview } = await getCurrentOrganizationRole(supabase, user.id, org.id)
  return { db, userId: user.id, orgId: org.id, role, preview }
}

// Grava as respostas SEM user_id (usability_survey_answers) e, à parte, só
// que a pessoa já respondeu neste trimestre (usability_survey_status).
export async function responderSus(slug: string, formData: FormData) {
  const ctx = await context(slug)
  if (ctx.preview || !(await isSurveyEligible(ctx))) redirect(`/${slug}/dashboard`)
  const period = currentPeriod()
  const answers = Array.from({ length: 10 }, (_, i) => Number(formData.get(`q${i + 1}`)))
  const score = susScore(answers)
  if (score === null) redirect(`/${slug}/avaliacao?erro=incompleto`)
  const { data: status } = await ctx.db.from('usability_survey_status').select('answered')
    .eq('organization_id', ctx.orgId).eq('user_id', ctx.userId).eq('period', period).maybeSingle()
  if (status?.answered) redirect(`/${slug}/avaliacao`)
  const comment = String(formData.get('comment') ?? '').trim().slice(0, 1000) || null
  await ctx.db.from('usability_survey_answers').insert({
    organization_id: ctx.orgId, period, role_group: roleGroup(ctx.role), answers, score, comment,
  })
  await ctx.db.from('usability_survey_status').upsert(
    { organization_id: ctx.orgId, user_id: ctx.userId, period, answered: true, snoozed_until: null },
    { onConflict: 'organization_id,user_id,period' },
  )
  revalidatePath(`/${slug}/dashboard`)
  redirect(`/${slug}/avaliacao?ok=1`)
}

/** "Agora não": volta a perguntar daqui a 7 dias (dentro do mesmo trimestre). */
export async function adiarSus(slug: string) {
  const ctx = await context(slug)
  const until = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10)
  await ctx.db.from('usability_survey_status').upsert(
    { organization_id: ctx.orgId, user_id: ctx.userId, period: currentPeriod(), answered: false, snoozed_until: until },
    { onConflict: 'organization_id,user_id,period' },
  )
  revalidatePath(`/${slug}/dashboard`)
}
