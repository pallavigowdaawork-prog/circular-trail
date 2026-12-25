import type { DatabaseSync } from 'node:sqlite'
import { IMMEDIATE, SEVERAL_DATES } from './decide.ts'
import { titleKey, type Effective } from './extract.ts'
import { canonical, numberAsked, typed } from './number.ts'
import { OCR_MARK, stripAnchors } from './html.ts'
import { NAMED_STATUSES, wordsOf } from './shared.ts'
import type { CircularRow, LinkRow, Status } from './store.ts'

const COLUMNS = `id, regulator, key, title, date, url, refs, kind, tracked, text IS NOT NULL AND text != '' AS hasText,
  instr(coalesce(text, ''), char(${OCR_MARK.charCodeAt(0)})) > 0 AS ocr, unread_list AS unreadList`
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const OFFICIAL_SITE = /^https:\/\/(?:[\w-]+\.)*(?:rbi\.org\.in|sebi\.gov\.in)\//
const MAX_TEXT = 200_000
const DEFAULT_LIMIT = 50
const MAX_LIMIT = 200
const MAX_CANDIDATES = 10
const MIN_PARTIAL_REF = 4
const FEED_DAYS = 30
const FEED_MINIMUM = 50
const DAY_MS = 86_400_000
const FEATURED_MAX_LINKS = 10 // distinct sentences

export const formatDate = (iso: string): string =>
  `${Number(iso.slice(8))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`
const like = (s: string): string => `%${s.replace(/[\\%_]/g, '\\$&')}%`

function toRow(r: Record<string, unknown>): CircularRow {
  // only the regulators' own pages are "official"
  const url = typeof r.url === 'string' && OFFICIAL_SITE.test(r.url) ? r.url : null
  const refs = JSON.parse(r.refs as string)
  return { ...(r as unknown as CircularRow), url, refs, tracked: !!r.tracked, hasText: !!r.hasText, ocr: !!r.ocr, unreadList: !!r.unreadList }
}

export interface MassList { title: string; date: string; url: string | null; count: number | null; fema: boolean }
const MASS_TITLE = /\b(?:withdrawal|repeal|review) of circulars\b/i
const FEMA = /\bFEMA\b|Foreign Exchange Management|A\.\s?P\.\s?\(DIR/i

/** RBI's withdrawals of hundreds of circulars at once whose annexed list could not be read. */
export function massLists(db: DatabaseSync): MassList[] {
  const found = db.prepare(`SELECT title, date, url, text FROM circulars
    WHERE regulator = 'RBI' AND tracked = 1 AND unread_list = 1`).all() as unknown as
    { title: string; date: string; url: string; text: string }[]
  // (without a count or a whole Act in the title it may be a list of two, and nothing says it is a long one)
  return found.filter((c) => MASS_TITLE.test(c.title)).map((c) => {
    const count = /\b(\d{3,})\s+circulars\b/.exec(stripAnchors(c.text))?.[1]
    return { title: c.title, date: c.date, url: c.url, count: count ? Number(count) : null, fema: /Foreign Exchange/i.test(c.title) }
  }).filter((l) => l.count || l.fema).sort((a, b) => a.date.localeCompare(b.date))
}

/** A circular older than such a list may be in it. */
function unsure(db: DatabaseSync, id: number, lists: MassList[]): Status['unsure'] {
  if (!lists.length) return undefined
  const c = db.prepare('SELECT regulator, date, title, refs, text FROM circulars WHERE id = ?').get(id) as
    { regulator: string; date: string | null; title: string; refs: string; text: string | null }
  const about = lists.filter((l) => c.regulator === 'RBI' && (!c.date || c.date < l.date)
    && (!l.fema || FEMA.test(`${c.title} ${c.refs} ${c.text ?? ''}`)))
  if (!about.length) return undefined
  const named = about.map((l) => `${l.count ? `${l.count.toLocaleString('en-IN')} ` : ''}withdrawn circulars (${formatDate(l.date)})`)
  return { note: `A list of ${named.join(' and one of ')} could not be read, so this answer is not certain.`,
    lists: about.map(({ title, url }) => ({ title, url })) }
}

/** Status "according to the circulars tracked here": only links found in the texts we hold count. Never "in force". */
export function statusOf(db: DatabaseSync, id: number, lists = massLists(db)): Status {
  const incoming = db.prepare(`SELECT type, effective, manner, source_id FROM links
    WHERE to_id = ? AND type != 'refers to'`)
    .all(id) as { type: string; effective: string; manner: string | null; source_id: number }[]
  const changes = incoming.filter((l) => l.type === 'amends')
  const amended = new Set(changes.map((l) => l.source_id)).size
  const inPart = changes.find((l) => l.manner)?.manner
  const whole = new Set(changes.filter((l) => !l.manner).map((l) => l.source_id)).size
  const removals = incoming.filter((l) => l.type === 'repeals' || l.type === 'supersedes')
    .map((l) => JSON.parse(l.effective) as Effective[])
  const dates = removals.flatMap((e) => e.map((x) => x.on)).filter((d): d is string => !!d).sort()
  const notes = removals.flatMap((e) => e.map((x) => x.when))
  let label = 'no repeal found'
  let state: Status['state'] = 'no repeal found'
  if (removals.length) {
    state = 'repealed'
    if (dates.length) label = `repealed from ${formatDate(dates[0])}`
    else if (notes.includes(IMMEDIATE)) label = 'repealed, with immediate effect'
    else label = notes.includes(SEVERAL_DATES) ? `repealed, ${SEVERAL_DATES}` : 'repealed, date not stated'
  } else if (incoming.some((l) => l.type === 'unclear')) {
    state = 'possibly affected'
    const earlier = incoming.find((l) => l.type === 'unclear' && l.manner)?.manner
    label = `${earlier ?? 'possibly affected'}, read the sentence`
  }
  const also = [state !== 'repealed' && inPart, whole && `amended ${whole} ${whole === 1 ? 'time' : 'times'}`]
    .filter(Boolean)
  // "no repeal found; rescinded in part" would argue with itself
  const parts = state === 'no repeal found' && inPart ? also : [label, ...also]
  const doubt = state === 'no repeal found' ? unsure(db, id, lists) : undefined
  const full = parts.join('; ').replace('no repeal found', doubt ? 'no repeal found, not certain' : '$&')
  return { label: full, state, amended, repealedFrom: dates[0] ?? null, unsure: doubt }
}

/** What a page may say when no change is recorded: of a text nobody read, only that it was not read. */
export function saysNothing(tracked: boolean, hasText: boolean, unreadList = false): string {
  if (!tracked || !hasText) return 'Its text has not been read here.'
  return unreadList ? 'What the list it names changes is not known here.' : 'It repeals, replaces or amends nothing tracked here.'
}

/** Circulars whose own words are not here: whatever they repeal is in no status. */
export const unheard = (db: DatabaseSync): number => (db.prepare(
  "SELECT COUNT(*) n FROM circulars WHERE tracked = 0 OR coalesce(text, '') = ''").get() as { n: number }).n

export interface ListQuery {
  q?: string; regulator?: string; status?: string; named?: boolean; limit?: number; offset?: number
}

/** `namedOnly`: matches left out because they are known only by name. */
export function listCirculars(db: DatabaseSync, query: ListQuery):
  { total: number; items: CircularRow[]; namedOnly: number } {
  const withNamed = query.named || NAMED_STATUSES.includes(query.status ?? '')
  const where: string[] = []
  const args: string[] = []
  if (query.regulator) { where.push('regulator = ?'); args.push(query.regulator.toUpperCase()) }
  // every word, anywhere and in any order; circulars with all of them in the title come first
  const words = wordsOf(query.q)
  const text = words.map(() => `(title LIKE ? ESCAPE '\\' OR refs LIKE ? ESCAPE '\\' OR plain(text) LIKE ? ESCAPE '\\')`)
  args.push(...words.flatMap((word) => Array<string>(3).fill(like(word))))
  // a number finds its circular however it is punctuated: "MRD/DP/22/2010" and "CIR/MRD/DP/22/2010"
  const number = numberAsked(query.q)
  db.function('numbered', (refs) => Number(!!number && (JSON.parse(String(refs)) as string[])
    .some((r) => canonical(r.split('|')[0]) === number)))
  if (words.length) where.push(`((${text.join(' AND ')}) OR numbered(refs))`)
  const inTitle = words.map(() => `title LIKE ? ESCAPE '\\'`).join(' AND ')
  const titleFirst = words.length ? `(${inTitle}) DESC, ` : ''
  // the circular whose own number was asked for comes first, and is shown even if known only by name
  const shown = [...where, ...withNamed ? [] : ['(tracked = 1 OR numbered(refs))']].join(' AND ') || '1=1'
  const found = db.prepare(`SELECT ${COLUMNS} FROM circulars WHERE ${shown}
    ORDER BY numbered(refs) DESC, ${titleFirst}date DESC, id DESC`)
    .all(...args, ...words.map(like)) as Record<string, unknown>[]
  const namedOnly = withNamed || query.status || !words.length ? 0 : (db.prepare(`SELECT COUNT(*) n FROM circulars
    WHERE tracked = 0 AND NOT numbered(refs) AND ${where.join(' AND ')}`).get(...args) as { n: number }).n
  const lists = massLists(db)
  const rows = found.map((r) => ({ ...toRow(r), status: statusOf(db, r.id as number, lists) }))
    .filter((r) => !query.status
      || (query.status === 'amended' ? r.status.amended > 0 : r.status.state === query.status))
  const offset = Math.max(0, query.offset ?? 0)
  const limit = Math.min(MAX_LIMIT, Math.max(1, query.limit ?? DEFAULT_LIMIT))
  return { total: rows.length, items: rows.slice(offset, offset + limit), namedOnly }
}

export interface Lookup { match: CircularRow | null; candidates: CircularRow[]; several?: boolean }

/**
 * Find a circular by key (rbi:13783), a reference number, or its full title. Only an exact, unique answer is a
 * match; anything looser comes back as candidates, because a wrong circular is worse than none.
 */
export function lookupCircular(db: DatabaseSync, input: string): Lookup {
  const text = input.trim()
  if (!text) return { match: null, candidates: [] }
  const all = (db.prepare(`SELECT ${COLUMNS} FROM circulars`).all() as Record<string, unknown>[]).map(toRow)
  const wanted = typed(text)
  const refsOf = (c: CircularRow) => c.refs.map((r) => canonical(r.split('|')[0]))
  const asKey = text.replace(/^(rbi|sebi)-/i, '$1:').toLowerCase()
  const keys = /^\d+$/.test(text) ? [`rbi:${text}`, `sebi:${text}`] : [asKey]
  const exact = all.filter((c) => keys.includes(c.key.toLowerCase()) || refsOf(c).includes(wanted)
    || titleKey(c.title) === titleKey(text))
  if (exact.length === 1) return { match: { ...exact[0], status: statusOf(db, exact[0].id) }, candidates: [] }
  const words = titleKey(text)
  const loose = all.filter((c) => !exact.includes(c)
    && ((wanted.length >= MIN_PARTIAL_REF && refsOf(c).some((r) => r.includes(wanted)))
      || (words.length >= MIN_PARTIAL_REF && titleKey(c.title).includes(words))))
  const newestFirst = (a: CircularRow, b: CircularRow) =>
    Number(b.tracked) - Number(a.tracked) || (b.date ?? '').localeCompare(a.date ?? '')
  const candidates = [...exact, ...loose].sort(newestFirst).slice(0, MAX_CANDIDATES)
  return { match: null, several: exact.length > 1, candidates: candidates.map((c) => ({ ...c, status: statusOf(db, c.id) })) }
}

const byId = (db: DatabaseSync, id: number) =>
  db.prepare(`SELECT ${COLUMNS} FROM circulars WHERE id = ?`).get(id) as Record<string, unknown> | undefined

function linkRows(db: DatabaseSync, where: string, args: number[] = [], seen = new Map<number, CircularRow>()):
  LinkRow[] {
  const circular = (id: number): CircularRow => {
    if (!seen.has(id)) seen.set(id, toRow(byId(db, id)!))
    return seen.get(id)!
  }
  const rows = db.prepare(`SELECT id, type, sentence, row, effective, manner, from_id, to_id, source_id FROM links l
    WHERE ${where}`)
    .all(...args) as Record<string, unknown>[]
  return rows.map((l) => ({
    id: l.id as number, type: l.type as string, sentence: l.sentence as string, row: l.row as string | null,
    manner: l.manner as string | null,
    effective: JSON.parse(l.effective as string), from: circular(l.from_id as number), to: circular(l.to_id as number),
    statedIn: circular(l.source_id as number),
  }))
}

/** What every trail needs alike: the export works it out once for all of them. */
export interface Shared { lists?: MassList[]; unheard?: number; rows?: Map<number, CircularRow> }

export function getTrail(db: DatabaseSync, id: number, shared: Shared = {}) {
  const found = byId(db, id)
  if (!found) return null
  const row = db.prepare('SELECT text FROM circulars WHERE id = ?').get(id) as { text: string | null }
  const text = row.text ? stripAnchors(row.text) : null
  const order = (a: LinkRow, b: LinkRow) =>
    a.type.localeCompare(b.type) || (b.to.date ?? '').localeCompare(a.to.date ?? '')
  return {
    circular: { ...toRow(found), status: statusOf(db, id, shared.lists) },
    nothingSaid: saysNothing(!!found.tracked, !!found.hasText, !!found.unreadList),
    unheard: shared.unheard ?? unheard(db),
    text: text && text.length > MAX_TEXT ? text.slice(0, MAX_TEXT) : text,
    textTruncated: !!text && text.length > MAX_TEXT,
    changes: linkRows(db, `from_id = ? AND type != 'refers to'`, [id], shared.rows).sort(order),
    changedBy: linkRows(db, `to_id = ? AND type != 'refers to'`, [id], shared.rows).sort(order),
    refersTo: linkRows(db, `from_id = ? AND type = 'refers to'`, [id], shared.rows),
    referredToBy: linkRows(db, `to_id = ? AND type = 'refers to'`, [id], shared.rows),
  }
}

/** Every change stated in the last 30 days, and the newest 50 at least, newest circular first. */
export function recentChanges(db: DatabaseSync, today = new Date().toISOString().slice(0, 10)): LinkRow[] {
  const cutoff = new Date(Date.parse(today) - FEED_DAYS * DAY_MS).toISOString().slice(0, 10)
  const ordered = db.prepare(`SELECT l.id, s.date FROM links l JOIN circulars s ON s.id = l.source_id
    WHERE l.type != 'refers to' AND COALESCE(l.manner, '') NOT LIKE 'said to%' ORDER BY s.date DESC, l.id DESC`).all() as { id: number; date: string }[]
  const wanted = ordered.filter((l, i) => l.date >= cutoff || i < FEED_MINIMUM).map((l) => l.id)
  const rows = new Map(linkRows(db, `l.id IN (${wanted.join(',') || 'NULL'})`).map((l) => [l.id, l]))
  return wanted.map((id) => rows.get(id)!)
}

/** The circular to open first: changed by one and changing another, a few tape entries, a cut and a knot among them. */
export function featuredKey(db: DatabaseSync): string | null {
  const count = (column: string) =>
    `SELECT ${column} AS id, COUNT(DISTINCT sentence) AS n FROM links WHERE type != 'refers to' GROUP BY 1`
  const has = (types: string) => `EXISTS (SELECT 1 FROM links l WHERE (l.to_id = c.id OR l.from_id = c.id)
    AND l.type IN (${types}))`
  const row = db.prepare(`SELECT c.key FROM circulars c JOIN (${count('to_id')}) i ON i.id = c.id
    JOIN (${count('from_id')}) o ON o.id = c.id
    WHERE c.tracked = 1 AND i.n + o.n BETWEEN 4 AND ${FEATURED_MAX_LINKS} AND ${has("'repeals','supersedes'")}
      AND ${has("'amends'")} ORDER BY i.n + o.n DESC, c.key LIMIT 1`).get() as { key: string } | undefined
  return row?.key ?? null
}
