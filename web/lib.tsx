import { useEffect, useState, type ReactNode } from 'react'
import type { CircularRow, Status } from '../src/store.ts'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const PAGE = 25
export const show = (iso: string | null): string =>
  iso ? `${Number(iso.slice(8))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}` : 'date not known'
export const pathOf = (c: CircularRow): string => `/c/${encodeURIComponent(c.key)}`

export function go(to: string): void {
  history.pushState(null, '', to)
  window.dispatchEvent(new PopStateEvent('popstate'))
}

export function Link({ to, children, className }: { to: string; children: ReactNode; className?: string }) {
  const click = (e: { preventDefault(): void }) => {
    e.preventDefault()
    go(to)
  }
  return (
    <a href={to} className={className} onClick={click}>
      {children}
    </a>
  )
}

/** There is no such circular, which is not the same as the server being down. */
export class Missing extends Error {
  candidates: { key: string; title: string }[]
  several: boolean // the address fits more than one circular, which is not "no such page"
  constructor(message: string, candidates: { key: string; title: string }[] = [], several = false) {
    super(message)
    this.candidates = candidates
    this.several = several
  }
}

async function api<T>(path: string): Promise<T> {
  const res = await fetch(path)
  if (res.ok) return res.json() as Promise<T>
  const body = (await res.json().catch(() => null)) as ({ error?: string } & Partial<Missing>) | null
  const message = body?.error ?? `${path}: HTTP ${res.status}`
  if (res.status === 404 || res.status === 400) throw new Missing(message, body?.candidates ?? [], body?.several)
  throw new Error(message)
}

export function useApi<T>(path: string | null): { data: T | null; error: Error | null; retry: () => void } {
  const [state, setState] = useState<{ path: string | null; data: T | null; error: Error | null }>({
    path,
    data: null,
    error: null,
  })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!path) return
    let live = true
    api<T>(path).then(
      (data) => live && setState({ path, data, error: null }),
      (error: Error) => live && setState({ path, data: null, error }),
    )
    return () => {
      live = false
    }
  }, [path, attempt])
  const retry = () => setAttempt(attempt + 1)
  return state.path === path ? { ...state, retry } : { data: null, error: null, retry }
}

export function NotFound({ message, candidates = [], several }: Partial<Missing>) {
  return (
    <div className="note" role="alert">
      <h1>{several ? 'Which circular?' : 'No such page'}</h1>
      <p>{message}.</p>
      {candidates.length > 0 && (
        <ul>
          {candidates.map((c) => (
            <li key={c.key}>
              <Link to={`/c/${encodeURIComponent(c.key)}`}>{c.title}</Link>
            </li>
          ))}
        </ul>
      )}
      <p>
        <Link to="/search">Search all circulars</Link>
      </p>
    </div>
  )
}

export function Failure({ error, retry }: { error: Error; retry: () => void }) {
  useEffect(() => {
    document.title = `${error instanceof Missing ? 'Not found' : 'Error'} - circular-trail`
  }, [error])
  if (error instanceof Missing) return <NotFound message={error.message} candidates={error.candidates} several={error.several} />
  return (
    <div className="note" role="alert">
      <p>The page could not be loaded: {error.message}</p>
      <p>
        Check that <code>npm start</code> is still running, then <button onClick={retry}>try again</button>.
      </p>
    </div>
  )
}

/** Why "no repeal found" is not certain, with the official page of each list that could not be read. */
export function Unsure({ status }: { status: Status }) {
  return (
    <span className="small unsure">
      {status.unsure?.note}
      {status.unsure?.lists.map(
        (l) =>
          l.url && (
            <a key={l.url} href={l.url} target="_blank" rel="noreferrer">
              {' '}
              {l.title}
            </a>
          ),
      )}
    </span>
  )
}
