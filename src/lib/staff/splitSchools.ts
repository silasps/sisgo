export type InstitutionSchoolEntry = { escola: string; base: string; pais: string; mesAno: string }

const isAcronym = (s: string) => /^[A-ZÀ-Ý0-9.-]{2,8}$/.test(s)

// "A, B e C" → [A, B, C]. O "e" sozinho só separa siglas ("ETED e EMF"), senão
// quebraria nomes como "Escola de Artes e Missões".
function splitList(text: string): string[] {
  const byComma = text.split(/[,;\n+]/).map(s => s.trim()).filter(Boolean)
  const parts = byComma.flatMap((part, i) => {
    const byAnd = part.split(/\s+(?:e|y|and|&)\s+/i).map(s => s.trim()).filter(Boolean)
    const lastOfList = byComma.length > 1 && i === byComma.length - 1
    return byAnd.length > 1 && (byAnd.every(isAcronym) || (lastOfList && byAnd.length === 2 && !/^(escola|curso|semin|escuela|school)/i.test(part))) ? byAnd : [part]
  })
  return parts.map(s => s.replace(/^(?:e|y|and)\s+/i, ''))
}

/**
 * Várias escolas escritas num bloco só viram um bloco para cada. As bases
 * acompanham quando há uma por escola. O mês/ano fica só na última: não dá para
 * saber de qual é, e a pessoa confere. Devolve null se há só uma escola.
 */
export function splitSchoolEntry(row: InstitutionSchoolEntry): InstitutionSchoolEntry[] | null {
  const names = splitList(row.escola)
  if (names.length < 2) return null
  const bases = splitList(row.base)
  const countries = splitList(row.pais)
  return names.map((escola, i) => ({
    escola,
    base: bases.length === names.length ? bases[i] : row.base,
    pais: countries.length === names.length ? countries[i] : row.pais,
    mesAno: i === names.length - 1 ? row.mesAno : '',
  }))
}
