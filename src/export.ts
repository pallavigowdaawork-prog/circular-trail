// Writes the data of the hosted copy into site/data: one index, and one file for each circular.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { featuredKey, getTrail, massLists, unheard } from './queries.ts'
import { SNAPSHOT, fileOf, type Index } from './shared.ts'
import { openDb, type CircularRow } from './store.ts'

export function exportSite(db: DatabaseSync, site: string): number {
  const data = join(site, 'data')
  rmSync(data, { recursive: true, force: true })
  mkdirSync(join(data, 'c'), { recursive: true })
  writeFileSync(join(site, '.nojekyll'), '')
  const index: Index = { featured: featuredKey(db), snapshot: SNAPSHOT, notes: [], rows: [] }
  const shared = { lists: massLists(db), unheard: unheard(db), rows: new Map<number, CircularRow>() }
  const names = new Set<string>()
  const notes = new Map<string, number>()
  const ids = db.prepare('SELECT id FROM circulars ORDER BY date DESC, id DESC').all() as { id: number }[]
  for (const { id } of ids) {
    const trail = getTrail(db, id, shared)!
    const c = trail.circular
    const name = fileOf(c.key)
    if (names.has(name)) throw new Error(`Two keys share the file name ${name}: ${c.key}`)
    names.add(name)
    writeFileSync(join(data, name), JSON.stringify({ ...trail, text: null, textTruncated: false }))
    const { label, state, amended, unsure } = c.status
    const note = JSON.stringify(unsure)
    if (unsure && !notes.has(note)) notes.set(note, index.notes.push(unsure) - 1)
    index.rows.push([c.key, c.regulator, c.title, c.date, c.refs, c.tracked ? 1 : 0, label, state, amended,
      unsure ? notes.get(note)! : -1])
  }
  writeFileSync(join(data, 'index.json'), JSON.stringify(index))
  return ids.length
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const count = exportSite(openDb(undefined, true), fileURLToPath(new URL('../site', import.meta.url)))
  console.log(`Exported ${count} circulars to site/`)
}
