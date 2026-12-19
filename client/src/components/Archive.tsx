import { useState } from 'react'
import { addMonths, formatDateKey, formatMonth, LAUNCH_DATE, monthDays, puzzleNumber, weekday } from '../daily/date'
import { useToday } from '../daily/hooks'
import { useResults } from '../backend/useResults'
import { GAME_NAMES, GAMES, type GameId } from '../game/play'
import type { DayResult } from '../game/stats'
import './Pages.css'

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

const stateOf = (r?: DayResult) => (!r ? 'new' : r.score === null ? 'started' : 'done')
const statusText = (r?: DayResult) => (!r ? 'Play' : r.score === null ? 'Continue' : `${r.score} pts`)
const spokenStatus = (r?: DayResult) => (!r ? 'not played' : r.score === null ? 'started' : `${r.score} points`)

export function Archive({ onPlay }: { onPlay: (game: GameId, date: string) => void }) {
  const today = useToday()
  const { results, error } = useResults()
  const [selected, setSelected] = useState(today)
  const [month, setMonth] = useState(today.slice(0, 7))

  const days = monthDays(month)
  const resultFor = (game: GameId, date: string) => results?.[game].find((r) => r.date === date)

  return (
    <section className="page">
      <h1>Archive</h1>
      <p className="page__hint">
        Pick a day to play. Games from past days are saved but don't count towards streaks or leaderboards.
      </p>
      {error && <p className="page-status">Couldn't load your past scores.</p>}

      <div className="panel calendar">
        <div className="calendar__header">
          <button
            type="button"
            aria-label="Previous month"
            disabled={month <= LAUNCH_DATE.slice(0, 7)}
            onClick={() => setMonth(addMonths(month, -1))}
          >
            ‹
          </button>
          <h2 aria-live="polite">{formatMonth(month)}</h2>
          <button
            type="button"
            aria-label="Next month"
            disabled={month >= today.slice(0, 7)}
            onClick={() => setMonth(addMonths(month, 1))}
          >
            ›
          </button>
        </div>

        <div className="calendar__grid">
          {WEEKDAYS.map((d) => (
            <span key={d} className="calendar__weekday" aria-hidden="true">
              {d}
            </span>
          ))}
          {days.map((date, i) => (
            <button
              key={date}
              type="button"
              className="calendar__day"
              style={i === 0 ? { gridColumnStart: weekday(date) + 1 } : undefined}
              disabled={date < LAUNCH_DATE || date > today}
              aria-pressed={date === selected}
              aria-current={date === today ? 'date' : undefined}
              aria-label={[
                formatDateKey(date),
                ...(results ? GAMES.map((g) => `${GAME_NAMES[g]} ${spokenStatus(resultFor(g, date))}`) : []),
              ].join(', ')}
              onClick={() => setSelected(date)}
            >
              {i + 1}
              <span className="calendar__dots">
                {GAMES.map((g) => (
                  <i key={g} className={`dot dot--${g} dot--${stateOf(resultFor(g, date))}`} />
                ))}
              </span>
            </button>
          ))}
        </div>

        <div className="calendar__selected">
          <p>
            <strong>#{puzzleNumber(selected)}</strong> {selected === today ? 'Today' : formatDateKey(selected)}
          </p>
          {GAMES.map((game) => (
            <button key={game} type="button" className="calendar__play" onClick={() => onPlay(game, selected)}>
              <i className={`dot dot--${game} dot--done`} />
              <span>{GAME_NAMES[game]}</span>
              <small>{statusText(resultFor(game, selected))}</small>
            </button>
          ))}
        </div>
        <p className="page__hint calendar__legend">A filled dot is a finished game. A ring is one you've started.</p>
      </div>
    </section>
  )
}
