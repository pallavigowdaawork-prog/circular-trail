import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { extractLinks, type Effective } from './extract.ts'
import { identify, type TrackedRow } from './identity.ts'
import { stripAnchors } from './html.ts'
import type { SourceCircular } from './sources.ts'

export interface CircularRow {
  id: number; regulator: 'RBI' | 'SEBI'; key: string; title: string; date: string | null; url: string | null
  refs: string[]; kind: string | null; tracked: boolean; hasText: boolean; ocr: boolean
  unreadList: boolean; status?: Status
}
export type StatusState = 'no repeal found' | 'repealed' | 'possibly affected'
export interface Status {
  label: string; state: StatusState; amended: number; repealedFrom: string | null
  unsure?: { note: string; lists: { title: string; url: string | null }[] } // why "no repeal found" is not certain
}
export interface LinkRow {
  id: number; type: string; sentence: string; row: string | null; effective: Effective[]; manner: string | null
  from: CircularRow; to: CircularRow; statedIn: CircularRow
}

const SCHEMA_VERSION = 4
const BUSY_TIMEOUT_MS = 10_000
const DEFAULT_PATH = fileURLToPath(new URL('../data/circulars.db', import.meta.url))
const SCHEMA = `
CREATE TABLE IF NOT EXISTS circulars (
  id INTEGER PRIMARY KEY, regulator TEXT NOT NULL, key TEXT NOT NULL UNIQUE, title TEXT NOT NULL, date TEXT,
  url TEXT, refs TEXT NOT NULL DEFAULT '[]', kind TEXT, text TEXT, tracked INTEGER NOT NULL DEFAULT 1,
  unread_list INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS links (
  id INTEGER PRIMARY KEY, from_id INTEGER NOT NULL REFERENCES circulars(id),
  to_id INTEGER NOT NULL REFERENCES circulars(id), source_id INTEGER NOT NULL REFERENCES circulars(id),
  type TEXT NOT NULL, sentence TEXT NOT NULL, row TEXT, effective TEXT NOT NULL, manner TEXT);
CREATE INDEX IF NOT EXISTS links_to ON links(to_id);
CREATE INDEX IF NOT EXISTS links_from ON links(from_id);`

/** The project's own database unless CIRCULAR_DB says otherwise (tests). Read-only except for `npm run update`. */
export function openDb(path = process.env.CIRCULAR_DB ?? DEFAULT_PATH, readOnly = false): DatabaseSync {
  if (readOnly && path !== ':memory:' && !existsSync(path)) {
    throw new Error(`No database at ${path}: run npm run update first`)
  }
  if (!readOnly && path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path, { readOnly })
  db.function('plain', { deterministic: true }, (s) => stripAnchors(String(s ?? '')))
  const version = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
  if (readOnly) {
    if (version < SCHEMA_VERSION) throw new Error(`${path} was made by an older version: run npm run update`)
    return db
  }
  db.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`)
  if (version < SCHEMA_VERSION) db.exec('DROP TABLE IF EXISTS links')
  db.exec(SCHEMA)
  if (!db.prepare("SELECT 1 FROM pragma_table_info('circulars') WHERE name = 'unread_list'").get()) {
    db.exec('ALTER TABLE circulars ADD COLUMN unread_list INTEGER NOT NULL DEFAULT 0')
  }
  if (version < SCHEMA_VERSION) {
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`)
    rebuildLinks(db) // links are derived data; an older schema's are rebuilt from the stored texts
  }
  return db
}

export const keyOf = (c: SourceCircular): string =>
  c.regulator === 'RBI' ? `rbi:${c.url.match(/Id=(\d+)/)![1]}` : `sebi:${c.url.match(/_(\d+)\.html/)![1]}`

export function hasCircular(db: DatabaseSync, key: string): boolean {
  return !!db.prepare('SELECT 1 FROM circulars WHERE key = ? AND tracked = 1').get(key)
}

export function saveCircular(db: DatabaseSync, c: SourceCircular): 'new' | 'changed' | 'same' {
  const key = keyOf(c)
  const before = db.prepare('SELECT text, title FROM circulars WHERE key = ? AND tracked = 1').get(key) as
    { text: string | null; title: string } | undefined
  db.prepare(`INSERT INTO circulars (regulator, key, title, date, url, refs, kind, text, tracked)
    VALUES (?,?,?,?,?,?,?,?,1)
    ON CONFLICT(key) DO UPDATE SET title=excluded.title, date=excluded.date, url=excluded.url, refs=excluded.refs,
      kind=excluded.kind, text=excluded.text, tracked=1`)
    .run(c.regulator, key, c.title, c.date, c.url, JSON.stringify(c.refs), c.kind, c.text)
  return !before ? 'new' : before.text === c.text && before.title === c.title ? 'same' : 'changed'
}

/** Re-extract every link from the stored texts. Cheap, and means a better rule fixes old data too. */
export function rebuildLinks(db: DatabaseSync): { links: number; stubs: number } {
  db.exec('BEGIN')
  db.exec('DELETE FROM links; DELETE FROM circulars WHERE tracked = 0')
  const rows = db.prepare('SELECT * FROM circulars WHERE tracked = 1 ORDER BY date').all() as unknown as
    TrackedRow[]
  const mark = db.prepare('UPDATE circulars SET unread_list = ? WHERE id = ?')
  const found = rows.flatMap((r) => {
    const others = rows.filter((o) => o.key !== r.key)
      .map((o) => ({ key: o.key, title: o.title.replace(/<[^>]+>/g, '') }))
    const doc = { key: r.key, title: r.title, date: r.date, kind: r.kind, text: r.text ?? '' }
    const lost: string[] = []
    const mentions = extractLinks(doc, others, lost)
    mark.run(lost.length ? 1 : 0, r.id)
    return mentions.map((mention) => ({ source: r, mention }))
  })
  const idOf = identify(db, rows, found.map((f) => ({ ...f.mention, regulator: f.source.regulator })))
  const insertLink = db.prepare(`INSERT INTO links (from_id, to_id, source_id, type, sentence, row, effective, manner)
    VALUES (?,?,?,?,?,?,?,?)`)
  const seen = new Set<string>()
  // (one circular named two ways becomes one here: the sentence that says which part goes first, to be kept)
  found.sort((a, b) => Number(!!b.mention.manner) - Number(!!a.mention.manner))
  for (const { source, mention: m } of found) {
    const to = idOf(m.target)
    const from = m.newer ? idOf(m.newer) : Number(source.id)
    const id = `${from}|${to}|${source.id}|${m.type}`
    if (from === to || seen.has(id)) continue
    seen.add(id)
    insertLink.run(from, to, Number(source.id), m.type, m.sentence, m.row ?? null, JSON.stringify(m.effective),
      m.manner ?? null)
  }
  db.exec('COMMIT')
  return { links: seen.size,
    stubs: (db.prepare('SELECT COUNT(*) n FROM circulars WHERE tracked = 0').get() as { n: number }).n }
}
