// Reads the scanned pages of a PDF. The engine and its English data come with npm: nothing is fetched at run time.
import { createRequire } from 'node:module'
import { createWorker } from 'tesseract.js'
import { extractImages, type getDocumentProxy } from 'unpdf'

const english = createRequire(import.meta.url)('@tesseract.js-data/eng') as { langPath: string }
const PAGE_PIXELS = 600 // a picture narrower or lower than this is a logo or a stamp, not a scanned page
const PIXELS_AT = 54 + 256 * 4 // after a BMP's header and its table of 256 greys

/** The engine takes picture files, not raw pixels. In grey, so that a sharp scan still fits what it accepts. */
function bmp(data: ArrayLike<number>, width: number, height: number): Buffer {
  const channels = data.length / (width * height)
  const green = channels < 3 ? 0 : 1 // green stands for the grey of a page well enough
  const row = Math.ceil(width / 4) * 4
  const out = Buffer.alloc(PIXELS_AT + row * height)
  out.write('BM')
  out.writeUInt32LE(out.length, 2)
  out.writeUInt32LE(PIXELS_AT, 10)
  out.writeUInt32LE(40, 14)
  out.writeInt32LE(width, 18)
  out.writeInt32LE(-height, 22) // negative: the first row is the top one
  out.writeUInt16LE(1, 26)
  out.writeUInt16LE(8, 28)
  for (let shade = 0; shade < 256; shade++) out.fill(shade, 54 + shade * 4, 57 + shade * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) out[PIXELS_AT + y * row + x] = data[(y * width + x) * channels + green]
  }
  return out
}

/** The words on each of these pages that is a picture of a page; the others are left out. */
export async function readScans(pdf: Awaited<ReturnType<typeof getDocumentProxy>>, pages: number[]):
    Promise<Map<number, string>> {
  const found = new Map<number, string>()
  if (!pages.length) return found
  // (without a handler of our own the engine throws where nothing can catch it)
  const worker = await createWorker('eng', 1,
    { langPath: english.langPath, cacheMethod: 'none', errorHandler: () => {} })
  try {
    for (const page of pages) {
      const scans = (await extractImages(pdf, page))
        .filter((i) => Math.min(i.width, i.height) >= PAGE_PIXELS)
      let text = ''
      try {
        for (const i of scans) text += (await worker.recognize(bmp(i.data, i.width, i.height))).data.text
      } catch (err) {
        console.warn(`WARNING: page ${page} could not be read by OCR, ${scans[0].width}x${scans[0].height}: ${err}`)
      }
      if (text.trim()) found.set(page, text)
    }
  } finally {
    await worker.terminate()
  }
  return found
}
