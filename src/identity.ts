// Which names mean one circular. A circular is named by link, by number, or only by its title and date; every
// name that can be shown to be the same one gets one database row.
import type { DatabaseSync } from 'node:sqlite'
import { findDates } from './dates.ts'
import { STATUS_CELL } from './lists.ts'
import { nameKey, refKey, titleKey, type Mention, type Target } from './extract.ts'
import { stripAnchors } from './html.ts'
import { canonical } from './number.ts'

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
      const title = words(nameKey(r.title, date).slice('name:'.length).split('|')[0])
      const shared = [...wanted].filter((w) => title.has(w)).length
      return shared >= MIN_SUBJECT_WORDS && shared >= Math.min(wanted.size, title.size) * SUBJECT_OVERLAP
    })
  }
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

function titleFor(found: Found[], target: Target): string | null {
  const own = found.filter((m) => m.target === target)
  const options = [...own.map((m) => m.row?.replace(STATUS_CELL, '')), target.label]
  for (const option of options) {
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

// "HO/MIRSD/POD1/P/CIR/2023/158": department, year, serial
const YEAR_SERIAL = /^ref:(.*?)\/((?:19|20)\d\d)\/0*(\d+)$/
const FILE_NUMBER = /^ref:([a-z]*)(\d{1,2}\/\d{3,6}\/\d{1,4})$/
const SERIAL_YEAR = /^ref:(.*?[a-z]\d*)\/?(\d+)\/((?:19|20)\d\d)$/ // "CFD/DIL1/CIR/238/2020"
const SAME_DEPARTMENT = 0.5 // share of letter pairs: "ISD/ISD" and "ISD", "MD/DF3" and "IMD/DF3"
const pairs = (path: string): Set<string> => {
  const letters = path.replace(/[^a-z0-9]/g, '')
  return new Set([...letters].slice(1).map((c, i) => letters[i] + c))
}
const similar = (a: Set<string>, b: Set<string>): boolean =>
  (2 * [...a].filter((x) => b.has(x)).length) / (a.size + b.size) >= SAME_DEPARTMENT

/** One number written two ways by different documents: extra or missing department parts, or typing slips. */
function mergeByNumber(names: Names, targets: Target[]): void {
  const serials = new Map<string, { key: string; department: Set<string>; pod?: string }[]>()
  const files = new Map<string, { key: string; office: string }>()
  for (const { key } of targets) {
    const [, office, file] = FILE_NUMBER.exec(key) ?? []
    if (file) {
      // "CIR No.2/266/2000" is "MFD/CIR No.2/266/2000" with the office left out
      const first = files.get(file)
      if (first && (!first.office || !office)) names.join(first.key, key)
      if (!first || !first.office) files.set(file, { key, office })
    }
    const [, path, year, serial] = YEAR_SERIAL.exec(key) ?? []
    const [, before, number, after] = SERIAL_YEAR.exec(key) ?? []
    if (!serial && !number) continue
    const [written, id] = serial ? [path, `${year}/${serial}`] : [before, `${after}/${number}`]
    const department = pairs(written)
    const pod = /pod(\d)/.exec(written)?.[1] // "PoD-1" and "PoD-3" number their circulars separately
    const seen = serials.get(id) ?? []
    const same = seen.filter((o) => similar(o.department, department) && !(pod && o.pod && pod !== o.pod))
    for (const other of same) names.join(other.key, key)
    serials.set(id, [...seen, { key, department, pod }])
  }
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
    // several masters on one day: only the one whose words name the same subject
    if (same.length > 1) same = same.filter(([, words]) => words.includes(` ${subject} `))
    if (same.length === 1) names.join(same[0][0], target.key)
  }
}

/** Creates the rows for circulars we do not hold, and answers which row any target means. */
export function identify(db: DatabaseSync, rows: TrackedRow[], found: Found[]): (t: Target) => number {
  const names = new Names()
  const tracked = new Map<string, number>()
  const own = new Map(rows.map((r) => [r.key, r]))
  for (const r of rows) {
    names.claim(r.key, r.key)
    tracked.set(r.key, Number(r.id))
    for (const ref of JSON.parse(r.refs) as string[]) names.join(r.key, matching(refKey(ref, r.date)))
    names.join(r.key, nameKey(r.title, r.date))
  }
  const targets = found.flatMap((m) => [m.target, ...(m.newer ? [m.newer] : [])])
  for (const t of targets) if (isLink(t.key)) names.claim(t.key, names.pageOf(t.key) ?? t.key)
  for (const t of targets) {
    for (const ref of t.refs) names.join(t.key, matching(ref))
    if (t.key.startsWith('ref:')) names.join(t.key, matching(t.key.slice('ref:'.length)))
  }
  for (const t of targets.filter((t) => t.key.startsWith('name:'))) {
    const match = names.pageOf(t.key) ? undefined : onDate(rows, t.key)
    if (match) names.join(match.key, t.key)
  }
  mergeByNumber(names, targets)
  mergeByDate(names, found)

  const insert = db.prepare(
    'INSERT INTO circulars (regulator, key, title, date, url, refs, tracked) VALUES (?,?,?,?,?,?,0)')
  const groups = new Map<string, Target[]>()
  for (const t of targets) {
    const root = names.find(t.key)
    groups.set(root, [...(groups.get(root) ?? []), t])
  }
  const ids = new Map<string, number>()
  for (const [root, same] of groups) {
    const page = names.pageOf(root)
    const held = page ? tracked.get(page) : undefined
    if (held) {
      ids.set(root, held)
      continue
    }
    const key = page ?? same.find((t) => t.key.startsWith('ref:'))?.key ?? same[0].key
    const titles = same.map((t) => titleFor(found, t)).filter((t): t is string => !!t)
    const title = titles[0] ?? `circular ${key.replace(/^(?:ref|name):/, '').split('|')[0]}`
    const named = same.map((t) => (t.key.startsWith('name:') ? t.key.split('|')[1] : 'null')).find((d) => d !== 'null')
    // a circular known only by name has no date of its own: take the one written in the words that name it
    const rows = found.filter((m) => m.row && same.includes(m.target)).map((m) => m.row!)
    // the date column of its own row first, when the row gives just one date
    const written = [...rows.filter((r) => new Set(findDates(r).map((d) => d.iso)).size === 1),
      ...same.map((t) => stripAnchors(t.label)), title]
    // "CIR/P/2020/81 Relaxation from .. Circular dated October 10, 2017": that date belongs to another circular
    const year = /\/(20\d\d)\//.exec(key)?.[1]
    const date = named ?? written.map((s) => findDates(s)[0]?.iso)
      .find((d) => d && (!year || d.startsWith(year))) ?? null
    const refs = [...new Set(same.flatMap((t) => t.refs))]
    const fallback = found.find((m) => m.target === same[0])?.regulator ?? own.get(page ?? '')?.regulator ?? 'RBI'
    const regulator = regulatorOf(same.map((t) => t.label).join(' '), key, fallback)
    const url = same.find((t) => t.url)?.url ?? null
    const row = insert.run(regulator, key, title, date, url, JSON.stringify(refs))
    ids.set(root, Number(row.lastInsertRowid))
  }
  return (t) => ids.get(names.find(t.key))!
}
