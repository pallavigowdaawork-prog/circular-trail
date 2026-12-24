import { extractLinks as pdfLinks, extractText, getDocumentProxy } from 'unpdf'
import { cachedGet } from './http.ts'
import { findDates } from './dates.ts'
import { findRefs } from './extract.ts'
import { decodeEntities, htmlToText, OCR_MARK, tidy } from './html.ts'
import { readScans } from './ocr.ts'

export type Regulator = 'RBI' | 'SEBI'

export interface SourceCircular {
  regulator: Regulator
  url: string
  title: string
  date: string // ISO yyyy-mm-dd
  refs: string[] // the regulator's own reference numbers
  kind: string
  linked?: string[] // other SEBI circulars this one links to
  text: string // plain text with anchors kept as hreflabel
}

export const NO_RBI_PAGE = 'it is not an RBI notification page'
const RBI_PAGE = 'https://www.rbi.org.in/scripts/NotificationUser.aspx?Id='
const SEBI_LISTING = 'https://www.sebi.gov.in/sebiweb/home/HomeAction.do?doListing=yes&sid=1'
const OWN_REFERENCE_REACH = 300 // a master circular states its own number in the first line of its PDF
const SEBI_KINDS = /sebi\.gov\.in\/legal\/(circulars|master-circulars|regulations)\/[^"'<>\s]+\.html/g
const SEBI_SITEMAP = 'https://www.sebi.gov.in/sitemap.xml'
const HOUR_MS = 3_600_000
const MIN_PAGE_LETTERS = 20 // fewer than this and the page has no text layer to speak of
const mustContain = (marker: string, what: string) => (body: Buffer): string | null =>
  body.includes(marker) ? null : `it is not ${what} (blocked, removed or empty?)`

/** The newest notification IDs in RBI's feed, with the day each was published. */
export async function rbiFeed(): Promise<Map<number, string>> {
  const feed = await cachedGet('https://rbi.org.in/notifications_rss.xml',
    { maxAgeMs: HOUR_MS, accept: mustContain('NotificationUser.aspx', 'the RBI notifications feed') })
  const xml = feed.toString('utf-8')
  const item = /NotificationUser\.aspx\?Id=(\d+)[\s\S]*?<pubDate>\w+, (\d{1,2} \w+ \d{4})/g
  const items = new Map([...xml.matchAll(item)].map((m) => [Number(m[1]), findDates(m[2])[0]?.iso ?? '']))
  if (!items.size) throw new Error('RBI notifications feed had no items')
  return items
}

export const rbiUrl = (id: number): string => `${RBI_PAGE}${id}&Mode=0`

/** Removes until nothing is left to remove: taking one tag out can join the halves of another. */
function without(html: string, tag: RegExp): string {
  const less = html.replace(tag, '')
  return less === html ? html : without(less, tag)
}

/** `published` is the feed's date, needed only for a page that carries no text at all, just a PDF. */
export async function fetchRbi(id: number, maxAgeMs = Infinity, published?: string): Promise<SourceCircular> {
  const accept = (body: Buffer) => (body.includes('tablecontent2') ? null : `${NO_RBI_PAGE} (removed or never used?)`)
  const page = await cachedGet(rbiUrl(id), { maxAgeMs, accept })
  const html = page.toString('utf-8')
  const body = html.match(/<tr class="tablecontent2">([\s\S]*?)<\/table>\s*<\/div>/)?.[1]
    ?? html.match(/<tr class="tablecontent2">([\s\S]*)/)?.[1]
  const title = html.match(/<td align="center" class="tableheader"><b>([\s\S]*?)<\/b>/)?.[1]
  if (!body || !title) throw new Error(`RBI Id=${id}: page has no notification body`)
  const text = htmlToText(body)
  const issued = findDates(text)[0]
  // text without a date means the page changed shape, and that must not be hidden as "unreadable"
  const date = issued?.iso ?? (text.trim() ? undefined : published)
  if (!date) throw new Error(`RBI Id=${id}: no date found`)
  const refs = issued ? findRefs(text.slice(0, issued.index) || text.slice(0, 600)) : []
  // a title that is a link is followed by notes about other circulars: "[superseded by X]", "(Supersedes Y)"
  const own = /^\s*<a\b[^>]*>([\s\S]*?)<\/a>/.exec(title)?.[1]
  const name = (own === undefined ? without(title, /<[^>]+>[^<]*<\/[^>]+>/g)
    : without(without(own, /<sup[\s\S]*?<\/sup>/g), /<[^>]+>/g)).replace(/\(Updated as on[^)]*\)|\(\s*\)/g, '')
  const circular = { regulator: 'RBI' as const, url: rbiUrl(id), title: tidy(decodeEntities(name)), date }
  return { ...circular, refs, kind: 'notification', text }
}

const sebiUrls = (s: string): string[] =>
  [...s.matchAll(SEBI_KINDS)].map((m) => 'https://www.' + m[0])

/** Every circular, master circular and regulation in SEBI's sitemap, which reaches years further back. */
export async function sebiSitemapUrls(): Promise<string[]> {
  const got = await cachedGet(SEBI_SITEMAP, { maxAgeMs: HOUR_MS, accept: mustContain('<urlset', 'a sitemap') })
  return sebiUrls(got.toString('utf-8'))
}

/** Newest circulars first (listing page one plus the RSS), then master circulars, which fill the rest. */
export async function sebiCircularUrls(): Promise<string[]> {
  const pages = [`${SEBI_LISTING}&ssid=7&smid=0`, 'https://www.sebi.gov.in/sebirss.xml',
    `${SEBI_LISTING}&ssid=6&smid=0`]
  const found = new Set<string>()
  for (const page of pages) {
    const accept = mustContain('sebi.gov.in/legal/', 'a SEBI listing')
    const got = await cachedGet(page, { maxAgeMs: HOUR_MS, accept })
    for (const url of sebiUrls(got.toString('utf-8'))) found.add(url)
  }
  return [...found]
}

export async function fetchSebi(url: string, maxAgeMs = Infinity): Promise<SourceCircular> {
  const page = await cachedGet(url, { maxAgeMs, accept: mustContain('date_value', 'a SEBI circular page') })
  const html = page.toString('utf-8')
  const title = html.match(/<h1>([\s\S]*?)<\/h1>/)?.[1]
  const date = findDates(html.match(/class='date_value'><h5>(.*?)<\/h5>/)?.[1] ?? '')[0]?.iso
  const number = html.match(/Circular No\.:\s*<\/span>\s*<span>(.*?)<\/span>/)?.[1]
  const pdf = html.match(/<iframe src='[^']*file=([^']+\.pdf)'/i)?.[1]
  if (!title || !date) throw new Error(`SEBI ${url}: no title or date on page`)
  const cover = html.match(/<div class='cover'>([\s\S]*?)<\/section>/)?.[1] ?? ''
  const read = pdf ? await readPdf(new URL(pdf, url).href) : { text: htmlToText(cover), links: [] }
  const links = read.links
  const text = legible(read.text, tidy(decodeEntities(title)), date) ? read.text : ''
  const linked = sebiUrls([cover, ...links].join(' ')).filter((u) => u !== url && !u.includes('/regulations/'))
  const kind = url.match(/\/legal\/([\w-]+)\//)![1].replace(/s$/, '').replace('-', ' ')
  const refs = number ? [tidy(number)] : findRefs(text.slice(0, OWN_REFERENCE_REACH)).slice(0, 1)
  return { regulator: 'SEBI', url, title: tidy(decodeEntities(title.replace(/<[^>]*>/g, ' '))), date, refs, kind, text, linked }
}

/** A PDF's text can come out as noise: then it holds neither the date on the page nor most of the title's words. */
function legible(text: string, title: string, date: string): boolean {
  const words = title.toLowerCase().match(/[a-z]{4,}/g) ?? []
  const body = text.toLowerCase()
  return words.filter((w) => body.includes(w)).length >= words.length * 0.8 || findDates(text).some((d) => d.iso === date)
}

const ITEM_START = new RegExp(String.raw`^(?:\d+(?:\.\d+)*\.\s|\d+\s?[A-Z]|\(?[a-zA-Z0-9ivx]{1,4}\)\s`
  + String.raw`|[•\-–]\s|Annex|Subject|Ref|Sub:|To,|Dear)`)

/** PDF text arrives hard-wrapped: join wrapped lines into sentences, but keep numbered items and rows apart. */
async function readPdf(url: string): Promise<{ text: string; links: string[] }> {
  const isPdf = (b: Buffer) => (b.subarray(0, 5).toString() === '%PDF-' ? null : 'it is not a PDF')
  const bytes = await cachedGet(url, { accept: isPdf })
  const pdf = await getDocumentProxy(new Uint8Array(bytes))
  const { text: pages } = await extractText(pdf)
  const blank = pages.flatMap((p, i) => (p.replace(/\s/g, '').length < MIN_PAGE_LETTERS ? [i + 1] : []))
  const scanned = await readScans(pdf, blank)
  const out: string[] = []
  let marked = false
  for (const [i, page] of pages.entries()) {
    const mark = scanned.has(i + 1) ? OCR_MARK : ''
    const lines = (scanned.get(i + 1) ?? page).replace(/[^\S\n]+/g, ' ').split('\n').map((l) => l.trim())
    for (const line of lines.filter((l) => l && !/^Page \d+ of \d+$/.test(l))) {
      const startsItem = ITEM_START.test(line) || marked !== !!mark
      if (out.length && !startsItem && !/[.;:?]$/.test(out.at(-1)!)) out[out.length - 1] += ' ' + line
      else out.push(mark + line)
      marked = !!mark
    }
  }
  return { text: out.join('\n').replace(/(\w)- (\w)/g, '$1-$2'), links: (await pdfLinks(pdf)).links.flat() }
}
