import { getTrail } from '../src/queries.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { audit, remember } from '../src/audit.ts'
import { openDb, rebuildLinks, saveCircular } from '../src/store.ts'

const page = (id: number) => `https://www.rbi.org.in/scripts/NotificationUser.aspx?Id=${id}&Mode=0`

function database() {
  const db = openDb(':memory:')
  saveCircular(db, { regulator: 'RBI', url: page(1), title: 'Repeal Directions', date: '2026-12-10', kind: 'notification',
    refs: ['DOR.No.1/01.01.001/2026-27'], text: 'Repeal Directions, December 10, 2026\nThe circulars listed below stand repealed.\n1. DOR.No.5/01.01.001/2020-21 '
      + 'dated June 1, 2020\n2. DOR.No.6/01.01.001/2020-21 dated June 2, 2020\n' })
  rebuildLinks(db)
  return db
}

const add = (db: ReturnType<typeof database>, key: string, title: string, date: string | null, refs: string[] = []) =>
  db.prepare('INSERT INTO circulars (regulator, key, title, date, refs, tracked) VALUES (\'RBI\',?,?,?,?,0)')
    .run(key, title, date, JSON.stringify(refs))

test('a database built from a plain list passes its own audit', () => {
  assert.deepEqual(audit(database()), [])
})

test('the audit fails on each statement the data has no right to make', () => {
  const db = database()
  add(db, 'name:twin', 'DOR.No.5/01.01.001/2020-21 Exposure norms', null)
  add(db, 'ref:other', 'Another entry', null, ['DOR.No.6/01.01.001/2020-21'])
  add(db, 'name:url', 'https://www.rbi.org.in/scripts/NotificationUser.aspx?Id=5', null)
  add(db, 'name:said', 'The circular shall stand repealed', null)
  add(db, 'name:filed', 'DPSS.No.1405/02.10.02/2007-2008 Customer charges', '2007-02-10')
  db.exec(`INSERT INTO links (from_id, to_id, source_id, type, sentence, effective)
    SELECT 1, id, 1, 'repeals', 'The old instructions stand withdrawn.', '[]' FROM circulars WHERE key = 'name:url'`)
  const found = audit(db).join('\n')
  for (const expected of [/a list row and its number stored apart: name:twin/, /two entries for one number/,
    /title is a web address: name:url/, /title is a sentence: name:said/, /date is not the one written for it: name:filed/,
    /link without words naming it: name:url/]) assert.match(found, expected)
})

test('a list that yields no row marks its circular, and fails the audit where the mark is missing', () => {
  const says = 'The circulars listed in Schedule 1 stand repealed.\n'
  const db = openDb(':memory:')
  saveCircular(db, { regulator: 'RBI', url: page(1), title: 'Directions', date: '2026-12-10', kind: 'notification',
    refs: [], text: `${says}Schedule 1\n${'Nothing that reads as a row. '.repeat(20)}` })
  rebuildLinks(db)
  const lost = () => audit(db).filter((p) => p.startsWith('a list was lost')).length
  assert.equal(db.prepare('SELECT unread_list n FROM circulars').get()!.n, 1)
  assert.equal(lost(), 0)
  assert.match(getTrail(db, 1)!.nothingSaid, /list it names/)
  db.exec('UPDATE circulars SET unread_list = 0')
  assert.equal(lost(), 1)
})

test('an empty database, lost links, a part turned whole and a cut number each fail', () => {
  assert.match(audit(openDb(':memory:')).join(), /holds no circulars/)
  const db = database()
  remember(db)
  db.exec("DELETE FROM links WHERE id = (SELECT MAX(id) FROM links)")
  assert.match(audit(db).join(), /far fewer links than the last good run: 1, was 2/)

  const cut = database()
  cut.exec("UPDATE circulars SET key = 'ref:dor5/101001/20202', title = 'x', refs = '[\"DOR.No.5/01.01.001/2020-2\"]' "
    + "WHERE key LIKE 'ref:dor5%'")
  assert.match(audit(cut).join(), /link without words naming it/)

  const part = database()
  part.exec("UPDATE links SET sentence = 'They stand repealed to the extent they concern banks.'")
  assert.match(audit(part).join(), /repealed whole on words that say part/)
})

test('a changed date, title or link, two numbers in one entry and an invented effective date each fail', () => {
  const found = (sql: string) => {
    const db = database()
    db.exec(sql)
    return audit(db).join('\n')
  }
  assert.match(found("UPDATE circulars SET date = '2025-01-01' WHERE tracked = 1"), /date is not in its own text/)
  assert.match(found("UPDATE circulars SET title = 'Something quite different' WHERE tracked = 1"), /title is not its own/)
  assert.match(found("UPDATE circulars SET url = 'https://www.rbi.org.in/x?Id=2' WHERE tracked = 1"), /link is not its own/)
  for (const refs of ['["DP/2010/2","DP/2010/12"]', '["DP/2/2010","DP/12/2010"]', '["AFD/2024/37","MIRSD/2024/37"]']) {
    assert.match(found(`UPDATE circulars SET refs = '${refs}' WHERE tracked = 0`), /two numbers in one entry/, refs)
  }
  assert.match(found(`UPDATE links SET effective = '[{"on":"2027-03-05","when":"March 5, 2027"}]'`), /effective date 2027-03-05/)
  assert.match(found("UPDATE links SET sentence = 'Nothing in this circular shall stand repealed.'"), /words that deny it/)
})
