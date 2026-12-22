import type { EventFormDict } from '@/lib/i18n/eventForm'
import type { EventFormConfig, EventFormData, EventPricingInput } from '@/lib/school/eventForm'
import type { CategoriaHospedagem } from '@/lib/students/classCapacity'
import type { OrganizerContactInfo } from '@/components/forms/OrganizerContact'

export type EvFormData = {
  s1?: Record<string, string>
  s4?: Record<string, string>
  s5?: Record<string, string>
  s8?: Record<string, string>
  s12?: Record<string, string>
  ev?: EventFormData
  payment_receipt?: { path?: string; name?: string }
}

export type Patch = Partial<Record<'s1' | 's4' | 's5' | 's8' | 's12', Record<string, string>>> & { ev?: Partial<EventFormData> }

export type StepId = 'dados' | 'familia' | 'pacote' | 'hospedagem' | 'saude' | 'termos'

export type EventInfo = {
  start: string | null
  end: string | null
  location: string | null
  /** Imagem de capa do evento (schools.hero_image_url, em Configurações da escola). */
  imageUrl?: string | null
  name?: string
}

export type StepProps = {
  d: EventFormDict
  slug: string
  token: string
  data: EvFormData
  config: EventFormConfig
  pricing: EventPricingInput
  event: EventInfo
  busy: boolean
  number: number
  total: number
  onBack?: () => void
  /** Salva a etapa e avança. `checkCapacity` confere as vagas no servidor depois de salvar. */
  onSave: (patch: Patch, opts?: { checkCapacity?: boolean }) => Promise<void>
  categoriesFull: Record<CategoriaHospedagem, boolean> | null
  /** Pacotes sem vaga (id → esgotado). */
  packagesFull: Record<string, boolean>
  /** E-mail e telefone da organização, onde o formulário manda falar com ela. */
  contact: OrganizerContactInfo | null
}
