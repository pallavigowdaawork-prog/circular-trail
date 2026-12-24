import { audit, remember, report } from './audit.ts'
import { hasCircular, openDb, rebuildLinks, saveCircular } from './store.ts'
import { Blocked } from './http.ts'
import { fetchRbi, fetchSebi, NO_RBI_PAGE, rbiFeed, sebiCircularUrls, sebiSitemapUrls,
  type SourceCircular } from './sources.ts'

const RBI_DEPTH = 120 // the newest notifications read, unless --rbi asks for more
const RECENT_RBI = 20 // the newest items are fetched again when their saved copy is older than RECHECK_MS
const RECENT_SEBI = 10
const RECHECK_MS = 12 * 3_600_000
const MAX_MISSING_IN_A_ROW = 20 // some numbers have no page; this many together means something is wrong
const REPARSE = process.argv.includes('--reparse') // re-read the cached pages with the current parsing rules
const at = process.argv.indexOf('--rbi')
const depth = at < 0 ? RBI_DEPTH : Number(process.argv[at + 1])
if (!Number.isInteger(depth) || depth < 1) throw new Error('--rbi needs a number of notifications, e.g. --rbi 1000')

const db = openDb()
const problems: string[] = []
const changed: string[] = []
const unreadable: string[] = []
const taken = new Set<string>()
const missing: number[] = []

type Get = (maxAgeMs: number) => Promise<SourceCircular>
async function take(label: string, key: string, recent: boolean, get: Get): Promise<SourceCircular | undefined> {
  taken.add(key)
  if (!REPARSE && !recent && hasCircular(db, key)) return
  try {
    const circular = await get(recent ? RECHECK_MS : Infinity)
    const result = saveCircular(db, circular)
    if (result === 'changed') changed.push(label)
    if (!circular.text.trim()) unreadable.push(label)
    if (result !== 'same') console.log(`${result === 'new' ? 'saved' : 'changed'} ${label}`)
    return circular
  } catch (err) {
    if (err instanceof Blocked) throw err
    problems.push(`${label}: ${(err as Error).message}`)
    console.error(`FAILED ${label}: ${(err as Error).message}`)
  }
}

/** One source failing must not stop the others: its failure is reported at the end, with a failing exit code. */
async function source(name: string, work: () => Promise<void>): Promise<void> {
  try {
    await work()
  } catch (err) {
    problems.push(`${name}: ${(err as Error).message}`)
    console.error(`FAILED ${name}: ${(err as Error).message}`)
  }
}

const sebiKey = (url: string): string => `sebi:${url.match(/_(\d+)\.html/)?.[1]}`
const takeSebi = (url: string, recent = false) =>
  take(`SEBI ${url}`, sebiKey(url), recent, (maxAge) => fetchSebi(url, maxAge))

await source('RBI', async () => {
  const published = await rbiFeed()
  const latest = Math.max(...published.keys())
  let inARow = 0
  for (let id = latest; id > latest - depth; id--) {
    const before = problems.length
    await take(`RBI ${id}`, `rbi:${id}`, latest - id < RECENT_RBI, (maxAge) => fetchRbi(id, maxAge, published.get(id)))
    if (problems.length > before && problems.at(-1)!.includes(NO_RBI_PAGE)) {
      problems.pop()
      missing.push(id)
      if (++inARow === MAX_MISSING_IN_A_ROW) throw new Error(`${inARow} numbers in a row had no page, up to ${id}`)
    } else inARow = 0
  }
})
await source('SEBI', async () => {
  const linked = new Set<string>() // followed one level: what a followed circular links to is left alone
  const follow = (c?: SourceCircular) => c?.linked?.forEach((url) => linked.add(url))
  let refused: unknown
  const list = async (name: string, urls: () => Promise<string[]>) => {
    try {
      return await urls()
    } catch (err) {
      if (err instanceof Blocked) refused = err
      else problems.push(`${name}: ${(err as Error).message}`)
      return []
    }
  }
  const listed = await list('SEBI listing', sebiCircularUrls)
  if (refused) throw refused
  for (const [i, url] of listed.entries()) follow(await takeSebi(url, i < RECENT_SEBI))
  for (const url of await list('SEBI sitemap', sebiSitemapUrls)) follow(await takeSebi(url))
  if (refused) throw refused
  for (const url of linked) if (!taken.has(sebiKey(url))) await takeSebi(url)
})
if (REPARSE) {
  // circulars saved by earlier updates and no longer listed anywhere are read again too
  const kept = db.prepare('SELECT key, url, date FROM circulars WHERE tracked = 1').all() as
    { key: string; url: string; date: string }[]
  for (const c of kept.filter((k) => !taken.has(k.key))) {
    await source(c.key, async () => {
      if (c.key.startsWith('sebi:')) await takeSebi(c.url)
      else await take(c.key, c.key, false, () => fetchRbi(Number(c.key.slice(4)), Infinity, c.date))
    })
  }
}

const { links, stubs } = rebuildLinks(db)
const broken = audit(db)
report(broken)
if (!broken.length) remember(db)
const counts = db.prepare('SELECT regulator, COUNT(*) n FROM circulars WHERE tracked = 1 GROUP BY regulator').all()
console.log(`circulars: ${JSON.stringify(counts)}, links: ${links}, named-but-unknown circulars: ${stubs}`)
if (changed.length) console.log(`${changed.length} source pages changed since they were saved: ${changed.join(', ')}`)
if (unreadable.length) console.warn(`WARNING: no readable text could be taken from: ${unreadable.join(', ')}`)
if (missing.length) console.log(`${missing.length} RBI numbers have no notification page: ${missing.join(', ')}`)
if (problems.length) {
  console.error(`${problems.length} problems (re-run npm run update to retry): ${problems.join(' | ')}`)
  process.exitCode = 1
}
