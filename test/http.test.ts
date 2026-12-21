import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { test } from 'node:test'
import { cachedGet } from '../src/http.ts'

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
