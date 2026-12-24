// Step 3 of extraction: decide what one sentence does to the circulars it names (type, whole or part, date).
import { addToDate, findDates } from './dates.ts'
import type { Named } from './mentions.ts'

export type LinkType = 'repeals' | 'supersedes' | 'amends' | 'unclear' | 'refers to'
export interface Effective { on: string | null; when: string; sentence?: string }
export interface Decision {
  type: LinkType
  targets: Named[]
  newer?: Named // set when the sentence says that this newer circular replaces the targets
  wantsList: boolean // the sentence points to a list or annex instead of naming the circulars
  manner?: string // "repealed in part": a removal verb that took only part
  effective: Effective[]
}

export const SEVERAL_DATES = 'several dates, read the sentence'
export const IMMEDIATE = 'with immediate effect'
const NAMED_MASK = ' '
const SUBJECT_REACH = 40 // a circular named this close before the verb is the subject, not the object
const DATE_LOOKBACK = 40
const VERB_LOOKBACK = 12

type Kind = 'repeals' | 'supersedes' | 'amends' | 'replaced'
interface Verb { kind: Kind; passive: boolean; start: number; end: number }

const AUX = String.raw`(?:stands?|shall\s+stand|shall\s+be|is|are|has\s+been|have\s+been|being)`
  + String.raw`(?:\s+(?:hereby|now|being|also|fully|partially|partly|no\s+longer|not))*`
const VERBS: [Kind, boolean, string][] = [
  ['repeals', false, String.raw`\b(?:hereby\s+)?(?:repeals?|rescinds?|revokes?)\b|\b(?:decided\s+to|hereby)\s+withdraws?\b`],
  ['repeals', true, String.raw`\b${AUX}\s+(?:subsumed\s+in\s+these\s+\w+\s+and\s+)?`
    + String.raw`(?:repealed|rescinded|withdrawn|revoked|cancelled)\b`
    + String.raw`|\bcease[sd]?\s+to\s+be\s+(?:in\s+force|operative)\b`
    + String.raw`|\brescinded\s+vide\s+the\s+(?:instant|this)\b`],
  ['supersedes', false, String.raw`\b(?:supersedes?|superseding|replaces|shall\s+replace|in\s+supersession\s+of)\b`],
  // "the list of circulars repealed .. is given in Appendix", "Annex 5 contains list of circulars repealed"
  ['repeals', false, String.raw`\blist\s+of\s+(?:earlier\s+)?circulars\s+repealed\b(?=[^.]*\b(?:given|placed)\s+(?:in|at|as|below)\b[^.]{0,20}(?:appendix|annex|schedule|below))`
    + String.raw`|\bcontains\s+(?:the\s+)?list\s+of\s+circulars\s+repealed\b`],
  ['supersedes', false, String.raw`\blist\s+of\s+(?:earlier\s+)?circulars\s+superseded\b(?=[^.]*\b(?:given|placed)\s+(?:in|at|as|below)\b[^.]{0,20}(?:appendix|annex|schedule|below))`],
  ['supersedes', true, String.raw`\b${AUX}\s+super[sc]eded\b`],
  ['replaced', true, String.raw`\b${AUX}\s+(?:replaced|substituted)\b`],
  ['amends', false, String.raw`\b(?:amends?|modif(?:ies|y)|revises?)\b`
    + String.raw`|\b(?:makes?|made|following)\s+(?:the\s+following\s+)?amendments?\s+(?:to|in)\b`
    + String.raw`|\bin\s+(?:partial\s+)?modification\s+(?:to|of)\b`],
  ['amends', true, String.raw`\b${AUX}\s+(?:modified|amended|revised|deleted|omitted)\b`],
  ['amends', false, String.raw`\b(?:shall\s+be|is\s+being|is|are)\s+(?:inserted|added)\s+(?:in|into|to|under)\b`],
].map(([k, p, re]) => [k as Kind, p as boolean, re as string])
const VERB_RES = VERBS.map(([kind, passive, re]) => ({ kind, passive, re: new RegExp(re, 'gi') }))
const NOT_A_VERB = /\bas\s+(?:may\s+be\s+)?$|\bany\s+$/i
const REPORTED = /\bmerger\s+and\s+$/i // "pursuant to merger and repeal of the Regulations" reports an earlier repeal
const FROM_TIME_TO_TIME = /^\s+from time to time/

// Anything that makes the sentence something other than a plain statement that the circular is repealed or replaced.
const DOUBT = [
  /\b(?:not|never|nothing|none|cannot|neither|nor)\b/i,
  /\bno\s+longer\b(?!\s+(?:relevant|required|necessary|needed|applicable|in\s+use|valid|operative))/i,
  /\bwithout\b(?!\s+prejudice)/i,
  /\b(?:propos\w+|draft|would|might|could|unless|whichever|deferred|postponed|abeyance|notwithstanding)\b/i,
  /\bif\b(?!\s+any)|\bonly\s+(?:if|when|after|on)\b|\bsubject\s+to\b|\bprovided\s+that\b/i,
  /\b(?:save\s+(?:for|as)|except(?:\s+for)?|other\s+than|excluding|apart\s+from|barring)\b/i,
  /\b(?:the|such|this|any|said)\s+(?:repeal|withdrawal|rescission|revocation|supersession)\s+of\b/i,
]
// ("as applicable to agency banks": repealed for them, not for whoever else it binds)
const PARTIAL = /\bas\s+applicable\s+to\b|\bwith\s+respect\s+to\s+the\s+provisions\b|\babove[- ]?mentioned\s+provisions?\s+(?:stands?|shall|is|are)\b|\bto\s+(?:such|the)\s+(?:an\s+)?extent|\bin\s+part\b|\bpartial(?:ly)?\b|\bextent\s+\w+\s+relate/i
// "With respect to stock brokers and RTAs, this circular shall supersede ..": for them only
const SCOPED = /^\W*(?:with|in)\s+respect\s+(?:to|of)\b[^.]{0,200},\s*this\s+circular\b/i
// "repealed except for an existing PA which has applied": repealed, but not for everyone
const CARVE_OUT = /\bexcept\s+(?:only\s+)?(?:for|in\s+relation\s+to)\s+(?:an?\s+)?existing\b|\bsave\s+as\s+provided\s+herein\b/gi
// the words of such a limit, quoted in the status
const LIMIT = /\bas\s+applicable\s+to\s+([\w ]{1,40}?)(?=\s+(?:and|stands?|shall)\b|[,.;:]|$)/i
const PART_OF_DOC = new RegExp(String.raw`\b(?:para(?:graph)?s?|clauses?|chapters?|sections?|annex(?:ure)?s?|tables?`
  + String.raw`|appendix|items?|sub-\w+|corresponding\s+provisions|(?:regulations?|rules?)\s+\d)`, 'i')
const TEXT_CHANGE = /\bfor\s+the\s+(?:words?|figures?|letters?|expression)\b/i // "for the words X, Y shall be substituted"
const PART_PREPOSITION = /\b(?:of|in|under)\s*$/i
// what may stand between "of" and a circular's number: "of the aforementioned SEBI (Master) Circular No."
const BEFORE_NUMBER = new RegExp(String.raw`(?:(?:\b(?:the|aforementioned|aforesaid|said|above|earlier|SEBI|RBI`
  + String.raw`|Master|circulars?|ref(?:erence)?|nos?)\b|[.:])\s*)+$`, 'i')
const ONLY_JOINS = /^(?:\s|,|&|\band\b|\bdated\b)*$/i // "Clause 3 of X and Y": Y is read like X
// "the circulars listed at Appendix III of X" removes what is listed, not X
const LIST_INSIDE = /\blisted\s+(?:at|in)\s+(?:the\s+)?(?:appendix|annex(?:ure)?|schedule)\b[^,;]{0,20}\bof$/i
// a table heading over two columns, "FMC Circular being repealed | SEBI circulars being made applicable"
const TWO_KINDS = /\bbeing\s+repealed\b[^.]{0,40}\bbeing\s+made\s+applicable\b/i
export const LIST_CUE = new RegExp(String.raw`\b(?:following|listed|list|annex(?:ed|ure)?|appendix|schedule|enclosed|below`
  + String.raw`|attached|hereunder|as\s+under)\b`, 'i')
// a list is taken for one of circulars only when the sentence says so: not licences cancelled or profit withdrawn
const CIRCULAR_NOUN = /\b(?:circular|direction|instruction|notification|guideline|communication|letter)s?\b/i
// government notifications, and a list that is merely "(enclosed)"
const NOT_OUR_LIST = /\b(?:General|Gazette)\s+Notifications?\b|\bnotification\s+number\s+S\.\s?O\.|\(enclosed\)|\benclosed\s+Master\s+(?:Circular|Direction)\b|^\s*Annex(?:ure)?\b[^,]{0,20}\bto\s+the\s+circular\b/gi
const NOT_A_TARGET_AFTER = new RegExp(String.raw`\b(?:vide|via|under|pursuant to|in terms of|as per|according to`
  + String.raw`|as notified in|without prejudice to|subject to|read with|in accordance with)`
  + String.raw`\s+(?:the\s+)?[:,]?\s*$`, 'i')
const ISSUED_VIDE = /\b(?:issued|contained|specified|prescribed|notified)\s+(?:vide|in)\s*[:,]?\s*(?:the\s+)?$/i
const RELATIVE_CLAUSE = /,\s*(?:which|that|who)\b[^,;]*,/g
const PREDICATE_START = /\b(?:shall|should|must|will|is|are)\b/i

const COMMENCE_AFTER = new RegExp(String.raw`(?:\bfrom|\bon|\bw\.e\.f\.?|\beffect|\beffective)\s+`
  + String.raw`(?:and\s+from\s+)?(?:the\s+)?(?:quarter\s+ending\s+|date\s+of\s+|day\s+)?$`, 'i')
const NOT_COMMENCE_AFTER = /\b(?:issued|dated|notified|published|made|vide|circular|letter)\s+(?:on\s+)?$/i
const RELATIVE_DATE = new RegExp(String.raw`\b(\d+|[a-z]+(?:[- ]five)?)(?:\s*\((\d+)\))?\s+(day|week|month)s?`
  + String.raw`\s+(?:from|after)\s+(?:the\s+)?date\s+of\s+(?:issue|issuance|this\s+circular)`, 'i')
// "with effect from close of business today" is the day of issue
const TODAY = /\b(?:effect\s+)?(from\s+(?:the\s+)?(?:close\s+of\s+business\s+(?:hours\s+)?(?:of\s+)?)?today)\b/i
const DATE_NOTE = /date of (?:their |its )?(?:publication|notification) in the (?:Official )?Gazette|date of issue/i
const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12,
  fifteen: 15, thirty: 30, 'forty-five': 45, 'forty five': 45, sixty: 60, ninety: 90,
}
const COMMENCEMENT_WORDS = /\bcome[s]?\s+into\s+(?:force|effect|operation)\b|\bwith\s+(?:immediate\s+)?effect\b/i
const APPLIES_WORDS = /\bshall\s+be\s+applicable\b/i // the weaker way of saying it
const OWN = new RegExp(String.raw`\b(?:this|these|instant|aforesaid)\b[^.]{0,20}`
  + String.raw`\b(?:master circular|circular|directions?|guidelines|amendments?|regulations?)\b`
  + String.raw`|\bthe (?:above )?(?:amendment )?(?:directions|amendments|provisions)\b|^\s*(?:they|it)\b`, 'i')
const MAX_COMMENCEMENT = 400
const ONE_PART = /\b(?:para(?:graph)?|clause|chapter|section)s?\b\.?\s*(?:\d|[IVX]+\b)/i // a part that starts on its own day
const WHOLE = /^[\d.\s()]*(?:this|these|the instant)\b/i

const mask = (text: string, named: Named[]): string =>
  named.reduce((s, n) => s.slice(0, n.start) + NAMED_MASK.repeat(n.end - n.start) + s.slice(n.end), text)
  .replace(/[“"][^”"]*[”"]/g, (q) => NAMED_MASK.repeat(q.length)) // dates in quoted text are not this circular's

/** The date or dates a stretch of text says something takes effect, or why there is none. `null`: nothing said. */
type Owns = (index: number) => boolean
export function readEffective(text: string, issued: string, wanted = 1, owns: Owns = () => true): Effective[] | null {
  const dates: ReturnType<typeof findDates> = []
  for (const d of findDates(text).filter((x) => owns(x.index))) {
    const before = text.slice(Math.max(0, d.index - DATE_LOOKBACK), d.index)
    const another = dates.length > 0 && /\b(?:and|or)\s+$/i.test(before) // "from April 1, 2027 and July 1, 2027"
    if ((COMMENCE_AFTER.test(before) || another) && !NOT_COMMENCE_AFTER.test(before)) dates.push(d)
  }
  const distinct = [...new Set(dates.map((d) => d.iso))]
  if (distinct.length > 1) {
    const paired = /\brespectively\b/i.test(text) && distinct.length === wanted
    return paired ? dates.map((d) => ({ on: d.iso, when: d.text })) : [{ on: null, when: SEVERAL_DATES }]
  }
  if (distinct.length === 1) return [{ on: distinct[0], when: dates[0].text }]
  const relative = text.match(RELATIVE_DATE)
  const count = relative ? Number(relative[2] ?? relative[1]) || NUMBER_WORDS[relative[1].toLowerCase()] : 0
  if (relative && count) {
    return [{ on: addToDate(issued, count, relative[3].toLowerCase() as 'day'), when: relative[0] }]
  }
  const today = TODAY.exec(text)?.[1]
  if (today) return [{ on: issued, when: today }]
  if (/\bimmediate(?:ly)?\b/i.test(text)) return [{ on: null, when: IMMEDIATE }]
  const note = text.match(DATE_NOTE)
  return note ? [{ on: null, when: note[0] }] : null
}

/** What the circular says about its own start, if it says it exactly once (for links with no date of their own). */
export function ownCommencement(sentences: { text: string }[], issued: string): Effective[] {
  for (const words of [COMMENCEMENT_WORDS, APPLIES_WORDS]) {
    const found = sentences.filter((s) => s.text.length < MAX_COMMENCEMENT && words.test(s.text)
      && OWN.test(s.text.slice(0, s.text.search(words) + 1)))
    // (one that only points elsewhere, "from the date of applicability", says nothing)
    const said = found.flatMap((s) => {
      const read = readEffective(mask(s.text, []), issued)
      return read ? [read.map((e) => ({ ...e, sentence: s.text }))] : []
    })
    if (!said.length) continue
    // "This circular shall .." outranks a day given for paragraph 15.20 alone; "the remaining provisions" does not
    const whole = said.filter((e) => !ONE_PART.test(e[0].sentence.slice(0, e[0].sentence.search(words))))
    return said.length === 1 ? said[0] : whole.length === 1 && WHOLE.test(whole[0][0].sentence) ? whole[0] : []
  }
  return []
}

function verbsIn(text: string): Verb[] {
  const found: Verb[] = []
  for (const { kind, passive, re } of VERB_RES) {
    for (const m of text.matchAll(re)) {
      const end = m.index + m[0].length
      const before = text.slice(Math.max(0, m.index - VERB_LOOKBACK), m.index)
      if (NOT_A_VERB.test(before) || FROM_TIME_TO_TIME.test(text.slice(end))) continue
      if (!found.some((v) => m.index < v.end && end > v.start)) found.push({ kind, passive, start: m.index, end })
    }
  }
  return found.sort((a, b) => a.start - b.start)
}

function insideRelativeClause(maskedText: string, n: Named): boolean {
  return [...maskedText.matchAll(RELATIVE_CLAUSE)].some((m) => n.start > m.index && n.end < m.index + m[0].length)
}

const removal = (verb: string): string => (/rescind|rescission/i.test(verb) ? 'rescinded'
  : /withdr[ae]w/i.test(verb) ? 'withdrawn' : /super[sc]e|replace/i.test(verb) ? 'superseded' : 'repealed')

/** For each circular, whether the words leading to its own name say only a part of it is meant. */
function partsOf(text: string, named: Named[], targets: Named[], from: number): Map<Named, boolean> {
  const parts = new Map<Named, boolean>()
  let previous = false
  for (const t of targets) {
    const after = Math.max(from, ...named.filter((n) => n.end <= t.start).map((n) => n.end))
    const gap = text.slice(after, t.start)
    const lead = gap.replace(BEFORE_NUMBER, '').trimEnd()
    previous = (PART_PREPOSITION.test(lead) && PART_OF_DOC.test(lead))
      || (after > from && ONLY_JOINS.test(findDates(gap).reduceRight((s, d) =>
        s.slice(0, d.index) + s.slice(d.index + d.text.length), gap).replace(BEFORE_NUMBER, '')) && previous)
    parts.set(t, previous)
  }
  return parts
}

/** The sentence's verbs, each with the circulars it acts on. Circulars it merely mentions are not returned. */
export function decide(text: string, named: Named[], issued: string, fallback: Effective[]): Decision[] {
  const plain = mask(text, named)
  const verbs = verbsIn(plain)
  const sentenceDates = readEffective(plain, issued)
  const out: Decision[] = []
  if (TWO_KINDS.test(text)) return out
  const objects = new Set<Named>() // what an earlier "amends X" acts on is not also "X ... is withdrawn"
  verbs.forEach((verb, i) => {
    const start = Math.max(i ? verbs[i - 1].end : 0, text.lastIndexOf(';', verb.start) + 1)
    const semicolon = text.indexOf(';', verb.end)
    const next = i + 1 < verbs.length ? verbs[i + 1].start : text.length
    const end = Math.min(next, semicolon < 0 ? text.length : semicolon + 1)
    const predicate = plain.slice(verb.end, end).search(PREDICATE_START)
    const reach = predicate < 0 ? end : verb.end + predicate
    const isInstrument = (n: Named) => !n.alias
      && NOT_A_TARGET_AFTER.test(text.slice(Math.max(0, n.start - 30), n.start))
      && !ISSUED_VIDE.test(text.slice(Math.max(0, n.start - 40), n.start))
    const inScope = (n: Named) => !isInstrument(n) && (verb.passive
      ? n.end <= verb.start && n.start >= start && !insideRelativeClause(plain, n)
      : n.start >= verb.end && n.end <= reach)
    const found = named.filter((n) => inScope(n) && !(verb.passive && objects.has(n)))
    const from = verb.passive ? start : verb.end
    const targets = found.filter((n) => !LIST_INSIDE.test(text.slice(from, n.start).replace(BEFORE_NUMBER, '').trimEnd()))
    if (!verb.passive) targets.forEach((t) => objects.add(t))
    const isSubject = (n: Named) => !n.alias && n.end <= verb.start && n.end >= start
      && verb.start - n.end <= SUBJECT_REACH
    // "in partial modification of X", "in supersession of X": what is named before is not the one doing it
    const modifying = /^in\s/i.test(plain.slice(verb.start, verb.end))
    if (!verb.passive && !modifying && named.some(isSubject)) return
    // "in partial modification of circular X, banks shall not ..": the "not" is the new instruction, not a doubt
    const clause = plain.slice(start, modifying ? verb.end : end)
    const partial = SCOPED.test(plain) || clause.search(CARVE_OUT) >= 0 || PARTIAL.test(plain.slice(verb.passive ? start : verb.start, end))
      || (verb.kind === 'replaced' && TEXT_CHANGE.test(text))
    const newer = verb.kind !== 'replaced' ? undefined
      : named.find((n) => n.start >= verb.end && !n.alias && !targets.includes(n))
    const doubtful = DOUBT.some((re) => re.test(clause.replace(CARVE_OUT, ' ')))
    const about = plain.replace(NOT_OUR_LIST, ' ')
    const wantsList = !targets.length && LIST_CUE.test(about) && CIRCULAR_NOUN.test(about)
      && (verb.kind === 'repeals' || verb.kind === 'supersedes')
    if (!targets.length && !wantsList) return
    // a date belongs to the verb before it, or to the first verb when it comes first
    const owner = (index: number) => Math.max(0, verbs.findLastIndex((v) => v.start < index)) === i
    const read = readEffective(plain, issued, targets.length, owner)
    const decision = (part: boolean, group: Named[], dates: Effective[]): Decision => {
      const replacedAs: LinkType = newer && !part ? 'supersedes' : part ? 'amends' : 'unclear'
      let type: LinkType = verb.kind === 'replaced' ? replacedAs : verb.kind
      const removes = type === 'repeals' || type === 'supersedes'
      if (part && removes) type = 'amends'
      if (doubtful) type = 'unclear'
      const limit = LIMIT.exec(text)?.[1]
      const how = limit ? `as applicable to ${limit}` : 'in part'
      const manner = part && removes && !doubtful ? `${removal(text.slice(verb.start, verb.end))} ${how}` : undefined
      return { type, targets: group, newer, wantsList, manner, effective: type === 'unclear' ? [] : dates }
    }
    const own = read ?? sentenceDates ?? fallback
    if (REPORTED.test(plain.slice(0, verb.start))) {
      out.push({ type: 'unclear', targets, newer, wantsList: false, manner: 'said to be repealed earlier', effective: [] })
      return
    }
    const parts = partsOf(text, named, targets, from)
    const isPart = (t: Named) => partial || parts.get(t)!
    if (own.length === targets.length && own.length > 1) {
      out.push(...targets.map((t, k) => decision(isPart(t), [t], [own[k]])))
    } else if (wantsList) out.push(decision(partial, [], own))
    else {
      for (const part of [false, true]) {
        const group = targets.filter((t) => isPart(t) === part)
        if (group.length) out.push(decision(part, group, own))
      }
    }
  })
  return out
}
