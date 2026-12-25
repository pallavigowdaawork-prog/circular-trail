import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Effective } from '../src/extract.ts'
import { DECIDING, shorten } from '../src/quote.ts'
import type { CircularRow, LinkRow } from '../src/store.ts'
import { Failure, HOSTED, Link, PAGE, Snapshot, Unsure, pathOf, show, useApi } from './lib.tsx'
import { Tape, Tie, useMarks, type Mark } from './tape.tsx'

interface Data {
  circular: CircularRow
  text: string | null
  textTruncated: boolean
  changes: LinkRow[]
  changedBy: LinkRow[]
  refersTo: LinkRow[]
  referredToBy: LinkRow[]
  nothingSaid: string
  unheard: number
}

const LIST_FROM = 4 // this many circulars under one sentence are a list: one tape entry, rows folded
const GLANCE = 230 // longer sentences are shortened after the deciding words
const LONG_TITLE = 90 // a title longer than this is set smaller
const KIND: Record<string, Mark['kind']> = { repeals: 'cut', supersedes: 'cut', amends: 'knot', unclear: 'fray' }
// [said of the earlier circular by the one that changed it, said of what this circular changed]
const WORDS: Record<string, [string, string]> = {
  repeals: ['repealed by', 'it repealed'],
  supersedes: ['replaced by', 'it replaced'],
  amends: ['amended by', 'it amended'],
  unclear: ['possibly affected by', 'it may have changed'],
}

/** The stored wording ("rescinded in part", "said to be rescinded earlier") is weaker than the type: use it. */
function verb({ type, manner }: LinkRow, later: boolean): string {
  if (!manner) return WORDS[type]?.[later ? 0 : 1] ?? type
  if (manner.startsWith('said')) return later ? `${manner}, reported by` : `it reports, ${manner}`
  return later ? `${manner} by` : `it ${manner}`
}

function Marked({ text }: { text: string }): ReactNode {
  return text.split(DECIDING).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))
}

function When({ effective }: { effective: Effective[] }) {
  if (!effective.length) return <>Effective date: not stated in the text.</>
  const dates = effective.map((e) => (e.on ? `${show(e.on)} (“${e.when}”)` : e.when))
  return <>Effective: {dates.join('; ')}</>
}

function Slip({
  link,
  page,
  other,
  row = true,
}: {
  link: LinkRow
  page: CircularRow
  other?: CircularRow
  row?: boolean
}) {
  const [all, setAll] = useState(false)
  const glance = shorten(link.sentence, GLANCE)
  return (
    <div className="slip">
      <blockquote>
        <Marked text={all ? link.sentence : glance} />
        {glance !== link.sentence && (
          <button className="plain" onClick={() => setAll(!all)} aria-expanded={all}>
            {all ? 'show less' : 'show all'}
          </button>
        )}
      </blockquote>
      {row && link.row && <p className="small">List row: {link.row}</p>}
      <p className="small">
        <When effective={link.effective} />
        {link.statedIn.id !== page.id && link.statedIn.id !== other?.id && (
          <>
            {' '}
            · said in <Link to={pathOf(link.statedIn)}>{link.statedIn.title}</Link>
          </>
        )}
        {link.statedIn.ocr && ' · from a circular partly read by OCR, may contain mistakes'}
        {link.statedIn.url && (
          <>
            {' '}
            ·{' '}
            <a href={link.statedIn.url} target="_blank" rel="noreferrer">
              official page
            </a>
          </>
        )}
      </p>
    </div>
  )
}

type Pick = (l: LinkRow) => CircularRow

function Listing({ links, pick }: { links: LinkRow[]; pick: Pick }) {
  const [shown, setShown] = useState(PAGE)
  const [text, setText] = useState('')
  const rows = links.filter((l) => `${pick(l).title} ${l.row ?? ''}`.toLowerCase().includes(text.toLowerCase()))
  return (
    <details className="listing">
      <summary>Show the {links.length} circulars</summary>
      <label>
        Narrow the list
        <input
          type="search"
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setShown(PAGE)
          }}
        />
      </label>
      <ol>
        {rows.slice(0, shown).map((l) => (
          <li key={l.id}>
            <Link to={pathOf(pick(l))}>{pick(l).title}</Link>
            {l.row && l.row !== pick(l).title && <span className="small">{l.row}</span>}
          </li>
        ))}
      </ol>
      {!rows.length && <p className="small">No row matches “{text}”.</p>}
      {rows.length > shown && (
        <button className="plain" onClick={() => setShown(shown + PAGE)}>
          Show {Math.min(PAGE, rows.length - shown)} more of {rows.length - shown}
        </button>
      )}
    </details>
  )
}

function Entry({ group, pick, page, later }: { group: LinkRow[]; pick: Pick; page: CircularRow; later: boolean }) {
  const link = group[0]
  const other = pick(link)
  const list = group.length >= LIST_FROM
  return (
    <li className="entry">
      <span className="node" data-kind={KIND[link.type] ?? 'knot'} />
      <p className="what">{verb(link, later)}</p>
      <h3>
        {list ? `${group.length} circulars named in one notice` : <Link to={pathOf(other)}>{other.title}</Link>}
      </h3>
      <p className="when">
        {show(list ? link.statedIn.date : other.date)} · {list ? link.statedIn.regulator : other.regulator}
        {!list &&
          !other.tracked &&
          (other.date ? ' · named only, date as given in the citing text' : ' · named only')}
      </p>
      <Slip link={link} page={page} other={list ? undefined : other} row={!list} />
      {list && <Listing links={group} pick={pick} />}
    </li>
  )
}

function Stretch({ links, pick, page, later }: { links: LinkRow[]; pick: Pick; page: CircularRow; later: boolean }) {
  const groups = new Map<string, LinkRow[]>()
  // one sentence can remove some rows and only report others, so the wording is part of the group
  const key = (l: LinkRow) => `${l.type} ${l.manner} ${l.sentence}`
  const newest = [...links].sort((a, b) => (pick(b).date ?? '').localeCompare(pick(a).date ?? ''))
  for (const l of newest) groups.set(key(l), [...(groups.get(key(l)) ?? []), l])
  // a long list stands at the date of the notice that gives it, a single entry at the circular's own
  const dateOf = (group: LinkRow[]) => (group.length >= LIST_FROM ? group[0].statedIn.date : pick(group[0]).date)
  let year = ''
  return [...groups.values()].sort((a, b) => (dateOf(b) ?? '').localeCompare(dateOf(a) ?? '')).map((group) => {
    const date = dateOf(group)
    const heading = date?.slice(0, 4) ?? 'date not known'
    const marker = heading !== year && (
      <li className="year" key={`y${group[0].id}`}>
        <span className="node" data-kind="plain" />
        {heading}
      </li>
    )
    year = heading
    return [marker, <Entry key={group[0].id} group={group} pick={pick} page={page} later={later} />]
  })
}

function Sheet({ c, unheard }: { c: CircularRow; unheard: number }) {
  return (
    <section className="sheet" aria-label="The circular">
      <div className="band down" />
      <div className="band" />
      <Tie />
      <div className="tag">
        <b>{show(c.date)}</b>
        <span>
          {c.regulator} {c.kind ?? 'named only'}
        </span>
      </div>
      <h1 className={c.title.length > LONG_TITLE ? 'long' : undefined}>{c.title}</h1>
      {c.tracked && c.refs.length > 0 && <p className="refs">{c.refs.join(' · ')}</p>}
      <p className="stamp" data-state={c.status?.state}>
        {(c.status?.label ?? '').split('; ').map((part, i, all) => (
          <span key={i}>
            {part}
            {i < all.length - 1 && (
              <>
                ;<br className="br" />{' '}
              </>
            )}
          </span>
        ))}
      </p>
      {c.status?.unsure && <Unsure status={c.status} />}
      {HOSTED && (
        <p className="small snapshot">
          <Snapshot />
        </p>
      )}
      <p className="small">
        Status according to the circulars read here only. {unheard.toLocaleString('en-IN')} others are known only
        by name or have no readable text: what they repeal is not counted.
      </p>
      {c.url && (
        <p>
          <a href={c.url} target="_blank" rel="noreferrer">
            Official page
          </a>
        </p>
      )}
      {c.ocr && <p className="small">Some pages were scans, read by OCR: that text may contain mistakes.</p>}
      {c.unreadList && <p className="small">This circular names a list of circulars that could not be read.</p>}
      {!c.hasText && (
        <p className="small">
          {c.tracked
            ? 'No readable text could be taken from this circular (often a scanned PDF).'
            : 'Known only by name, from the circulars that mention it.'}
        </p>
      )}
    </section>
  )
}

function Mentions({ title, links, pick }: { title: string; links: LinkRow[]; pick: Pick }) {
  const [shown, setShown] = useState(PAGE)
  if (!links.length) return null
  return (
    <details className="quiet">
      <summary>
        {title} ({links.length})
      </summary>
      <ul>
        {links.slice(0, shown).map((l) => (
          <li key={l.id}>
            <Link to={pathOf(pick(l))}>{pick(l).title}</Link>
            <span className="small">“{l.sentence}”</span>
          </li>
        ))}
      </ul>
      {links.length > shown && (
        <button className="plain" onClick={() => setShown(shown + PAGE)}>
          Show more
        </button>
      )}
    </details>
  )
}

export function Trail({ id }: { id: string }) {
  const { data, error, retry } = useApi<Data>(`/api/circulars/${encodeURIComponent(id)}`)
  const list = useRef<HTMLOListElement>(null)
  const { marks, height } = useMarks(list, [data])
  useEffect(() => {
    if (data) document.title = `${data.circular.title} - circular-trail`
  }, [data])
  if (error) return <Failure error={error} retry={retry} />
  if (!data) return <p className="note">Loading the circular…</p>
  const c = data.circular
  const pick: Pick = (l) => (l.from.id === c.id ? l.to : l.from)
  return (
    <article className="desk">
      <Sheet c={c} unheard={data.unheard} />
      <div className="trail">
        <div className="run">
          <Tape marks={marks} height={height} />
          <ol ref={list}>
            {!data.changedBy.length && (
              <li className="quiet">Nothing tracked here repeals, replaces or amends it.</li>
            )}
            <Stretch links={data.changedBy} pick={pick} page={c} later />
            <li className="self">
              <span className="node" data-kind="self" />
              <b>This circular</b> · {show(c.date)}
            </li>
            <Stretch links={data.changes} pick={pick} page={c} later={false} />
            {!data.changes.length && <li className="quiet">{data.nothingSaid}</li>}
          </ol>
        </div>
        <Mentions title="Circulars that only refer to it" links={data.referredToBy} pick={(l) => l.from} />
        <Mentions title="Circulars it only refers to" links={data.refersTo} pick={(l) => l.to} />
        {data.text && (
          <details className="quiet">
            <summary>Full text{data.textTruncated && ' (first part only)'}</summary>
            <pre>{data.text}</pre>
          </details>
        )}
      </div>
    </article>
  )
}
