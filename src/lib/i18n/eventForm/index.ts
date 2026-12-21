import type { Lang } from '@/lib/i18n/forms'
import { eventFormPt, type EventFormDict } from './pt'
import { eventFormEn } from './en'
import { eventFormEs } from './es'

export type { EventFormDict }

const DICTS: Record<Lang, EventFormDict> = { pt: eventFormPt, en: eventFormEn, es: eventFormEs }

export function getEventFormDict(lang: Lang): EventFormDict {
  return DICTS[lang]
}
