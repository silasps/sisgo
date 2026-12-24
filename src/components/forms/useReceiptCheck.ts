'use client'

import { useCallback, useRef, useState } from 'react'
import { analyzeReceiptText, type ReceiptCheck, type ReceiptExpected } from '@/lib/payments/receiptCheck'

// Lê o comprovante no próprio aparelho, assim que a pessoa escolhe o
// arquivo: PDF pelo texto que ele já tem (unpdf); imagem — ou PDF
// escaneado, sem texto — por OCR (tesseract.js, carregado só nessa hora).
// Nada sai do aparelho além do resultado (ver lib/payments/receiptCheck.ts).

const MAX_SIDE = 2000

async function shrinkImage(file: Blob): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
    if (scale === 1) { bitmap.close(); return file }
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    return await new Promise<Blob>(resolve => canvas.toBlob(b => resolve(b ?? file), 'image/png'))
  } catch {
    return file
  }
}

async function ocr(image: Blob): Promise<string> {
  const { createWorker } = await import('tesseract.js')
  const worker = await createWorker('por')
  try {
    const { data } = await worker.recognize(await shrinkImage(image))
    return data.text ?? ''
  } finally {
    await worker.terminate()
  }
}

async function readFileText(file: File): Promise<{ text: string; source: ReceiptCheck['source'] }> {
  if (file.type === 'application/pdf') {
    const { extractText, getDocumentProxy, renderPageAsImage } = await import('unpdf')
    const pdf = await getDocumentProxy(new Uint8Array(await file.arrayBuffer()))
    const { text } = await extractText(pdf, { mergePages: true })
    if (text.replace(/\s+/g, '').length >= 25) return { text, source: 'pdf' }
    // PDF escaneado (só imagem): desenha a 1ª página e lê por OCR.
    const png = await renderPageAsImage(pdf, 1, { scale: 2 })
    return { text: await ocr(new Blob([new Uint8Array(png)], { type: 'image/png' })), source: 'pdf' }
  }
  return { text: await ocr(file), source: 'imagem' }
}

export type ReceiptCheckState =
  | { status: 'idle' }
  | { status: 'running' }
  | { status: 'done'; check: ReceiptCheck }

export function useReceiptCheck(expected: ReceiptExpected) {
  const [state, setState] = useState<ReceiptCheckState>({ status: 'idle' })
  const pending = useRef<Promise<ReceiptCheck | null> | null>(null)
  const run = useRef(0)
  const expectedRef = useRef(expected)
  expectedRef.current = expected

  const onFile = useCallback((file: File | null) => {
    const id = ++run.current
    if (!file) { pending.current = null; setState({ status: 'idle' }); return }
    setState({ status: 'running' })
    const job = readFileText(file)
      .then(({ text, source }) => analyzeReceiptText(text, expectedRef.current, source))
      .catch(() => ({ verdict: 'ilegivel', amount_ok: false, recipient_ok: false, e2e: false, source: file.type === 'application/pdf' ? 'pdf' : 'imagem' } satisfies ReceiptCheck))
      .then(check => {
        if (run.current === id) setState({ status: 'done', check })
        return check
      })
    pending.current = job
  }, [])

  /** Resultado para o envio: espera a leitura terminar (até `timeoutMs`); sem resultado, null. */
  const settle = useCallback(async (timeoutMs = 10000): Promise<ReceiptCheck | null> => {
    const job = pending.current
    if (!job) return null
    return Promise.race([job, new Promise<null>(resolve => setTimeout(() => resolve(null), timeoutMs))])
  }, [])

  return { state, onFile, settle }
}
