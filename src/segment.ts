// Step 1 of extraction: cut a circular's text into lines (with the links they carry) and sentences.
// Anchors survive HTML-to-text as \uE000href\uE001label\uE002 markers; `plain` is the text without them.

import { OCR_MARK } from './html.ts'

export interface Anchor { start: number; end: number; href: string; label: string }
export interface Line { index: number; plain: string; anchors: Anchor[]; ocr?: boolean }
export interface Sentence { text: string; line: number; start: number; quoted: boolean; history: boolean }

const LONG_QUOTE = 250 // a quotation this long is replacement text, not something the circular itself says
// (a straight quote opens only where a word could begin: else the end of `"Consent"` opens pages of "quotation")
const OPENING_QUOTE = String.raw`(?:“|(?<![^\s(:\[—–-])"(?=\S))`
const ABBREVIATION = new RegExp(String.raw`(?:\b(?:nos?|rs|dr|mr|ms|sr|regs?|para|art|sec|vs|ltd|pvt|co|dt|ref|etc|fig`
  + String.raw`|vol|dept|cir|sl|annex|ch|incl|viz|approx)|\b[a-z])\.$`, 'i')
const ABBREVIATION_LOOKBACK = 8
const LIST_NUMBER = /^\s*(?:\(?\d+(?:\.\d+)*[.)]|\([a-z]{1,4}\)|\d+\([a-z0-9]+\)\.?)\s+/
// Footnotes ("73 Inserted vide ..."), table rows and notes about earlier versions are history, not this circular's act.
const HISTORY = new RegExp(String.raw`^\d{1,3}\s?[A-Z]|\bReference:`
  + String.raw`|\b(?:Inserted|Substituted|Deleted|Omitted|Renumbered)\s+(?:with|vide|by|through)\b`)
const MAX_SENTENCE = 900
const CONTENTS = /\bTable of Contents\b/i

function parseLine(raw: string, index: number): Line {
  const marked = raw.replaceAll(OCR_MARK, '')
  let plain = ''
  const anchors: Anchor[] = []
  let last = 0
  for (const m of marked.matchAll(/\uE000([^\uE001]*)\uE001([^\uE002]*)\uE002/g)) {
    plain += marked.slice(last, m.index)
    anchors.push({ start: plain.length, end: plain.length + m[2].length, href: m[1], label: m[2] })
    plain += m[2]
    last = m.index + m[0].length
  }
  return { index, plain: plain + marked.slice(last), anchors, ocr: marked !== raw }
}

// A sentence cut by the page layout right after "Sr. Nos." stays one sentence (the line break stays in it, so the
// quote is still literal text of the source).
// A running page header in PDF text can leave a heading mid-line: "... Back to Index APPENDIX: LIST OF ...".
const PAGE_HEADING = new RegExp(String.raw`\s(?=(?:APPENDIX|ANNEXURE|SCHEDULE)\b`
  + String.raw`|(?:Appendix|Annexure|Annex)(?:[ -]?[\dIVX]+)?\s?[:–-]\s?List of\b)`)
const WRAPPED = /\b(?:nos?|sr)\.?\s*$/i
const NUMBER_NEXT = /^\uE003?(?:\d|(?:SEBI|CIR|HO)\s?\/)/
function joinWrapped(raw: string[]): string[] {
  const out: string[] = []
  for (const line of raw) {
    if (out.length && WRAPPED.test(out.at(-1)!) && NUMBER_NEXT.test(line)) out[out.length - 1] += `\n${line}`
    else out.push(line)
  }
  return out
}

function splitLine(line: Line): { text: string; start: number }[] {
  const body = line.plain.replace(LIST_NUMBER, (m) => ' '.repeat(m.length))
  const parts: { text: string; start: number }[] = []
  let start = 0
  for (const m of body.matchAll(/[.?](?=\s+[A-Z“‘("])|[.?]$/g)) {
    const end = m.index + 1
    if (ABBREVIATION.test(body.slice(Math.max(0, end - ABBREVIATION_LOOKBACK), end)) && end < body.length) continue
    parts.push({ text: body.slice(start, end), start })
    start = end
  }
  if (start < body.length) parts.push({ text: body.slice(start), start })
  return parts.flatMap((p) => {
    const text = p.text.trimStart()
    return text.trim() ? [{ text: text.trimEnd(), start: p.start + p.text.length - text.length }] : []
  })
}

/**
 * `restated`: the text is a master circular, which after its contents page repeats what earlier circulars said.
 * Whatever it repeals or amends there was done by those earlier circulars, so its sentences count as history.
 */
export function segment(text: string, restated: boolean): { lines: Line[]; sentences: Sentence[] } {
  const lines = joinWrapped(text.split('\n')).flatMap((l) => l.split(PAGE_HEADING)).map(parseLine)
  const whole = lines.map((l) => l.plain).join('\n')
  const longQuote = new RegExp(`${OPENING_QUOTE}[^”"]{${LONG_QUOTE},}[”"]`, 'g')
  const quotes = [...whole.matchAll(longQuote)].map((m) => [m.index, m.index + m[0].length])
  const contentsAt = restated ? lines.findIndex((l) => CONTENTS.test(l.plain)) : -1
  const sentences: Sentence[] = []
  let offset = 0
  for (const line of lines) {
    for (const s of splitLine(line)) {
      sentences.push({
        text: s.text, line: line.index, start: s.start,
        quoted: quotes.some(([a, b]) => offset + s.start > a && offset + s.start < b),
        history: HISTORY.test(line.plain.trim()) || HISTORY.test(s.text) || s.text.length > MAX_SENTENCE
          || (contentsAt >= 0 && line.index > contentsAt),
      })
    }
    offset += line.plain.length + 1
  }
  return { lines, sentences }
}

/** Several lines as one, for a list row that a table spreads over cells. */
export function joinLines(lines: Line[]): Line {
  let plain = ''
  const anchors: Anchor[] = []
  for (const l of lines) {
    if (plain) plain += ' '
    anchors.push(...l.anchors.map((a) => ({ ...a, start: a.start + plain.length, end: a.end + plain.length })))
    plain += l.plain
  }
  return { index: lines[0].index, plain, anchors }
}
