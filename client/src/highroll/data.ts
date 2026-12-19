import { asset } from '../data/api'
import type { HighrollIndex } from './types'

export type { HighrollIndex }

let indexPromise: Promise<HighrollIndex> | null = null

export function fetchHighrollIndex(): Promise<HighrollIndex> {
  indexPromise ??= fetch(asset('data/highroll.json')).then((res) => {
    if (!res.ok) throw new Error(`Failed to load the Highroll index: ${res.status}`)
    return res.json() as Promise<HighrollIndex>
  })
  return indexPromise
}
