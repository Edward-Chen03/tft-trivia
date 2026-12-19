import { useEffect, useState } from 'react'
import { fetchLeaderboard, type LeaderboardRow, type Period } from '../backend/play'
import { useToday } from '../daily/hooks'
import { GAME_NAMES, GAMES, type GameId } from '../game/play'
import './Pages.css'

const PERIODS: { id: Period; name: string }[] = [
  { id: 'day', name: 'Today' },
  { id: 'week', name: '7 days' },
  { id: 'month', name: '30 days' },
  { id: 'all', name: 'All time' },
]

type Loaded = { key: string; rows: LeaderboardRow[] } | { key: string; error: string }

export function Leaderboard() {
  const today = useToday()
  const [game, setGame] = useState<GameId>('highroll')
  const [period, setPeriod] = useState<Period>('day')
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const key = `${game}:${period}:${today}`

  useEffect(() => {
    let cancelled = false
    fetchLeaderboard(game, period, today).then(
      (rows) => !cancelled && setLoaded({ key, rows }),
      () => !cancelled && setLoaded({ key, error: "Couldn't load the leaderboard. Try again in a moment." }),
    )
    return () => {
      cancelled = true
    }
  }, [game, period, today, key])

  const current = loaded?.key === key ? loaded : null
  return (
    <section className="page">
      <h1>Leaderboard</h1>
      <div className="page__filters">
        <Toggle label="Game" options={GAMES.map((id) => ({ id, name: GAME_NAMES[id] }))} value={game} onChange={setGame} />
        <Toggle label="Period" options={PERIODS} value={period} onChange={setPeriod} />
      </div>

      {!current && <p className="page-status">Loading…</p>}
      {current && 'error' in current && <p className="page-status">{current.error}</p>}
      {current && 'rows' in current && current.rows.length === 0 && (
        <p className="page-status">Nobody has finished yet. Be the first.</p>
      )}
      {current && 'rows' in current && current.rows.length > 0 && (
        <table className="board">
          <thead>
            <tr>
              <th scope="col">Rank</th>
              <th scope="col">Player</th>
              {period !== 'day' && <th scope="col">Days</th>}
              <th scope="col">Points</th>
            </tr>
          </thead>
          <tbody>
            {current.rows.map((r) => (
              <tr key={r.username} className={r.is_me ? 'is-me' : undefined}>
                <td>{r.rank}</td>
                <td>
                  {r.username}
                  {r.is_me && ' (you)'}
                </td>
                {period !== 'day' && <td>{r.days}</td>}
                <td>{r.score}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="page__hint">Only games played on the day count. Points add up over longer periods.</p>
    </section>
  )
}

interface ToggleProps<T extends string> {
  label: string
  options: { id: T; name: string }[]
  value: T
  onChange: (value: T) => void
}

function Toggle<T extends string>({ label, options, value, onChange }: ToggleProps<T>) {
  return (
    <div className="toggle" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={o.id === value} onClick={() => onChange(o.id)}>
          {o.name}
        </button>
      ))}
    </div>
  )
}
