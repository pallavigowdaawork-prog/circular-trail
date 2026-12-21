import { audit, remember, report } from './audit.ts'
import { hasCircular, openDb, rebuildLinks, saveCircular } from './store.ts'
import { fetchRbi, fetchSebi, rbiFeed, sebiCircularUrls, type SourceCircular } from './sources.ts'

const RBI_BACKFILL = 120
const SEBI_BACKFILL = 50
const RECENT_RBI = 20 // the newest items are fetched again when their saved copy is older than RECHECK_MS
const RECENT_SEBI = 10
const RECHECK_MS = 12 * 3_600_000
const REPARSE = process.argv.includes('--reparse') // re-read the cached pages with the current parsing rules

const db = openDb()
const problems: string[] = []
const changed: string[] = []
const unreadable: string[] = []

type Get = (maxAgeMs: number) => Promise<SourceCircular>
async function take(label: string, key: string, recent: boolean, get: Get): Promise<void> {
  if (!REPARSE && !recent && hasCircular(db, key)) return
  try {
    const circular = await get(recent ? RECHECK_MS : Infinity)
    const result = saveCircular(db, circular)
    if (result === 'changed') changed.push(label)
    if (!circular.text.trim()) unreadable.push(label)
    if (result !== 'same') console.log(`${result === 'new' ? 'saved' : 'changed'} ${label}`)
  } catch (err) {
    problems.push(`${label}: ${(err as Error).message}`)
    console.error(`FAILED ${label}: ${(err as Error).message}`)
  }
}

/** One regulator failing must not stop the other: its failure is reported at the end, with a failing exit code. */
async function regulator(name: string, work: () => Promise<void>): Promise<void> {
  try {
    await work()
  } catch (err) {
    problems.push(`${name}: ${(err as Error).message}`)
    console.error(`FAILED ${name}: ${(err as Error).message}`)
  }
}

await regulator('RBI', async () => {
  const published = await rbiFeed()
  const latest = Math.max(...published.keys())
  for (let id = latest; id > latest - RBI_BACKFILL; id--) {
    await take(`RBI ${id}`, `rbi:${id}`, latest - id < RECENT_RBI, (maxAge) => fetchRbi(id, maxAge, published.get(id)))
  }
})
await regulator('SEBI', async () => {
  const urls = (await sebiCircularUrls()).slice(0, SEBI_BACKFILL)
  for (const [i, url] of urls.entries()) {
    const key = `sebi:${url.match(/_(\d+)\.html/)![1]}`
    await take(`SEBI ${url}`, key, i < RECENT_SEBI, (maxAge) => fetchSebi(url, maxAge))
  }
})

const { links, stubs } = rebuildLinks(db)
const broken = audit(db)
report(broken)
if (!broken.length) remember(db)
const counts = db.prepare('SELECT regulator, COUNT(*) n FROM circulars WHERE tracked = 1 GROUP BY regulator').all()
console.log(`circulars: ${JSON.stringify(counts)}, links: ${links}, named-but-unknown circulars: ${stubs}`)
if (changed.length) console.log(`${changed.length} source pages changed since they were saved: ${changed.join(', ')}`)
if (unreadable.length) console.warn(`WARNING: no readable text could be taken from: ${unreadable.join(', ')}`)
if (problems.length) {
  console.error(`${problems.length} problems (re-run npm run update to retry): ${problems.join(' | ')}`)
  process.exitCode = 1
}
