// Reduz um documento no próprio aparelho antes do envio, para ocupar o
// mínimo de espaço no armazenamento (só roda no navegador).
//
// - Foto (JPG/PNG/WebP): redimensionada para no máximo 1800 px no lado maior,
//   o bastante para ler uma certidão A4, e gravada em WebP (JPEG onde o
//   navegador não grava WebP, como Safari antigo). Uma foto de celular de
//   3–5 MB costuma virar 150–300 KB.
// - PDF: a certidão digital (PF, Polícia Civil) já é leve e traz o código de
//   validação em texto, então fica como está. PDF pesado de uma página só
//   (escaneado) vira imagem, se ficar menor.
// - Em qualquer caso, gera uma miniatura (~420 px, poucos KB) para a
//   visualização rápida, sem precisar baixar o arquivo inteiro.
// Nunca devolve um arquivo maior que o original.

const MAX_SIDE = 1800
const THUMB_SIDE = 420
const QUALITY = 0.7
const THUMB_QUALITY = 0.6
const KEEP_PDF_UNDER = 600 * 1024

export type PreparedDocument = {
  file: File
  thumb: Blob | null
  originalSize: number
}

type Drawable = ImageBitmap | HTMLImageElement

function sizeOf(source: Drawable) {
  return 'naturalWidth' in source
    ? { w: source.naturalWidth, h: source.naturalHeight }
    : { w: source.width, h: source.height }
}

function drawScaled(source: Drawable, maxSide: number) {
  const { w, h } = sizeOf(source)
  const scale = Math.min(1, maxSide / Math.max(w, h))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(w * scale))
  canvas.height = Math.max(1, Math.round(h * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas')
  // Fundo branco: PNG com transparência ficaria preto no JPEG.
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
  return canvas
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number) {
  return new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, quality))
}

async function encode(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  const webp = await toBlob(canvas, 'image/webp', quality)
  if (webp && webp.type === 'image/webp') return webp
  const jpeg = await toBlob(canvas, 'image/jpeg', quality)
  if (!jpeg) throw new Error('encode')
  return jpeg
}

async function loadImage(file: Blob): Promise<Drawable> {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    const url = URL.createObjectURL(file)
    try {
      const img = new Image()
      img.src = url
      await img.decode()
      return img
    } finally {
      URL.revokeObjectURL(url)
    }
  }
}

function extFor(type: string) {
  return type === 'image/webp' ? 'webp' : type === 'image/png' ? 'png' : type === 'application/pdf' ? 'pdf' : 'jpg'
}

function renamed(original: string, type: string) {
  const base = original.replace(/\.[^.]+$/, '').trim() || 'documento'
  return `${base}.${extFor(type)}`
}

async function renderPdfFirstPage(file: File) {
  const { getDocumentProxy, renderPageAsImage } = await import('unpdf')
  const pdf = await getDocumentProxy(new Uint8Array(await file.arrayBuffer()))
  const png = await renderPageAsImage(pdf, 1, { scale: 2 })
  const bitmap = await loadImage(new Blob([new Uint8Array(png as Uint8Array)], { type: 'image/png' }))
  return { bitmap, pages: pdf.numPages }
}

export async function prepareDocumentForUpload(file: File): Promise<PreparedDocument> {
  const originalSize = file.size

  if (file.type === 'application/pdf') {
    let rendered: Awaited<ReturnType<typeof renderPdfFirstPage>> | null = null
    try { rendered = await renderPdfFirstPage(file) } catch { /* PDF que o leitor não abre: vai sem miniatura */ }
    const thumb = rendered ? await encode(drawScaled(rendered.bitmap, THUMB_SIDE), THUMB_QUALITY).catch(() => null) : null
    if (rendered && rendered.pages === 1 && file.size > KEEP_PDF_UNDER) {
      const image = await encode(drawScaled(rendered.bitmap, MAX_SIDE), QUALITY).catch(() => null)
      if (image && image.size < file.size) {
        return { file: new File([image], renamed(file.name, image.type), { type: image.type }), thumb, originalSize }
      }
    }
    return { file, thumb, originalSize }
  }

  if (file.type.startsWith('image/')) {
    const image = await loadImage(file)
    const full = await encode(drawScaled(image, MAX_SIDE), QUALITY)
    const thumb = await encode(drawScaled(image, THUMB_SIDE), THUMB_QUALITY).catch(() => null)
    const out = full.size < file.size ? new File([full], renamed(file.name, full.type), { type: full.type }) : file
    return { file: out, thumb, originalSize }
  }

  return { file, thumb: null, originalSize }
}
