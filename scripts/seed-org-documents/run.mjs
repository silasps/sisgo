#!/usr/bin/env node
// Carrega os documentos iniciais de uma instituição (Configurações → Documentos
// e termos). Usa o banco do .env.local (PRODUÇÃO).
//
//   node scripts/seed-org-documents/run.mjs --org=<slug> --pdfs=<pasta>            → simulação
//   node scripts/seed-org-documents/run.mjs --org=<slug> --pdfs=<pasta> --confirm  → grava
//
// Os publicados passam a exigir assinatura na hora: rode só com a versão do
// sistema que tem a tela de assinatura já no ar. Documento de um tipo que a
// instituição já tem é pulado (rodar de novo não duplica).

import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'
import { contentHash, fileHash } from '../../src/lib/org-documents/sign.ts'
import { DOCUMENTS } from './jocum-almirante.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
process.loadEnvFile(path.join(ROOT, '.env.local'))
const arg = name => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=')
const CONFIRM = process.argv.includes('--confirm')
const slug = arg('org')
const pdfDir = arg('pdfs')
if (!slug || !pdfDir) { console.error('Uso: --org=<slug> --pdfs=<pasta> [--confirm]'); process.exit(1) }

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
const must = ({ data, error }) => { if (error) throw new Error(error.message); return data }

const org = must(await db.from('organizations').select('id, name').eq('slug', slug).maybeSingle())
if (!org) { console.error(`Instituição "${slug}" não encontrada.`); process.exit(1) }
const existing = new Set(must(await db.from('org_documents').select('kind').eq('organization_id', org.id)).map(d => d.kind))
// macOS guarda acentos decompostos no nome do arquivo.
const files = fs.readdirSync(pdfDir)
const findFile = name => files.find(f => f.normalize('NFC') === name.normalize('NFC'))

console.log(`${org.name} — ${CONFIRM ? 'GRAVANDO' : 'simulação (nada é gravado)'}\n`)
for (const [position, doc] of DOCUMENTS.entries()) {
  const label = `${doc.title} [${doc.status}, ${doc.format}, ${doc.audience.join('+')}]`
  if (existing.has(doc.kind)) { console.log(`- pulado, já existe: ${label}`); continue }
  let bytes = null
  if (doc.format === 'pdf') {
    const file = findFile(doc.file)
    if (!file) throw new Error(`PDF não encontrado em ${pdfDir}: ${doc.file}`)
    bytes = new Uint8Array(fs.readFileSync(path.join(pdfDir, file)))
  }
  console.log(`- ${label}: ${bytes ? `${Math.round(bytes.length / 1024)} KB` : `${doc.sections.length} seções`}, ${doc.declarations.length} declarações`)
  if (!CONFIRM) continue

  const documentId = randomUUID()
  const versionId = randomUUID()
  const filePath = bytes ? `${org.id}/${documentId}/${randomUUID()}.pdf` : null
  const hash = bytes ? fileHash(bytes) : null
  if (bytes) must(await db.storage.from('org-documents').upload(filePath, bytes, { contentType: 'application/pdf' }))
  const sections = doc.sections ?? []
  const published = doc.status === 'publicado'
  must(await db.from('org_documents').insert({
    id: documentId, organization_id: org.id, kind: doc.kind, title: doc.title, summary: doc.summary, audience: doc.audience, position,
  }))
  must(await db.from('org_document_versions').insert({
    id: versionId, organization_id: org.id, document_id: documentId, version: 1, status: doc.status, title: doc.title, format: doc.format,
    sections, declarations: doc.declarations, file_path: filePath, file_name: doc.file ?? null, file_size: bytes?.length ?? null, file_hash: hash,
    content_hash: published ? contentHash({ title: doc.title, format: doc.format, sections, fileHash: hash, declarations: doc.declarations }) : null,
    published_at: published ? new Date().toISOString() : null,
  }))
  if (published) must(await db.from('org_documents').update({ current_version_id: versionId }).eq('id', documentId))
}
console.log(CONFIRM ? '\nPronto.' : '\nPara gravar, rode de novo com --confirm.')
