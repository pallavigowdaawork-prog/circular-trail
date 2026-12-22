const MONTH = '(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?'
  + '|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)'
const NAMES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
// A footnote number stuck to a year ("December 30, 20245") is read as the year plus noise.
const YEAR = '((?:19|20)\\d{2})\\d{0,2}\\b'
const DATE_FORMS: [RegExp, [number, number, number]][] = [ // regex, indexes of day, month, year groups
  [new RegExp(`\\b${MONTH}\\.?\\s*(\\d{1,2})(?:st|nd|rd|th)?(?:,\\s*|\\s+)${YEAR}`, 'gi'), [2, 1, 3]],
  [new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(?:day\\s+)?(?:of\\s+)?${MONTH}\\.?,?\\s+${YEAR}`, 'gi'), [1, 2, 3]],
  // the same separator twice and nothing glued on: "10.01.07/2006-07" is a file number, not a date
  [/(?<![\w./-])(\d{1,2})([./-])(\d{1,2})\2((?:19|20)\d{2})(?![\d]|[/-]\d)/g, [1, 3, 4]],
  [new RegExp(`(?<![\\w./-])(\\d{1,2})-${MONTH}-(\\d{2})(?![\\d/-])`, 'gi'), [1, 2, 3]],
]
const fullYear = (y: string): string => (y.length === 4 ? y : `${Number(y) > 50 ? 19 : 20}${y}`)

export interface FoundDate { iso: string; index: number; end: number; text: string }

export function findDates(s: string): FoundDate[] {
  const found: FoundDate[] = []
  for (const [re, [d, m, y]] of DATE_FORMS) {
    for (const x of s.matchAll(re)) {
      const month = /\d/.test(x[m]) ? Number(x[m]) : NAMES.indexOf(x[m].slice(0, 3).toLowerCase()) + 1
      if (month < 1 || month > 12 || Number(x[d]) < 1 || Number(x[d]) > 31) continue
      const iso = `${fullYear(x[y])}-${String(month).padStart(2, '0')}-${x[d].padStart(2, '0')}`
      found.push({ iso, index: x.index, end: x.index + x[0].length, text: x[0] })
    }
  }
  return found.sort((a, b) => a.index - b.index)
}

export function addToDate(iso: string, amount: number, unit: 'day' | 'week' | 'month'): string {
  const d = new Date(`${iso}T00:00:00Z`)
  if (unit === 'month') {
    const day = d.getUTCDate()
    d.setUTCDate(1)
    d.setUTCMonth(d.getUTCMonth() + amount + 1, 0) // last day of the target month
    d.setUTCDate(Math.min(day, d.getUTCDate()))
  } else d.setUTCDate(d.getUTCDate() + amount * (unit === 'week' ? 7 : 1))
  return d.toISOString().slice(0, 10)
}
