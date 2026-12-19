import { useEffect, useMemo, useRef, useState } from 'react'
import { asset, fetchSet } from '../data/api'
import type { SetSummary } from '../data/types'
import { formatDateKey } from '../daily/date'
import { useCountdown, useToday } from '../daily/hooks'
import {
  buildDaily,
  feedback,
  findOption,
  isCorrect,
  KIND_INFO,
  MAX_GUESSES,
  puzzlePoints,
  puzzleStatus,
  shareText,
  type Clue,
  type DailyPuzzles,
  type GuessOption,
  type Puzzle,
} from '../daily/puzzles'
import { currentStreak, loadProgress, loadStats, recordDay, saveProgress, type Stats } from '../daily/storage'
import { norm } from '../quiz/generators'
import './Daily.css'

interface DailyProps {
  sets: SetSummary[]
  onPractice: () => void
}

type Loaded = { date: string; daily: DailyPuzzles; guesses: string[][] }

export function Daily({ sets, onPractice }: DailyProps) {
  const today = useToday()
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [active, setActive] = useState(0)
  const [stats, setStats] = useState<Stats>(loadStats)

  useEffect(() => {
    let cancelled = false
    buildDaily(today, sets, fetchSet)
      .then((daily) => {
        if (cancelled) return
        const { guesses } = loadProgress(today, daily.puzzles.length)
        setLoaded({ date: today, daily, guesses })
        const firstOpen = daily.puzzles.findIndex((p, i) => !puzzleStatus(p, guesses[i]).done)
        setActive(firstOpen === -1 ? daily.puzzles.length : firstOpen)
      })
      .catch((e: unknown) => !cancelled && setError(e instanceof Error ? e.message : String(e)))
    return () => {
      cancelled = true
    }
  }, [today, sets])

  if (error) return <p className="daily__status">Couldn't load today's puzzles: {error}</p>
  if (!loaded || loaded.date !== today) return <p className="daily__status">Loading today's puzzles…</p>

  const { daily, guesses } = loaded
  const statuses = daily.puzzles.map((p, i) => puzzleStatus(p, guesses[i]))
  const score = daily.puzzles.reduce((sum, p, i) => sum + puzzlePoints(p, guesses[i]), 0)
  const maxScore = daily.puzzles.length * MAX_GUESSES
  const allDone = statuses.every((s) => s.done)
  const showSummary = active >= daily.puzzles.length

  const guess = (index: number, label: string) => {
    const next = guesses.map((g, i) => (i === index ? [...g, label] : g))
    saveProgress(today, { guesses: next })
    setLoaded({ ...loaded, guesses: next })
    if (next.every((g, i) => puzzleStatus(daily.puzzles[i], g).done)) {
      const finalScore = daily.puzzles.reduce((sum, p, i) => sum + puzzlePoints(p, next[i]), 0)
      setStats(recordDay(today, finalScore))
    }
  }

  const goToNext = () => {
    const after = statuses.findIndex((s, i) => i > active && !s.done)
    const before = statuses.findIndex((s) => !s.done)
    setActive(after !== -1 ? after : before !== -1 ? before : daily.puzzles.length)
  }

  return (
    <section className="daily">
      <header className="daily__head">
        <div>
          <h1 className="daily__title">
            TFTordle <span>#{daily.number}</span>
          </h1>
          <p className="daily__date">{formatDateKey(today)}</p>
        </div>
        <dl className="daily__meters">
          <div>
            <dt>Score</dt>
            <dd>
              {score}
              <small>/{maxScore}</small>
            </dd>
          </div>
          <div>
            <dt>Streak</dt>
            <dd>🔥 {currentStreak(stats, today)}</dd>
          </div>
        </dl>
      </header>

      <nav className="daily__tabs" aria-label="Today's puzzles">
        {daily.puzzles.map((p, i) => {
          const s = statuses[i]
          const state = s.solved ? 'solved' : s.done ? 'failed' : s.wrong > 0 ? 'started' : 'open'
          return (
            <button
              key={p.kind}
              type="button"
              className={`daily__tab daily__tab--${state}${active === i ? ' is-active' : ''}`}
              onClick={() => setActive(i)}
              aria-current={active === i ? 'step' : undefined}
            >
              <span className="daily__tab-emoji" aria-hidden="true">
                {KIND_INFO[p.kind].emoji}
              </span>
              <span className="daily__tab-name">{KIND_INFO[p.kind].title}</span>
            </button>
          )
        })}
        <button
          type="button"
          className={`daily__tab daily__tab--results${showSummary ? ' is-active' : ''}`}
          onClick={() => setActive(daily.puzzles.length)}
        >
          <span className="daily__tab-emoji" aria-hidden="true">
            🏆
          </span>
          <span className="daily__tab-name">Results</span>
        </button>
      </nav>

      {showSummary ? (
        <Summary
          daily={daily}
          guesses={guesses}
          score={score}
          maxScore={maxScore}
          allDone={allDone}
          stats={stats}
          today={today}
          onPractice={onPractice}
          onResume={goToNext}
        />
      ) : (
        <PuzzleView
          key={`${today}:${active}`}
          puzzle={daily.puzzles[active]}
          number={active + 1}
          total={daily.puzzles.length}
          guesses={guesses[active]}
          onGuess={(label) => guess(active, label)}
          onNext={goToNext}
          isLastOpen={statuses.filter((s) => !s.done).length === 0}
        />
      )}
    </section>
  )
}

// --------------------------------------------------------------------------- puzzle

interface PuzzleViewProps {
  puzzle: Puzzle
  number: number
  total: number
  guesses: string[]
  onGuess: (label: string) => void
  onNext: () => void
  isLastOpen: boolean
}

function PuzzleView({ puzzle, number, total, guesses, onGuess, onNext, isLastOpen }: PuzzleViewProps) {
  const status = puzzleStatus(puzzle, guesses)
  const unlocked = status.done ? puzzle.clues.length : Math.min(status.wrong + 1, puzzle.clues.length)
  const zoomClues = puzzle.clues.filter((c) => c.zoom)
  const listClues = puzzle.clues.map((c, i) => ({ clue: c, i })).filter(({ clue }) => !clue.zoom)
  const zoomStage = zoomClues.length ? zoomClues[Math.min(unlocked, zoomClues.length) - 1] : null

  return (
    <article className="puzzle">
      <div className="puzzle__top">
        <span className="puzzle__kind">
          {KIND_INFO[puzzle.kind].emoji} {KIND_INFO[puzzle.kind].title} · {number}/{total}
        </span>
        {puzzle.setLabel && <span className="puzzle__set">{puzzle.setLabel}</span>}
        <span className="puzzle__count">
          Guess {Math.min(guesses.length + (status.done ? 0 : 1), MAX_GUESSES)} of {MAX_GUESSES}
        </span>
      </div>
      <p className="puzzle__prompt">{puzzle.prompt}</p>

      {zoomStage && (
        <div className="puzzle__zoom-wrap">
          <ZoomImage clue={status.done ? zoomClues[zoomClues.length - 1] : zoomStage} />
          <span className="puzzle__zoom-label">{status.done ? 'Full picture' : zoomStage.label}</span>
        </div>
      )}

      {listClues.length > 0 && (
        <ol className="clues">
          {listClues.map(({ clue, i }) =>
            i < unlocked ? (
              <ClueRow key={i} clue={clue} reveal={status.done} />
            ) : (
              <li key={i} className="clue clue--locked">
                <span className="clue__label">🔒 Clue {i + 1}</span>
                <span className="clue__hint">Unlocks after {i === 1 ? '1 wrong guess' : `${i} wrong guesses`}</span>
              </li>
            ),
          )}
        </ol>
      )}

      {guesses.length > 0 && (
        <ul className="guesses">
          {guesses.map((g, i) => (
            <GuessRow key={i} puzzle={puzzle} label={g} />
          ))}
        </ul>
      )}

      {status.done ? (
        <div className={`reveal ${status.solved ? 'reveal--solved' : 'reveal--failed'}`}>
          {puzzle.answerImage && <img className="reveal__img" src={asset(puzzle.answerImage)} alt="" />}
          <div className="reveal__body">
            <p className="reveal__verdict">
              {status.solved
                ? `Solved in ${guesses.length} · +${puzzlePoints(puzzle, guesses)} points`
                : 'Out of guesses'}
            </p>
            <p className="reveal__answer">{puzzle.answer}</p>
            <p className="reveal__explanation">{puzzle.explanation}</p>
          </div>
          <button type="button" className="btn-primary reveal__next" onClick={onNext} autoFocus>
            {isLastOpen ? 'See results →' : 'Next puzzle →'}
          </button>
        </div>
      ) : (
        <GuessInput puzzle={puzzle} guessed={guesses} onGuess={onGuess} />
      )}
    </article>
  )
}

function ZoomImage({ clue }: { clue: Clue }) {
  const image = clue.images![0]
  const { scale, x, y } = clue.zoom!
  return (
    <div className="zoom">
      <img
        src={asset(image.src)}
        alt={image.alt}
        draggable={false}
        style={{ transform: `scale(${scale})`, transformOrigin: `${x}% ${y}%` }}
      />
    </div>
  )
}

function ClueRow({ clue, reveal }: { clue: Clue; reveal: boolean }) {
  return (
    <li className="clue">
      <span className="clue__label">{clue.label}</span>
      <div className="clue__body">
        {clue.text && (clue.quote ? <q className="clue__quote">{clue.text}</q> : <span>{clue.text}</span>)}
        {clue.images && clue.images.length > 0 && (
          <div className="clue__images">
            {clue.images.map((im, i) => (
              <figure key={i}>
                <img
                  src={asset(im.src)}
                  alt={im.alt}
                  draggable={false}
                  style={clue.blur && !reveal ? { filter: `blur(${clue.blur}px)` } : undefined}
                />
                {im.caption && <figcaption>{im.caption}</figcaption>}
              </figure>
            ))}
          </div>
        )}
      </div>
    </li>
  )
}

function GuessRow({ puzzle, label }: { puzzle: Puzzle; label: string }) {
  const option = findOption(puzzle, label)
  const correct = isCorrect(puzzle, label)
  const chips = option ? feedback(puzzle, option) : []
  return (
    <li className={`guess ${correct ? 'guess--right' : 'guess--wrong'}`}>
      <div className="guess__name">
        {option?.image && puzzle.kind !== 'icon' && <img src={asset(option.image)} alt="" />}
        <span>{label}</span>
        <span className="guess__mark" aria-label={correct ? 'correct' : 'wrong'}>
          {correct ? '✓' : '✗'}
        </span>
      </div>
      {!correct && chips.length > 0 && (
        <div className="chips">
          {chips.map((c, i) => (
            <span key={i} className={`chip chip--${c.state}`}>
              {c.label}
              {c.arrow && (
                <span className="chip__arrow" aria-label={c.arrow === 'up' ? 'answer is higher' : 'answer is lower'}>
                  {c.arrow === 'up' ? '▲' : '▼'}
                </span>
              )}
            </span>
          ))}
        </div>
      )}
    </li>
  )
}

// --------------------------------------------------------------------------- input

const MAX_SUGGESTIONS = 8

function GuessInput({ puzzle, guessed, onGuess }: { puzzle: Puzzle; guessed: string[]; onGuess: (label: string) => void }) {
  const [text, setText] = useState('')
  const [highlight, setHighlight] = useState(0)
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const suggestions = useMemo(() => {
    const q = norm(text)
    if (!q) return []
    const taken = new Set(guessed.map(norm))
    const matches = puzzle.options.filter((o) => !taken.has(norm(o.label)) && norm(o.label).includes(q))
    const starts = matches.filter((o) => norm(o.label).startsWith(q))
    const rest = matches.filter((o) => !norm(o.label).startsWith(q))
    return [...starts, ...rest].slice(0, MAX_SUGGESTIONS)
  }, [text, guessed, puzzle.options])

  const submit = (option?: GuessOption) => {
    const chosen = option ?? suggestions[highlight] ?? findOption(puzzle, text)
    if (!chosen) {
      setError('Pick one of the suggestions.')
      return
    }
    if (guessed.some((g) => norm(g) === norm(chosen.label))) {
      setError('You already guessed that.')
      return
    }
    onGuess(chosen.label)
    setText('')
    setHighlight(0)
    setError(null)
    inputRef.current?.focus()
  }

  return (
    <div className="guess-input">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <input
          ref={inputRef}
          type="text"
          value={text}
          autoFocus
          autoComplete="off"
          spellCheck={false}
          placeholder={`Type a ${puzzle.kind === 'set' ? 'set' : 'name'}…`}
          aria-label="Your guess"
          aria-autocomplete="list"
          aria-expanded={open && suggestions.length > 0}
          onChange={(e) => {
            setText(e.target.value)
            setHighlight(0)
            setOpen(true)
            setError(null)
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setHighlight((h) => Math.min(h + 1, suggestions.length - 1))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setHighlight((h) => Math.max(h - 1, 0))
            } else if (e.key === 'Escape') {
              setOpen(false)
            }
          }}
        />
        <button type="submit" className="btn-primary" disabled={!text.trim()}>
          Guess
        </button>
      </form>
      {open && suggestions.length > 0 && (
        <ul className="suggestions" role="listbox">
          {suggestions.map((o, i) => (
            <li key={o.label} role="option" aria-selected={i === highlight}>
              <button
                type="button"
                className={i === highlight ? 'is-highlighted' : ''}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setHighlight(i)}
                onClick={() => submit(o)}
              >
                {o.image && puzzle.kind !== 'icon' && <img src={asset(o.image)} alt="" />}
                {o.label}
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="guess-input__error">{error}</p>}
    </div>
  )
}

// --------------------------------------------------------------------------- summary

interface SummaryProps {
  daily: DailyPuzzles
  guesses: string[][]
  score: number
  maxScore: number
  allDone: boolean
  stats: Stats
  today: string
  onPractice: () => void
  onResume: () => void
}

function Summary({ daily, guesses, score, maxScore, allDone, stats, today, onPractice, onResume }: SummaryProps) {
  const countdown = useCountdown()
  const [copied, setCopied] = useState(false)
  const text = shareText(daily, guesses)
  const scores = Object.values(stats.history)
  const average = scores.length ? (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1) : '–'

  const share = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  return (
    <article className="summary">
      {allDone ? (
        <>
          <p className="summary__label">Today's score</p>
          <p className="summary__score">
            {score}
            <small>/{maxScore}</small>
          </p>
        </>
      ) : (
        <>
          <p className="summary__label">Not finished yet</p>
          <p className="summary__hint">Finish all 7 puzzles to get your score and share grid.</p>
          <button type="button" className="btn-primary" onClick={onResume}>
            Keep playing →
          </button>
        </>
      )}

      <ul className="summary__rows">
        {daily.puzzles.map((p, i) => {
          const status = puzzleStatus(p, guesses[i])
          return (
            <li key={p.kind}>
              <span className="summary__kind">
                {KIND_INFO[p.kind].emoji} {KIND_INFO[p.kind].title}
              </span>
              <span className="summary__squares" aria-hidden="true">
                {Array.from({ length: MAX_GUESSES }, (_, j) => {
                  const g = guesses[i][j]
                  const cls = g === undefined ? 'empty' : isCorrect(p, g) ? 'right' : 'wrong'
                  return <span key={j} className={`sq sq--${cls}`} />
                })}
              </span>
              <span className="summary__answer">{status.done ? p.answer : '???'}</span>
            </li>
          )
        })}
      </ul>

      {allDone && (
        <button type="button" className="btn-primary" onClick={share}>
          {copied ? 'Copied!' : 'Copy result to share'}
        </button>
      )}

      <dl className="summary__stats">
        <div>
          <dt>Played</dt>
          <dd>{stats.played}</dd>
        </div>
        <div>
          <dt>Streak</dt>
          <dd>{currentStreak(stats, today)}</dd>
        </div>
        <div>
          <dt>Best streak</dt>
          <dd>{stats.maxStreak}</dd>
        </div>
        <div>
          <dt>Average</dt>
          <dd>{average}</dd>
        </div>
      </dl>

      <p className="summary__next">
        Next puzzle in <strong>{countdown}</strong>
      </p>

      <div className="summary__practice">
        <p>Want more? Practice with unlimited multiple-choice quizzes for any set.</p>
        <button type="button" className="btn-secondary" onClick={onPractice}>
          Practice mode →
        </button>
      </div>
    </article>
  )
}
