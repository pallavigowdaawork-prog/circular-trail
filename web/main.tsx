import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Failure, HOSTED, Link, NotFound, REPOSITORY, Snapshot, href, readAddress, useApi } from './lib.tsx'
import { Search, SearchBox } from './search.tsx'
import { Trail } from './trail.tsx'
import './style.css'

function decode(part: string): string | null {
  try {
    return decodeURIComponent(part)
  } catch {
    return null
  }
}

function Home() {
  const { data, error, retry } = useApi<{ key: string | null }>('/api/featured')
  useEffect(() => {
    if (data?.key) history.replaceState(null, '', href(`/c/${encodeURIComponent(data.key)}`))
  }, [data])
  if (error) return <Failure error={error} retry={retry} />
  if (data && !data.key)
    return (
      <p className="note">
        No circulars yet: run <code>npm run update</code>, then reload.
      </p>
    )
  return data?.key ? <Trail id={data.key} /> : <p className="note">Loading…</p>
}

function Header({ q }: { q: string }) {
  return (
    <header>
      <div className="bar">
        <Link to="/" className="mark">
          circular-trail <span>unofficial</span>
        </Link>
        <SearchBox q={q} />
      </div>
      <p className="lede">
        <span className="wide">
          Follow what each RBI or SEBI circular repealed, replaced or amended, with the sentence that says so.
          Machine-read from the public texts, not checked by a person, not legal advice.
        </span>
        <span className="narrow">
          What each RBI or SEBI circular changed, with the sentence. Unchecked, not legal advice.
        </span>
      </p>
    </header>
  )
}

function App() {
  const [where, setWhere] = useState(readAddress)
  const [visit, setVisit] = useState(0) // each navigation reads the address afresh, so Back restores filters
  useEffect(() => {
    const onNav = () => {
      setVisit((v) => v + 1)
      setWhere(readAddress())
      window.scrollTo(0, 0)
    }
    window.addEventListener('popstate', onNav)
    return () => window.removeEventListener('popstate', onNav)
  }, [])
  useEffect(() => {
    const { path } = where
    const asked = new URLSearchParams(where.search).get('q')
    const page = path === '/search' ? `${asked ? `Search: ${asked}` : 'All circulars'} - ` : ''
    const known = path === '/' || path === '/search' || path.startsWith('/c/')
    document.title = `${known ? page : 'Not found - '}circular-trail`
  }, [where])
  const detail = where.path.match(/^\/c\/(.+)$/)
  const q = new URLSearchParams(where.search).get('q') ?? ''
  const id = detail && decode(detail[1])
  return (
    <>
      <Header q={where.path === '/search' ? q : ''} />
      <main>
        {where.path === '/search' ? (
          <Search key={visit} />
        ) : id ? (
          <Trail key={id} id={id} />
        ) : where.path === '/' ? (
          <Home />
        ) : (
          <NotFound message="That address is not a page here" />
        )}
      </main>
      <footer>
        Unofficial. Not affiliated with the RBI or SEBI. Not legal advice: read the quoted sentence and the official
        page before relying on anything here.{' '}
        {HOSTED ? (
          <>
            <Snapshot /> <a href={REPOSITORY}>How this copy is made</a>
          </>
        ) : (
          <a href="/feed.xml">RSS of new changes</a>
        )}
      </footer>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
