import { addDays, daysBetween, formatDateKey, LAUNCH_DATE, puzzleNumber } from '../daily/date'
import { useToday } from '../daily/hooks'
import { useResults } from '../backend/useResults'
import { GAME_NAMES, GAMES, type GameId } from '../game/play'
import './Pages.css'

export function Archive({ onPlay }: { onPlay: (game: GameId, date: string) => void }) {
  const today = useToday()
  const { results, error } = useResults()
  const days = Array.from({ length: Math.max(0, daysBetween(LAUNCH_DATE, today)) + 1 }, (_, i) => addDays(today, -i))

  return (
    <section className="page">
      <h1>Archive</h1>
      <p className="page__hint">Replay any past day. Archive games are saved but don't count towards streaks or leaderboards.</p>
      {error && <p className="page-status">Couldn't load your past scores.</p>}
      <ul className="archive">
        {days.map((date) => (
          <li key={date}>
            <span className="archive__day">
              <strong>#{puzzleNumber(date)}</strong> {date === today ? 'Today' : formatDateKey(date)}
            </span>
            {GAMES.map((game) => {
              const result = results?.[game].find((r) => r.date === date)
              return (
                <button key={game} type="button" className="archive__play" onClick={() => onPlay(game, date)}>
                  <span>{GAME_NAMES[game]}</span>
                  <small>{!result ? 'Play' : result.score === null ? 'Continue' : `${result.score} pts`}</small>
                </button>
              )
            })}
          </li>
        ))}
      </ul>
    </section>
  )
}
