import { useEffect, useState } from 'react'
import { useAccount } from '../backend/account'
import { fetchDaySummary, type DaySummary } from '../backend/play'
import type { GameId } from '../game/play'
import type { DayResult } from '../game/stats'
import './Pages.css'

interface PlayerNoteProps {
  game: GameId
  date: string
  results: DayResult[]
  onProfile: () => void
}

/** Under a final score: how it compares, and what's needed to get on the leaderboard. */
export function PlayerNote({ game, date, results, onProfile }: PlayerNoteProps) {
  const { enabled, userId, username } = useAccount()
  const [summary, setSummary] = useState<DaySummary | null>(null)
  const result = results.find((r) => r.date === date && r.score !== null)
  const ranked = result?.ranked ?? false

  useEffect(() => {
    if (!enabled || !ranked) return
    let cancelled = false
    fetchDaySummary(game, date).then((s) => !cancelled && setSummary(s), () => {})
    return () => {
      cancelled = true
    }
  }, [enabled, ranked, game, date])

  if (!result) return null
  if (!ranked) return <p className="player-note">Played from the archive, so it doesn't count towards stats or leaderboards.</p>
  if (!enabled) return null
  return (
    <div className="player-note">
      {summary?.beat_percent != null && (
        <p>
          You beat <strong>{summary.beat_percent}%</strong> of the other {summary.players - 1} player
          {summary.players === 2 ? '' : 's'} so far. Average score: {summary.average}.
        </p>
      )}
      {!username && (
        <button type="button" className="btn-secondary" onClick={onProfile}>
          {userId ? 'Choose a username to join the leaderboard' : 'Sign in to join the leaderboard'}
        </button>
      )}
    </div>
  )
}
