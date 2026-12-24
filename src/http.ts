import { createHash } from 'node:crypto'
import { mkdirSync, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'

const CACHE_DIR = '.cache'
const MIN_GAP_MS = 1000
const TIMEOUT_MS = 30_000
let lastRequestAt = 0
// SEBI's and RBI's refusals, and the script of RBI's bot check: none of them is to be got around
const REFUSAL = /Unauthori[sz]ed (?:Request Blocked|Access)|window\["bobcmn"\]/i
const REFUSING_STATUS = [403, 418, 429]

/** The site refuses us, so the whole source is left alone for the rest of the run. */
export class Blocked extends Error {}

export interface GetOptions {
  maxAgeMs?: number
  /** Returns what is wrong with a response (a block page, an empty body), or null. Bad responses are never cached. */
  accept?: (body: Buffer) => string | null
}

/** GET with an on-disk cache, one request a second, a timeout and one retry. Never bypasses a block. */
export async function cachedGet(url: string, { maxAgeMs = Infinity, accept }: GetOptions = {}): Promise<Buffer> {
  mkdirSync(CACHE_DIR, { recursive: true })
  const file = `${CACHE_DIR}/${createHash('sha1').update(url).digest('hex')}`
  if (existsSync(file) && Date.now() - statSync(file).mtimeMs < maxAgeMs) {
    const cached = readFileSync(file)
    if (!accept?.(cached)) return cached
  }
  for (let attempt = 1; ; attempt++) {
    const wait = lastRequestAt + MIN_GAP_MS - Date.now()
    if (wait > 0) await new Promise((r) => setTimeout(r, wait))
    lastRequestAt = Date.now()
    try {
      const headers = { 'User-Agent': 'circular-trail/0.1' }
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) })
      if (REFUSING_STATUS.includes(res.status)) throw new Blocked(`GET ${url} refused: HTTP ${res.status}`)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const body = Buffer.from(await res.arrayBuffer())
      const problem = accept?.(body)
      if (problem && REFUSAL.test(body.toString())) throw new Blocked(`GET ${url} refused: ${problem}`)
      if (problem) throw new Error(`HTTP 200 but ${problem}`)
      writeFileSync(file, body)
      return body
    } catch (err) {
      if (err instanceof Blocked) throw err
      const message = (err as Error).message
      if (attempt === 2 || /^HTTP (4|200 but)/.test(message)) throw new Error(`GET ${url} failed: ${message}`)
    }
  }
}
