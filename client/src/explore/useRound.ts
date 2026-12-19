import { useCallback, useEffect, useRef, useState } from 'react'
import type { GameSession } from '../backend/useGame'
import type { SetSelection } from '../data/types'
import { ENGINES, type GameId, type GameTypes } from '../game/play'
import { buildRound } from './build'

/** One random round, played in memory: nothing is saved or ranked. `autoStart` skips Highroll's intro. */
export function useRound<G extends GameId>(game: G, selection: SetSelection, autoStart = false): GameSession<G> {
  type View = GameTypes[G]['view']
  const [loaded, setLoaded] = useState<{ view: View; receivedAt: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const round = useRef<{ content: unknown; state: object } | null>(null)

  const act = useCallback(
    async (action: GameTypes[G]['action']): Promise<string | null> => {
      if (!round.current) return 'Still loading.'
      const { content, state: before } = round.current
      const now = Date.now()
      const { state, message } = ENGINES[game].act(content, before, action, now)
      round.current = { content, state }
      setLoaded({ view: ENGINES[game].view(content, state, now) as View, receivedAt: now })
      return message ?? null
    },
    [game],
  )

  useEffect(() => {
    let cancelled = false
    buildRound(game, selection).then(
      (content) => {
        if (cancelled) return
        round.current = { content, state: ENGINES[game].empty }
        void act({ type: autoStart && game === 'highroll' ? 'start' : 'load' } as GameTypes[G]['action'])
      },
      (e: unknown) => !cancelled && setError(e instanceof Error ? e.message : String(e)),
    )
    return () => {
      cancelled = true
    }
  }, [game, selection, autoStart, act])

  return { view: loaded?.view ?? null, receivedAt: loaded?.receivedAt ?? 0, error, busy: false, act }
}
