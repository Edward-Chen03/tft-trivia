import type { SetData, SetSelection, SetSummary } from './types'

/** Where this site is, for links back to it. */
export const SITE_URL = window.location.origin + import.meta.env.BASE_URL

/** Resolve a path under public/ against Vite's base URL. Stored dailies also use inline images. */
export function asset(path: string): string {
  if (path.startsWith('data:')) return path
  return `${import.meta.env.BASE_URL}${path.replace(/^\//, '')}`
}

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(asset(path))
  if (!res.ok) throw new Error(`Failed to load ${path}: ${res.status}`)
  return res.json() as Promise<T>
}

let indexPromise: Promise<SetSummary[]> | null = null
const setCache = new Map<string, Promise<SetData>>()

export function fetchSetIndex(): Promise<SetSummary[]> {
  indexPromise ??= getJson<{ sets: SetSummary[] }>('data/sets/index.json').then((d) => d.sets)
  return indexPromise
}

export function fetchSet(id: string): Promise<SetData> {
  let p = setCache.get(id)
  if (!p) {
    p = getJson<SetData>(`data/sets/${id}.json`)
    setCache.set(id, p)
  }
  return p
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "2020-09" -> "Sep 2020" */
export function formatReleased(released: string): string {
  const [y, m] = released.split('-').map(Number)
  return m ? `${MONTHS[m - 1]} ${y}` : String(y)
}

export function describeSelection(selection: SetSelection, sets: SetSummary[]): string {
  if (selection === 'all') return 'All Sets'
  const set = sets.find((s) => s.id === selection)
  return set ? `Set ${set.id}: ${set.name}` : `Set ${selection}`
}
