// "Voltar" leva para onde a pessoa estava (princípio 3, CLAUDE.md).
// Guarda, por aba do navegador, o caminho percorrido dentro do sistema. Só
// endereços — nada de nomes — em sessionStorage. Sem caminho (link aberto
// direto, aba nova), quem usa cai na tela "mãe".

export type Visit = { place: string; url: string }
/** O que a pessoa fez logo antes de mudar de tela. */
export type Move = 'link' | 'menu' | 'submit'

const MAX = 30
const ID = '[0-9a-f]{8}-[0-9a-f-]{27}'
// Telas próprias dentro de uma unidade: têm o seu "voltar" para a unidade.
const OWN = new RegExp(`/(certificado|desligamento)/|/carteirinha/imprimir$|/formulario/visualizar$|^/financeiro/repasses/.`)
// Abas da mesma unidade/área contam como um lugar só.
const UNITS = [
  new RegExp(`^/escolas/${ID}/turmas/${ID}`),
  new RegExp(`^/(escolas|ministerios|pessoas|eventos)/${ID}`),
  /^\/(financeiro|cozinha|manutencao)(?=\/|$)/,
]

export function placeOf(pathname: string): string {
  const [, slug = '', ...rest] = pathname.replace(/\/+$/, '').split('/')
  const path = '/' + rest.join('/')
  if (!OWN.test(path)) {
    for (const re of UNITS) {
      const hit = path.match(re)
      if (hit) return `/${slug}${hit[0]}`
    }
  }
  return `/${slug}${path}`
}

/** Caminho depois de abrir `url`. */
export function nextStack(stack: Visit[], url: string, move: Move): Visit[] {
  const place = placeOf(url.split(/[?#]/)[0])
  const visit = { place, url }
  const slug = place.split('/')[1]
  // Menu, Início e troca de instituição recomeçam o caminho.
  if (move === 'menu' || place === `/${slug}/dashboard` || stack.some(v => v.place.split('/')[1] !== slug)) return [visit]
  // Já passou por aqui: volta a esse ponto, sem ficar em círculo.
  const seen = stack.findIndex(v => v.place === place)
  if (seen >= 0) return [...stack.slice(0, seen), visit]
  // Enviou um formulário e foi levada a outra tela: a do formulário sai do
  // caminho (o cadastro já foi criado ou excluído).
  const base = move === 'submit' ? stack.slice(0, -1) : stack
  return [...base, visit].slice(-MAX)
}

/** Endereço de onde a pessoa veio, ou null. */
export function originOf(stack: Visit[], pathname: string): string | null {
  const top = stack[stack.length - 1]
  if (!top || top.place !== placeOf(pathname)) return null
  return stack[stack.length - 2]?.url ?? null
}

// ---- estado no navegador ----
const KEY = 'sisgo_back_stack'
let stack: Visit[] | null = null
const snapshots = new Map<string, Visit[]>()
const listeners = new Set<() => void>()

function current(): Visit[] {
  if (stack) return stack
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) ?? '[]')
    stack = Array.isArray(saved) ? saved.filter(v => typeof v?.place === 'string' && typeof v?.url === 'string') : []
  } catch { stack = [] }
  return stack
}

export function recordVisit(url: string, move: Move | 'history') {
  if (move === 'history') {
    // Voltar/avançar do próprio navegador: retoma o caminho daquela tela. Sem
    // registro dela (página recarregada), não inventa de onde a pessoa veio.
    const known = current().some(v => v.place === placeOf(url.split('?')[0]))
    stack = snapshots.get(url) ?? nextStack(current(), url, known ? 'link' : 'menu')
  } else {
    stack = nextStack(current(), url, move)
  }
  snapshots.set(url, stack)
  try { sessionStorage.setItem(KEY, JSON.stringify(stack)) } catch { /* sem armazenamento: vale só na memória */ }
  listeners.forEach(l => l())
}

export function subscribeBack(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export const readOrigin = (pathname: string) => originOf(current(), pathname)
