// One spelling for a circular's number, however a document writes it. Mentions, identity and the audit all use this.

const FILLER = new Set(['sebi', 'cirsebi', 'ho', 'cir', 'p', '']) // left out by some documents and not by others

/**
 * "SE BI/H O/MIRSD/POD-1/P/CIR/2024/047" and "MIRSD/PoD1/2024/47" are one number. Digits are never cut: only
 * leading zeros go. A text after "|" (the date of an A.P. circular) is kept as it is.
 */
export function canonical(ref: string): string {
  const [number, date] = ref.split('|')
  const segments = number.toLowerCase().replace(/\bno\b\.?|\bref\b\.?/g, '').replace(/\s+/g, '')
    // "202117": the slash was lost. Not "202021", which is the financial year 2020-21 without its dash.
    .replace(/\/(20[12]\d)(\d{2,})(?=\/|$)/g, (all, year: string, rest: string) =>
      (Number(rest) === (Number(year) + 1) % 100 ? all : `/${year}/${rest}`))
    .replace(/[.,;:()_-]+/g, '')
    .replace(/(20\d\d)20(\d\d)(?!\d)/g, '$1$2') // "2015-2016" is "2015-16"
    .replace(/(\/[a-z]\/\d+)\/20(?:\d\d)?$/, '$1') // "/I/1796" is unique without its year
    .replace(/(\/\d{4,6})\/(?:19|20)(\d\d)$/, '$1/$2') // a file number's year, "132968/2008" or "132968/08"
    .split('/')
    .map((s) => s.replace(/^cir(?=\d*$)/, '').replace(/^0+(?=\d+$)/, ''))
    .filter((s) => !FILLER.has(s))
  // "ISD/ISD" is "ISD", "DDHS/DDHS-PoD2" is "DDHS-PoD2"
  const own = segments.filter((s, i) => !(/^[a-z]/.test(s) && segments[i + 1]?.startsWith(s)))
  const spelled = own.join('/').replace(/(?<=[a-z])\//g, '') // "IMDII/DOF3" is "IMDIIDOF3"
  return date === undefined ? spelled : `${spelled}|${date}`
}
