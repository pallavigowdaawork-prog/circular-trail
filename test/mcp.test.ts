import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { openDb, rebuildLinks, saveCircular } from '../src/store.ts'

const url = (id: number) => `https://www.rbi.org.in/scripts/NotificationUser.aspx?Id=${id}&Mode=0`
const source = (id: number, title: string, date: string, text: string, refs: string[] = []) =>
  ({ regulator: 'RBI' as const, url: url(id), title, date, refs, kind: 'notification', text })

function database(): string {
  const path = join(mkdtempSync(join(tmpdir(), 'circular-trail-')), 'test.db')
  const db = openDb(path)
  saveCircular(db, source(1, 'Reserve Bank of India (Credit) Directions, 2025', '2025-11-28', 'Text.', ['DOR.CRE_1/2025']))
  saveCircular(db, source(2, 'Reserve Bank of India (Credit) Repeal Directions, 2026', '2026-12-10',
    `The Reserve Bank hereby repeals \uE000${url(1)}\uE001the Credit Directions, 2025\uE002, with effect from April 1, 2027.`))
  saveCircular(db, source(3, 'Penal rates', '2026-12-11', 'Text.', ['A.P. (DIR Series) Circular No. 24']))
  const rows = Array.from({ length: 300 }, (_, i) => `${i + 1}. DOR.No.${i + 100}/01.01.001/2020-21 dated June 1, 2020`)
  saveCircular(db, source(4, 'Withdrawal of old notices', '2026-12-09', `The circulars listed below stand withdrawn.\n${rows.join('\n')}\n`))
  rebuildLinks(db)
  db.close()
  return path
}

test('both tools answer over stdio from a database file, whatever the working directory', async () => {
  const client = new Client({ name: 'test', version: '0' })
  const env = { ...process.env, CIRCULAR_DB: database() } as Record<string, string>
  const transport = new StdioClientTransport({
    command: process.execPath, args: [join(import.meta.dirname, '../src/mcp.ts')], env, cwd: tmpdir(), stderr: 'pipe' })
  await client.connect(transport)
  try {
    const call = async (name: string, args: Record<string, unknown>) => {
      const reply = await client.callTool({ name, arguments: args })
      return { ...JSON.parse((reply.content as { text: string }[])[0].text), failed: reply.isError === true }
    }
    const found = await call('search_circulars', { query: 'Credit', regulator: 'RBI' })
    assert.equal(found.total, 2)
    assert.equal(found.circulars[0].key, 'rbi:2')
    assert.equal((await call('search_circulars', { query: 'CRE_1' })).circulars[0].key, 'rbi:1', '"_" is searchable')
    assert.equal((await call('search_circulars', { query: '  ' })).failed, true)

    const trail = await call('get_trail', { circular: 'rbi:1' })
    assert.equal(trail.circular.status, 'repealed from 1 Apr 2027')
    assert.equal(trail.sentences[0].type, 'repeals')
    assert.match(trail.sentences[0].quote, /hereby repeals the Credit Directions, 2025, with effect from April 1, 2027/)
    assert.equal((await call('get_trail', { circular: 'DOR.CRE_1/2025' })).circular.key, 'rbi:1')

    const loose = await call('get_trail', { circular: 'A.P. (DIR Series) Circular No. 2' })
    assert.equal(loose.failed, true, 'a near miss is a list of candidates, never a guess')
    assert.deepEqual(loose.candidates.map((c: { key: string }) => c.key), ['rbi:3'])
    assert.equal((await call('get_trail', { circular: '' })).failed, true)

    // words in any order
    assert.equal((await call('search_circulars', { query: '2025 directions credit' })).circulars[0].key, 'rbi:1')

    // a long list comes in pages of under 20 KB, each link once, the sentence once per page
    const seen: string[] = []
    for (let offset: number | null = 0; offset !== null;) {
      const raw = await client.callTool({ name: 'get_trail', arguments: { circular: 'rbi:4', offset } })
      const text = (raw.content as { text: string }[])[0].text
      assert.ok(Buffer.byteLength(text) < 20_000, `${text.length} characters`)
      const got = JSON.parse(text)
      assert.equal(got.sentences.length, 1)
      seen.push(...got.sentences[0].circulars.map((c: { key: string }) => c.key))
      offset = got.nextOffset
    }
    assert.equal(seen.length, 300)
    assert.equal(new Set(seen).size, 300)
  } finally {
    await client.close()
  }
})

test('the server prints nothing but protocol messages on stdout', async () => {
  const { execFileSync } = await import('node:child_process')
  const out = execFileSync(process.execPath, [join(import.meta.dirname, '../src/mcp.ts')],
    { env: { ...process.env, CIRCULAR_DB: database() }, input: '', encoding: 'utf8' })
  assert.equal(out, '')
})
