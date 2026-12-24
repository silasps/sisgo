'use client'

import { useEffect, useRef } from 'react'

// Cópia local do que a pessoa está digitando na etapa aberta (ainda não
// salva no servidor — o servidor só grava ao clicar "Continuar"). Se a
// página recarregar, cair a internet ou o navegador fechar no meio da
// etapa, a etapa volta preenchida. Fica só neste aparelho (localStorage),
// por link (token) e etapa, e é apagada quando a etapa é salva.

const PREFIX = 'sisgo-ev:'
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000

type Saved = Record<string, string | string[]>
type Fields = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement

function storageKey(token: string, step: string, suffix = ''): string {
  return `${PREFIX}${token}:${step}${suffix}`
}

function read<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { t: number; v: T }
    if (!parsed || typeof parsed.t !== 'number' || Date.now() - parsed.t > MAX_AGE_MS) {
      window.localStorage.removeItem(key)
      return null
    }
    return parsed.v
  } catch {
    return null
  }
}

function write(key: string, value: unknown) {
  try { window.localStorage.setItem(key, JSON.stringify({ t: Date.now(), v: value })) } catch { /* modo privado / cota cheia */ }
}

function remove(key: string) {
  try { window.localStorage.removeItem(key) } catch { /* idem */ }
}

/** Apaga a cópia local de uma etapa (salva no servidor) ou, sem `step`, de todo o link (inscrição enviada). */
export function clearStepBackup(token: string, step?: string) {
  try {
    const start = step ? storageKey(token, step) : `${PREFIX}${token}:`
    for (let i = window.localStorage.length - 1; i >= 0; i--) {
      const key = window.localStorage.key(i)
      if (key && (step ? key === start || key.startsWith(`${start}:`) : key.startsWith(start))) window.localStorage.removeItem(key)
    }
  } catch { /* idem */ }
}

// Campo com `name` (os do formulário) ou `data-backup` (o número visível do
// telefone, cujo `name` fica num input escondido que não dá pra restaurar).
function fieldKey(el: Fields): string | null {
  const backup = el.getAttribute('data-backup')
  if (backup) return `@${backup}`
  return el.name || null
}

function skip(el: Fields): boolean {
  return el instanceof HTMLInputElement && ['hidden', 'file', 'password', 'submit', 'button', 'reset', 'image'].includes(el.type)
}

function collect(root: HTMLElement): Saved {
  const out: Saved = {}
  root.querySelectorAll<Fields>('input, select, textarea').forEach(el => {
    if (skip(el)) return
    const key = fieldKey(el)
    if (!key) return
    if (el instanceof HTMLInputElement && el.type === 'radio') {
      if (el.checked) out[key] = el.value
    } else if (el instanceof HTMLInputElement && el.type === 'checkbox') {
      const list = Array.isArray(out[key]) ? out[key] as string[] : []
      if (el.checked) list.push(el.value)
      out[key] = list
    } else {
      out[key] = el.value
    }
  })
  return out
}

function elementsFor(root: HTMLElement, key: string): Fields[] {
  const selector = key.startsWith('@')
    ? `[data-backup="${CSS.escape(key.slice(1))}"]`
    : `[name="${CSS.escape(key)}"]`
  return Array.from(root.querySelectorAll<Fields>(selector)).filter(el => !skip(el) && !el.disabled)
}

// Valor posto do jeito que o React percebe (setter nativo + evento): vale
// também para campo controlado (CPF, sexo, telefone), não só defaultValue.
function setNativeValue(el: Fields, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
    : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype
    : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value)
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
}

function apply(root: HTMLElement, saved: Saved) {
  for (const [key, value] of Object.entries(saved)) {
    for (const el of elementsFor(root, key)) {
      if (el instanceof HTMLInputElement && el.type === 'radio') {
        if (el.value === value && !el.checked) el.click()
      } else if (el instanceof HTMLInputElement && el.type === 'checkbox') {
        const should = Array.isArray(value) && value.includes(el.value)
        if (el.checked !== should) el.click()
      } else if (typeof value === 'string' && el.value !== value) {
        setNativeValue(el, value)
      }
    }
  }
}

/** Guarda os campos da etapa (chamar no onInput/onChange do contêiner). */
export function backupStepFields(root: HTMLElement | null, token: string, step: string) {
  if (!root) return
  const key = storageKey(token, step)
  // Mescla com o que já estava: campo que só aparece depois de uma escolha
  // (ex.: passaporte) não some da cópia enquanto está escondido.
  write(key, { ...(read<Saved>(key) ?? {}), ...collect(root) })
}

/**
 * Devolve à etapa o que estava digitado e não foi salvo. Roda duas vezes:
 * a primeira pode revelar campos (ex.: "não sou brasileiro" mostra
 * passaporte) que só existem depois do re-render.
 */
export function useRestoreStepFields(root: React.RefObject<HTMLElement | null>, token: string, step: string) {
  useEffect(() => {
    const saved = read<Saved>(storageKey(token, step))
    if (!saved || !root.current) return
    apply(root.current, saved)
    const timer = window.setTimeout(() => { if (root.current) apply(root.current, saved) }, 80)
    return () => window.clearTimeout(timer)
  }, [root, token, step])
}

/**
 * Cópia local de um estado React da etapa (ex.: a lista de familiares, que
 * não são campos com name). `restore` recebe a cópia ao montar; enquanto o
 * valor for igual ao que veio do servidor, não guarda nada.
 */
export function useStateBackup<T>(token: string, step: string, value: T, restore: (saved: T) => void) {
  const key = storageKey(token, step, ':state')
  const initial = useRef(JSON.stringify(value))
  const ready = useRef(false)
  const restoreRef = useRef(restore)
  restoreRef.current = restore

  useEffect(() => {
    const saved = read<T>(key)
    if (saved !== null && JSON.stringify(saved) !== initial.current) restoreRef.current(saved)
    ready.current = true
  }, [key])

  useEffect(() => {
    if (!ready.current) return
    const json = JSON.stringify(value)
    if (json === initial.current) remove(key)
    else write(key, value)
  }, [key, value])
}
