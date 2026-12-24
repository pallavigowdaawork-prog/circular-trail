// Checks the finished database for statements it has no right to make. It reads the stored rows with rules of its
// own, not the ones that built them, so a wrong rule there does not agree with itself here.
import type { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { extractLinks, findRefs } from './extract.ts'
import { findDates } from './dates.ts'
import { OCR_MARK, stripAnchors } from './html.ts'
import { canonical, sameNumber } from './number.ts'
import { saysNothing } from './queries.ts'
import { openDb } from './store.ts'

interface Entry {
  id: number; key: string; title: string; date: string | null; refs: string; kind: string | null; tracked: number
  text: string | null; url: string | null; unread_list: number
}
interface Proof {
  to_id: number; type: string; sentence: string; row: string | null; manner: string | null; effective: string
  source_id: number
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october',
  'november', 'december']
const MIN_NUMBER = 8 // shorter than this, a reference could be anything
const TITLE_SHOWN = 60 // a row may cut a long title short
const KEPT = 0.9 // of the last good run's counts
const TITLE_WORDS = 0.8 // of a title's words that its own text must hold
const NUMBER_AT_START = 20 // how far into a title its own number may begin, as after "SEBI Circular "
const WEB_ADDRESS = /https?:|www\./i
const SENTENCE = /\b(?:shall|hereby|notwithstanding such|stands? (?:repealed|withdrawn|rescinded))\b/i
// circulars spoken of together, each of which the source must then name somewhere
const TOGETHER = /\b(?:above[- ]?mentioned|aforesaid|aforementioned) circulars\b/i
const POINTER = /\b(?:mentioned|listed|referred(?: to)?) (?:in|at) para(?:graph)? \d+ of this\b/gi // names no part
const SHORT_NAME = /\b(?:the|said|these|this|instant) (?:[\w-]+ )?(?:circular|directions?|guidelines|regulations?)\b/i
const NEGATIVE = /\bnothing\b|\bno (?:repeal|change)/i

const squash = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '')
/** An A.P. (DIR Series) number restarts every year, so it takes the date with it. */
const numbers = (e: Entry): string[] => (JSON.parse(e.refs) as string[])
  .map((r) => canonical(r.split('|')[0]) + (/^a\.?\s?p/i.test(r) ? r.split('|')[1] ?? e.date : ''))
  .filter((n) => n.length >= MIN_NUMBER)

/** The ways a date is written, each standing alone: not a part of "10.01.07/2006-07". */
function written(iso: string): RegExp {
  const [y, m, d] = iso.split('-').map(Number)
  const month = `${MONTHS[m - 1].slice(0, 3)}[a-z]*\\.?`
  const day = `0?${d}(?:st|nd|rd|th)?`
  return new RegExp(`(?<![\\d./-])(?:${day}[ ,-]+(?:day )?(?:of )?${month}[ ,-]*(?:${y}|${String(y).slice(2)}(?!\\d))`
    + `|${month} *${day}[ ,]*${y}|0?${d}([./-])0?${m}\\1(?:${y})(?![/-]\\d))`, 'i')
}

function twins(entries: Entry[]): string[] {
  const out: string[] = []
  const byNumber = new Map<string, Entry>()
  // RBI prints one running number on two different notifications: then it is neither one's own
  const tracked = entries.filter((e) => e.tracked).flatMap((e) => [...new Set(numbers(e))])
  const reused = new Set(tracked.filter((n, i) => tracked.indexOf(n) !== i))
  for (const e of entries) {
    for (const n of numbers(e).filter((n) => !reused.has(n))) {
      const first = byNumber.get(n)
      // different dates: two circulars that carry one number, both kept
      if (first?.date && e.date && first.date !== e.date) continue
      if (first && first.id !== e.id) out.push(`two entries for one number: ${first.key} and ${e.key}`)
      else byNumber.set(n, e)
    }
  }
  const masters = entries.filter((e) => e.tracked && e.kind === 'master circular')
  for (const e of entries.filter((e) => !e.tracked)) {
    // "SEBI Circular <number>": the number at the head of a title is the entry's own
    const [own] = findRefs(e.title).sort((a, b) => e.title.indexOf(a) - e.title.indexOf(b) || b.length - a.length)
    const held = own && e.title.indexOf(own) < NUMBER_AT_START ? byNumber.get(canonical(own)) : undefined
    // (a row holding two numbers titles both entries, and each finds its own there)
    const both = findRefs(e.title).some((r) => numbers(e).includes(canonical(r)))
    if (held && held.id !== e.id && !both) out.push(`a list row and its number stored apart: ${e.key} and ${held.key}`)
    const same = masters.find((m) => m.date === e.date && /master circular/i.test(e.title)
      && squash(e.title).includes(squash(m.title.replace(/^master circular (?:for|on) |\([^)]*\)/gi, ''))))
    if (same) out.push(`a tracked master circular stored again by name: ${e.key} and ${same.key}`)
  }
  return out
}

const flat = (s: string): string => stripAnchors(s).replace(/\s+/g, '')
const PART = /\bto the extent\b|\bin part\b(?!\s+(?:[A-Z]|[IVX]+)\b)/i // not "in Part A"
// (the table's status column, not a subject such as "Partial Two-Way Fungibility")
const PART_CELL = /\bPartial(?:ly)?(?:\s+(?:rescinded|repealed|withdrawn|superseded)\b|\s*$)/i
// faults in the regulator's own page or number, each read by hand: the audit cannot make these agree
const KNOWN_SOURCE_ERRORS = [
  'date is not in its own text: sebi:20002', // the page says 20 June 2011, the PDF 17 June
  'two numbers in one entry: rbi:11819', // RBI's link prints the year as "2019-201"
  'two numbers in one entry: rbi:10339', // department 04.09.01 in one place, 04.09.001 in another
]
const WHOLE_ROW = /\sComplete\b/
// a row or sentence that says which paragraph, definition or class goes, so not the whole circular does
const NAMES_PART = [/(?<!\bto )\bpara(?:graph)?s? ?(?:\d|\([a-z0-9]{1,4}\)|[IVX]+\b)/i,
  /\brepealed for\b[^)]{0,30}\bonly\b/i, /\bin annex(?:ure)? to the circular\b/i, /\bprovision of para/i, /\bfollowing (?:paragraphs|clauses|provisions) (?:are|stand)\b/i, /\bdefinition of\b.{0,60}\bpara/i,
  /\bonly for\b/i, /\( ?excluding\b/i, /^\W*with respect to\b[^.]*, this\b/i]
// "nothing in this circular .. shall stand repealed" removes nothing
const DENIED = /\bnothing\b[^.;]{0,160}\bshall (?:stand|be) (?:repealed|superseded|withdrawn|rescinded)/i
const RELATIVE = /\b(?:day|week|month)s?\b/i // "30 days from the date of issue": a date worked out, not written

/** Does this list row, or this sentence, speak of that entry? A row with numbers must have one of the entry's. */
function names(entry: Entry, p: Proof, source: string): boolean {
  const words = p.row ?? p.sentence
  const own = numbers(entry)
  const there = findRefs(words).map((r) => canonical(r))
  const dated = !!entry.date && written(entry.date).test(words)
  if (squash(words).includes(squash(entry.title).slice(0, TITLE_SHOWN))) return true
  // (spaces go first: PDF text breaks numbers where the reader of one number may stop short)
  const packed = canonical(words.replace(/\s/g, ''))
  // a number that goes on where ours stops is another number, or ours was cut
  if (own.some((n) => packed.split(n).slice(1).some((after) => !/^\d/.test(after)))) return true
  // a link in the source, whose words the row quotes
  const id = /^(?:rbi|sebi):(\d+)$/.exec(entry.key)?.[1]
  const linked = id && [...source.matchAll(/\uE000([^\uE001]*)\uE001([^\uE002]*)\uE002/g)]
    .some((m) => new RegExp(`(?:id=|_)${id}(?!\\d)`, 'i').test(m[1])
      && (TOGETHER.test(words) || flat(words).includes(flat(m[2]))))
  if (linked) return true
  if (p.row && there.length && own.length) return there.some((w) => own.some((n) => n.startsWith(w)))
  return dated || (!p.row && (there.some((w) => own.includes(w)) || SHORT_NAME.test(words)))
}

/** Each link against the text it claims to quote and the entry it points at. */
function links(db: DatabaseSync, byId: Map<number, Entry>): string[] {
  const out: string[] = []
  const all = db.prepare('SELECT to_id, type, sentence, row, manner, effective, source_id FROM links').all() as unknown as Proof[]
  const texts = new Map<number, string>()
  for (const p of all) {
    const [to, from] = [byId.get(p.to_id), byId.get(p.source_id)]
    if (!to || !from) {
      out.push(`a link to or from an entry that is not there: ${p.sentence.slice(0, 80)}`)
      continue
    }
    if (!texts.has(from.id)) texts.set(from.id, flat(from.text ?? ''))
    const where = `${to.key}, said by ${from.key}`
    if (!texts.get(from.id)!.includes(flat(p.sentence))) out.push(`sentence not in its source: ${where}`)
    if (p.row && !texts.get(from.id)!.includes(flat(p.row))) out.push(`row not in its source: ${where}`)
    if (p.row && p.type === 'refers to') out.push(`a list row that changes nothing: ${where}`)
    const repeal = p.type === 'repeals' || p.type === 'supersedes'
    if ((repeal || p.row) && !names(to, p, from.text ?? '')) out.push(`link without words naming it: ${where}`)
    const scanned = flat((from.text ?? '').split('\n').filter((l) => l.startsWith(OCR_MARK)).join(''))
    if (repeal && scanned.includes(flat(p.row ?? p.sentence))) out.push(`repealed on words read by OCR: ${where}`)
    const inPart = PART.test(p.sentence) || PART_CELL.test(p.row ?? '')
    if (repeal && inPart && !WHOLE_ROW.test(p.row ?? '')) out.push(`repealed whole on words that say part: ${where}`)
    const words = (p.row ?? p.sentence).replace(/\s+/g, ' ').replace(POINTER, '')
    if (repeal && NAMES_PART.some((re) => re.test(words))) out.push(`repealed whole on words that name a part: ${where}`)
    if (repeal && DENIED.test(p.sentence)) out.push(`repealed by words that deny it: ${where}`)
    for (const e of JSON.parse(p.effective) as { on: string | null; when: string; sentence?: string }[]) {
      const said = `${e.sentence ?? ''} ${p.sentence} ${p.row ?? ''}`
      if (e.on && e.on !== from.date && !written(e.on).test(said) && !RELATIVE.test(e.when)) {
        out.push(`effective date ${e.on} is not in the words quoted: ${where}`)
      }
    }
  }
  return out
}

/** What is stored of a circular read here must be what its own page says. */
function asRead(e: Entry): string[] {
  const out: string[] = []
  const id = e.key.split(':')[1]
  if (!new RegExp(`(?:Id=|_)${id}(?!\\d)`).test(e.url ?? '')) out.push(`official link is not its own: ${e.key}`)
  const text = stripAnchors(e.text ?? '')
  if (!text.trim()) return out
  if (!written(e.date!).test(text)) out.push(`date is not in its own text: ${e.key} ${e.date}`)
  const body = squash(text)
  const words = e.title.split(/[\s/-]+/).map(squash).filter((w) => w.length > 2)
  if (words.filter((w) => body.includes(w)).length < words.length * TITLE_WORDS) out.push(`title is not its own: ${e.key}`)
  return out
}

/** A date must be the one its own rows give, and one that somebody wrote; one entry holds one number. */
function facts(db: DatabaseSync, entries: Entry[], byId: Map<number, Entry>): string[] {
  const out: string[] = []
  const rows = db.prepare('SELECT sentence, row, source_id FROM links WHERE to_id = ? OR (from_id = ? AND source_id != ?)')
  for (const e of entries) {
    // (an RBI notification carries two numbers: "RBI/2026-27/1" and its department's)
    // (an entry known by name already holds canonical numbers, and a second pass would cut a file number's "2007")
    const held = (JSON.parse(e.refs) as string[]).filter((r) => !/^RBI/i.test(r))
      .map((r) => (e.tracked ? canonical(r.split('|')[0]) : r.split('|')[0]))
    // a page whose own name carries both numbers is one circular the regulator numbered twice
    const titled = /^(?:rbi|sebi):/.test(e.key) ? findRefs(e.title).map((r) => canonical(r)) : []
    const apart = held.filter((n, i) => !held.slice(0, i).some((o) => sameNumber(n, o)))
    if (new Set(apart).size > 1 && !apart.every((n) => titled.includes(n))) out.push(`two numbers in one entry: ${e.key}: ${[...new Set(held)].join(', ')}`)
    if (e.tracked || !e.date) continue
    const around = rows.all(e.id, e.id, e.id) as { sentence: string; row: string | null; source_id: number }[]
    const own = [e.title, ...around.flatMap((l) => l.row ?? [])]
    const dated = own.filter((t) => findDates(t).length)
    const texts = dated.length ? dated
      : [...own, ...around.flatMap((l) => [l.sentence, stripAnchors(byId.get(l.source_id)?.text ?? '')])]
    if (!texts.some((t) => written(e.date!).test(t))) out.push(`date is not the one written for it: ${e.key} ${e.date}`)
  }
  return out
}

const MEASURES: [string, string][] = [
  ['circulars read', 'SELECT COUNT(*) n FROM circulars WHERE tracked = 1'],
  ['circulars with text', "SELECT COUNT(*) n FROM circulars WHERE tracked = 1 AND trim(text) != ''"],
  ['entries', 'SELECT COUNT(*) n FROM circulars'],
  ['links', 'SELECT COUNT(*) n FROM links'],
  ['repeals', "SELECT COUNT(*) n FROM links WHERE type IN ('repeals', 'supersedes')"],
]
const count = (db: DatabaseSync, sql: string): number => (db.prepare(sql).get() as { n: number }).n

/** Nothing at all, or much less than the last run that passed. */
function shrunk(db: DatabaseSync): string[] {
  if (!count(db, MEASURES[0][1])) return ['the database holds no circulars']
  if (!count(db, "SELECT COUNT(*) n FROM sqlite_master WHERE name = 'last_good'")) return []
  return MEASURES.flatMap(([name, sql]) => {
    const before = (db.prepare('SELECT n FROM last_good WHERE name = ?').get(name) as { n: number } | undefined)?.n
    const now = count(db, sql)
    return before && now < before * KEPT ? [`far fewer ${name} than the last good run: ${now}, was ${before}`] : []
  })
}

/** Keeps the counts of a run that passed, for the next audit to compare with. */
export function remember(db: DatabaseSync): void {
  db.exec('CREATE TABLE IF NOT EXISTS last_good (name TEXT PRIMARY KEY, n INTEGER NOT NULL)')
  const put = db.prepare('INSERT OR REPLACE INTO last_good VALUES (?, ?)')
  for (const [name, sql] of MEASURES) put.run(name, count(db, sql))
}

/** Every broken promise, one line each. An empty list is a pass. */
export function audit(db: DatabaseSync): string[] {
  const entries = db.prepare('SELECT * FROM circulars').all() as unknown as Entry[]
  const byId = new Map(entries.map((e) => [e.id, e]))
  const out = [...shrunk(db), ...twins(entries), ...entries.filter((e) => e.tracked).flatMap(asRead)]
  for (const e of entries.filter((e) => e.tracked && e.text)) {
    const lost: string[] = []
    const doc = { key: e.key, title: e.title, date: e.date!, kind: e.kind, text: e.text! }
    extractLinks(doc, [], lost)
    // a list that gave no row is allowed only where the circular says so
    for (const s of e.unread_list ? [] : lost) out.push(`a list was lost: ${e.key}: ${s.replace(/\s+/g, ' ').slice(0, 160)}`)
  }
  for (const e of entries) {
    if (WEB_ADDRESS.test(e.title)) out.push(`title is a web address: ${e.key}`)
    if (!e.tracked && SENTENCE.test(e.title)) out.push(`title is a sentence: ${e.key}: ${e.title.slice(0, 80)}`)
    if (!e.text?.trim() && NEGATIVE.test(saysNothing(!!e.tracked, false))) {
      out.push(`says something is absent from a text nobody read: ${e.key}`)
    }
  }
  return [...out, ...links(db, byId), ...facts(db, entries, byId)]
    .filter((p) => !KNOWN_SOURCE_ERRORS.some((known) => p.startsWith(known)))
}

export function report(problems: string[]): void {
  for (const p of problems) console.error(`AUDIT ${p}`)
  console.log(problems.length ? `audit failed: ${problems.length} problems` : 'audit passed')
  if (problems.length) process.exitCode = 1
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) report(audit(openDb(undefined, true)))
