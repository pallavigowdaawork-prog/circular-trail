import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deflateSync } from 'node:zlib'
import { getDocumentProxy } from 'unpdf'
import { readScans } from '../src/ocr.ts'

// 5 by 7 letters, each row five bits: enough to draw a "scan" without keeping a picture in the repository
const FONT: Record<string, number[]> = {
  A: [14, 17, 17, 31, 17, 17, 17], C: [14, 17, 16, 16, 16, 17, 14], D: [30, 17, 17, 17, 17, 17, 30],
  E: [31, 16, 16, 30, 16, 16, 31], L: [16, 16, 16, 16, 16, 16, 31], P: [30, 17, 17, 30, 16, 16, 16],
  R: [30, 17, 17, 30, 20, 18, 17], T: [31, 4, 4, 4, 4, 4, 4], O: [14, 17, 17, 17, 17, 17, 14],
  N: [17, 25, 21, 19, 17, 17, 17],
}
const SIZE = 700
const DOT = 5

/** A one-page PDF whose only content is a grey picture with the words drawn on it in round dots. */
function scanned(lines: string[]): Uint8Array {
  const pixels = Buffer.alloc(SIZE * SIZE, 255)
  // each dot is a disc a little wider than its cell, so the strokes join as printed ones do
  const dot = (left: number, top: number) => {
    for (let dy = -DOT; dy < DOT * 2; dy++) {
      for (let dx = -DOT; dx < DOT * 2; dx++) {
        if (Math.hypot(dx - DOT / 2, dy - DOT / 2) <= DOT * 0.75) pixels[(top + dy) * SIZE + left + dx] = 0
      }
    }
  }
  lines.forEach((line, row) => [...line].forEach((letter, column) => FONT[letter].forEach((bits, y) => {
    for (let x = 0; x < 5; x++) {
      if (bits & (16 >> x)) dot(40 + column * 6 * DOT + x * DOT, 80 + row * 9 * DOT + y * DOT)
    }
  })))
  const image = deflateSync(pixels)
  const paint = `q ${SIZE} 0 0 ${SIZE} 0 0 cm /I Do Q`
  const objects: (string | Buffer)[] = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${SIZE} ${SIZE}] /Resources << /XObject << /I 4 0 R >> >> /Contents 5 0 R >>`,
    Buffer.concat([Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${SIZE} /Height ${SIZE} /ColorSpace /DeviceGray `
      + `/BitsPerComponent 8 /Filter /FlateDecode /Length ${image.length} >>\nstream\n`), image, Buffer.from('\nendstream')]),
    `<< /Length ${paint.length} >>\nstream\n${paint}\nendstream`,
  ]
  const parts = [Buffer.from('%PDF-1.4\n')]
  const offsets: number[] = []
  let length = parts[0].length
  objects.forEach((o, i) => {
    offsets.push(length)
    parts.push(Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), Buffer.from(o), Buffer.from('\nendobj\n')]))
    length += parts.at(-1)!.length
  })
  const table = offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')
  parts.push(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${table}`
    + `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${length}\n%%EOF\n`))
  return new Uint8Array(Buffer.concat(parts))
}

test('a page that is only a picture is read by OCR, offline', async () => {
  const pdf = await getDocumentProxy(scanned(['CARPET', 'REPEALED']))
  const read = await readScans(pdf, [1])
  assert.match(read.get(1) ?? '', /CARPET\s+REPEALED/)
})
