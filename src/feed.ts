import type { DatabaseSync } from 'node:sqlite'
import type { Effective } from './extract.ts'
import { formatDate, recentChanges } from './queries.ts'

// XML cannot hold most control characters at all, so they are dropped
const xml = (s: string): string => s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '')
  .replace(/[<>&'"]/g, (c) => `&#${c.charCodeAt(0)};`)
const VERB: Record<string, string> = {
  repeals: 'repeals', supersedes: 'supersedes', amends: 'amends', unclear: 'may repeal or replace (unclear)',
}
const describe = (effective: Effective[]): string =>
  effective.map((e) => (e.on ? `effective ${formatDate(e.on)} (${e.when})` : `effective: ${e.when}`)).join('; ')

/** RSS 2.0 of recent repeals, supersessions and amendments, each with its quoted sentence (and list row). */
export function feed(db: DatabaseSync, origin: string): string {
  const items = recentChanges(db).map((l) => {
    const id = `${l.statedIn.key}:${l.type}:${l.from.key}>${l.to.key}` // stable: not built from row numbers
    const quote = `“${l.sentence}”${l.row ? ` Row: “${l.row}”` : ''} ${describe(l.effective)}`.trim()
    // readers show a description as HTML, so it is escaped once for HTML and once for XML
    return `<item>
<title>${xml(`${l.from.title} ${l.manner ?? VERB[l.type] ?? l.type} ${l.to.title}`)}</title>
<link>${xml(`${origin}/c/${encodeURIComponent(l.statedIn.key)}`)}</link>
<guid isPermaLink="false">${xml(`circular-trail:${id}`)}</guid>
<pubDate>${new Date(`${l.statedIn.date}T00:00:00Z`).toUTCString()}</pubDate>
<description>${xml(xml(quote))}</description>
</item>`
  })
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>circular-trail: new changes</title><link>${xml(origin)}</link>
<description>Repeals, supersessions and amendments found in the RBI and SEBI circulars tracked here.
Not legal advice.</description>
${items.join('\n')}
</channel></rss>`
}
