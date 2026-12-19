import { useEffect, useState } from 'react'
import type { GameId } from '../game/play'
import type { DayResult } from '../game/stats'
import { fetchResults } from './play'

/** The player's history in both games. */
export function useResults() {
  const [results, setResults] = useState<Record<GameId, DayResult[]> | null>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    let cancelled = false
    Promise.all([fetchResults('highroll'), fetchResults('tftordle')]).then(
      ([highroll, tftordle]) => !cancelled && setResults({ highroll, tftordle }),
      () => !cancelled && setError(true),
    )
    return () => {
      cancelled = true
    }
  }, [])
  return { results, error }
}
