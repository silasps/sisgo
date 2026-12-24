'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'

export type CalloutSegment = {
  key: string
  label: string
  value: number
  color: string
  /** Grupo a que o item pertence (ex.: "Cadastro", "Pré-inscrição") — aparece no detalhe. */
  group?: string
}

const NAME_INK = '#6B7280'   // gray-500
const VALUE_INK = '#111827'  // gray-900
const MUTED_INK = '#9CA3AF'  // gray-400
const LEADER_INK = '#D1D5DB' // gray-300
const SLICE_GAP = 2          // vão entre fatias (px), cor da superfície

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

function fmtPct(p: number) {
  return `${p.toLocaleString('pt-BR', { maximumFractionDigits: p > 0 && p < 10 ? 1 : 0 })}%`
}

/** Quebra o nome em até 2 linhas pela largura disponível (estimativa por caractere). */
function wrapLabel(text: string, maxChars: number): string[] {
  const words = text.split(' ')
  const lines: string[] = []
  let cur = ''
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w
    if (next.length <= maxChars || !cur) cur = next
    else { lines.push(cur); cur = w }
  }
  if (cur) lines.push(cur)
  if (lines.length > 2) {
    const second = lines.slice(1).join(' ')
    return [lines[0], second.length > maxChars ? `${second.slice(0, Math.max(1, maxChars - 1))}…` : second]
  }
  return lines.map(l => (l.length > maxChars + 2 ? `${l.slice(0, Math.max(1, maxChars - 1))}…` : l))
}

/**
 * Rosca com rótulos externos ligados por linha a cada fatia (nome, número e
 * %), em vez de legenda à parte. Fatias na ordem recebida (quem chama manda a
 * ordem de importância), começando às 12h no sentido horário; itens zerados
 * ficam fora do gráfico e aparecem só na lista completa (recolhida).
 * Mouse em cima (computador): destaca a fatia, mostra o número dela no centro
 * e um tooltip com detalhe. No toque (celular) não há tooltip — os rótulos já
 * trazem tudo.
 */
export function CalloutDonutChart({ segments, unit = 'pessoas', unitSingular = 'pessoa' }: {
  segments: CalloutSegment[]
  unit?: string
  unitSingular?: string
}) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [drawn, setDrawn] = useState(false)
  const [revealed, setRevealed] = useState(false)
  const [hovered, setHovered] = useState<string | null>(null)
  const [tip, setTip] = useState<{ x: number; y: number } | null>(null)

  useIsoLayoutEffect(() => {
    const el = wrapRef.current
    if (!el) return
    setWidth(el.clientWidth)
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    if (!width || drawn) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduced) { setDrawn(true); setRevealed(true); return }
    const raf = requestAnimationFrame(() => setDrawn(true))
    return () => cancelAnimationFrame(raf)
  }, [width, drawn])

  // Depois da entrada, hover/saída sem atraso nos rótulos.
  useEffect(() => {
    if (!drawn || revealed) return
    const t = setTimeout(() => setRevealed(true), 1400)
    return () => clearTimeout(t)
  }, [drawn, revealed])

  const total = segments.reduce((s, x) => s + x.value, 0)
  const active = segments.filter(s => s.value > 0)
  const groupTotals = new Map<string, number>()
  for (const s of segments) if (s.group) groupTotals.set(s.group, (groupTotals.get(s.group) ?? 0) + s.value)
  const unitFor = (n: number) => (n === 1 ? unitSingular : unit)

  // ── Geometria (depende da largura medida) ───────────────────
  const W = width
  const compact = W < 480
  const nameSize = compact ? 10.5 : 12
  const valueSize = compact ? 12 : 14
  const nameLine = nameSize * 1.25
  const valueLine = valueSize * 1.35
  const rOuter = compact ? Math.max(44, Math.min(60, W * 0.17)) : Math.max(70, Math.min(96, W * 0.16))
  const thickness = Math.round(rOuter * 0.32)
  const r = rOuter - thickness / 2
  const elbowOut = compact ? 8 : 12
  const labelGap = compact ? 12 : 22
  const labelMax = Math.max(48, W / 2 - rOuter - elbowOut - labelGap - 4)
  const maxChars = Math.max(6, Math.floor(labelMax / (nameSize * 0.56)))
  const C = 2 * Math.PI * r

  let acc = 0
  const slices = active.map((s, i) => {
    const frac = total > 0 ? s.value / total : 0
    const start = acc
    acc += frac
    const mid = (start + frac / 2) * 2 * Math.PI // radianos a partir das 12h, sentido horário
    const lines = wrapLabel(s.label, maxChars)
    return {
      ...s, i, frac, start, mid, lines,
      right: Math.sin(mid) >= -1e-9 && mid <= Math.PI + 1e-9,
      blockH: lines.length * nameLine + valueLine,
    }
  })

  const pad = 10
  const sideHeight = (side: boolean) =>
    slices.filter(s => s.right === side).reduce((h, s) => h + s.blockH + 6, 0)
  const H = Math.ceil(Math.max(2 * rOuter + 2 * pad + 24, sideHeight(true) + 2 * pad, sideHeight(false) + 2 * pad))
  const cx = W / 2
  const cy = H / 2

  // Posição vertical dos rótulos: começa na altura da fatia e empurra pra
  // baixo/cima até nenhum encostar no outro.
  type Placed = (typeof slices)[number] & { ax: number; ay: number; ex: number; ey: number; ly: number; lx: number }
  const placed: Placed[] = []
  for (const side of [true, false]) {
    const list = slices
      .filter(s => s.right === side)
      .map(s => {
        const sin = Math.sin(s.mid), cos = Math.cos(s.mid)
        return {
          ...s,
          ax: cx + (rOuter + 2) * sin, ay: cy - (rOuter + 2) * cos,
          ex: cx + (rOuter + elbowOut) * sin, ey: cy - (rOuter + elbowOut) * cos,
          ly: cy - (rOuter + elbowOut) * cos,
          lx: side ? cx + rOuter + elbowOut + labelGap : cx - rOuter - elbowOut - labelGap,
        }
      })
      .sort((a, b) => a.ey - b.ey)
    const gap = 6
    for (let k = 0; k < list.length; k++) {
      const minY = k === 0 ? pad + list[k].blockH / 2 : list[k - 1].ly + list[k - 1].blockH / 2 + gap + list[k].blockH / 2
      list[k].ly = Math.max(list[k].ly, minY)
    }
    for (let k = list.length - 1; k >= 0; k--) {
      const maxY = k === list.length - 1 ? H - pad - list[k].blockH / 2 : list[k + 1].ly - list[k + 1].blockH / 2 - gap - list[k].blockH / 2
      list[k].ly = Math.min(list[k].ly, maxY)
    }
    placed.push(...list)
  }

  const hoveredSeg = hovered ? segments.find(s => s.key === hovered) ?? null : null

  function enter(e: React.PointerEvent, key: string) {
    if (e.pointerType !== 'mouse') return
    setHovered(key)
    move(e)
  }
  function move(e: React.PointerEvent) {
    if (e.pointerType !== 'mouse' || !wrapRef.current) return
    const rect = wrapRef.current.getBoundingClientRect()
    setTip({ x: e.clientX - rect.left, y: e.clientY - rect.top })
  }
  function leave() {
    setHovered(null)
    setTip(null)
  }

  const ariaLabel = `${total} ${unitFor(total)}: ` + active.map(s => `${s.label} ${s.value}`).join(', ')

  return (
    <div>
      <div ref={wrapRef} className="relative w-full" style={{ minHeight: width ? undefined : 200 }}>
        {W > 0 && (
          <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel} className="block select-none">
            {/* trilho */}
            <circle cx={cx} cy={cy} r={r} fill="none" stroke="#F3F4F6" strokeWidth={thickness} />

            {slices.map(s => {
              const len = s.frac * C
              const dl = active.length > 1 ? Math.max(0.5, len - SLICE_GAP) : len
              const dim = hovered !== null && hovered !== s.key
              return (
                <circle
                  key={s.key}
                  cx={cx} cy={cy} r={r}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={hovered === s.key ? thickness + 4 : thickness}
                  strokeDasharray={drawn ? `${dl} ${C}` : `0 ${C}`}
                  strokeDashoffset={-s.start * C}
                  transform={`rotate(-90 ${cx} ${cy})`}
                  opacity={dim ? 0.3 : 1}
                  onPointerEnter={e => enter(e, s.key)}
                  onPointerMove={move}
                  onPointerLeave={leave}
                  style={{
                    transition: `stroke-dasharray 0.8s cubic-bezier(.25,.46,.45,.94) ${s.i * 0.06}s, opacity .15s ease, stroke-width .15s ease`,
                    cursor: 'default',
                  }}
                />
              )
            })}

            {/* centro: total, ou a fatia sob o mouse */}
            <text
              x={cx} y={cy + (compact ? 2 : 4)} textAnchor="middle"
              fill={VALUE_INK} fontSize={compact ? 18 : 26} fontWeight={700}
              style={{ fontVariantNumeric: 'tabular-nums' }}
            >
              {hoveredSeg ? hoveredSeg.value : total}
            </text>
            <text x={cx} y={cy + (compact ? 16 : 22)} textAnchor="middle" fill={MUTED_INK} fontSize={compact ? 9 : 11}>
              {hoveredSeg
                ? (hoveredSeg.label.length > (compact ? 12 : 16) ? `${hoveredSeg.label.slice(0, compact ? 11 : 15)}…` : hoveredSeg.label)
                : unitFor(total)}
            </text>

            {/* rótulos com linha até a fatia */}
            {placed.map(s => {
              const dim = hovered !== null && hovered !== s.key
              const anchor = s.right ? 'start' : 'end'
              const lineEndX = s.right ? s.lx - 4 : s.lx + 4
              const top = s.ly - s.blockH / 2
              const pct = total > 0 ? (s.value / total) * 100 : 0
              return (
                <g
                  key={`lbl-${s.key}`}
                  opacity={drawn ? (dim ? 0.35 : 1) : 0}
                  onPointerEnter={e => enter(e, s.key)}
                  onPointerMove={move}
                  onPointerLeave={leave}
                  style={{ transition: `opacity .3s ease ${revealed ? 0 : 0.5 + s.i * 0.05}s` }}
                >
                  <polyline
                    points={`${s.ax},${s.ay} ${s.ex},${s.ey} ${lineEndX},${s.ly}`}
                    fill="none" stroke={LEADER_INK} strokeWidth={1}
                  />
                  <circle cx={s.ax} cy={s.ay} r={2.5} fill={s.color} stroke="#fff" strokeWidth={1} />
                  {s.lines.map((line, li) => (
                    <text
                      key={li}
                      x={s.lx} y={top + nameLine * (li + 1) - 3}
                      textAnchor={anchor} fill={NAME_INK} fontSize={nameSize}
                    >
                      {line}
                    </text>
                  ))}
                  <text
                    x={s.lx} y={top + s.lines.length * nameLine + valueLine - 3}
                    textAnchor={anchor} fontSize={valueSize}
                  >
                    <tspan fill={VALUE_INK} fontWeight={700} style={{ fontVariantNumeric: 'tabular-nums' }}>{s.value}</tspan>
                    <tspan fill={MUTED_INK} fontSize={nameSize}>{`  ${fmtPct(pct)}`}</tspan>
                  </text>
                  {/* área de toque/hover maior que o texto */}
                  <rect
                    x={s.right ? s.lx - 4 : s.lx - labelMax}
                    y={top - 2}
                    width={labelMax + 4}
                    height={s.blockH + 4}
                    fill="transparent"
                  />
                </g>
              )
            })}
          </svg>
        )}

        {hoveredSeg && tip && (
          <div
            className="pointer-events-none absolute z-10 min-w-[11rem] rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs shadow-lg"
            style={{
              left: tip.x > W - 200 ? undefined : tip.x + 14,
              right: tip.x > W - 200 ? W - tip.x + 14 : undefined,
              top: tip.y + 14,
            }}
          >
            <div className="flex items-center gap-1.5">
              <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: hoveredSeg.color }} />
              <span className="font-semibold text-gray-800">{hoveredSeg.label}</span>
            </div>
            {hoveredSeg.group && <p className="mt-0.5 text-gray-400">{hoveredSeg.group}</p>}
            <p className="mt-1.5 text-base font-bold text-gray-900 tabular-nums">
              {hoveredSeg.value} <span className="text-xs font-normal text-gray-500">{unitFor(hoveredSeg.value)}</span>
            </p>
            <p className="text-gray-500 tabular-nums">{fmtPct(total > 0 ? (hoveredSeg.value / total) * 100 : 0)} do total ({total})</p>
            {hoveredSeg.group && (groupTotals.get(hoveredSeg.group) ?? 0) > 0 && (
              <p className="text-gray-500 tabular-nums">
                {fmtPct((hoveredSeg.value / (groupTotals.get(hoveredSeg.group) ?? 1)) * 100)} do grupo {hoveredSeg.group} ({groupTotals.get(hoveredSeg.group)})
              </p>
            )}
          </div>
        )}
      </div>

      {/* Lista completa (inclui os zerados) — recolhida, pra quem quiser os números exatos */}
      <details className="group mt-2 text-xs">
        <summary className="cursor-pointer select-none list-none text-gray-400 hover:text-gray-600 [&::-webkit-details-marker]:hidden">
          <span className="group-open:hidden">Ver todos os status ({segments.length})</span>
          <span className="hidden group-open:inline">Ocultar lista</span>
        </summary>
        <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1">
          {segments.map(s => (
            <div key={s.key} className="flex items-center justify-between gap-2 py-0.5">
              <span className="flex min-w-0 items-center gap-1.5 text-gray-600">
                <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: s.color }} />
                <span className="truncate">{s.label}</span>
                {s.group && <span className="shrink-0 text-gray-500">· {s.group}</span>}
              </span>
              <span className="shrink-0 tabular-nums">
                <span className="font-semibold text-gray-900">{s.value}</span>
                <span className="ml-1.5 text-gray-400">{fmtPct(total > 0 ? (s.value / total) * 100 : 0)}</span>
              </span>
            </div>
          ))}
        </div>
      </details>
    </div>
  )
}
