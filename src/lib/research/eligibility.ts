import { createAdminClient } from '@/lib/supabase/admin'
import { getMyMinistries, getMySchools, type UnitAccessContext } from '@/lib/auth/unit-access'
import { SURVEY_ROLES, currentPeriod } from './usage'

/** Responde ao questionário SUS: papéis de liderança e quem lidera alguma unidade. */
export async function isSurveyEligible(ctx: UnitAccessContext): Promise<boolean> {
  if (SURVEY_ROLES.includes(ctx.role)) return true
  const [schools, ministries] = await Promise.all([getMySchools(ctx), getMyMinistries(ctx)])
  return schools.some(s => s.link === 'lider') || ministries.some(m => m.link === 'lider')
}

/** Mostrar o convite do questionário no Início? (elegível, não respondeu nem adiou neste trimestre). */
export async function shouldPromptSurvey(ctx: UnitAccessContext): Promise<boolean> {
  if (ctx.preview || !(await isSurveyEligible(ctx))) return false
  const { data } = await createAdminClient().from('usability_survey_status')
    .select('answered, snoozed_until')
    .eq('organization_id', ctx.orgId).eq('user_id', ctx.userId).eq('period', currentPeriod())
    .maybeSingle()
  if (!data) return true
  if (data.answered) return false
  return !data.snoozed_until || data.snoozed_until < new Date().toISOString().slice(0, 10)
}
