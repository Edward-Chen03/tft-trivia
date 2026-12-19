import { useCallback, useEffect, useRef, useState } from 'react'
import type { GameId, GameTypes } from '../game/play'
import type { DayResult } from '../game/stats'
import { fetchResults, play } from './play'

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** One day of one game: its current view, a way to make moves, and the player's history. */
export function useGame<G extends GameId>(game: G, date: string, isFinished: (view: GameTypes[G]['view']) => boolean) {
  const [loaded, setLoaded] = useState<{ view: GameTypes[G]['view']; receivedAt: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [results, setResults] = useState<DayResult[]>([])
  const inFlight = useRef(false)

  useEffect(() => {
    let cancelled = false
    play(game, date, { type: 'load' }).then(
      ({ view }) => !cancelled && setLoaded({ view, receivedAt: Date.now() }),
      (e: unknown) => !cancelled && setError(messageOf(e)),
    )
    fetchResults(game).then((r) => !cancelled && setResults(r), () => {})
    return () => {
      cancelled = true
    }
  }, [game, date])

  /** Make a move. Resolves to why it didn't count, or null if it did. */
  const act = useCallback(
    async (action: GameTypes[G]['action']): Promise<string | null> => {
      if (inFlight.current) return 'Still sending your last move.'
      inFlight.current = true
      setBusy(true)
      try {
        const { view, message } = await play(game, date, action)
        setLoaded({ view, receivedAt: Date.now() })
        if (isFinished(view)) fetchResults(game).then(setResults, () => {})
        return message ?? null
      } catch (e) {
        return messageOf(e)
      } finally {
        inFlight.current = false
        setBusy(false)
      }
    },
    [game, date, isFinished],
  )

  return { view: loaded?.view ?? null, receivedAt: loaded?.receivedAt ?? 0, error, busy, act, results }
}
