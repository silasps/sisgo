import type { DocSection } from '@/lib/org-documents/catalog'
import type { OrgDocDict } from '@/lib/i18n/orgDocuments'

/** Texto simples: linha em branco separa parágrafos; linha com "- " vira item de lista. */
function Text({ body }: { body: string }) {
  const blocks: { list: boolean; lines: string[] }[] = []
  for (const raw of body.split('\n')) {
    const line = raw.trim()
    if (!line) { blocks.push({ list: false, lines: [] }); continue }
    const isItem = /^[-•]\s+/.test(line)
    const last = blocks[blocks.length - 1]
    const text = line.replace(/^[-•]\s+/, '')
    if (last && last.lines.length && last.list === isItem) last.lines.push(text)
    else blocks.push({ list: isItem, lines: [text] })
  }
  return (
    <div className="space-y-2 text-sm leading-relaxed text-gray-700">
      {blocks.filter(b => b.lines.length).map((b, i) => b.list
        ? <ul key={i} className="list-disc space-y-1 pl-5">{b.lines.map((l, j) => <li key={j}>{l}</li>)}</ul>
        : <p key={i} className="whitespace-pre-line">{b.lines.join('\n')}</p>)}
    </div>
  )
}

/** Documento escrito por seções, com a marca de quem assume cada compromisso. */
export function DocumentBody({ sections, d }: { sections: DocSection[]; d: Pick<OrgDocDict, 'side_person' | 'side_org'> }) {
  return (
    <div className="space-y-6">
      {sections.map((s, i) => (
        <section key={i} className="break-inside-avoid-page">
          <div className="mb-1.5 flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-gray-900">{i + 1}. {s.title}</h3>
            {s.side !== 'ambos' && (
              <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${s.side === 'pessoa' ? 'bg-amber-50 text-amber-800' : 'bg-green-50 text-green-800'}`}>
                {s.side === 'pessoa' ? d.side_person : d.side_org}
              </span>
            )}
          </div>
          <Text body={s.body} />
        </section>
      ))}
    </div>
  )
}
