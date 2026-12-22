import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { test } from 'node:test'
import { Blocked, cachedGet } from '../src/http.ts'
import { fetchSebi } from '../src/sources.ts'

// A throwaway server on this machine stands in for a regulator's site: the tests never touch the network.
test('a block page is refused and not cached; a good page is cached', async () => {
  process.chdir(mkdtempSync(`${tmpdir()}/circular-trail-http-`)) // the cache folder is relative to the working directory
  const hits: string[] = []
  const server = createServer((req, res) => {
    hits.push(req.url!)
    res.end(req.url === '/blocked' ? 'Unauthorized Request Blocked' : 'a real circular')
  }).listen(0, '127.0.0.1')
  await new Promise((r) => server.once('listening', r))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const accept = (body: Buffer) => (body.toString().includes('Blocked') ? 'it is a block page' : null)
  try {
    await assert.rejects(cachedGet(`${base}/blocked`, { accept }), /block page/)
    await assert.rejects(cachedGet(`${base}/blocked`, { accept }), /block page/)
    assert.equal(hits.filter((h) => h === '/blocked').length, 2, 'refused again, not served from a cache')
    assert.equal((await cachedGet(`${base}/ok`, { accept })).toString(), 'a real circular')
    await cachedGet(`${base}/ok`, { accept })
    assert.equal(hits.filter((h) => h === '/ok').length, 1, 'the second read comes from the cache')
  } finally {
    server.close()
  }
})

test('a refusal is told apart from a missing page, and is not tried twice', async () => {
  process.chdir(mkdtempSync(`${tmpdir()}/circular-trail-refusal-`))
  const hits: string[] = []
  const server = createServer((req, res) => {
    hits.push(req.url!)
    res.statusCode = req.url === '/teapot' ? 418 : 200
    res.end(req.url === '/bot-check' ? '<script>window["bobcmn"] = "1"</script>' : 'nothing here')
  }).listen(0, '127.0.0.1')
  await new Promise((r) => server.once('listening', r))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const accept = (body: Buffer) => (body.includes('circular') ? null : 'it is not a circular')
  try {
    await assert.rejects(cachedGet(`${base}/teapot`), Blocked)
    await assert.rejects(cachedGet(`${base}/bot-check`, { accept }), Blocked)
    await assert.rejects(cachedGet(`${base}/missing`, { accept }), (e) => !(e instanceof Blocked))
    assert.deepEqual(hits, ['/teapot', '/bot-check', '/missing'])
  } finally {
    server.close()
  }
})

test('a SEBI page gives its text and the other circulars it links to', async () => {
  process.chdir(mkdtempSync(`${tmpdir()}/circular-trail-sebi-`))
  mkdirSync('.cache')
  const at = (kind: string, id: number) => `https://www.sebi.gov.in/legal/${kind}/jan-2012/a_${id}.html`
  const url = at('circulars', 1)
  // the page is put in the cache, so nothing is asked of the network
  writeFileSync(`.cache/${createHash('sha1').update(url).digest('hex')}`, `<h1>A circular</h1>
    <span class='date_value'><h5>Jan 02, 2012</h5></span>
    <div class='cover'><p>See <a href="${at('circulars', 2)}">this</a> and <a href="${url}">itself</a>.</p></section>
    <a href="${at('circulars', 3)}">a link in the page's own frame</a>`)
  const read = await fetchSebi(url)
  assert.deepEqual([read.date, read.linked], ['2012-01-02', [at('circulars', 2)]])
})
