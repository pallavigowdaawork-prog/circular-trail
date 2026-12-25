import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { exportSite } from '../src/export.ts'
import { getTrail, listCirculars, type ListQuery } from '../src/queries.ts'
import { fileOf, type Index } from '../src/shared.ts'
import { openDb, rebuildLinks, saveCircular } from '../src/store.ts'
import { searchIndex } from '../web/hosted.ts'

const url = (id: number) => `https://www.rbi.org.in/scripts/NotificationUser.aspx?Id=${id}&Mode=0`
const LONG = 'Foreign Portfolio Investors, Designated Depository Participants and Eligible Foreign Investors'

const db = openDb(':memory:')
const save = (id: number, title: string, date: string, text: string, refs: string[] = []) =>
  saveCircular(db, { regulator: 'RBI', url: url(id), title, date, refs, kind: 'notification', text })
save(1, 'Credit Directions, 2025', '2025-11-28', 'Text.', ['DOR.CRE.REC.22/2025-26'])
save(2, 'Credit Repeal Directions, 2026', '2026-12-10',
  `The Reserve Bank hereby repeals \uE000${url(1)}\uE001the Credit Directions, 2025\uE002, with immediate effect.`)
save(3, 'Master Circular on custody for foreign investors', '2026-12-11',
  `This Master Circular supersedes the Master Circular for ${LONG} dated May 30, 2024.\n`
  + 'Circular No. DOR.CRE.REC.7/2019-20 dated June 1, 2020 is hereby withdrawn.')
save(4, 'Penal charges on loans', '2026-12-12', 'Text.', ['DOR.MCS.REC.28/01.01.001/2023-24'])
save(5, 'Market rules', '2026-12-13', 'This circular repeals the circular CIR/MRD/2019/7 dated May 05, 2019.')
saveCircular(db, { regulator: 'SEBI', url: 'https://www.sebi.gov.in/legal/circulars/credit-ratings_6.html',
  title: 'Credit ratings', date: '2026-12-14', refs: ['SEBI/HO/DDHS/CIR/2025/6'], kind: 'circular', text: 'Text.' })
rebuildLinks(db)

const site = mkdtempSync(join(tmpdir(), 'circular-trail-site-'))
exportSite(db, site)
const read = (file: string) => JSON.parse(readFileSync(join(site, 'data', file), 'utf8'))
const all = db.prepare('SELECT id, key FROM circulars').all() as { id: number; key: string }[]

test('each exported trail is what getTrail returns, without the text', () => {
  assert.ok(all.some((c) => c.key.startsWith('ref:') && c.key.includes('/')), 'a ref: key with a slash')
  assert.ok(all.some((c) => c.key.startsWith('name:') && c.key.length > 100), 'a very long name: key')
  assert.equal(new Set(all.map((c) => fileOf(c.key))).size, all.length)
  for (const { id, key } of all) {
    const expected = { ...getTrail(db, id), text: null, textTruncated: false }
    assert.deepEqual(read(fileOf(key)), JSON.parse(JSON.stringify(expected)), key)
  }
})

test('the hosted search gives what listCirculars gives, when the words are not only in a text', () => {
  const index = read('index.json') as Index
  const queries: ListQuery[] = [
    { q: 'credit directions' }, { q: 'DOR/CRE/REC/22/2025-26' }, { q: 'CIR-MRD-2019-7' },
    { q: '', status: 'repealed' }, { q: 'credit', status: 'no repeal found' }, { q: '', status: 'amended' },
    { q: 'master', regulator: 'RBI' }, { q: '', regulator: 'SEBI' }, { q: 'foreign investors' },
    { q: 'foreign investors', named: true }, { q: '', named: true },
  ]
  const short = (r: ReturnType<typeof searchIndex> | ReturnType<typeof listCirculars>) => ({
    total: r.total, namedOnly: r.namedOnly, items: r.items.map((c) => [c.key, c.status?.label, c.status?.unsure]),
  })
  for (const query of queries) {
    assert.deepEqual(short(searchIndex(index, query)), short(listCirculars(db, query)), JSON.stringify(query))
  }
  assert.ok(searchIndex(index, { q: 'DOR/CRE/REC/22/2025-26' }).total, 'the number was found')
  assert.ok(searchIndex(index, { q: 'CIR-MRD-2019-7' }).total, 'a number known only by name was found')
  assert.equal(searchIndex(index, { q: '', regulator: 'SEBI' }).total, 1)
  assert.ok(searchIndex(index, { q: 'foreign investors' }).namedOnly, 'a match known only by name was left out')
})
