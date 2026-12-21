'use client'

import { useCallback, useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Camera, CameraOff, CheckCircle2, AlertTriangle, XCircle, Loader2, Search, Undo2 } from 'lucide-react'
import { getDetectorClass } from '@/components/ui/BarcodeScanner'
import type { CheckinResult } from '@/lib/events/tickets'
import { buscarIngressos, checkinScan, checkinTicket, desfazerCheckin, type TicketSearchHit } from '../actions'

export type RecentCheckin = { id: string; name: string; at: string; by: string | null; method: string }

type Props = {
  slug: string
  classId: string
  total: number
  checked: number
  recent: RecentCheckin[]
  dayLabel: string
}

const SAME_CODE_MS = 3000

function timeLabel(iso: string): string {
  return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })
}

function vibrate(pattern: number | number[]) {
  try { navigator.vibrate?.(pattern) } catch { /* sem vibração */ }
}

export function CheckinStation({ slug, classId, total, checked, recent, dayLabel }: Props) {
  const router = useRouter()
  const [cameraOn, setCameraOn] = useState(false)
  const [cameraError, setCameraError] = useState<string | null>(null)
  const [result, setResult] = useState<CheckinResult | null>(null)
  const [busy, startBusy] = useTransition()
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<TicketSearchHit[] | null>(null)
  const [searching, startSearch] = useTransition()
  const [pendingTicket, setPendingTicket] = useState<string | null>(null)
  const [pendingUndo, setPendingUndo] = useState<string | null>(null)
  const [, startAction] = useTransition()
  const videoRef = useRef<HTMLVideoElement>(null)
  const lastRef = useRef<{ code: string; at: number }>({ code: '', at: 0 })
  const busyRef = useRef(false)

  const show = useCallback((r: CheckinResult) => {
    setResult(r)
    vibrate(r.status === 'ok' ? 120 : r.status === 'repeat' ? [80, 60, 80] : [400])
    router.refresh()
  }, [router])

  const handleCode = useCallback((code: string) => {
    const now = Date.now()
    if (busyRef.current) return
    if (code === lastRef.current.code && now - lastRef.current.at < SAME_CODE_MS) return
    lastRef.current = { code, at: now }
    busyRef.current = true
    startBusy(async () => {
      try { show(await checkinScan(slug, classId, code)) } finally { busyRef.current = false }
    })
  }, [slug, classId, show])

  // Câmera contínua: lê, registra e segue lendo (o mesmo QR é ignorado por 3 s).
  useEffect(() => {
    if (!cameraOn) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let stream: MediaStream | null = null
    ;(async () => {
      try {
        const [Detector, media] = await Promise.all([
          getDetectorClass(),
          navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } }),
        ])
        if (cancelled) { media.getTracks().forEach(t => t.stop()); return }
        stream = media
        if (videoRef.current) { videoRef.current.srcObject = media; await videoRef.current.play() }
        const detector = new Detector({ formats: ['qr_code'] })
        const tick = async () => {
          if (cancelled) return
          const video = videoRef.current
          if (video && video.readyState >= 2) {
            try {
              const found = await detector.detect(video)
              if (found.length > 0) handleCode(found[0].rawValue)
            } catch { /* quadro ainda não pronto */ }
          }
          timer = setTimeout(tick, 200)
        }
        tick()
      } catch {
        if (!cancelled) { setCameraError('Não foi possível abrir a câmera. Confira a permissão do navegador ou use a busca abaixo.'); setCameraOn(false) }
      }
    })()
    return () => { cancelled = true; if (timer) clearTimeout(timer); stream?.getTracks().forEach(t => t.stop()) }
  }, [cameraOn, handleCode])

  // Atualiza contador e últimos check-ins (outros leitores trabalhando ao mesmo tempo).
  useEffect(() => {
    const id = setInterval(() => router.refresh(), 20000)
    return () => clearInterval(id)
  }, [router])

  function search(e: React.FormEvent) {
    e.preventDefault()
    startSearch(async () => setHits(await buscarIngressos(slug, classId, query)))
  }

  function checkinFromSearch(ticketId: string) {
    setPendingTicket(ticketId)
    startAction(async () => {
      try {
        const r = await checkinTicket(slug, classId, ticketId)
        show(r)
        setHits(prev => prev?.map(h => h.id === ticketId && r.status !== 'invalid' ? { ...h, checkedAt: r.status === 'repeat' ? r.at : new Date().toISOString() } : h) ?? null)
      } finally { setPendingTicket(null) }
    })
  }

  function undo(checkinId: string) {
    setPendingUndo(checkinId)
    startAction(async () => {
      try {
        await desfazerCheckin(slug, classId, checkinId)
        if (result?.status === 'ok' && result.checkinId === checkinId) setResult(null)
        router.refresh()
      } finally { setPendingUndo(null) }
    })
  }

  const percent = total > 0 ? Math.round((checked / total) * 100) : 0

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-gray-200 p-4">
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-sm text-gray-500">{dayLabel}</p>
          <p className="text-sm text-gray-500">{percent}%</p>
        </div>
        <p className="text-2xl font-bold text-gray-900 mt-0.5">{checked} <span className="text-base font-medium text-gray-500">de {total} chegaram</span></p>
        <div className="mt-2 h-2 rounded-full bg-gray-100 overflow-hidden">
          <div className="h-full bg-emerald-500 transition-all" style={{ width: `${percent}%` }} />
        </div>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
        {cameraOn ? (
          <div className="relative rounded-xl overflow-hidden bg-black">
            <video ref={videoRef} className="w-full aspect-square sm:aspect-video object-cover" muted playsInline />
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <div className="w-2/3 max-w-xs aspect-square border-4 border-white/70 rounded-2xl" />
            </div>
            {busy && (
              <div className="absolute top-3 left-3 flex items-center gap-1.5 rounded-full bg-black/60 px-3 py-1 text-xs text-white">
                <Loader2 className="size-3.5 animate-spin" /> Conferindo…
              </div>
            )}
            <button type="button" onClick={() => setCameraOn(false)} className="absolute top-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-black/60 px-3 py-1.5 text-xs font-medium text-white hover:bg-black/80">
              <CameraOff className="size-3.5" /> Fechar câmera
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => { setCameraError(null); setCameraOn(true) }}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 py-4 text-base font-semibold text-white hover:bg-brand-700"
          >
            <Camera className="size-5" /> Abrir câmera para ler os QR Codes
          </button>
        )}
        {cameraError && <p className="text-xs text-red-600">{cameraError}</p>}

        {result && <ResultCard result={result} onUndo={result.status === 'ok' ? () => undo(result.checkinId) : undefined} undoing={result.status === 'ok' && pendingUndo === result.checkinId} />}
      </div>

      <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
        <form onSubmit={search} className="flex gap-2">
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Perdeu o QR? Busque por nome ou CPF"
            className="flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
          />
          <button type="submit" disabled={searching || query.trim().length < 3} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">
            {searching ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />} {searching ? 'Buscando…' : 'Buscar'}
          </button>
        </form>
        {hits && hits.length === 0 && <p className="text-xs text-gray-500">Ninguém encontrado com esse nome ou CPF.</p>}
        {hits && hits.length > 0 && (
          <ul className="divide-y divide-gray-100">
            {hits.map(h => (
              <li key={h.id} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-900 truncate">{h.name}</p>
                  <p className="text-xs text-gray-500">
                    {h.revoked ? 'Ingresso cancelado' : h.checkedAt ? `Check-in às ${timeLabel(h.checkedAt)}` : 'Ainda não chegou'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={h.revoked || !!h.checkedAt || pendingTicket !== null}
                  onClick={() => checkinFromSearch(h.id)}
                  className="shrink-0 inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
                >
                  {pendingTicket === h.id ? <><Loader2 className="size-3.5 animate-spin" /> Registrando…</> : 'Fazer check-in'}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="bg-white rounded-xl border border-gray-200 p-4">
        <h2 className="text-sm font-semibold text-gray-900 mb-2">Últimos check-ins</h2>
        {recent.length === 0 ? (
          <p className="text-xs text-gray-500">Nenhum check-in ainda.</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {recent.map(r => (
              <li key={r.id} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-900 truncate">{r.name}</p>
                  <p className="text-xs text-gray-500">{timeLabel(r.at)}{r.by ? ` · por ${r.by}` : ''}{r.method === 'busca' ? ' · pela busca' : ''}</p>
                </div>
                <button
                  type="button"
                  onClick={() => undo(r.id)}
                  disabled={pendingUndo !== null}
                  className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1 text-xs text-gray-600 hover:bg-gray-50 disabled:opacity-50"
                >
                  {pendingUndo === r.id ? <><Loader2 className="size-3 animate-spin" /> Desfazendo…</> : <><Undo2 className="size-3" /> Desfazer</>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

function ResultCard({ result, onUndo, undoing }: { result: CheckinResult; onUndo?: () => void; undoing: boolean }) {
  if (result.status === 'invalid') {
    return (
      <div className="rounded-xl bg-red-600 p-5 text-white">
        <div className="flex items-center gap-2"><XCircle className="size-7 shrink-0" /><p className="text-xl font-bold">Não liberar</p></div>
        {result.name && <p className="mt-2 text-lg font-semibold">{result.name}</p>}
        <p className="mt-1 text-sm text-white/90">{result.message}</p>
      </div>
    )
  }
  const ok = result.status === 'ok'
  return (
    <div className={`rounded-xl p-5 ${ok ? 'bg-emerald-600 text-white' : 'bg-amber-400 text-amber-950'}`}>
      <div className="flex items-center gap-2">
        {ok ? <CheckCircle2 className="size-7 shrink-0" /> : <AlertTriangle className="size-7 shrink-0" />}
        <p className="text-xl font-bold">{ok ? 'Check-in feito' : `Já fez check-in às ${timeLabel(result.at)}`}</p>
      </div>
      <p className="mt-2 text-2xl font-bold leading-tight">{result.name}</p>
      {!ok && result.by && <p className="text-sm">por {result.by}</p>}
      {result.details.length > 0 && <p className={`mt-1 text-sm ${ok ? 'text-white/90' : ''}`}>{result.details.join(' · ')}</p>}
      {result.alerts.length > 0 && (
        <ul className={`mt-3 space-y-1 rounded-lg px-3 py-2 text-sm font-medium ${ok ? 'bg-white/15' : 'bg-white/40'}`}>
          {result.alerts.map(a => <li key={a}>⚠ {a}</li>)}
        </ul>
      )}
      {onUndo && (
        <button type="button" onClick={onUndo} disabled={undoing} className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-white/90 underline disabled:opacity-60">
          {undoing ? <><Loader2 className="size-3 animate-spin" /> Desfazendo…</> : 'Leitura errada? Desfazer'}
        </button>
      )}
    </div>
  )
}
