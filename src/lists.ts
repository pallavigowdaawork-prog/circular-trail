// Step 4 of extraction: a sentence like "the circulars listed in Annex IV stand repealed" owns the rows of that list.
import { findDates } from './dates.ts'
import { findNamed, findRefs, titleKey, type Named, type Target } from './mentions.ts'
import { joinLines, type Line } from './segment.ts'

export interface Row {
  target: Target; text: string; part: boolean; serial: number | null
  earlier: boolean // under a sub-heading that says another instrument removed these
  complete?: boolean // the table's own "Rescission Status" column says the whole circular went
}
/** The status cell that ends a row, with whatever page furniture follows it. */
export const STATUS_CELL = /\s(?:Complete|Partial(?:ly)?)\b(?!.*\s(?:Complete|Partial))[^]*$/
const STATUS_COLUMN = /Rescission\s+Status/i
/** `clear`: exactly one list fits the sentence. Without that, its rows are only "possibly affected". */
export interface List { rows: Row[]; clear: boolean }
export interface Self { key: string; title: string; known: { key: string; tk: string }[] }

type Marker = 'serial' | 'ref' | 'date'
interface Group { lines: Line[]; earlier: boolean }

const SERIAL_ALONE = /^\(?(?:\d{1,3}|[ivx]{1,4})[.)]?$/
// (and "a) Circular No.", "19.1. Circular No.", "A. Clause 5 of .." which say what follows the mark)
const SERIAL_LEAD = new RegExp(String.raw`^(?:(?:\d{1,3}[.)](?!\d)|\([a-z0-9]{1,4}\)|[ivxIVX]{1,4}[.)]|[ivx]{1,4}(?=\s+[A-Z]))\s*\S`
  + String.raw`|(?:[a-z][.)]|\d{1,3}(?:\.\d{1,3})+\.?)\s*(?:(?:SEBI|A\.\s?P\.\s?\(DIR\s+Series\))\s+)?Circular\s*No|(?:and\s+)?[A-Z]\.\s+Clause\b)`)
const DATE = String.raw`(?:\d{1,2}[-/. ](?:[A-Za-z]{3,9}|\d{1,2})[-/. ,]+\d{2,4}|[A-Z][a-z]{2,8}\.? \d{1,2},? \d{4})`
// Tables whose first column is not a plain "1.": "7 SEBI/HO/... 27-Dec-19 Subject", "I. Oct 01, 2015 CIR/...".
const REF_START = String.raw`(?:[A-Z][\w()-]*/|(?:SEBI|RBI)\s+(?:[A-Z]{2,6}\s+)?(?:Circular|Letter|Communication|Notification|Email))`
const ROW_START = String.raw`(?:\d{1,3}|[IVX]{1,6})\.?\s+(?:${DATE}\b|${REF_START})|${DATE}\s+[\w()-]+/`
// PDF text can run a whole table page into one line, or end a line with the next row's number.
const INLINE_ROW = new RegExp(String.raw`(?<!\/)\s(?=${ROW_START}|\d{1,3}\.$|[a-h]\.\s?Circular\s*No|Notwithstanding\s+such\b|[A-H]\.\s?List\s+of\s+circulars)`, 'g')
const DATED_ROW = new RegExp(`^(?:${ROW_START})`)
const STARTS_REF = new RegExp(`^${REF_START}`)
const STARTS_DATE = new RegExp(`^${DATE}`)
const PAGE_HEADER = /\s+S[lr]?\.\s*No\.?\s+(?:Date of [Cc]ircular|Circular).*$/
const SERIAL_RANGE = /\bSr\.?\s*nos?\.?\s*(\d+)\s*(?:to|-|–)\s*(\d+)/i
const HEADING = /^(?:annex(?:ure)?|appendix|schedule|chapter|part)\b/i
const LIST_LABEL = /\b(annex(?:ure|ed)?|appendix|schedule)\b(?:\s*[-–:]?\s*([IVX]+|\d+|[A-D])\b)?/i
// a table of circulars whose heading did not survive: "... CIRCULARS S. No. Circular No."
const COLUMN_HEADER = /\bcirculars\s+S[lr]?\.\s*No\.?\s+Circular\s+No\.?(?:\s+and\s+Date)?(?:\s+Subject(?:\s*\/\s*Title)?)?\s*$/i
const DOT_LEADER = /\.{5,}/ // a line of a contents page, in PDF text
const ABOUT_CIRCULARS = /circular|direction|instruction|notification|guideline/i
// "2. List of circulars superseded vide <another instrument>": what follows was removed by that one
const SUB_HEADING = /^(?:\d+\.\s*)?list of .{0,80}?(?:superseded|repealed|withdrawn|rescinded)\s+(?:vide|by)\s+(.+)$/i
const OWN_WORDS = /^(?:these|this|the instant)\b/i
const END_OF_LIST = /^(?:\(?[a-z0-9]{1,4}[.)]\s*)?(?:notwithstanding|this circular shall come into)\b/i
const NEXT_LIST = /^[A-H]\.\s*List\s+of\s+circulars\b/i
const SUB_SERIAL = /^(\d{1,3})\.\d/ // a list numbered 19.1, 19.2 ends where paragraph 20 begins
const CLAUSE = /^\([a-z]{1,4}\)\s.*\b(?:shall|remain|deemed|will)\b/i
const PART_ROW = /^[\s\-–:,.]*(?:para(?:graph)?|chapter|section|clause)s?\b/i
// a row that names, in any of its columns, the only paragraph, class or definition that goes (a title such as
// "Amendments to paragraph 7" names what that circular changed, not what is taken from it)
const ROW_PART = new RegExp(String.raw`(?<!\b(?:amendments?|changes?|modifications?|revisions?|clarifications?)\s+(?:to|in|of|on)\s+)`
  + String.raw`\bparas?(?:graphs?)?\b\.?\s*(?:\d|\([a-z0-9]{1,4}\)|[ivx]+\b)|\bexcluding\s+para|\bfollowing\s+(?:paragraphs|clauses|provisions)\s+(?:are|stand)\b`
  + String.raw`|\brepealed\s+(?:only\s+for|for\s+[\w ]{1,30}?\s+only)\b`
  + String.raw`|\bin\s+(?:the\s+)?(?:annex(?:ure)?|appendix)\s+(?:to|of)\s+(?:the\s+)?(?:master\s+)?circular\b`
  + String.raw`|\bin\s+(?:first|second|third|fourth|fifth)\s+para(?:graph)?\s+of\b`, 'i')
// a table with a second column of circulars, the ones that took over: which column a number stands in is lost
const SUCCESSORS = /\bvide\s+which\s+(?:superseded|repealed|withdrawn|replaced)\b/i
const ROW_DATE = /\b\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\b/g // "18/08/2021", a date column of its own
// column or list titles that say the rows are not whole circulars, or may not be
const PARTS_LIST = /\bparagraphs?\s+of\s+(?:certain\s+)?circulars\b/i
const WHOLE_OR_PART = /\bcircular\s*\/\s*paragraph\b/i
const PART_BEFORE = /\b(?:clause|para(?:graph)?|chapter|section|annex(?:ure)?)s?\b.{0,60}\bof\s+(?:the\s+)?(?:SEBI\s+)?(?:circular\s*)?(?:no\.?\s*)?$/i
const MOVED_INTO = /\b(?:subsumed|incorporated|consolidated)\s+(?:under|in|into)\b/i
const ADJACENT = /^[\s,;&]*(?:and\s+)?$/
const RBI_PREFIXED = /^ref:rbi\//
const EMAIL = /\be-?mail dated\b/i // an email is listed beside circulars, and is not one
const MAX_HEADER_LINES = 12 // column titles may sit between the heading and the first row
const HEADING_CONTEXT = 4
const MIN_ROW_TEXT = 15 // shorter than this is a stray page number, not a circular
const PROSE_LENGTH = 200 // a long unlinked sentence after the rows is the end of the list
const SAME_HEADING_PREFIX = 15 // page headers repeat the list's heading in the middle of it
const MAX_SERIAL_GAP = 3 // a number in another column is not the next serial
const NUMBER_REACH = 80 // a number this near the start of a linked row is the row's own, not one its subject cites
const NAMED_SHARE = 0.5 // a real list has a reference, link or date in at least this share of its rows
const DATE_REACH = 200
const REF_DIGITS_BY = 60 // "CIR/MIRSD/5/2013" has its digits early; "Board/ Committee meeting" has none
const MAX_ROW_TEXT = 700
const MAX_LABEL = 240

const startOf = (t: string): string => t.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, SAME_HEADING_PREFIX)
const serialOf = (t: string): number | null => {
  const m = /^\(?(\d{1,3})[.)]?(?:\s|$)/.exec(t)
  return m ? Number(m[1]) : null
}
const starts: Record<Marker, (t: string, line: Line) => boolean> = {
  serial: (t) => SERIAL_ALONE.test(t) || SERIAL_LEAD.test(t) || DATED_ROW.test(t),
  ref: (t, line) => line.anchors.some((a) => a.start <= 2) || STARTS_REF.test(t)
    || findRefs(t).some((r) => t.indexOf(r) <= 2),
  date: (t) => STARTS_DATE.test(t),
}
const markerOf = (t: string, line: Line): Marker | undefined =>
  (['serial', 'ref', 'date'] as const).find((m) => starts[m](t, line))

const pieces = (line: Line): Line[] => line.anchors.length ? [line]
  : line.plain.split(INLINE_ROW).map((plain) => ({ index: line.index, plain, anchors: [] }))

const startsRow = (line: Line | undefined, marker: Marker | undefined): boolean =>
  !!line && !!marker && starts[marker](pieces(line)[0].plain.trim(), line)

/** The rows below line `heading`. One kind of marker starts every row of one list. */
function groupRows(lines: Line[], heading: number, self: Self): Group[] {
  const own = startOf(lines[heading].plain)
  const rows: Group[] = []
  let marker: Marker | undefined
  let serial = 0
  let earlier = false
  for (let i = heading; i < lines.length; i++) {
    // the first piece of the heading line is the heading (or the sentence), never a row
    for (const line of pieces(lines[i]).slice(i === heading ? 1 : 0)) {
      const t = line.plain.trim()
      if (!t) continue
      // "A. List of .. repealed" stops where B begins; a sentence that covers "fully or partially" reads both
      const next = rows.length && NEXT_LIST.test(t) && NEXT_LIST.test(lines[heading].plain.trim())
      if ((rows.length && END_OF_LIST.test(t)) || next) return rows
      const other = SUB_HEADING.exec(t)?.[1]
      if (other) {
        // ("repealed by these Directions" is this circular)
        earlier = !OWN_WORDS.test(other) && !titleKey(other).startsWith(titleKey(self.title))
        serial = 0
        continue
      }
      const unlinked = !line.anchors.length && !findRefs(t).length
      // a column title such as "Circular/ Notification No." must not choose how rows are marked
      const first = markerOf(t, line)
      marker ??= first === 'serial' || !unlinked || findDates(t).length ? first : undefined
      // "(b) Approvals granted remain valid." under a numbered list is the text going on, not another row
      if (serial && serialOf(t) === null && unlinked && CLAUSE.test(t)) return rows
      const under = SUB_SERIAL.exec(rows[0]?.lines[0].plain.trim() ?? '')?.[1]
      if (under && /^\d/.test(t) && !t.startsWith(`${under}.`) && findDates(t)[0]?.index !== 0) return rows
      const number = marker === 'serial' ? serialOf(t) : null
      const starting = !!marker && starts[marker](t, line)
      if (number !== null && number === 1 && serial > 1) return rows // another numbered list begins
      if (starting && (number === null || !serial || (number > serial && number <= serial + MAX_SERIAL_GAP))) {
        serial = number ?? serial
        rows.push({ lines: [line], earlier })
      } else if (HEADING.test(t) && startOf(t) !== own) return rows
      else if (!rows.length) { if (i - heading > MAX_HEADER_LINES) return rows }
      // in a list without serial numbers, the first line that is not a link or a number is past its end
      else if (marker === 'ref' && !findDates(t).some((d) => d.text === t)) return rows
      else if (unlinked && t.length > PROSE_LENGTH && t.endsWith('.') && !startsRow(lines[i + 1], marker)) return rows
      else rows.at(-1)!.lines.push(line)
    }
  }
  return rows
}

// PDF text also glues the next number on: "2024/39SEBI /HO/...".
const mendRefs = (plain: string): string => plain.replace(/(\d)(?=SEBI\s*\/)/g, '$1 ').replace(/\s*\/\s*/g, '/')

/**
 * The circulars one row is about. A link and a number are one circular, and so are "RBI/.." and the department's
 * number; two numbers side by side are two circulars glued into one cell.
 */
function rowTargets(named: Named[], text: string): Target[] {
  const links = named.filter((n) => n.target.url)
  const numbers = named.filter((n) => !n.target.url && n.target.key.startsWith('ref:'))
  const together = numbers.slice(0, 1)
  for (const n of numbers.slice(1)) {
    const gap = text.slice(together.at(-1)!.end, n.start)
    const between = findDates(gap).reduceRight((s, d) => s.slice(0, d.index) + s.slice(d.end), gap)
    if (!ADJACENT.test(between.replace(/\bdated\b/g, ''))) break
    together.push(n)
  }
  if (links.length > 1) return links.map((n) => n.target)
  if (links.length === 1) {
    const own = links[0].target.refs.length || (together[0]?.start ?? Infinity) > NUMBER_REACH
    return [own ? links[0].target : { ...links[0].target, refs: together.flatMap((n) => n.target.refs) }]
  }
  if (!together.length) return named.slice(0, 1).map((n) => n.target)
  if (together.length > 1 && together.some((n) => RBI_PREFIXED.test(n.target.key))) {
    return [{ ...together[0].target, refs: together.flatMap((n) => n.target.refs) }]
  }
  return together.map((n) => n.target)
}

/** The row's circulars; none when it has no number, link or date, because then it is not a circular. */
function toRows(group: Group, self: Self, statuses: boolean): Row[] {
  const joined = joinLines(group.lines)
  const readable = joined.anchors.length ? joined : { ...joined, plain: mendRefs(joined.plain) }
  const text = joined.plain.replace(PAGE_HEADER, '').replace(/^\s*(?:\(?[\divxIVX]{1,4}[.)]?|\(?[a-z][.)])\s+/, '').trim()
  const complete = statuses && /^\sComplete\b/.test(STATUS_CELL.exec(text)?.[0] ?? '')
  const row = { text: text.slice(0, MAX_ROW_TEXT), serial: serialOf(joined.plain.trim()), earlier: group.earlier, complete }
  // what follows "subsumed under" is where the content went, not what was removed; and a number buried deeper
  // than a row is quoted belongs to a paragraph, not to a row
  const moved = MOVED_INTO.exec(readable.plain)?.index ?? MAX_ROW_TEXT
  const named = findNamed(readable, readable.plain, 0, self.known, self.key, true)
    .filter((n) => !n.alias && n.start < Math.min(moved, MAX_ROW_TEXT))
  // "SEBI Circular dated X" names no circular in particular: in a row, the row itself does
  if (named.length && !named[0].target.key.startsWith('name:circular|')) {
    const rest = readable.plain.slice(named[0].end).replace(/\s+/g, ' ')
    const withoutDates = findDates(rest).reduceRight((s, d) => s.slice(0, d.index) + s.slice(d.end), rest)
    const part = PART_ROW.test(withoutDates.replace(ROW_DATE, '')) || PART_BEFORE.test(readable.plain.slice(0, named[0].start))
      || ROW_PART.test(text)
    return rowTargets(named, readable.plain).map((target) => ({ ...row, target, part }))
  }
  const date = findDates(text)[0]?.iso
  // a number broken by a page break is still the mark of a circular
  const early = date && findDates(text)[0].index < DATE_REACH // a row states its date up front, or ends soon after
  if ((!early && !(STARTS_REF.test(text) && /\d/.test(text.slice(0, REF_DIGITS_BY)))) || text.length < MIN_ROW_TEXT || EMAIL.test(text)) return []
  const target = { key: `name:${titleKey(text)}|${date ?? null}`, label: text.slice(0, MAX_LABEL), refs: [] }
  return [{ ...row, target, part: ROW_PART.test(text) }]
}

/** A line of a contents page: only a link to an anchor in the same document, or dot leaders. */
const isContents = (l: Line): boolean => DOT_LEADER.test(l.plain)
  || l.anchors.some((a) => a.href.startsWith('#') && a.label.trim() === l.plain.trim())

/** Heading lines that the introducing sentence could mean: "Annex IV", "the Appendix", "(Annexed)". */
function headingsFor(lines: Line[], sentence: string): number[] | null {
  const label = sentence.match(LIST_LABEL)
  if (!label) return null
  const stem = label[1].toLowerCase().startsWith('annex') ? 'annex(?:ure)?' : label[1].toLowerCase()
  const number = label[2] ? `[\\s\\-–:.]*${label[2]}\\b` : ''
  const heading = new RegExp(`^[\\s*]*(?:[\\dIVX]{1,4}[.]?\\s+)?(?:${stem}\\b${number}|list of\\b)`, 'i')
  return lines.flatMap((l, i) => (!isContents(l) && (heading.test(l.plain) || COLUMN_HEADER.test(l.plain)) ? [i] : []))
}

/** One candidate list, or null when the lines below `heading` are not a list of circulars. */
function listAt(lines: Line[], heading: number, self: Self): Row[] | null {
  const statuses = lines.slice(heading, heading + MAX_HEADER_LINES).some((l) => STATUS_COLUMN.test(l.plain))
  const groups = groupRows(lines, heading, self).map((g) => toRows(g, self, statuses))
  const circulars = groups.filter((g) => g.length).length
  return circulars && circulars >= groups.length * NAMED_SHARE ? groups.flat() : null
}

/** The rows of the list that `sentence` (on line `at`) introduces: its heading's rows, or the rows right after it. */
export function listRows(lines: Line[], at: number, sentence: string, self: Self): List {
  const headings = headingsFor(lines, sentence)
  const found: { heading: number; rows: Row[]; keys: Set<string> }[] = []
  for (const heading of headings ?? [at]) { // no label in the sentence: the rows right after it
    const rows = listAt(lines, heading, self)
    if (!rows) continue
    const keys = new Set(rows.map((r) => r.target.key))
    // "Annex" and "List of circulars" on the next line lead to the same rows: one list, not two
    const same = found.findIndex((f) => [...keys].some((k) => f.keys.has(k)))
    if (same < 0) found.push({ heading, rows, keys })
    else if (rows.length > found[same].rows.length) found[same] = { heading, rows, keys }
  }
  if (!found.length) return { rows: [], clear: false }
  const all = found.flatMap((f) => f.rows) // when several lists fit, each row of each is "possibly affected"
  const range = SERIAL_RANGE.exec(sentence) // "circulars listed at Sr. Nos. 37-39 of the Appendix": only those
  const [from, to] = range ? [Number(range[1]), Number(range[2])] : [0, 0]
  const rows = range ? all.filter((r) => r.serial !== null && r.serial >= from && r.serial <= to) : all
  const complete = !range || new Set(rows.map((r) => r.serial)).size === to - from + 1
  const context = lines.slice(found[0].heading, found[0].heading + HEADING_CONTEXT).map((l) => l.plain).join(' ')
  const about = headings ? ABOUT_CIRCULARS.test(context) : true
  const header = lines.slice(found[0].heading, found[0].heading + MAX_HEADER_LINES).map((l) => l.plain).join(' ')
  const parts = PARTS_LIST.test(header)
  return { rows: parts ? rows.map((r) => ({ ...r, part: true })) : rows,
    clear: found.length === 1 && complete && about && !SUCCESSORS.test(header) && !WHOLE_OR_PART.test(header) }
}
