// Reads one circular and returns what it says about other circulars. The work is four steps, one file each:
// segment (sentences and list rows), mentions (circulars named), decide (what the sentence does), lists (rows).
import { decide, LIST_CUE, ownCommencement, type Decision, type Effective, type LinkType } from './decide.ts'
import { findDates } from './dates.ts'
import { listRows, type List, type Self } from './lists.ts'
import { aliasAfter, findNamed, recognisableTitles, titleKey, type Named, type Target } from './mentions.ts'
import { segment, type Line, type Sentence } from './segment.ts'

export { findRefs, nameKey, refKey, titleKey, type Target } from './mentions.ts'
export type { Effective, LinkType } from './decide.ts'

export interface Mention {
  type: LinkType
  target: Target
  newer?: Target // set when the sentence says that this newer circular replaces `target`
  sentence: string
  row?: string // the list row, when the sentence points to a list
  manner?: string // "rescinded in part", or "said to be rescinded earlier": the type alone would say too much
  effective: Effective[]
}
export interface Doc { key: string; title: string; date: string; kind: string | null; text: string }

const MIN_WORDS_TO_REFER = 8 // a bare mention in a short line (a heading, a table cell) says nothing
const MIN_EXTRA_CHARS = 25 // ... and the sentence must say more than the reference itself
const MAX_REFERRING_SENTENCE = 900
const REPLACEMENT_BEFORE = new RegExp(String.raw`\b(?:replaced|substituted|superseded)\s+(?:with|by)\s+(?:the\s+)?$`
  + String.raw`|\bin\s+(?:place|lieu)\s+of\s+$`, 'i')
const REPLACEMENT_REACH = 30
const QUOTE_END = 40
// "the above-mentioned circulars stand withdrawn": the ones named together just before
const THOSE_CIRCULARS = /\bthe (?:above[- ]?mentioned|aforesaid|aforementioned) circulars\b/i
const THAT_PROVISION = /\bthe above[- ]?mentioned provisions?\b/i // of the one circular named before
// "the circulars mentioned in Para 3 of this Circular stand rescinded": the ones named in that paragraph
const THOSE_IN_PARA = /\bcirculars\b.{0,60}?\b(?:mentioned|listed|referred(?: to)?) (?:in|at) para(?:graph)? (\d) of this\b/i
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX']
const BARE_DATE = /^name:(?:master )?circular\|/
const IMPLICIT_ALIAS_NOUNS = ['Directions', 'Guidelines', 'Master Direction', 'Regulations']
// a list this circular only reports on: "the circulars listed in the Appendix ... were rescinded"
const PAST_REMOVAL = /\b(?:were|was|stood|stand already|had been)\s+(?:hereby\s+)?(rescinded|repealed|withdrawn|superseded)\b/i
const REMOVAL_WORDS: [RegExp, string][] = [
  [/rescind|rescission/i, 'rescinded'], [/withdr[ae]w/i, 'withdrawn'], [/super[sc]ede/i, 'superseded'],
]

const removalWord = (sentence: string): string => REMOVAL_WORDS.find(([re]) => re.test(sentence))?.[1] ?? 'repealed'

/** The numbers after "which supersedes", and the one just before "stands withdrawn". */
function reportedRemovals(text: string, named: Named[]): Named[] {
  const by = WHICH_REMOVES.exec(text)
  const stands = STANDS_REMOVED.exec(text)
  const last = stands && named.filter((n) => n.end <= stands.index).sort((a, b) => a.end - b.end).at(-1)
  return [...(by ? named.filter((n) => n.start > by.index) : []), ...(last ? [last] : [])]
}

/** "as applicable to ABs", with the words this circular says "ABs" stands for. */
function spelled(manner: string, text: string): string {
  return manner.replace(/\b([A-Z]{2,5})s$/, (short, letters: string) => {
    const words = [...letters].map((l) => `${l}[a-z]+`).join(' ')
    return new RegExp(`(${words})s?\\s*\\(["“]?${short}`, 'i').exec(text)?.[1].toLowerCase().replace(/s?$/, 's') ?? short
  })
}

/** What each row of the list says, given how clear the list is and what the sentence does to it. */
function fromList(list: List, type: LinkType, sentence: string, effective: Effective[], manner?: string): Mention[] {
  return list.rows.map((row) => {
    const m: Mention = { type, target: row.target, sentence, row: row.text, effective }
    const removal = type === 'repeals' || type === 'supersedes'
    if (row.earlier) return { ...m, type: 'unclear', manner: `said to be ${removalWord(sentence)} earlier`, effective: [] }
    if (row.part && removal) return { ...m, type: 'amends', manner: `${removalWord(sentence)} in part` }
    // a repeal, whole or part, is the strongest thing said here: only a list that is clearly the one gets it
    if ((removal || manner) && !list.clear) return { ...m, type: 'unclear', effective: [] }
    // "rescinded to the extent they relate to X", and the table says of this row: the extent is all of it
    if (row.complete && (removal || manner)) return { ...m, type: 'repeals' }
    return { ...m, manner }
  })
}

// A master circular repeats repeals made by earlier circulars, so these are not its own act. They still must not
// read as "no repeal found": what they name is only possibly affected.
const WHICH_REMOVES = /\bwhich\s+(?:supersedes|rescinds|repeals)\b/i
const STANDS_REMOVED = /\bstands\s+(?:withdrawn|rescinded|repealed|superseded)\b/i
const REPEATED_REMOVAL = /\bshall\s+stand\s+(?:repealed|rescinded|withdrawn|superseded)\b/i
// signs of a list that no sentence introduces in a way read here
const LISTED_BELOW = /\bsuch circulars are listed\b/i
const OWN_LIST = /^list of circulars (?:superseded|repealed|withdrawn|rescinded) (?:vide|by) (.+)/i
const ANNEX_HEADING = /^(?:annex(?:ure)?|appendix)\b/i
const FOOTNOTE = /^\d{1,3}\s?[A-Z]/

/**
 * "Annexure-43 Following FMC circulars shall stand repealed", then a table too jumbled to split into rows. Circulars
 * named in it without a SEBI number (the numbered ones are the column of replacements) are possibly affected.
 */
function annexedRemovals(lines: Line[], at: Sentence, known: Self['known'], self: string): Mention[] {
  const out: Mention[] = []
  for (const line of lines.slice(at.line + 1)) {
    const text = line.plain.trim()
    if (ANNEX_HEADING.test(text)) break
    if (FOOTNOTE.test(text)) continue
    for (const n of findNamed(line, line.plain, 0, known, self)) {
      if (n.target.key.startsWith('name:')) {
        out.push({ type: 'unclear', target: n.target, sentence: at.text, row: text, effective: [] })
      }
    }
  }
  return out
}

/** "circular dated D" is the numbered circular of that date, when this text names exactly one. */
function byDate(mentions: Mention[]): Mention[] {
  const numbered = new Map<string, Map<string, Target>>()
  for (const { target, row } of mentions) {
    const date = target.key.startsWith('name:') ? null : findDates(row ?? target.label)[0]?.iso
    if (date) numbered.set(date, (numbered.get(date) ?? new Map()).set(target.key, target))
  }
  return mentions.map((m) => {
    const date = /^name:circular\|(.+)$/.exec(m.target.key)?.[1]
    const same = date ? numbered.get(date) : undefined
    return same?.size === 1 ? { ...m, target: [...same.values()][0] } : m
  })
}

/** The line numbers of paragraph `n`, numbered "3." or "III.". */
function paragraph(lines: Line[], n: number): [number, number] {
  const start = lines.findIndex((l) => new RegExp(String.raw`^(?:Sub\s?:.*?\s)?\s*(?:${n}|${ROMAN[n]})\.\s`).test(l.plain))
  if (start < 0) return [0, 0]
  const next = /^(?:Sub\s?:.*?\s)?\s*[IVX]+\.\s/.test(lines[start].plain) ? /^\s*[IVX]+\.\s/ : new RegExp(`^\\s*${n + 1}\\.\\s`)
  const end = lines.findIndex((l, i) => i > start && next.test(l.plain))
  return [start, end < 0 ? start : end]
}

/** The circulars that "the above-mentioned circulars" or "those in Para 1" stand for, when only one answer fits. */
function those(lines: Line[], sentences: Sentence[], named: Named[][], at: number): Named[] {
  const { text } = sentences[at]
  const para = THOSE_IN_PARA.exec(text)
  const phrase = para ?? THOSE_CIRCULARS.exec(text) ?? THAT_PROVISION.exec(text)
  if (!phrase) return []
  // (a circular's own number, alone at its head, is not one it "names")
  const own = (found: Named[], i: number) =>
    found.filter((n) => !n.alias && sentences[i].text.length > n.end - n.start + MIN_EXTRA_CHARS)
  let back: Named[] = []
  if (para) {
    const [from, to] = paragraph(lines, Number(para[1]))
    back = named.flatMap((found, i) => (sentences[i].line >= from && sentences[i].line < to ? found.filter((n) => !n.alias) : []))
  } else if (THOSE_CIRCULARS.test(text)) {
    const groups = named.slice(0, at).map(own).filter((found) => found.length > 1)
    back = groups.length === 1 ? groups[0] : []
  } else {
    const before = new Map(named.slice(0, at).flatMap(own).map((n) => [n.target.key, n]))
    back = before.size === 1 ? [...before.values()] : []
  }
  // (for a provision only "the" stands in: the words that say "a part" must stay readable)
  const start = phrase.index
  const end = start + (THAT_PROVISION.test(phrase[0]) ? 'the'.length : phrase[0].length)
  return back.map((n) => ({ start, end, target: n.target, alias: true }))
}

/** Short names a circular gives itself or another ("the Directions"), found once for the whole text. */
function findAliases(sentences: Sentence[], named: Named[][]): Map<string, Target> {
  const aliases = new Map<string, Target>()
  sentences.forEach((s, i) => named[i].forEach((n) => {
    const name = aliasAfter(s.text, n)
    if (name && !aliases.has(name)) aliases.set(name, n.target)
  }))
  const candidates = sentences.flatMap((s, i) => named[i]
    .filter((n) => !REPLACEMENT_BEFORE.test(s.text.slice(Math.max(0, n.start - REPLACEMENT_REACH), n.start)))
    .map((n) => n.target))
  for (const noun of IMPLICIT_ALIAS_NOUNS) {
    const ends = new RegExp(`${noun}(?:,?\\s*\\d{4})?\\s*(?:\\(.*?\\))?(?:\\s+(?:issued|dated)\\b.*)?$`, 'i')
    const matching = [...new Map(candidates.filter((t) => ends.test(t.label)).map((t) => [t.key, t])).values()]
    if (matching.length === 1 && !aliases.has(noun)) aliases.set(noun, matching[0])
  }
  // "the aforesaid circular" is the one circular named before it, if there is just one
  const phrase = /\baforesaid (?:master )?circular\b/i
  const at = sentences.findIndex((s) => phrase.test(s.text))
  // (a circular's own number, alone at its head, is not one it "names")
  const earlier = named.slice(0, Math.max(at, 0)).flatMap((found, i) =>
    found.filter((n) => !n.alias && sentences[i].text.length > n.end - n.start + MIN_EXTRA_CHARS))
  const before = new Map(earlier.map((n) => [n.target.key, n.target]))
  if (at >= 0 && before.size === 1) {
    aliases.set(sentences[at].text.match(phrase)![0], [...before.values()][0])
  }
  return aliases
}

function withAliases(text: string, named: Named[], aliases: Map<string, Target>): Named[] {
  const all = [...named]
  for (const [name, target] of aliases) {
    // "the Directions" needs its "the"; "Master Circular for RAs" is a name without it
    const article = /^Master (?:Circular|Direction) for /.test(name) ? '(?:\\bthe\\s+(?:said\\s+)?)?' : '\\bthe\\s+(?:said\\s+)?'
    const pattern = new RegExp(`${article}\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi')
    for (const m of text.matchAll(pattern)) {
      const end = m.index + m[0].length
      if (!all.some((n) => m.index < n.end && end > n.start)) all.push({ start: m.index, end, target, alias: true })
    }
  }
  return all.sort((a, b) => a.start - b.start)
}

/**
 * Pull circular-to-circular relations out of one document. `known` are the other tracked circulars' titles; `lost`
 * collects the sentences that point to a list of which no row could be read.
 */
export function extractLinks(doc: Doc, known: { key: string; title: string }[], lost: string[] = []): Mention[] {
  const { lines, sentences } = segment(doc.text, doc.kind === 'master circular')
  const titles = recognisableTitles(known)
  const found = sentences.map((s) => findNamed(lines[s.line], s.text, s.start, titles, doc.key)
    .filter((n) => n.target.key !== doc.key))
  const aliases = findAliases(sentences, found)
  const commencement = ownCommencement(sentences.filter((s) => !s.quoted && !s.history), doc.date)
  const mentions: Mention[] = []
  const seen = new Map<string, number>() // where each stands in `mentions`
  // of two sentences that do the same, the one that says which part and from when says more
  const tells = (m: Mention) => (m.manner ? 2 : 0) + (m.effective.length ? 1 : 0)
  const restated: Mention[] = []
  const self: Self = { key: doc.key, title: doc.title, known: titles }
  const emit = (m: Mention) => {
    const id = `${m.type}|${m.target.key}|${m.newer?.key ?? ''}`
    if (m.target.key === doc.key) return
    const at = seen.get(id)
    if (at === undefined) seen.set(id, mentions.push(m) - 1)
    else if (tells(m) > tells(mentions[at])) mentions[at] = m
  }
  sentences.forEach((s, i) => {
    const back = those(lines, sentences, found, i)
    const named = back.length ? [...found[i], ...back].sort((a, b) => a.start - b.start) : withAliases(s.text, found[i], aliases)
    const decisions: Decision[] = s.quoted || s.history ? [] : decide(s.text, named, doc.date, commencement)
    const used = new Set<Named>()
    // a paragraph whose circulars cannot be read is a list that could not be read
    if (!back.length && THOSE_IN_PARA.test(s.text) && !s.quoted) lost.push(s.text)
    for (const d of decisions) {
      if (d.manner) d.manner = spelled(d.manner, doc.text)
      d.targets.forEach((t) => used.add(t))
      if (d.newer) used.add(d.newer)
      for (const t of d.targets) {
        emit({ type: d.type, target: t.target, newer: d.newer?.target, sentence: s.text, manner: d.manner,
          effective: d.effective })
      }
      if (!d.wantsList) continue
      const list = listRows(lines, s.line, s.text, self)
      if (!list.rows.length) lost.push(s.text) // the circular is marked as naming a list we could not read
      fromList(list, d.type, s.text, d.effective, d.manner).forEach(emit)
    }
    const past = !decisions.length && !s.quoted && LIST_CUE.test(s.text) ? PAST_REMOVAL.exec(s.text)?.[1] : undefined
    if (past && !named.some((n) => !n.alias && n.start > s.text.search(PAST_REMOVAL))) {
      const manner = `said to be ${past.toLowerCase()} earlier`
      const list = listRows(lines, s.line, s.text, self)
      restated.push(...fromList(list, 'unclear', s.text, []).map((m) => ({ ...m, manner })))
    }
    // a footnote's "which supersedes X" or "X stands withdrawn" reports a removal: say so, but not as fact
    if (s.history && !s.quoted) {
      restated.push(...reportedRemovals(s.text, found[i].filter((n) => !n.alias))
        .map((n): Mention => ({ type: 'unclear', target: n.target, sentence: s.text, effective: [] })))
    }
    if ((s.quoted || s.history) && REPEATED_REMOVAL.test(s.text)) {
      restated.push(...found[i].filter((n) => !n.alias)
        .map((n): Mention => ({ type: 'unclear', target: n.target, sentence: s.text, effective: [] })))
      if (ANNEX_HEADING.test(s.text) && /\bfollowing\b/i.test(s.text)) {
        restated.push(...annexedRemovals(lines, s, titles, doc.key))
      }
    }
    const words = s.text.split(/\s+/).length
    for (const n of named) {
      const longEnough = words >= MIN_WORDS_TO_REFER && s.text.length > n.end - n.start + MIN_EXTRA_CHARS
      if (!used.has(n) && !n.alias && longEnough && s.text.length <= MAX_REFERRING_SENTENCE) {
        emit({ type: 'refers to', target: n.target, sentence: s.text, effective: [] })
      }
    }
  })
  // what a circular does now outranks what it only reports about the same circular
  const decided = new Set(mentions.filter((m) => m.type !== 'refers to').map((m) => m.target.key))
  restated.filter((m) => !decided.has(m.target.key)).forEach(emit)
  // one number in two rows, and in one of them only a part goes: whether the whole does is for the reader to judge
  for (const m of mentions) {
    const { row } = m
    if (row && !m.manner && (m.type === 'repeals' || m.type === 'supersedes') && mentions.some((p) => p.type === 'amends'
      && p.manner && p.target.key === m.target.key && p.row && !p.row.startsWith(row))) m.type = 'unclear'
  }
  // a list announced that way, in a circular found to change nothing, is one that could not be read
  if (!mentions.some((m) => m.type !== 'refers to')) {
    const announced = sentences.find((s) => LISTED_BELOW.test(s.text)
      || titleKey(OWN_LIST.exec(s.text)?.[1] ?? '-').startsWith(titleKey(doc.title)))
    if (announced) lost.push(announced.text)
  }
  const resolved = byDate(mentions)
  const changed = new Set(resolved.filter((m) => m.type !== 'refers to').map((m) => m.target.key))
  // a bare date does not say which circular: not enough to make one of, only to mention
  const kept = resolved.filter((m) => m.type !== 'refers to'
    || (!changed.has(m.target.key) && !BARE_DATE.test(m.target.key)))
  return capScanned(kept, lines.filter((l) => l.ocr).map((l) => l.plain))
}

/** OCR misreads letters and digits, so what rests on it is never more than "possibly affected". */
function capScanned(mentions: Mention[], scanned: string[]): Mention[] {
  if (!scanned.length) return mentions
  const flat = (s: string) => s.replace(/\s+/g, '')
  const read = flat(scanned.join(''))
  // either end is enough: a sentence or a row can run on from a page with its own text, or onto one
  const fromScan = (quote: string) =>
    read.includes(flat(quote).slice(0, QUOTE_END)) || read.includes(flat(quote).slice(-QUOTE_END))
  return mentions.map((m) => (m.type !== 'refers to' && (fromScan(m.sentence) || (m.row && fromScan(m.row)))
    ? { ...m, type: 'unclear', effective: [], manner: undefined }
    : m))
}
