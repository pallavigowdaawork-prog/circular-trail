// Step 2 of extraction: find the circulars a text names, by link, reference number, or "Master Circular ... dated".
import { findDates } from './dates.ts'
import { canonical } from './number.ts'
import type { Line } from './segment.ts'

/** A circular named by a sentence: matched later against the database, or kept as a named unknown. */
export interface Target { key: string; label: string; refs: string[]; url?: string }
export interface Named { start: number; end: number; target: Target; alias?: boolean }

const RBI_HREF = new RegExp(String.raw`rbi\.org\.in\/scripts\/(?:NotificationUser|FS_Notification`
  + String.raw`|BS_CircularIndexDisplay|BS_ViewMasDirections|BS_ViewMasCirculardetails)`
  + String.raw`\.aspx\?(?:[^#]*&)?id=(\d+)`, 'i')
const SEBI_HREF = /sebi\.gov\.in\/legal\/[\w-]+\/[\w-]+\/[^"\s]*?_(\d+)\.html/i
const RBI_REF = new RegExp([
  String.raw`\bA\.\s?P\.\s?\(DIR Series\)\s+Circular\s+No\.\s?\d+`,
  String.raw`\bFEMA\.?\s?\d+(?:\(\w+\))?\/\d{4}-RB`,
  String.raw`\bRBI\/(?:[A-Z]+\/)?\d{4}-\d{2,4}\/\d+`,
  String.raw`\b[A-Z][A-Za-z.\-]+(?:\s?No\.?\s?)?[A-Z]?-?\d+\s*\/\s*[\d.\-]+\s*\/\s*\d{4}-\d{2,4}\b`,
].join('|'), 'g')
// PDF text puts spaces anywhere: "SE BI/H O/", "CIR /P", "2 023/130", "2025/7 2".
const SEBI = String.raw`S\s?E\s?B\s?I\s?\/\s?`
const YEAR = String.raw`2\s?0\s?\d\s?\d`
const MONTH = String.raw`(?:January|February|March|April|May|June|July|August|September|October|November|December)`
const AFTER_YEAR = String.raw`(?:\s?\/\s?(?:0{3,}\d* ?\d{1,5}|\d+(?: \d{1,3}(?=,?\s*dated\b))?)){0,2}`
  + String.raw`(?:(?<=\/\s?\d) \d(?= (?!${MONTH})[A-Z][a-z]{3,}))?`
const SEBI_REF = new RegExp([
  // a file number: "IMD/CIR No.8/132968/08", "MFD/CIR/21/25467/2002"
  String.raw`(?<![\w/])(?:${SEBI})?[A-Z]{2,6}\s?\/\s?(?:CIR|Cir)(?:\s?No)?\.?\s?\/?\s?\d{1,2}\s?\/\s?\d{4,6}`
    + String.raw`\s?\/\s?(?:20)?\d\d(?!\d)`,
  String.raw`(?<![A-Za-z])(?:${SEBI})?(?:[A-Z]{2,8}\s?\/\s?)?(?:H\s?O|CIR|Cir)(?:\s?\/|\s[Nn][Oo]\.?\s?)`
    + String.raw`[\w()\-./ ]{2,90}?\/\s?${YEAR}\d{0,10}${AFTER_YEAR}`,
  // the word "CIR" left out: "MRD/DP/22/2010"
  String.raw`(?<![\w/])(?:MRD|MIRSD|ISD|IMD|CFD|SMD|DNPD|CDMRD)(?:\/[A-Za-z][\w-]{0,14}){1,3}\/\d{1,3}\/(?:19|20)\d\d(?!\d)`,
  String.raw`\bHO\/[\d()/]+20\d\d-[\w\-]+(?: [A-Z]{2,6}(?= dated| [A-Z]{2,6} dated))*(?:\/[A-Z]\/\s?\d+\/\s?20(?:\d\d)?)?`,
].join('|'), 'g')
const NAMED_DOC = new RegExp(String.raw`\b(?:SEBI |RBI )?(?:[Mm]aster [Cc]ircular|Circular|circular|Master Direction)s?`
  // the subject stops at a verb: "This Master Circular for X shall replace the Master Circular ..." is not one name
  + String.raw`(?: (?:for|on|of) (?:(?!\b(?:shall|will|stands?|replaces?|supersedes?)\b)(?:[^.;“”‘’()]|\([^()]*\))){3,200}?)?`
  + String.raw`(?:\s*\([^()]*\))? dated \s*`, 'g')
const QUOTE_OPEN = `[‘'“"]+(?:the )?`
const AMENDED_TAG = String.raw`(?:,?\s*as amended(?: from time to time)?)?`
const ALIAS = new RegExp(String.raw`^${AMENDED_TAG}\s*\((?:[^()‘’'“”"]{0,45})${QUOTE_OPEN}([^’'”"()]{2,50})[’'”"]+\)`
  + String.raw`|^${AMENDED_TAG}\s*\(hereinafter[^)]*?\bas (?:the )?([^)]{2,40})\)`
  + String.raw`|^\d?${AMENDED_TAG}\s*\((Master (?:Circular|Direction) for [^()‘’'“”"]{2,30})\)`)
const DATE_REACH = 40 // how far after a reference number its "dated ..." may sit
const DATE_WORD_GAP = 2 // characters allowed between "dated" and the date itself
const TITLE_AFTER_DATE = /^,?\s*(?:on|titled|captioned|regarding)?,?\s*[“‘"']([^”’"']{5,200})[”’"']/
const FORMAL_TITLE = /\b(?:Directions|Guidelines|Regulations|Master Directions?|Master Circular)\b.*\d{4}$|^Master Dir/i

/** A.P. (DIR Series) numbers restart every year, so they only identify a circular together with its date. */
export const refKey = (ref: string, date: string | null): string =>
  canonical(ref) + (/^A\.\s?P\./i.test(ref) ? `|${date}` : '')
export const squash = (s: string): string => s.toLowerCase().replace(/[–—‑−]/g, '-').replace(/\s+/g, ' ')
export const titleKey = (s: string): string => squash(s).replace(/\([^)]*\)/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
/** Key for a circular known only by name and date; "Master Circular for REITs" and "REITs" must agree. */
export const nameKey = (title: string, date: string | null): string => {
  const subject = titleKey(title).replace(/^(?:sebi )?master (?:circular|direction)s?(?: (?:for|on))? ?/, '')
  return `name:${subject || 'master circular'}|${date}`
}

export function findRefs(s: string): string[] {
  return [...s.matchAll(RBI_REF), ...s.matchAll(SEBI_REF)].map((m) => m[0].trim())
}

/** Titles of tracked circulars that can safely be recognised in prose: formal ones that no other circular shares. */
export function recognisableTitles(known: { key: string; title: string }[]): { key: string; tk: string }[] {
  const formal = known.filter((k) => FORMAL_TITLE.test(k.title))
  const uses = new Map<string, number>() // counted once: comparing each title with each other takes minutes
  for (const k of formal) uses.set(titleKey(k.title), (uses.get(titleKey(k.title)) ?? 0) + 1)
  return formal.filter((k) => uses.get(titleKey(k.title)) === 1).map((k) => ({ key: k.key, tk: squash(k.title) }))
}

function targetFromAnchor(href: string, label: string): Target | null {
  const rbi = href.match(RBI_HREF)?.[1]
  const sebi = href.match(SEBI_HREF)?.[1]
  const key = rbi ? `rbi:${rbi}` : sebi ? `sebi:${sebi}` : null
  return key ? { key, label: label.trim(), refs: [], url: href } : null
}

/**
 * Circulars named in `text`, which starts `offset` characters into `line`. In a list row (`row`) the date of an
 * A.P. circular sits in another cell, so any date in the row will do.
 */
export function findNamed(line: Line, text: string, offset: number, known: { key: string; tk: string }[],
  self: string, row = false): Named[] {
  const found: Named[] = []
  const add = (start: number, end: number, target: Target) => found.push({ start, end, target })
  const free = (s: number, e: number) => !found.some((c) => s < c.end && e > c.start)
  for (const a of line.anchors) {
    const t = targetFromAnchor(a.href, a.label)
    if (!t || a.start < offset || a.end > offset + text.length) continue
    // the number written on the link names the same circular as the link
    const date = findDates(row ? text : text.slice(a.start - offset, a.end - offset + DATE_REACH))[0]?.iso ?? null
    t.refs = findRefs(a.label).map((r) => refKey(r, date)).filter((k) => !k.endsWith('|null'))
    add(a.start - offset, a.end - offset, t)
  }
  for (const re of [RBI_REF, SEBI_REF]) {
    for (const m of text.matchAll(re)) {
      if (!free(m.index, m.index + m[0].length)) continue
      const after = text.slice(m.index + m[0].length, m.index + m[0].length + DATE_REACH)
      const date = row ? findDates(text)[0]
        : findDates(after).find((d) => /^\s*(?:,\s*)?dated\s*$/i.test(after.slice(0, d.index)))
      const key = refKey(m[0], date?.iso ?? null)
      if (key.endsWith('|null')) continue
      const end = m.index + m[0].length + (row ? 0 : (date?.end ?? 0))
      add(m.index, end, { key: `ref:${key}`, label: text.slice(m.index, end), refs: [key] })
    }
  }
  for (const m of text.matchAll(NAMED_DOC)) {
    const date = findDates(text.slice(m.index + m[0].length, m.index + m[0].length + 30))[0]
    if (!date || date.index > DATE_WORD_GAP) continue
    const end = m.index + m[0].length + date.end
    const title = text.slice(end).match(TITLE_AFTER_DATE)
    const label = text.slice(m.index, end) + (title ? title[0] : '')
    if (!free(m.index, end)) continue
    const name = /(?:circular|direction)s? (?:for|on|of) (.+?) dated/i.exec(m[0])?.[1]
      ?? (/master/i.test(m[0]) ? 'master circular' : 'circular')
    add(m.index, m.index + label.length, { key: nameKey(name, date.iso), label, refs: [] })
  }
  const low = squash(text)
  for (const k of known) {
    const at = k.key === self ? -1 : low.indexOf(k.tk)
    if (at >= 0 && free(at, at + k.tk.length)) {
      add(at, at + k.tk.length, { key: k.key, label: text.slice(at, at + k.tk.length), refs: [] })
    }
  }
  return found.sort((a, b) => a.start - b.start)
}

/** "(hereinafter referred to as the Directions)" or (“Master Circular”) right after a named circular. */
export function aliasAfter(text: string, n: Named): string | null {
  const m = text.slice(n.end).match(ALIAS)
  return (m && (m[1] ?? m[2] ?? m[3]))?.trim() ?? null
}
