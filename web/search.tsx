import { useEffect, useState } from 'react'
import type { CircularRow } from '../src/store.ts'
import {
  Failure, HOSTED, Link, PAGE, REPOSITORY, Unsure, go, href, pathOf, readAddress, show, useApi,
} from './lib.tsx'

const STATUSES: [string, string][] = [
  ['', 'Any status'],
  ['no repeal found', 'No repeal found'],
  ['repealed', 'Repealed'],
  ['possibly affected', 'Possibly affected'],
  ['amended', 'Amended'],
]
const MIN_LETTERS = 2
const WAIT_MS = 150

/** The search field of the header, with suggestions that work from the keyboard (arrows, Enter, Escape). */
export function SearchBox({ q }: { q: string }) {
  const [text, setText] = useState(q)
  const [typed, setTyped] = useState('')
  const [at, setAt] = useState(-1)
  const [open, setOpen] = useState(false)
  useEffect(() => setText(q), [q])
  useEffect(() => {
    const t = setTimeout(() => setTyped(text.trim().length >= MIN_LETTERS ? text.trim() : ''), WAIT_MS)
    return () => clearTimeout(t)
  }, [text])
  const found = useApi<{ items: CircularRow[] }>(
    typed ? `/api/circulars?q=${encodeURIComponent(typed)}&limit=6` : null,
  )
  const items = typed ? (found.data?.items ?? []) : []
  const shown = open && typed !== ''
  const submit = (e: { preventDefault(): void }) => {
    e.preventDefault()
    setOpen(false)
    if (at >= 0 && items[at]) go(pathOf(items[at]))
    else go(`/search?q=${encodeURIComponent(text)}`)
  }
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && shown) {
      e.preventDefault() // the browser would also empty the box
      setOpen(false)
      setAt(-1)
    }
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    e.preventDefault()
    setOpen(true)
    const slots = items.length + 1 // the extra slot is the text box itself
    setAt(((at + 1 + step + slots) % slots) - 1)
  }
  return (
    <form onSubmit={submit} role="search">
      <label htmlFor="q">Find a circular</label>
      <input
        id="q"
        type="search"
        value={text}
        autoComplete="off"
        role="combobox"
        aria-expanded={shown}
        aria-controls="suggestions"
        aria-autocomplete="list"
        aria-activedescendant={shown && at >= 0 ? `s${at}` : undefined}
        placeholder={HOSTED ? 'title or reference number' : 'title, reference number or words in the text'}
        onChange={(e) => {
          setText(e.target.value)
          setAt(-1)
          setOpen(true)
        }}
        onKeyDown={keys}
        onBlur={() => setOpen(false)}
      />
      <button>Search</button>
      <ul id="suggestions" role="listbox" hidden={!shown}>
        {found.error && <li className="small">Suggestions are not available: {found.error.message}</li>}
        {shown && !found.error && found.data && !items.length && <li className="small">Nothing matches yet.</li>}
        {items.map((c, i) => (
          <li key={c.id} id={`s${i}`} role="option" aria-selected={i === at} onMouseDown={() => go(pathOf(c))}>
            <b>{c.title}</b>
            <span className="small">
              {c.regulator} · {show(c.date)}
            </span>
          </li>
        ))}
      </ul>
    </form>
  )
}

export function Search() {
  const params = new URLSearchParams(readAddress().search)
  const [regulator, setRegulator] = useState(params.get('regulator') ?? '')
  const [status, setStatus] = useState(params.get('status') ?? '')
  const [named, setNamed] = useState(params.get('named') === '1')
  const [limit, setLimit] = useState(PAGE)
  const q = params.get('q') ?? ''
  const query = new URLSearchParams({ q, regulator, status, named: named ? '1' : '0' }).toString()
  useEffect(() => {
    history.replaceState(null, '', href(`/search?${query}`))
  }, [query])
  const { data, error, retry } = useApi<{ total: number; items: CircularRow[]; namedOnly: number }>(
    `/api/circulars?${query}&limit=${limit}`,
  )
  const change =
    <V,>(set: (v: V) => void) =>
    (v: V) => {
      set(v)
      setLimit(PAGE)
    }
  return (
    <section className="index">
      <h1>{q ? <>Circulars matching “{q}”</> : 'All circulars'}</h1>
      <div className="filters">
        <label>
          Regulator
          <select value={regulator} onChange={(e) => change(setRegulator)(e.target.value)}>
            <option value="">Both</option>
            <option>RBI</option>
            <option>SEBI</option>
          </select>
        </label>
        <label>
          Status
          <select value={status} onChange={(e) => change(setStatus)(e.target.value)}>
            {STATUSES.map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="check">
          <input type="checkbox" checked={named} onChange={(e) => change(setNamed)(e.target.checked)} />
          Include circulars known only by name
        </label>
      </div>
      {error && <Failure error={error} retry={retry} />}
      {!data && !error && <p className="note">Searching…</p>}
      {data && !data.total && (
        <div className="note">
          <p>No circular matches{q && <> “{q}”</>} with these filters.</p>
          <p>
            Try a reference number such as <code>DOR.CRE.REC.225/07-03-006/2025-26</code>, fewer words
            {!named && (
              <>
                , or{' '}
                <button className="plain" onClick={() => change(setNamed)(true)}>
                  include circulars known only by name
                </button>
              </>
            )}
            .
          </p>
          {HOSTED && (
            <p>
              This copy searches titles and reference numbers only. Words inside the texts are searched only in the{' '}
              <a href={REPOSITORY}>copy you run yourself</a>.
            </p>
          )}
        </div>
      )}
      {data && data.total > 0 && (
        <p className="small">
          {data.total} found{data.items.length < data.total && `, showing ${data.items.length}`}
          {HOSTED && q && (
            <>
              {' '}
              by title and reference number. Words inside the texts are searched only in the{' '}
              <a href={REPOSITORY}>copy you run yourself</a>.
            </>
          )}
        </p>
      )}
      {data && data.total > 0 && data.namedOnly > 0 && (
        <p className="small">
          {data.namedOnly} more match but are known only by name.{' '}
          <button className="plain" onClick={() => change(setNamed)(true)}>
            Include them
          </button>
        </p>
      )}
      <ol className="files">
        {data?.items.map((c) => (
          <li key={c.id}>
            <Link to={pathOf(c)}>{c.title}</Link>
            <span className="small">
              {c.regulator} · {show(c.date)}
              {c.refs[0] && <> · {c.refs[0]}</>}
            </span>
            <span className="state">
              {c.status?.label}
              {!c.tracked && ' · named only'}
            </span>
            {c.status?.unsure && <Unsure status={c.status} />}
          </li>
        ))}
      </ol>
      {data && data.items.length < data.total && <button onClick={() => setLimit(limit + PAGE)}>Show more</button>}
    </section>
  )
}
