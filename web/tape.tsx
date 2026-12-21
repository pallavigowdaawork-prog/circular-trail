import { useLayoutEffect, useState, type RefObject } from 'react'

export interface Mark {
  y: number
  kind: 'knot' | 'cut' | 'fray' | 'plain' | 'self'
}
export const WIDTH = 80
const MID = 38
const CUT = 34 // half the gap where the tape is cut
const SLANT = 9 // how far one side of a cut end is longer than the other
const FRAY = { before: 12, after: 24 }

/** Where each tape mark sits, measured from the entries' own positions so the tape follows the text. */
export function useMarks(list: RefObject<HTMLElement | null>, deps: unknown[]): { marks: Mark[]; height: number } {
  const [state, setState] = useState<{ marks: Mark[]; height: number }>({ marks: [], height: 0 })
  useLayoutEffect(() => {
    const el = list.current
    if (!el) return
    const measure = () => {
      const top = el.getBoundingClientRect().top
      const marks = [...el.querySelectorAll<HTMLElement>('[data-kind]')].map((n) => ({
        kind: n.dataset.kind as Mark['kind'],
        y: Math.round(n.getBoundingClientRect().top - top),
      }))
      const next = { marks, height: el.offsetHeight }
      setState((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next))
    }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, deps) // eslint-disable-line react-hooks/exhaustive-deps
  return state
}

function Strip({ d, width = 22 }: { d: string; width?: number }) {
  return (
    <>
      <path d={d} fill="none" stroke="var(--tape-edge)" strokeWidth={width + 5} />
      <path d={d} fill="none" stroke="var(--tape)" strokeWidth={width} />
    </>
  )
}

function Knot({ x, y }: { x: number; y: number }) {
  const tails = `M${x - 6} ${y + 8} q-6 14 -16 22 M${x + 6} ${y + 8} q8 12 17 16`
  return (
    <g>
      <Strip d={tails} width={8} />
      <ellipse cx={x} cy={y} rx="21" ry="15" fill="var(--tape)" stroke="var(--tape-edge)" strokeWidth="3" />
      <path
        d={`M${x - 15} ${y - 4}q15 -9 30 0M${x - 16} ${y + 3}q16 8 32 0M${x - 3} ${y - 13}l-3 26`}
        fill="none"
        stroke="var(--tape-edge)"
        strokeWidth="2"
      />
    </g>
  )
}

function Cut({ x, y }: { x: number; y: number }) {
  // both ends are cut on the same slant: the corner of each stub is painted over in the ground colour
  const above = `${x - 16},${y - CUT + 1} ${x + 16},${y - CUT - SLANT} ${x + 16},${y - CUT + 1}`
  const below = `${x - 16},${y + CUT - 1} ${x + 16},${y + CUT - 1} ${x - 16},${y + CUT + SLANT}`
  return (
    <g fill="var(--ground)">
      <polygon points={above} />
      <polygon points={below} />
    </g>
  )
}

function Fray({ x, y }: { x: number; y: number }) {
  const strand = (i: number, from: number, dir: number) => {
    const dx = (i - 3) * 2.2
    const bend = dir * (7 + (i % 3) * 4)
    const tip = [dx * 1.6 + (i % 2 ? 3 : -3), dir * (16 + (i % 4) * 3)]
    return `M${x + (i - 3) * 3.2} ${from}q${dx} ${bend} ${tip[0]} ${tip[1]}`
  }
  const strands = [0, 1, 2, 3, 4, 5, 6].map((i) => [strand(i, y - FRAY.before, 1), strand(i, y + FRAY.after, -1)])
  return (
    <g fill="none" stroke="var(--tape)" strokeWidth="2.2" strokeLinecap="round">
      {strands.flat().map((d, i) => (
        <path key={i} d={d} />
      ))}
    </g>
  )
}

export function Tape({ marks, height }: { marks: Mark[]; height: number }) {
  const points = [{ y: 0, kind: 'plain' }, ...marks, { y: height, kind: 'plain' }].map((m, i) => ({
    ...m,
    x: MID + Math.sin(i * 1.7) * 8,
  }))
  const leaves = (k: string) => (k === 'cut' ? CUT : k === 'fray' ? FRAY.after : 0)
  const arrives = (k: string) => (k === 'cut' ? CUT : k === 'fray' ? FRAY.before : 0)
  const pieces = points.slice(1).map((b, i) => {
    const a = points[i]
    const y0 = a.y + leaves(a.kind)
    const y1 = Math.max(b.y - arrives(b.kind), y0 + 1)
    const k = (y1 - y0) / 2.5
    return { d: `M${a.x} ${y0}C${a.x} ${y0 + k} ${b.x} ${y1 - k} ${b.x} ${y1}`, x: (a.x + b.x) / 2, y: (y0 + y1) / 2 }
  })
  return (
    <svg className="tape" width={WIDTH} height={height} aria-hidden="true">
      {pieces.map((p, i) => (
        <Strip key={i} d={p.d} />
      ))}
      {pieces
        .filter((_, i) => i % 2)
        .map((p, i) => (
          <path key={i} d={`M${p.x - 12} ${p.y - 3}l24 7`} stroke="var(--tape-edge)" strokeWidth="2.5" opacity=".7" />
        ))}
      {points.map((p, i) => {
        if (p.kind === 'knot') return <Knot key={i} x={p.x} y={p.y} />
        if (p.kind === 'cut') return <Cut key={i} x={p.x} y={p.y} />
        if (p.kind === 'fray') return <Fray key={i} x={p.x} y={p.y} />
        if (p.kind !== 'self') return null
        return (
          <circle key={i} cx={p.x} cy={p.y} r="11" fill="var(--paper)" stroke="var(--tape-edge)" strokeWidth="4" />
        )
      })}
    </svg>
  )
}

/** The small flat knot where the tape crosses the file: a square with two short ends. */
export function Tie() {
  const ends = 'M-7 9L-15 25L-5 28L1 11ZM7 9L17 22L26 17L13 5Z'
  return (
    <svg className="tie" width="52" height="40" viewBox="-26 -14 52 40" aria-hidden="true">
      <g fill="var(--tape)" stroke="var(--tape-edge)" strokeWidth="3" strokeLinejoin="round">
        <path d={ends} />
        <rect x="-14" y="-12" width="28" height="24" rx="4" />
      </g>
      <path d="M-8 -6h16M-8 0h16M-8 6h16" stroke="var(--tape-edge)" strokeWidth="1.6" />
    </svg>
  )
}
