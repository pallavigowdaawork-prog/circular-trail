// Which names mean one circular. A circular is named by link, by number, or only by its title and date; every
// name that can be shown to be the same one gets one database row.
import type { DatabaseSync } from 'node:sqlite'
import { findDates } from './dates.ts'
import { STATUS_CELL } from './lists.ts'
import { findRefs, nameKey, refKey, titleKey, type Mention, type Target } from './extract.ts'
import { stripAnchors } from './html.ts'
import { canonical, sameNumber } from './number.ts'

export interface TrackedRow {
  id: number; key: string; regulator: string; title: string; date: string; refs: string; kind: string | null
  text: string | null
}
type Found = Mention & { regulator: string }

const MAX_TITLE = 240
const MIN_SUBJECT_WORDS = 2
const SUBJECT_OVERLAP = 0.8 // of the shorter title's words
const WEB_ADDRESS = /https?:\/\/\S+/g
// a title is a name or a list row, never a statement about circulars
const SENTENCE = /\b(?:shall|hereby|notwithstanding such|stands? (?:repealed|withdrawn|rescinded))\b/i

const matching = (ref: string): string => `number:${canonical(ref)}`
const isLink = (key: string): boolean => /^(?:rbi|sebi):/.test(key)
const words = (s: string): Set<string> => new Set(titleKey(s).split(' ').filter((w) => w.length > 2))

/** The tracked circular of that date whose title is about the same subject, when there is exactly one. */
function onDate(rows: TrackedRow[], key: string): TrackedRow | undefined {
  const [, subject, date] = /^name:(.+)\|(.+)$/.exec(key) ?? []
  if (!date) return undefined
  let same = rows.filter((r) => r.date === date)
  // "the Master Circular dated 13 August 2025" names no subject: one master circular of that date is enough
  if (subject === 'master circular') same = same.filter((r) => r.kind === 'master circular')
  else {
    const wanted = words(subject)
    same = same.filter((r) => {
      // "Master Circular of CRAs": the short name the title itself gives in brackets
      if (r.title.toLowerCase().includes(`(${subject})`)) return true
      const title = words(nameKey(r.title, date).slice('name:'.length).split('|')[0])
      const shared = [...wanted].filter((w) => title.has(w)).length
      return shared >= MIN_SUBJECT_WORDS && shared >= Math.min(wanted.size, title.size) * SUBJECT_OVERLAP
    })
  }
  // PDF text breaks words and sticks a footnote digit on: "Surveil lance of Securities Market1"
  const packed = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '')
  if (!same.length) same = rows.filter((r) => r.date === date && packed(r.title).endsWith(packed(subject)))
  return same.length === 1 ? same[0] : undefined
}

/** Union of names, refusing any that would join two tracked circulars or two different pages. */
class Names {
  private parent = new Map<string, string>()
  private strong = new Map<string, string>() // root -> the one page or tracked circular behind it
  find(key: string): string {
    const up = this.parent.get(key)
    if (!up) return key
    const root = this.find(up)
    this.parent.set(key, root)
    return root
  }
  claim(key: string, strong: string): void {
    this.strong.set(this.find(key), strong)
  }
  join(a: string, b: string): void {
    const [x, y] = [this.find(a), this.find(b)]
    const [p, q] = [this.strong.get(x), this.strong.get(y)]
    if (x === y || (p && q && p !== q)) return
    this.parent.set(y, x)
    if (q) this.strong.set(x, q)
  }
  pageOf(key: string): string | undefined {
    return this.strong.get(this.find(key))
  }
}

// what a list row carries besides the circular's name: a running footer, and the date column in front
const PAGE_FOOTER = /(?:Page \d+ of \d+|(?:Master Circular for [\w ]{3,60}? as on \w+ \d{1,2}, \d{4} )?Back to Index)/g
const DATE_COLUMN = /^\s*(?:\d{1,2}[- ][A-Z][a-z]{2,8}[- ]\d{2,4}|[A-Z][a-z]{2,8} \d{1,2}, \d{4})\s+(?=\S+\s*\/)/

/** The numbers written in `text`, in the order they stand. */
const numbersIn = (text: string): string[] => findRefs(text).sort((a, b) => text.indexOf(a) - text.indexOf(b))

// (an A.P. circular's number is kept with its date after "|")
const bare = (refs: string[]): string[] => refs.map((r) => canonical(r.split('|')[0]))

// what may stand between two numbers of one table cell: nothing, or the broken start of the second ("SE BI/")
const SAME_CELL = /^[\s,;&]*(?:and\s+)?(?:S\s?E\s?B\s?I\s?\/?\s?)?$/

/** A table cell may hold a second circular's number beside this one's: drop it. Numbers in the subject stay. */
function withoutOthers(text: string, target: Target): string {
  const own = bare(target.refs)
  if (!own.length) return text
  const cells: string[][] = []
  let end = -1
  for (const n of numbersIn(text)) {
    const at = text.indexOf(n)
    if (end >= 0 && SAME_CELL.test(text.slice(end, at))) cells.at(-1)!.push(n)
    else cells.push([n])
    end = at + n.length
  }
  // (one reader of numbers may start later than another: "No.1424/.." and "DCM(Plg)No.1424/..")
  const mine = (n: string): boolean => own.some((o) => o.endsWith(canonical(n)) || canonical(n).endsWith(o))
  return cells.filter((c) => c.some(mine)).flat().filter((n) => !mine(n)).reduce((s, n) => s.replace(n, ' '), text)
}

/** List rows that hold several linked circulars: what such a row says beside the link is not one circular's. */
function crowded(found: Found[]): Set<string> {
  const first = new Map<string, string>()
  const out = new Set<string>()
  for (const { row, target } of found.filter((m) => m.row && isLink(m.target.key))) {
    if (first.has(row!) && first.get(row!) !== target.key) out.add(row!)
    first.set(row!, target.key)
  }
  return out
}

function titleFor(found: Found[], target: Target, shared: Set<string>): string | null {
  const own = found.filter((m) => m.target === target && !shared.has(m.row!))
  const options = [...own.map((m) => m.row?.replace(STATUS_CELL, '')), target.label]
  for (const option of options.map((o) => o && withoutOthers(o, target))) {
    // (and without the footnote number that PDF text sticks to a year, "May 16, 20261"; "P/19402" is a number)
    const text = option?.replace(WEB_ADDRESS, '').replace(PAGE_FOOTER, '').replace(DATE_COLUMN, '').replace(/(?<=,\s?)((?:19|20)\d\d)\d{1,2}\b/g, '$1').replace(/\s+/g, ' ').trim()
    if (text && !SENTENCE.test(text)) return text.slice(0, MAX_TITLE)
  }
  return null
}

function regulatorOf(label: string, key: string, fallback: string): string {
  if (/\bSEBI\b/.test(label)) return 'SEBI'
  if (/\bRBI\b|Reserve Bank/.test(label) || key.startsWith('rbi:')) return 'RBI'
  return key.startsWith('sebi:') || /SEBI|CIR\/|HO\//.test(label) ? 'SEBI' : fallback
}

// what the words around a number must say for it to be a master circular's: "Master Circular No. X", "X (Master .."
const MASTER = /master (?:circular|direction)/i
const MASTER_BEFORE = /master (?:circular|direction)(?: no\.?| number)?[^a-z0-9]{0,4}(?:sebi ?)?$/i
const MASTER_AFTER = /^\s*(?:dated [^()]{0,25}?)?\s*[(“"‘']?\s*master (?:circular|direction)/i

function calledMaster(m: Found): boolean {
  const words = (m.row ?? m.sentence).replace(/\s+/g, ' ')
  const label = m.target.label.replace(/\s+/g, ' ')
  const at = words.indexOf(label)
  return MASTER.test(label)
    || (at >= 0 && (MASTER_BEFORE.test(words.slice(0, at)) || MASTER_AFTER.test(words.slice(at + label.length))))
}

/** A master circular cited once by number and once by title and date is one circular: use the number's entry. */
function mergeByDate(names: Names, found: Found[]): void {
  const dated = new Map<string, Map<string, string>>() // date -> number -> the words around it
  for (const m of found.filter((m) => m.target.key.startsWith('ref:') && calledMaster(m))) {
    const date = findDates(m.target.label)[0]?.iso ?? findDates(m.row ?? '')[0]?.iso
    if (!date) continue
    const numbers = dated.get(date) ?? new Map<string, string>()
    const root = names.find(m.target.key)
    dated.set(date, numbers.set(root, `${numbers.get(root) ?? ''} ${titleKey(m.row ?? m.sentence)} `))
  }
  for (const { target } of found.filter((m) => m.target.key.startsWith('name:') && MASTER.test(m.target.label))) {
    const [subject, date] = target.key.slice('name:'.length).split('|')
    let same = [...(dated.get(date) ?? [])]
    // even when one number has that date, its words must name the same subject
    same = same.filter(([, words]) => words.includes(` ${subject} `))
    if (same.length === 1) names.join(same[0][0], target.key)
  }
}

/**
 * A regulator's list can link one circular's number to another's page. Where a page not read here is given two
 * numbers, the list row's own number stands and its link goes.
 */
function unlinkOthers(found: Found[], targets: Target[], tracked: Map<string, number>): void {
  const rows = new Set(found.filter((m) => m.row).map((m) => m.target))
  const number = (t: Target) => bare(t.refs).find((n) => !/^rbi\d/.test(n))
  const said = new Map<string, string>() // link -> the number running text gives it, else the first row
  for (const t of [...targets.filter((t) => !rows.has(t)), ...targets.filter((t) => rows.has(t))]) {
    const n = number(t)
    if (!isLink(t.key) || tracked.has(t.key) || !n) continue
    const first = said.get(t.key) ?? n
    said.set(t.key, first)
    if (n !== first && !sameNumber(n, first)) Object.assign(t, { key: `ref:${n}`, url: undefined })
  }
}

/** Creates the rows for circulars we do not hold, and answers which row any target means. */
export function identify(db: DatabaseSync, rows: TrackedRow[], found: Found[]): (t: Target) => number {
  const names = new Names()
  const tracked = new Map<string, number>()
  const own = new Map(rows.map((r) => [r.key, r]))
  const held = rows.flatMap((r) => [...new Set((JSON.parse(r.refs) as string[]).map((n) => matching(refKey(n, r.date))))])
  // a number two tracked circulars carry says which of them in no citation
  const reused = new Set(held.filter((n, i) => held.indexOf(n) !== i))
  for (const r of rows) {
    names.claim(r.key, r.key)
    tracked.set(r.key, Number(r.id))
    for (const ref of JSON.parse(r.refs) as string[]) {
      const number = matching(refKey(ref, r.date))
      if (!reused.has(number)) names.join(r.key, number)
    }
    names.join(r.key, nameKey(r.title, r.date))
  }
  const targets = found.flatMap((m) => [m.target, ...(m.newer ? [m.newer] : [])])
  // a reused number with a date beside it means the one holder of that date
  for (const t of targets.filter((t) => t.key.startsWith('ref:'))) {
    const numbers = [t.key.slice('ref:'.length), ...t.refs].map(matching)
    if (!numbers.every((n) => reused.has(n))) continue
    const date = findDates(t.label)[0]?.iso
    const holders = rows.filter((r) => r.date === date
      && (JSON.parse(r.refs) as string[]).some((ref) => numbers.includes(matching(refKey(ref, r.date)))))
    if (holders.length === 1) t.key = holders[0].key
  }
  unlinkOthers(found, targets, tracked)
  for (const t of targets) if (isLink(t.key)) names.claim(t.key, names.pageOf(t.key) ?? t.key)
  for (const t of targets) {
    for (const ref of t.refs) if (!reused.has(matching(ref))) names.join(t.key, matching(ref))
    const number = t.key.startsWith('ref:') ? matching(t.key.slice('ref:'.length)) : undefined
    if (number && !reused.has(number)) names.join(t.key, number)
  }
  for (const t of targets.filter((t) => t.key.startsWith('name:'))) {
    const match = names.pageOf(t.key) ? undefined : onDate(rows, t.key)
    if (match) names.join(match.key, t.key)
  }
  mergeByDate(names, found)

  const insert = db.prepare(
    'INSERT INTO circulars (regulator, key, title, date, url, refs, tracked) VALUES (?,?,?,?,?,?,0)')
  const groups = new Map<string, Target[]>()
  for (const t of targets) {
    const root = names.find(t.key)
    groups.set(root, [...(groups.get(root) ?? []), t])
  }
  const ids = new Map<string, number>()
  const shared = crowded(found)
  const made: { id: number; refs: string[]; date: string }[] = []
  for (const [root, same] of groups) {
    const page = names.pageOf(root)
    const read = page ? tracked.get(page) : undefined
    if (read) {
      ids.set(root, read)
      continue
    }
    const key = page ?? same.find((t) => t.key.startsWith('ref:'))?.key ?? same[0].key
    const titles = same.map((t) => titleFor(found, t, shared)).filter((t): t is string => !!t)
    const title = titles[0] ?? `circular ${key.replace(/^(?:ref|name):/, '').split('|')[0]}`
    const named = same.map((t) => (t.key.startsWith('name:') ? t.key.split('|')[1] : 'null')).find((d) => d !== 'null')
    // a circular known only by name has no date of its own: take the one written in the words that name it
    const refs = [...new Set(same.flatMap((t) => t.refs))]
    // the date of a row is its first number's: a second one in the same cell gets none from it
    const rows = found.filter((m) => m.row && !shared.has(m.row) && same.includes(m.target)).map((m) => m.row!).filter((row) => {
      const [first] = numbersIn(row)
      return !first || !refs.length || bare(refs).includes(canonical(first))
    })
    // the date column of its own row first, when the row gives just one date
    const written = [...rows.filter((r) => new Set(findDates(r).map((d) => d.iso)).size === 1),
      ...same.map((t) => stripAnchors(t.label)), title]
    // "CIR/P/2020/81 Relaxation from .. Circular dated October 10, 2017": that date belongs to another circular
    const year = /(20\d\d)\/\d+$/.exec(key)?.[1]
    const date = named ?? written.map((s) => findDates(s)[0]?.iso)
      .find((d) => d && (!year || d.startsWith(year))) ?? null
    const fallback = found.find((m) => m.target === same[0])?.regulator ?? own.get(page ?? '')?.regulator ?? 'RBI'
    const regulator = regulatorOf(same.map((t) => t.label).join(' '), key, fallback)
    const url = same.find((t) => t.url)?.url ?? null
    // two pages or spellings with one number and one date are one circular
    const numbers = refs.map((r) => canonical(r.split('|')[0]))
    const twin = date ? made.find((m) => m.date === date && m.refs.some((r) => numbers.includes(r) && !/^rbi\d/.test(r)))
      : undefined
    if (twin) {
      ids.set(root, twin.id)
      continue
    }
    const row = insert.run(regulator, key, title, date, url, JSON.stringify(refs))
    ids.set(root, Number(row.lastInsertRowid))
    if (date) made.push({ id: Number(row.lastInsertRowid), refs: numbers, date })
  }
  return (t) => ids.get(names.find(t.key))!
}
