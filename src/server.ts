import { createServer, type ServerResponse } from 'node:http'
import { existsSync, readFileSync } from 'node:fs'
import { extname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { feed } from './feed.ts'
import { featuredKey, getTrail, listCirculars, lookupCircular } from './queries.ts'
import { openDb } from './store.ts'

const PORT = Number(process.env.PORT ?? 8104)
const HOST = '127.0.0.1' // a local tool: not offered to the network
const DIST = fileURLToPath(new URL('../dist', import.meta.url))
const TYPES: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
}
const db = openDb(undefined, true)

function send(res: ServerResponse, status: number, type: string, body: string | Buffer): void {
  res.writeHead(status, { 'Content-Type': `${type}; charset=utf-8` })
  res.end(body)
}

const json = (res: ServerResponse, status: number, body: unknown) =>
  send(res, status, 'application/json', JSON.stringify(body))
const int = (value: string | null, fallback: number): number =>
  (Number.isFinite(Number(value ?? '')) && value ? Number(value) : fallback)

/** null for an address such as "%E0%A4%A" that cannot be decoded. */
function decode(part: string): string | null {
  try {
    return decodeURIComponent(part)
  } catch {
    return null
  }
}

createServer((req, res) => {
  try {
    const url = new URL(req.url ?? '/', `http://${HOST}:${PORT}`)
    const { pathname, searchParams } = url
    if (pathname === '/api/circulars') {
      const get = (name: string) => searchParams.get(name) ?? ''
      return json(res, 200, listCirculars(db, {
        q: get('q'), regulator: get('regulator'), status: get('status'), named: get('named') === '1',
        limit: int(searchParams.get('limit'), 50), offset: int(searchParams.get('offset'), 0),
      }))
    }
    if (pathname === '/api/featured') return json(res, 200, { key: featuredKey(db) })
    const detail = pathname.match(/^\/api\/circulars\/(.+)$/)
    if (detail) {
      const wanted = decode(detail[1])
      if (wanted === null) return json(res, 400, { error: 'That address is not written correctly' })
      const { match, candidates, several } = lookupCircular(db, wanted)
      const trail = match && getTrail(db, match.id)
      return trail ? json(res, 200, trail)
        : json(res, 404, {
          error: several ? `More than one circular answers to "${wanted}": choose one` : `No circular matches "${wanted}" exactly`,
          several, candidates: candidates.map((c) => ({ key: c.key, title: c.title })),
        })
    }
    if (pathname === '/feed.xml') return send(res, 200, 'application/rss+xml', feed(db, url.origin))
    const file = normalize(join(DIST, pathname))
    if (file.startsWith(DIST + sep) && extname(file) && existsSync(file)) {
      return send(res, 200, TYPES[extname(file)] ?? 'application/octet-stream', readFileSync(file))
    }
    if (!existsSync(join(DIST, 'index.html'))) return send(res, 503, 'text/plain', 'Not built: run npm start')
    send(res, 200, 'text/html', readFileSync(join(DIST, 'index.html')))
  } catch (err) {
    console.error(err)
    json(res, 500, { error: (err as Error).message })
  }
}).listen(PORT, HOST, () => console.log(`circular-trail on http://localhost:${PORT}`))
