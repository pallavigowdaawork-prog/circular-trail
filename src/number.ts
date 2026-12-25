// One spelling for a circular's number, however a document writes it. Mentions, identity and the audit all use this.

const ROMAN = ['i', 'ii', 'iii', 'iv']
const FILLER = new Set(['sebi', 'cirsebi', 'ho', 'cir', 'p', '']) // left out by some documents and not by others

/**
 * "SE BI/H O/MIRSD/POD-1/P/CIR/2024/047" and "MIRSD/PoD1/2024/47" are one number. Digits are never cut: only
 * leading zeros go. A text after "|" (the date of an A.P. circular) is kept as it is.
 */
export function canonical(ref: string): string {
  const [number, date] = ref.split('|')
  const segments = number.toLowerCase().replace(/^\s*cir(?:cular)?\.?\s*no\.?\s*[-:–]/, '') // "Cir No - MFD/.."
    .replace(/-(iv|i{1,3})(?=[^a-z]|dof|df|pod|$)/g, (all, roman: string) => `-${ROMAN.indexOf(roman) + 1}`) // "IMD-I"
    .replace(/\bno\b\.?|\bref\b\.?/g, '').replace(/\s+/g, '')
    // "202117": the slash was lost. Not "202021", which is the financial year 2020-21 without its dash.
    .replace(/\/(20[12]\d)(\d{2,})(?=\/|$)/g, (all, year: string, rest: string) =>
      (rest.length === 2 && [0, 1].includes(Number(rest) - (Number(year) % 100)) ? all : `/${year}/${rest}`))
    .replace(/[.,;:()_-]+/g, '')
    .replace(/(20\d\d)20(\d\d)(?!\d)/g, '$1$2') // "2015-2016" is "2015-16"
    .replace(/(\/i\/\d+)\/20(?:\d\d)?$/, '$1') // "/I/1796" is unique without its year
    .replace(/(\/(?!(?:19|20)\d\d\/)\d{4,6})\/(?:19|20)(\d\d)$/, '$1/$2') // a file number's year, "132968/2008" or "132968/08"
    .split('/')
    .map((s) => s.replace(/^cir(?=\d*$)/, '').replace(/^0+(?=\d+$)/, '')
      .replace(/pod(iv|i{1,3})$/, (all, roman: string) => `pod${ROMAN.indexOf(roman) + 1}`)) // "PoD-I" is "PoD-1"
    .filter((s) => !FILLER.has(s))
  // "DP31/2014" is "DP/31/2014"
  const joined = /^([a-z]+)(\d{1,3})$/.exec(segments.at(-2) ?? '')
  if (joined && /^(?:19|20)\d\d$/.test(segments.at(-1)!)) segments.splice(-2, 1, joined[1], joined[2])
  // "DP/22/2010" is "DP/2010/22": the year goes first
  const [serial, year] = segments.slice(-2)
  if (/^\d{1,3}$/.test(serial) && /^(?:19|20)\d\d$/.test(year)) segments.splice(-2, 2, year, serial)
  // "ISD/ISD" is "ISD", "DDHS/DDHS-PoD2" is "DDHS-PoD2"
  const own = segments.filter((s, i) => !(/^[a-z]/.test(s) && segments[i + 1]?.startsWith(s)))
  const spelled = own.join('/').replace(/(?<=[a-z])\/|\/(?=[a-z]{2})/g, '') // "IMD-II/DOF3" is "IMD-II DOF3"
  return date === undefined ? spelled : `${spelled}|${date}`
}

/**
 * Two spellings of one number inside one document: "DBR.BP.BC.25" and "DBOD.BP.BC.25" of one file and year, or
 * "2014" cut from "2014-15". The department letters may differ; serial, file number and year may not.
 */
export function sameNumber(a: string, b: string): boolean {
  const [x, y] = [a, b].map((n) => /^[a-z]*(\d+)((?:\/\d+)+)\/((?:19|20)\d\d)(?:\d\d)?\d?$/.exec(n))
  return !!x && !!y && Number(x[1]) === Number(y[1]) && x[2] === y[2] && x[3] === y[3]
}

/** A number as someone types it, "CIR-MRD-DP-22-2010" too. */
export const typed = (s: string): string => canonical(!/[\s/]/.test(s) && s.split('-').length > 2 ? s.replace(/-/g, '/') : s)

/** The number a search asks for, or '': its first word must hold a digit after a "/" or "-". */
export function numberAsked(q = ''): string {
  const afterSeparator = q.trim().split(/\s+/)[0].slice(1).replace(/^[^/-]+/, '')
  return /\d/.test(afterSeparator) ? typed(q.trim()) : ''
}
