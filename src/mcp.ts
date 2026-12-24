import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { getTrail, listCirculars, lookupCircular, unheard } from './queries.ts'
import { shorten } from './quote.ts'
import type { LinkRow } from './store.ts'
import { openDb } from './store.ts'

const NOTE = 'Status and links are according to the RBI and SEBI circulars tracked here. Not legal advice.'
const MAX_PAGE = 16_000 // characters of links in one get_trail answer, which keeps the whole under about 20 KB
const MAX_QUOTE = 1500
const db = openDb(undefined, true)
const server = new McpServer({ name: 'circular-trail', version: '0.1.0' })
const reply = (body: object) =>
  ({ content: [{ type: 'text' as const, text: JSON.stringify({ note: NOTE, ...body }, null, 1) }] })
const fail = (message: string, more: object = {}) => ({ isError: true, ...reply({ error: message, ...more }) })
const MAX_TITLE = 200
const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max)}…` : s)
const summary = (c: ReturnType<typeof listCirculars>['items'][number]) => ({
  key: c.key, title: c.title, regulator: c.regulator, date: c.date, refs: c.refs, status: c.status?.label, notCertain: c.status?.unsure,
  tracked: c.tracked, url: c.url,
})

server.registerTool('search_circulars', {
  description: 'Search tracked RBI and SEBI circulars by words in the title, reference number or text. '
    + 'Returns key, title, date and status. Circulars known only by name are included only with include_named.',
  inputSchema: {
    query: z.string().describe('Words or a reference number to look for'),
    regulator: z.enum(['RBI', 'SEBI']).optional(),
    status: z.enum(['no repeal found', 'repealed', 'possibly affected', 'amended']).optional(),
    include_named: z.boolean().default(false),
    limit: z.number().int().min(1).max(100).default(20),
  },
}, ({ query, regulator, status, include_named, limit }) => {
  if (!query.trim()) return fail('query must not be blank')
  const { total, items, namedOnly } = listCirculars(db, { q: query, regulator, status, named: include_named, limit })
  const hint = namedOnly ? `${namedOnly} more match but are known only by name: set include_named` : undefined
  return reply({ total, circulars: items.map(summary), hint, knownOnlyByNameOrUnread: unheard(db) })
})

type Trail = NonNullable<ReturnType<typeof getTrail>>
const SECTIONS = ['changedBy', 'changes', 'refersTo', 'referredToBy'] as const

/** Links from `offset` on, each sentence once with the circulars it covers, as many as fit in one answer. */
function page(trail: Trail, offset: number) {
  const all = SECTIONS.flatMap((section) => trail[section].map((link) => ({ section, link })))
  const groups = new Map<string, ReturnType<typeof group> & { circulars: object[] }>()
  const group = (section: (typeof SECTIONS)[number], l: LinkRow) => ({
    section, type: l.type, manner: l.manner ?? undefined, quote: shorten(l.sentence, MAX_QUOTE),
    effective: l.effective, statedIn: l.statedIn.key, source: l.statedIn.url,
  })
  let size = 0
  let at = offset
  for (; at < all.length; at++) {
    const { section, link } = all[at]
    const other = link.from.id === trail.circular.id ? link.to : link.from
    const item = {
      key: other.key, title: cut(other.title, MAX_TITLE), date: other.date,
      row: link.row ? cut(link.row, MAX_TITLE) : undefined,
    }
    const id = `${section} ${link.type} ${link.manner} ${link.statedIn.key} ${link.sentence}`
    const added = groups.get(id) ? item : { ...group(section, link), circulars: [item] }
    size += JSON.stringify(added, null, 1).length
    if (size > MAX_PAGE && at > offset) break
    if (groups.has(id)) groups.get(id)!.circulars.push(item)
    else groups.set(id, { ...group(section, link), circulars: [item] })
  }
  const counts = Object.fromEntries(SECTIONS.map((s) => [s, trail[s].length]))
  return { links: all.length, counts, offset, nextOffset: at < all.length ? at : null, sentences: [...groups.values()] }
}

server.registerTool('get_trail', {
  description: 'What a circular changes and what changed it (repeals, supersedes, amends, unclear, refers to): '
    + 'each quoted sentence once, with the circulars it covers, their list rows and the effective date. '
    + 'A long trail comes in pages: call again with offset = nextOffset. Needs a key like rbi:13783, a full '
    + 'reference number, or the full title; anything looser returns candidates, never a guess.',
  inputSchema: {
    circular: z.string().describe('Key (rbi:13783), reference number or full title'),
    offset: z.number().int().min(0).default(0).describe('Where to continue: the nextOffset of the last answer'),
  },
}, ({ circular, offset }) => {
  if (!circular.trim()) return fail('circular must not be blank')
  const { match, candidates } = lookupCircular(db, circular)
  const trail = match && getTrail(db, match.id)
  if (!trail) {
    return fail(`No single circular matches "${circular}" exactly. Use a candidate's key, or search_circulars.`,
      { candidates: candidates.map(summary) })
  }
  const about = summary(trail.circular)
  return reply({
    circular: { ...about, title: cut(about.title, MAX_TITLE) },
    textRead: trail.circular.hasText, partlyReadByOcr: trail.circular.ocr || undefined,
    namesAListThatCouldNotBeRead: trail.circular.unreadList || undefined,
    knownOnlyByNameOrUnread: trail.unheard, nothingSaid: trail.changes.length ? undefined : trail.nothingSaid,
    ...page(trail, offset),
  })
})

await server.connect(new StdioServerTransport())
