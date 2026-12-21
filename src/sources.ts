import { extractText, getDocumentProxy } from 'unpdf'
import { cachedGet } from './http.ts'
import { findDates } from './dates.ts'
import { findRefs } from './extract.ts'
import { decodeEntities, htmlToText, tidy } from './html.ts'

export type Regulator = 'RBI' | 'SEBI'

export interface SourceCircular {
  regulator: Regulator
  url: string
  title: string
  date: string // ISO yyyy-mm-dd
  refs: string[] // the regulator's own reference numbers
  kind: string
  text: string // plain text with anchors kept as hreflabel
}

const RBI_PAGE = 'https://www.rbi.org.in/scripts/NotificationUser.aspx?Id='
const SEBI_LISTING = 'https://www.sebi.gov.in/sebiweb/home/HomeAction.do?doListing=yes&sid=1'
const OWN_REFERENCE_REACH = 300 // a master circular states its own number in the first line of its PDF
const SEBI_KINDS = /sebi\.gov\.in\/legal\/(circulars|master-circulars|regulations)\/[^"'<>\s]+\.html/g
const HOUR_MS = 3_600_000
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

/** `published` is the feed's date, needed only for a page that carries no text at all, just a PDF. */
export async function fetchRbi(id: number, maxAgeMs = Infinity, published?: string): Promise<SourceCircular> {
  const accept = mustContain('tablecontent2', 'an RBI notification page')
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
  const name = title.replace(/<[^>]+>[^<]*<\/[^>]+>|\(Updated as on[^)]*\)/g, '')
  const circular = { regulator: 'RBI' as const, url: rbiUrl(id), title: tidy(decodeEntities(name)), date }
  return { ...circular, refs, kind: 'notification', text }
}

/** Newest circulars first (listing page one plus the RSS), then master circulars, which fill the rest. */
export async function sebiCircularUrls(): Promise<string[]> {
  const pages = [`${SEBI_LISTING}&ssid=7&smid=0`, 'https://www.sebi.gov.in/sebirss.xml',
    `${SEBI_LISTING}&ssid=6&smid=0`]
  const found = new Set<string>()
  for (const page of pages) {
    const accept = mustContain('sebi.gov.in/legal/', 'a SEBI listing')
    const got = await cachedGet(page, { maxAgeMs: HOUR_MS, accept })
    for (const m of got.toString('utf-8').matchAll(SEBI_KINDS)) {
      found.add('https://www.' + m[0].replace(/^.*?sebi\.gov\.in/, 'sebi.gov.in'))
    }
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
  const text = pdf ? await pdfText(pdf) : htmlToText(html.match(/<div class='cover'>([\s\S]*?)<\/section>/)?.[1] ?? '')
  const kind = url.match(/\/legal\/([\w-]+)\//)![1].replace(/s$/, '').replace('-', ' ')
  const refs = number ? [tidy(number)] : findRefs(text.slice(0, OWN_REFERENCE_REACH)).slice(0, 1)
  return { regulator: 'SEBI', url, title: tidy(decodeEntities(title.replace(/<[^>]*>/g, ' '))), date, refs, kind, text }
}

const ITEM_START = new RegExp(String.raw`^(?:\d+(?:\.\d+)*\.\s|\d+\s?[A-Z]|\(?[a-zA-Z0-9ivx]{1,4}\)\s`
  + String.raw`|[•\-–]\s|Annex|Subject|Ref|Sub:|To,|Dear)`)

/** PDF text arrives hard-wrapped: join wrapped lines into sentences, but keep numbered items and rows apart. */
async function pdfText(url: string): Promise<string> {
  const isPdf = (b: Buffer) => (b.subarray(0, 5).toString() === '%PDF-' ? null : 'it is not a PDF')
  const bytes = await cachedGet(url, { accept: isPdf })
  const pdf = await getDocumentProxy(new Uint8Array(bytes))
  const { text } = await extractText(pdf, { mergePages: true })
  const out: string[] = []
  for (const line of text.split('\n').map((l) => l.trim()).filter((l) => l && !/^Page \d+ of \d+$/.test(l))) {
    const startsItem = ITEM_START.test(line)
    if (out.length && !startsItem && !/[.;:?]$/.test(out.at(-1)!)) out[out.length - 1] += ' ' + line
    else out.push(line)
  }
  return out.join('\n').replace(/(\w)- (\w)/g, '$1-$2')
}
