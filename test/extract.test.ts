import assert from 'node:assert/strict'
import { test } from 'node:test'
import { extractLinks, type Mention } from '../src/extract.ts'
import { stripAnchors } from '../src/html.ts'
import { LISTS, SENTENCES, type Example } from './examples.ts'

const effective = (m: Mention): string => m.effective.map((e) => e.on ?? e.when).join(',') || '-'
const show = (m: Mention): string => `${m.type} ${m.target.key.replace(/^rbi:/, '')} ${effective(m)}`

for (const example of [...SENTENCES, ...LISTS] as Example[]) {
  test(example.name, () => {
    const doc = { key: 'rbi:9999', title: 'This circular', date: example.date ?? '2026-12-10', kind: example.kind ?? null, text: example.text }
    const found = extractLinks(doc, []).filter((m) => m.type !== 'refers to')
    assert.deepEqual(found.map(show).sort(), [...example.expect].sort())
    const plain = stripAnchors(example.text)
    for (const m of found) assert.ok(plain.includes(m.sentence), `the quoted sentence is not in the source: ${m.sentence}`)
  })
}

test('a mention of a circular in a long sentence is kept as "refers to", with its sentence', () => {
  const text = `Banks should note that the instructions on exposure norms continue to be governed by ${SENTENCES[0].text.split(' shall')[0]} as before.`
  const found = extractLinks({ key: 'rbi:9999', title: 'This circular', date: '2026-12-10', kind: null, text }, [])
  assert.deepEqual(found.map((m) => [m.type, m.target.key]), [['refers to', 'rbi:101']])
})

test('a circular never links to itself', () => {
  const self = `\uE000https://www.rbi.org.in/scripts/NotificationUser.aspx?Id=9999&Mode=0\uE001This circular\uE002`
  const text = `${self} supersedes \uE000https://www.rbi.org.in/scripts/NotificationUser.aspx?Id=103&Mode=0\uE001the old circular\uE002.`
  const found = extractLinks({ key: 'rbi:9999', title: 'T', date: '2026-12-10', kind: null, text }, [])
  assert.deepEqual(found.map(show), ['supersedes 103 -'])
})

test('a limit is quoted, with a short name spelled out', () => {
  const text = `Agency banks (ABs) handle government business.\n${SENTENCES[0].text.split(' shall')[0]}, as applicable to ABs, stands repealed.`
  const [found] = extractLinks({ key: 'rbi:9999', title: 'T', date: '2026-12-10', kind: null, text }, [])
  assert.equal(found.manner, 'repealed as applicable to agency banks')
})
