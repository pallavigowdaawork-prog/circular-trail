// What the server, the export and the hosted page must agree on. No Node here: the browser loads it too.
import type { Status } from './store.ts'

/** When the pages in the database were fetched, and the date of the rules they were read with. */
export const SNAPSHOT = { fetched: '2026-12-22', rules: '2026-12-24' }
export const NAMED_STATUSES = ['repealed', 'possibly affected', 'amended'] // these include circulars known by name
const MAX_WORDS = 12

export const wordsOf = (q: string | undefined): string[] => q?.trim().split(/\s+/).slice(0, MAX_WORDS) ?? []

/** The name of a circular's data file: a 64-bit FNV-1a hash of its key, which may be long and hold "/" or ":". */
export function fileOf(key: string): string {
  let hash = 0xcbf29ce484222325n
  for (const byte of new TextEncoder().encode(key)) hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n)
  return `c/${hash.toString(16).padStart(16, '0')}.json`
}

export type IndexRow = [key: string, regulator: 'RBI' | 'SEBI', title: string, date: string | null, refs: string[],
  tracked: 0 | 1, label: string, state: Status['state'], amended: number, unsure: number]
/** data/index.json. Rows are newest first; `unsure` in a row is a place in `notes`, or -1. */
export interface Index {
  featured: string | null; snapshot: typeof SNAPSHOT; notes: NonNullable<Status['unsure']>[]; rows: IndexRow[]
}
