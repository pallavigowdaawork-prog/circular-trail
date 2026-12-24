import assert from 'node:assert/strict'
import { test } from 'node:test'
import { feed } from '../src/feed.ts'
import { htmlToText } from '../src/html.ts'
import { getTrail, listCirculars, lookupCircular, recentChanges } from '../src/queries.ts'
import { openDb, rebuildLinks, saveCircular } from '../src/store.ts'
import type { SourceCircular } from '../src/sources.ts'

const page = (id: number) => `https://www.rbi.org.in/scripts/NotificationUser.aspx?Id=${id}&Mode=0`
const a = (id: number, label: string) => `\uE000${page(id)}\uE001${label}\uE002`
const circular = (id: number, title: string, date: string, text: string, refs: string[] = []): SourceCircular =>
  ({ regulator: 'RBI', url: page(id), title, date, refs, kind: 'notification', text })

function fixture() {
  const db = openDb(':memory:')
  saveCircular(db, circular(1, 'Reserve Bank of India (Credit) Directions, 2025', '2025-11-28',
    'These Directions come into force on April 1, 2026.', ['DOR.CRE.1_2025']))
  saveCircular(db, circular(2, 'Reserve Bank of India (Credit) Amendment Directions, 2026', '2026-06-01',
    `These Amendment Directions modify ${a(1, 'the Credit Directions, 2025')} as under:\nThey come into effect immediately.`))
  saveCircular(db, circular(3, 'Reserve Bank of India (Credit) Repeal Directions, 2026', '2026-12-10',
    `The Reserve Bank hereby repeals ${a(1, 'the Credit Directions, 2025')}, with effect from April 1, 2027.`,
    ['RBI/2026-27/9']))
  saveCircular(db, circular(4, 'Penal rates', '2026-12-11', 'Please refer to the Master Circular for Banks dated May 5, 2020 '
    + 'on the subject of loans and advances.\nThe instructions in A.P. (DIR Series) Circular No. 26 dated October 10, 2026 '
    + 'on the subject remain unchanged.'))
  saveCircular(db, circular(5, 'A scanned notice', '2026-12-12', ''))
  rebuildLinks(db)
  return db
}

const label = (db: ReturnType<typeof fixture>, key: string) => lookupCircular(db, key).match?.status?.label

test('status says what the tracked circulars say, and never "in force"', () => {
  const db = fixture()
  assert.equal(label(db, 'rbi:1'), 'repealed from 1 Apr 2027; amended 1 time')
  assert.equal(label(db, 'rbi:4'), 'no repeal found')
  assert.equal(label(db, 'rbi:3'), 'no repeal found')
  assert.equal(listCirculars(db, { status: 'repealed' }).items.length, 1)
  assert.equal(listCirculars(db, { status: 'amended' }).items[0].key, 'rbi:1')
})

test('a repeal that names no date is "date not stated", never the date of the circular that states it', () => {
  const db = openDb(':memory:')
  saveCircular(db, circular(1, 'Old directions', '2020-01-01', 'Text.'))
  saveCircular(db, circular(2, 'Withdrawal', '2026-12-10', `${a(1, 'The old directions')} stand withdrawn.`))
  saveCircular(db, circular(3, 'Doubtful', '2026-12-11', `${a(1, 'The old directions')} shall not stand repealed.`))
  rebuildLinks(db)
  assert.equal(label(db, 'rbi:1'), 'repealed, date not stated')
  db.exec(`DELETE FROM links WHERE type = 'repeals'`)
  assert.equal(label(db, 'rbi:1'), 'possibly affected, read the sentence')
})

test('trail lists both directions with the quoted sentence', () => {
  const db = fixture()
  const trail = getTrail(db, lookupCircular(db, 'rbi:1').match!.id)!
  assert.deepEqual(trail.changedBy.map((l) => [l.type, l.from.key]).sort(), [['amends', 'rbi:2'], ['repeals', 'rbi:3']])
  assert.match(trail.changedBy.find((l) => l.type === 'repeals')!.sentence, /with effect from April 1, 2027/)
})

test('a circular known only by name is listed on request and found by what mentions it', () => {
  const db = fixture()
  const named = listCirculars(db, { named: true }).items.filter((c) => !c.tracked)
  assert.ok(named.some((c) => /Master Circular for Banks dated May 5, 2020/.test(c.title)))
  assert.ok(!listCirculars(db, {}).items.some((c) => !c.tracked))
  const trail = getTrail(db, named.find((c) => /Master Circular for Banks/.test(c.title))!.id)!
  assert.equal(trail.referredToBy.length, 1)
  assert.equal(trail.circular.hasText, false)
})

test('A.P. circular numbers match only with their date', () => {
  const db = fixture()
  saveCircular(db, circular(9, 'Old circular', '2013-08-07', 'Text.', ['A.P. (DIR Series) Circular No. 26']))
  rebuildLinks(db)
  const named = listCirculars(db, { named: true }).items.find((c) => /Circular No. 26 dated October 10, 2026/.test(c.title))
  assert.ok(named && !named.tracked, 'the 2026 mention must not land on the 2013 circular')
})

test('search finds titles, reference numbers (also with "_") and body text, and pages', () => {
  const db = fixture()
  assert.equal(listCirculars(db, { q: 'RBI/2026-27/9' }).items[0].key, 'rbi:3')
  assert.equal(listCirculars(db, { q: 'CRE.1_2025' }).items[0].key, 'rbi:1')
  assert.equal(listCirculars(db, { q: 'CRE.1X2025' }).total, 0, '"_" is a character, not a wildcard')
  assert.equal(listCirculars(db, { q: 'come into force on April' }).items[0].key, 'rbi:1')
  assert.equal(listCirculars(db, { q: 'zzz' }).total, 0)
  assert.equal(listCirculars(db, { regulator: 'SEBI' }).total, 0)
  const first = listCirculars(db, { limit: 2 })
  assert.deepEqual([first.total, first.items.length], [5, 2])
  assert.notEqual(listCirculars(db, { limit: 2, offset: 2 }).items[0].key, first.items[0].key)
})

test('lookup: exact answers match, loose ones give candidates, blank gives nothing', () => {
  const db = fixture()
  assert.equal(lookupCircular(db, 'RBI/2026-27/9').match?.key, 'rbi:3')
  assert.equal(lookupCircular(db, '3').match?.key, 'rbi:3')
  assert.equal(lookupCircular(db, 'Bank of India Directions').match, null)
  assert.ok(lookupCircular(db, 'Bank of India Directions').candidates.length > 0)
  assert.deepEqual(lookupCircular(db, '  '), { match: null, candidates: [] })
})

test('feed ids stay the same when links are rebuilt, and the feed keeps every recent change', () => {
  const db = fixture()
  const ids = (xml: string) => [...xml.matchAll(/<guid[^>]*>([^<]*)</g)].map((m) => m[1]).sort()
  const before = ids(feed(db, 'http://localhost:8104'))
  saveCircular(db, circular(6, 'Another', '2026-12-13', `${a(4, 'Penal rates')} stands superseded.`))
  rebuildLinks(db)
  const after = ids(feed(db, 'http://localhost:8104'))
  assert.equal(before.length, 2)
  assert.deepEqual(after.filter((id) => before.includes(id)), before)
  assert.match(feed(db, 'http://localhost:8104'), /with effect from April 1, 2027/)
  assert.equal(recentChanges(db, '2026-12-20').length, 3)
})

test('a link to a page that is not a regulator page is never shown as the "official" source', () => {
  const db = openDb(':memory:')
  saveCircular(db, circular(1, 'Odd', '2026-01-01', `\uE000javascript:alert(1)\uE001The old directions\uE002 stand withdrawn.`))
  rebuildLinks(db)
  assert.ok(listCirculars(db, { named: true }).items.every((c) => c.url === null || c.url.startsWith('https://www.rbi.org.in/')))
})

test('saving the same text again is "same", a changed text is "changed"', () => {
  const db = openDb(':memory:')
  const c = circular(1, 'T', '2026-01-01', 'One.')
  assert.equal(saveCircular(db, c), 'new')
  assert.equal(saveCircular(db, c), 'same')
  assert.equal(saveCircular(db, { ...c, text: 'Two.' }), 'changed')
})

test('a circular known only by number takes the date written next to it, and none when none is written', () => {
  const db = openDb(':memory:')
  saveCircular(db, circular(1, 'Withdrawal', '2026-12-10', 'The circular SEBI/HO/MRD2/PoD-2/CIR/P/2023/171 dated '
    + 'October 16, 2023 stands rescinded. The circular SEBI/HO/MRD/DP/OW/2016/25739 stands rescinded.'))
  rebuildLinks(db)
  const stubs = listCirculars(db, { named: true }).items.filter((c) => !c.tracked)
  assert.equal(stubs.length, 2)
  assert.equal(stubs.find((c) => c.title.includes('2023/171'))?.date, '2023-10-16')
  assert.equal(stubs.find((c) => c.title.includes('2016/25739'))?.date, null)
})

test('one number written two ways is one circular; two departments\' numbers stay apart', () => {
  const db = openDb(':memory:')
  const says = [
    'SEBI/HO/ISD/ISD/CIR/P/2020/135', 'SEBI/HO/ISD/CIR/P/P/2020/135', 'SEBI/HO/DDHS/DDHS-PoD-3/P/CIR/2025/007',
    'SEBI/HO/DDHS/DDHS-PoD-1/P/CIR/2025/7',
  ]
  says.forEach((ref, i) => saveCircular(db, circular(i + 1, `Notice ${i}`, '2026-01-01',
    `Members are asked to see the circular ${ref} on the subject of margins.`)))
  rebuildLinks(db)
  const stored = db.prepare('SELECT COUNT(*) n FROM circulars WHERE tracked = 0').get() as { n: number }
  assert.equal(stored.n, 3)
})

test('a master circular named by date is the numbered one of that date about the same subject', () => {
  const db = openDb(':memory:')
  const says = ['SEBI Master Circular SEBI/HO/MIRSD/PoD1/P/CIR/2024/49 dated May 21, 2024 for RAs was a compilation.',
    'SEBI Master Circular No. SEBI/HO/MIRSD/PoD1/P/CIR/2024/50 dated May 21, 2024 for IAs was a compilation.',
    'This circular supersedes the Master Circular for IAs dated May 21, 2024.']
  says.forEach((text, i) => saveCircular(db, circular(i + 1, `Notice ${i}`, '2026-01-01', text)))
  rebuildLinks(db)
  assert.deepEqual(db.prepare("SELECT key FROM circulars WHERE tracked = 0 ORDER BY key").all().map((r) => r.key),
    ['ref:mirsdpod1/2024/49', 'ref:mirsdpod1/2024/50'])
  const to = db.prepare("SELECT c.key FROM links l JOIN circulars c ON c.id = l.to_id WHERE l.type = 'supersedes'").all()
  assert.deepEqual(to.map((r) => r.key), ['ref:mirsdpod1/2024/50'])
})

const keys = (db: ReturnType<typeof openDb>, sql: string) => db.prepare(sql).all().map((r) => r.key)

test('the same year and serial in two departments are two circulars', () => {
  const db = openDb(':memory:')
  saveCircular(db, circular(1, 'Notice', '2026-01-01',
    'This circular modifies SEBI/HO/ISD/CIR/P/2023/12 and SEBI/HO/MRD/CIR/P/2023/12.'))
  rebuildLinks(db)
  assert.equal(keys(db, 'SELECT key FROM circulars WHERE tracked = 0').length, 2)
})

test('two circulars read here stay two, even with one title and date', () => {
  const db = openDb(':memory:')
  const page = (id: number, ref: string) => ({ ...circular(id, 'Exposure Norms Amendment Directions', '2026-01-01', 'Text.'), refs: [ref] })
  saveCircular(db, page(1, 'DOR.No.1/01.01.001/2025-26'))
  saveCircular(db, page(2, 'DOR.No.2/01.01.001/2025-26'))
  saveCircular(db, circular(3, 'Repeal', '2026-02-01', 'The circular DOR.No.2/01.01.001/2025-26 stands repealed.'))
  rebuildLinks(db)
  assert.deepEqual(keys(db, "SELECT c.key FROM links l JOIN circulars c ON c.id = l.to_id WHERE l.type = 'repeals'"), ['rbi:2'])
})

test('a search finds a number however it is punctuated', () => {
  const db = openDb(':memory:')
  saveCircular(db, { ...circular(1, 'Demat', '2010-07-29', 'Text.'), refs: ['CIR/MRD/DP/22/2010'] })
  for (const q of ['MRD/DP/22/2010', 'CIR-MRD-DP-22-2010']) assert.equal(listCirculars(db, { q }).total, 1, q)
  assert.equal(lookupCircular(db, 'CIR-MRD-DP-22-2010').match?.key, 'rbi:1')
})

test('a master circular named by its short name and date is the one read here', () => {
  const db = openDb(':memory:')
  saveCircular(db, circular(1, 'Master Circular for Credit Rating Agencies (CRAs)', '2025-07-11', 'Text.'))
  saveCircular(db, circular(2, 'Change', '2026-01-01', 'Clause 29 of Master Circular of CRAs dated July 11, 2025, stands modified as below:'))
  rebuildLinks(db)
  assert.deepEqual(keys(db, "SELECT c.key FROM links l JOIN circulars c ON c.id = l.to_id WHERE l.type = 'amends'"), ['rbi:1'])
})

test('a second number in a row takes neither the date nor the number of the first', () => {
  const db = openDb(':memory:')
  saveCircular(db, circular(1, 'Master', '2026-06-03', 'The circulars listed in the Appendix stand repealed.\n'
    + 'Appendix List of circulars S. No. Date Circular No. Subject\n'
    + '1. December 13, 2024 SEBI/HO/AFD/PoD/CIR/2024/175 SEBI/HO/AFD/PoD/CIR/2024/2 Pro-rata rights of investors\n'))
  rebuildLinks(db)
  const rows = db.prepare('SELECT date, title FROM circulars WHERE tracked = 0 ORDER BY key').all()
  assert.deepEqual(rows.map((r) => r.date), ['2024-12-13', null])
  assert.ok(rows.every((r) => !/2024\/175.*2024\/2 |2024\/2 .*2024\/175/.test(`${r.title} `)), JSON.stringify(rows))
})

test('feed descriptions stay text in a reader, without control characters; odd HTML is survived quickly', () => {
  const db = openDb(':memory:')
  saveCircular(db, circular(1, 'Old', '2026-01-01', 'Text.'))
  saveCircular(db, circular(2, 'New', '2026-02-01', `This circular \u0001\ufffe\uffff repeals <img> ${a(1, 'Old')}.`))
  rebuildLinks(db)
  const out = feed(db, 'http://localhost')
  assert.ok(out.includes('&#38;#60;img') && !/[\u0001\ufffe\uffff]/.test(out), out)
  assert.equal(htmlToText('a &#x110000; b'), 'a &#x110000; b')
  const started = Date.now()
  for (const tag of ['<a href="x">', '<a ', '<script>']) htmlToText(tag.repeat(60_000))
  assert.ok(Date.now() - started < 3000, `${Date.now() - started} ms`)
})

test('a title keeps the numbers its subject speaks of', () => {
  const db = openDb(':memory:')
  saveCircular(db, circular(1, 'Master', '2026-06-03', 'The circulars listed in the Appendix stand repealed.\n'
    + 'Appendix List of circulars S. No. Date Circular No. Subject\n'
    + '1. May 19, 2022 SEBI/HO/CFD/SSEP/CIR/P/2022/66 Addendum to SEBI/HO/CFD/DIL2/CIR/P/2020/13 on rights issues\n'))
  rebuildLinks(db)
  const titles = keys(db, 'SELECT title AS key FROM circulars WHERE key LIKE \'ref:%2022/66\'')
  assert.match(String(titles[0]), /Addendum to SEBI\/HO\/CFD\/DIL2\/CIR\/P\/2020\/13/)
})

test('serials 2, 12, 22 and 32 of one year are four circulars', () => {
  const db = openDb(':memory:')
  const text = [2, 12, 22, 32].map((n) => `This circular modifies the circular CFD/DIL1/CIR/${n}/2020 dated May 5, 2020.`)
  saveCircular(db, circular(1, 'Notice', '2026-01-01', text.join('\n')))
  rebuildLinks(db)
  assert.equal(keys(db, 'SELECT key FROM circulars WHERE tracked = 0').length, 4)
})

test('one master circular on a date is not a circular of another subject cited by that date', () => {
  const db = openDb(':memory:')
  const says = ['SEBI Master Circular No. SEBI/HO/MIRSD/PoD1/P/CIR/2024/37 dated May 07, 2024 for RTAs was a compilation.',
    'The provisions have been incorporated here, which supersedes the Master Circular for AIFs dated May 07, 2024.']
  says.forEach((text, i) => saveCircular(db, circular(i + 1, `Notice ${i}`, '2026-01-01', text)))
  rebuildLinks(db)
  assert.equal(keys(db, 'SELECT key FROM circulars WHERE tracked = 0').length, 2)
})

/** Circulars read here, then one that repeals what `cited` names; answers the key of what was repealed. */
function repealedBy(cited: string, ...read: [string, string][]): unknown[] {
  const db = openDb(':memory:')
  read.forEach(([title, kind], i) => saveCircular(db, { ...circular(i + 1, title, '2025-05-05', 'Text.'), kind }))
  saveCircular(db, circular(9, 'Repeal', '2026-01-01', `The ${cited} dated May 5, 2025 stands repealed.`))
  rebuildLinks(db)
  return keys(db, "SELECT c.key FROM links l JOIN circulars c ON c.id = l.to_id WHERE l.type = 'repeals'")
}

test('a title and date is not joined to a circular read here on weak likeness', () => {
  const apart = (cited: string, ...read: [string, string][]) => {
    const to = repealedBy(cited, ...read)
    assert.ok(to.length === 1 && String(to[0]).startsWith('name:'), `${cited}: ${to}`)
  }
  // a few shared words, one shared word, two candidates, and no subject with no master circular
  apart('Master Circular on Reporting of Derivative Portfolio Holdings',
    ['Reporting of Commodity Derivative Positions', 'master circular'])
  apart('Master Circular on Surveillance', ['Master Circular on Surveillance of Securities Market', 'master circular'])
  apart('Master Circular on Reporting for Portfolio Managers and Advisers', ['Portfolio Managers Reporting', 'master circular'],
    ['Reporting by Portfolio Managers', 'master circular'])
  apart('Master Circular', ['Exposure Norms', 'notification'])
  assert.deepEqual(repealedBy('Master Circular', ['Exposure Norms', 'master circular']), ['rbi:1'])
})

test('a title and date joins a number only when one master circular of that subject has the date', () => {
  const stubs = (...says: string[]) => {
    const db = openDb(':memory:')
    const all = [...says, 'This circular supersedes the Master Circular for Brokers dated May 5, 2025.']
    all.forEach((text, i) => saveCircular(db, circular(i + 1, `Notice ${i}`, '2026-01-01', text)))
    rebuildLinks(db)
    return keys(db, 'SELECT key FROM circulars WHERE tracked = 0').length
  }
  const master = (n: number, word = 'Master Circular') =>
    `SEBI ${word} No. SEBI/HO/MIRSD/PoD1/P/CIR/2025/${n} dated May 05, 2025 for brokers was a compilation.`
  assert.equal(stubs(master(1)), 1)
  assert.equal(stubs(master(1), master(2)), 3)
  assert.equal(stubs(master(1, 'Circular')), 2)
})

test('a number that two circulars read here both carry needs its date to say which', () => {
  const db = openDb(':memory:')
  saveCircular(db, circular(1, 'Alpha Directions', '2025-04-01', 'Alpha.', ['RBI/2025-26/133', 'No.G-5/08.07.18/2025-26']))
  saveCircular(db, circular(2, 'Beta Directions', '2025-12-05', 'Beta.', ['RBI/2025-26/133', 'MPD.BC.401/07.01.279/2025-26']))
  saveCircular(db, circular(3, 'Repeal', '2026-01-10', 'Circular RBI/2025-26/133 stands withdrawn.'))
  const states = () => listCirculars(db, {}).items.map((c) => `${c.title}: ${c.status!.state}`).sort()
  rebuildLinks(db)
  assert.deepEqual(states(), ['Alpha Directions: no repeal found', 'Beta Directions: no repeal found', 'Repeal: no repeal found'])
  saveCircular(db, circular(3, 'Repeal', '2026-01-10', 'Circular RBI/2025-26/133 dated April 1, 2025 stands withdrawn.'))
  rebuildLinks(db)
  assert.deepEqual(states(), ['Alpha Directions: repealed', 'Beta Directions: no repeal found', 'Repeal: no repeal found'])
})

test('a number finds its own circular first, named only or not, and says what else is named', () => {
  const db = openDb(':memory:')
  saveCircular(db, circular(1, 'Cites DOR.No.7/01.01.001/2020-21', '2026-12-10', 'Banks shall follow CIR/MIRSD/14/2011.'))
  const add = db.prepare("INSERT INTO circulars (regulator, key, title, refs, tracked) VALUES ('RBI',?,?,?,0)")
  add.run('ref:mirsd2011/14', 'CIR/MIRSD/14/2011', '["CIR/MIRSD/14/2011"]')
  add.run('name:other', 'A note about CIR/MIRSD/14/2011', '[]')
  const found = listCirculars(db, { q: 'CIR/MIRSD/14/2011' })
  assert.equal(found.items[0].key, 'ref:mirsd2011/14')
  assert.equal(found.total, 2)
  assert.equal(found.namedOnly, 1)
})

test('a number two circulars carry is a choice between them, not a missing page', () => {
  const db = openDb(':memory:')
  const number = 'RBI/2026-27/27'
  saveCircular(db, circular(1, 'Alpha', '2026-12-10', 'Text.', [number]))
  saveCircular(db, circular(2, 'Beta', '2026-12-10', 'Text.', [number]))
  const found = lookupCircular(db, number)
  assert.equal(found.match, null)
  assert.equal(found.several, true)
  assert.equal(found.candidates.length, 2)
})
