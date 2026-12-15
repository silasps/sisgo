/**
 * Países e continentes do balanço de fim de ano ("Presença em N países",
 * agrupado por continente). O nome em português vem do Intl — aqui só o
 * código ISO 3166-1 alfa-2 e o grupo.
 */

export type ContinentKey = 'america_latina' | 'america_norte' | 'europa' | 'africa' | 'asia_oceania'

export const CONTINENT_LABELS: Record<ContinentKey, string> = {
  america_latina: 'América Latina',
  america_norte: 'América do Norte',
  europa: 'Europa',
  africa: 'África',
  asia_oceania: 'Ásia e Oceania',
}

export const CONTINENT_ORDER: ContinentKey[] = ['america_latina', 'america_norte', 'europa', 'africa', 'asia_oceania']

const GROUPS: Record<ContinentKey, string> = {
  america_latina: 'AR BO BR CL CO EC GY PY PE SR UY VE GF FK MX BZ CR SV GT HN NI PA CU DO HT JM TT BS BB AG DM GD KN LC VC PR AW CW',
  america_norte: 'US CA GL BM',
  europa: 'AL AD AT BY BE BA BG HR CY CZ DK EE FI FR DE GR HU IS IE IT XK LV LI LT LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SE CH UA GB VA FO GI',
  africa: 'DZ AO BJ BW BF BI CV CM CF TD KM CG CD CI DJ EG GQ ER SZ ET GA GM GH GN GW KE LS LR LY MG MW ML MR MU MA MZ NA NE NG RW ST SN SC SL SO ZA SS SD TZ TG TN UG ZM ZW EH RE YT',
  asia_oceania: 'AF AM AZ BH BD BT BN KH CN GE HK IN ID IR IQ IL JP JO KZ KW KG LA LB MO MY MV MN MM NP KP OM PK PS PH QA SA SG KR LK SY TW TJ TH TL TR TM AE UZ VN YE AU FJ KI MH FM NR NZ PW PG WS SB TO TV VU NC PF',
}

const CONTINENT_OF = new Map<string, ContinentKey>()
for (const key of CONTINENT_ORDER) for (const iso of GROUPS[key].split(' ')) CONTINENT_OF.set(iso, key)

export function continentOf(iso: string): ContinentKey {
  return CONTINENT_OF.get(iso.toUpperCase()) ?? 'asia_oceania'
}

const regionNames = new Intl.DisplayNames(['pt-BR'], { type: 'region' })

export function countryName(iso: string | null | undefined): string {
  if (!iso) return ''
  try { return regionNames.of(iso.toUpperCase()) ?? iso } catch { return iso }
}

/** Opções do select de país: Brasil primeiro, o resto em ordem alfabética. */
export function countryOptions(): Array<{ iso: string; name: string }> {
  const all = [...CONTINENT_OF.keys()].filter(i => i !== 'BR').map(iso => ({ iso, name: countryName(iso) }))
  all.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
  return [{ iso: 'BR', name: 'Brasil' }, ...all]
}

export const BR_STATES: Array<{ uf: string; name: string }> = [
  ['AC', 'Acre'], ['AL', 'Alagoas'], ['AP', 'Amapá'], ['AM', 'Amazonas'], ['BA', 'Bahia'], ['CE', 'Ceará'],
  ['DF', 'Distrito Federal'], ['ES', 'Espírito Santo'], ['GO', 'Goiás'], ['MA', 'Maranhão'], ['MT', 'Mato Grosso'],
  ['MS', 'Mato Grosso do Sul'], ['MG', 'Minas Gerais'], ['PA', 'Pará'], ['PB', 'Paraíba'], ['PR', 'Paraná'],
  ['PE', 'Pernambuco'], ['PI', 'Piauí'], ['RJ', 'Rio de Janeiro'], ['RN', 'Rio Grande do Norte'],
  ['RS', 'Rio Grande do Sul'], ['RO', 'Rondônia'], ['RR', 'Roraima'], ['SC', 'Santa Catarina'], ['SP', 'São Paulo'],
  ['SE', 'Sergipe'], ['TO', 'Tocantins'],
].map(([uf, name]) => ({ uf, name }))

export function stateName(uf: string | null | undefined): string {
  if (!uf) return ''
  return BR_STATES.find(s => s.uf === uf.toUpperCase())?.name ?? uf
}
