// The hosted copy has no server: what /api answers is read from the exported files.
import { canonical, numberAsked } from '../src/number.ts'
import { NAMED_STATUSES, fileOf, wordsOf, type Index } from '../src/shared.ts'
import type { ListQuery } from '../src/queries.ts'

// as SQLite's LIKE compares: only the letters A to Z ignore case
const lower = (s: string): string => s.replace(/[A-Z]+/g, (letters) => letters.toLowerCase())

/** `listCirculars` over the index: the same filters and order, but words are looked for in titles and refs only. */
export function searchIndex(index: Index, query: ListQuery) {
  const withNamed = query.named || NAMED_STATUSES.includes(query.status ?? '')
  const words = wordsOf(query.q).map(lower)
  const number = numberAsked(query.q)
  const found = index.rows.flatMap((row, id) => {
    const [key, regulator, title, date, refs, tracked, label, state, amended, note] = row
    if (query.regulator && regulator !== query.regulator.toUpperCase()) return []
    const numbered = !!number && refs.some((r) => canonical(r.split('|')[0]) === number)
    const name = lower(title)
    const numbers = lower(JSON.stringify(refs))
    if (!numbered && !words.every((w) => name.includes(w) || numbers.includes(w))) return []
    const status = { label, state, amended, unsure: index.notes[note] }
    const item = { id, key, regulator, title, date, refs, tracked: !!tracked, status }
    return [{ item, numbered, inTitle: words.every((w) => name.includes(w)) }]
  })
  const shown = found.filter((f) => (withNamed || f.item.tracked || f.numbered)
    && (!query.status || (query.status === 'amended' ? f.item.status.amended > 0 : f.item.status.state === query.status)))
  // the index is newest first already, and sorting keeps that order among equals
  shown.sort((a, b) => Number(b.numbered) - Number(a.numbered) || Number(b.inTitle) - Number(a.inTitle))
  const namedOnly = withNamed || query.status || !words.length ? 0
    : found.filter((f) => !f.item.tracked && !f.numbered).length
  const offset = query.offset ?? 0
  return { total: shown.length, items: shown.slice(offset, offset + (query.limit ?? 50)).map((f) => f.item), namedOnly }
}

/** null when the site holds no such file. */
async function read<T>(file: string): Promise<T | null> {
  const res = await fetch(`${import.meta.env.BASE_URL}data/${file}`)
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`data/${file}: HTTP ${res.status}`)
  return res.json() as Promise<T>
}

let loaded: Promise<Index> | undefined
const loadIndex = (): Promise<Index> => (loaded ??= read<Index>('index.json')
  .then((index) => {
    if (!index) throw new Error('data/index.json: HTTP 404')
    return index
  })
  .catch((error) => {
    loaded = undefined // so that "try again" asks again
    throw error
  }))

/** null when there is no such circular. */
export async function hostedApi(path: string): Promise<unknown> {
  const { pathname, searchParams } = new URL(path, 'http://localhost')
  if (pathname === '/api/featured') return { key: (await loadIndex()).featured }
  if (pathname === '/api/circulars') {
    const get = (name: string) => searchParams.get(name) ?? ''
    return searchIndex(await loadIndex(), {
      q: get('q'), regulator: get('regulator'), status: get('status'), named: get('named') === '1',
      limit: Number(get('limit')) || 50,
    })
  }
  return read(fileOf(decodeURIComponent(pathname.slice('/api/circulars/'.length))))
}
