import { useMemo, useRef, useState, type ReactNode } from 'react'
import { useGame, type GameSession } from '../backend/useGame'
import { asset, SITE_URL } from '../data/api'
import { formatDateKey, puzzleNumber } from '../daily/date'
import type { ChoiceView, PuzzleView as Puzzle, TftordleView } from '../daily/engine'
import { useCountdown, useToday } from '../daily/hooks'
import { KIND_INFO, MAX_GUESSES, shareText, type Clue } from '../daily/puzzles'
import { parseSetLabel } from '../daily/sheet'
import { statsFrom, type DayResult } from '../game/stats'
import { norm } from '../quiz/generators'
import { GameIcon } from './GameIcon'
import { PlayerNote } from './PlayerNote'
import { ReferenceSheet } from './ReferenceSheet'
import './Daily.css'

interface DailyProps {
  date: string
  onExplore: () => void
  onProfile: () => void
}

/** The zoomed-in picture puzzle is called 'icon' in the data. */
const iconFor = (kind: Puzzle['kind']) => (kind === 'icon' ? 'zoom' : kind)

const isFinished = (view: TftordleView) => view.puzzles.every((p) => p.status.done)

/** The daily game. */
export function Daily({ date, onExplore, onProfile }: DailyProps) {
  const session = useGame('tftordle', date, isFinished)
  const { results } = session
  const today = useToday()
  return (
    <TftordleBoard
      session={session}
      title={`#${puzzleNumber(date)}`}
      subtitle={`${formatDateKey(date)}${date !== today ? ' · Archive' : ''}`}
      streak={statsFrom(results, today).streak}
      note={<PlayerNote game="tftordle" date={date} results={results} onProfile={onProfile} />}
      results={(view, allDone) => <DailyStats view={view} allDone={allDone} results={results} onExplore={onExplore} />}
    />
  )
}

interface TftordleBoardProps {
  session: GameSession<'tftordle'>
  /** After "TFTordle" in the heading */
  title: string
  subtitle: string
  streak?: number
  /** Under the final score */
  note?: ReactNode
  /** Under the list of answers on the results tab */
  results: (view: TftordleView, allDone: boolean) => ReactNode
}

/** The game itself, for a daily or an Explore round. */
export function TftordleBoard({ session, title, subtitle, streak, note, results }: TftordleBoardProps) {
  const { view, error, busy, act } = session
  const [active, setActive] = useState<number | null>(null)

  if (error) return <p className="daily__status">{error}</p>
  if (!view) return <p className="daily__status">Loading puzzles…</p>

  const { puzzles } = view
  const firstOpen = puzzles.findIndex((p) => !p.status.done)
  if (active === null) {
    // Just loaded: pick up at the first unfinished puzzle, or the results.
    setActive(firstOpen === -1 ? puzzles.length : firstOpen)
    return null
  }
  const score = puzzles.reduce((sum, p) => sum + p.points, 0)
  const maxScore = puzzles.length * MAX_GUESSES
  const allDone = isFinished(view)
  const showSummary = active >= puzzles.length

  const goToNext = () => {
    const after = puzzles.findIndex((p, i) => i > active && !p.status.done)
    setActive(after !== -1 ? after : firstOpen !== -1 ? firstOpen : puzzles.length)
  }

  return (
    <section className="daily">
      <header className="daily__head">
        <div>
          <h1 className="daily__title">
            TFTordle <span>{title}</span>
          </h1>
          <p className="daily__date">{subtitle}</p>
        </div>
        <dl className="daily__meters">
          <div>
            <dt>Score</dt>
            <dd>
              {score}
              <small>/{maxScore}</small>
            </dd>
          </div>
          {streak !== undefined && (
            <div>
              <dt>Streak</dt>
              <dd>
                <GameIcon name="streak" /> {streak}
              </dd>
            </div>
          )}
        </dl>
      </header>

      <nav className="daily__tabs" aria-label="Puzzles">
        {puzzles.map((p, i) => {
          const s = p.status
          const state = s.solved ? 'solved' : s.done ? 'failed' : s.wrong > 0 ? 'started' : 'open'
          return (
            <button
              key={i}
              type="button"
              className={`daily__tab daily__tab--${state}${active === i ? ' is-active' : ''}`}
              onClick={() => setActive(i)}
              aria-current={active === i ? 'step' : undefined}
            >
              <GameIcon name={iconFor(p.kind)} />
              <span className="daily__tab-name">{KIND_INFO[p.kind].title}</span>
            </button>
          )
        })}
        <button
          type="button"
          className={`daily__tab daily__tab--results${showSummary ? ' is-active' : ''}`}
          onClick={() => setActive(puzzles.length)}
        >
          <GameIcon name="results" />
          <span className="daily__tab-name">Results</span>
        </button>
      </nav>

      {showSummary ? (
        <Summary
          view={view}
          title={title}
          score={score}
          maxScore={maxScore}
          allDone={allDone}
          note={note}
          onResume={goToNext}
        >
          {results(view, allDone)}
        </Summary>
      ) : (
        <PuzzleView
          key={active}
          puzzle={puzzles[active]}
          number={active + 1}
          total={puzzles.length}
          busy={busy}
          onGuess={(label) => act({ type: 'guess', puzzle: active, label })}
          onNext={goToNext}
          isLastOpen={allDone}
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
  busy: boolean
  /** Resolves to why the guess didn't count, or null if it did */
  onGuess: (label: string) => Promise<string | null>
  onNext: () => void
  isLastOpen: boolean
}

function PuzzleView({ puzzle, number, total, busy, onGuess, onNext, isLastOpen }: PuzzleViewProps) {
  const { status, guesses, clues, reveal } = puzzle
  const [sheetOpen, setSheetOpen] = useState(false)
  const set = puzzle.setLabel ? parseSetLabel(puzzle.setLabel) : null
  // Zoom stages replace each other in one picture; other clues stack up in a list.
  const zoomStage = clues.filter((c) => c.zoom).at(-1)
  const listed = zoomStage ? 0 : puzzle.clueCount

  return (
    <article className="puzzle">
      <div className="puzzle__top">
        <span className="puzzle__kind">
          <GameIcon name={iconFor(puzzle.kind)} /> {KIND_INFO[puzzle.kind].title} · {number}/{total}
        </span>
        <span className="puzzle__count">
          Guess {Math.min(guesses.length + (status.done ? 0 : 1), MAX_GUESSES)} of {MAX_GUESSES}
        </span>
      </div>

      <div className="puzzle__set">
        <p className="puzzle__set-text">
          {set ? (
            <>
              <span className="puzzle__set-id">Set {set.id}</span>
              <strong className="puzzle__set-name">{set.name}</strong>
            </>
          ) : (
            <strong className="puzzle__set-name">{puzzle.setLabel ?? 'Mystery set'}</strong>
          )}
        </p>
        <button
          type="button"
          className="btn-secondary"
          aria-expanded={sheetOpen}
          aria-controls="reference-sheet"
          onClick={() => setSheetOpen(!sheetOpen)}
        >
          {sheetOpen ? 'Hide reference sheet' : 'Reference sheet'}
        </button>
      </div>
      {sheetOpen && <ReferenceSheet id="reference-sheet" puzzle={puzzle} setId={set?.id ?? null} />}

      <p className="puzzle__prompt">{puzzle.prompt}</p>

      {zoomStage && (
        <div className="puzzle__zoom-wrap">
          <ZoomImage clue={zoomStage} />
          <span className="puzzle__zoom-label">{status.done ? 'Full picture' : zoomStage.label}</span>
        </div>
      )}

      {listed > 0 && (
        <ol className="clues">
          {Array.from({ length: listed }, (_, i) =>
            i < clues.length ? (
              <ClueRow key={i} clue={clues[i]} reveal={status.done} />
            ) : (
              <li key={i} className="clue clue--locked">
                <span className="clue__label">
                  <GameIcon name="locked" /> Clue {i + 1}
                </span>
                <span className="clue__hint">Unlocks after {i === 1 ? '1 wrong guess' : `${i} wrong guesses`}</span>
              </li>
            ),
          )}
        </ol>
      )}

      {guesses.length > 0 && (
        <ul className="guesses">
          {guesses.map((g) => (
            <GuessRow key={g.label} guess={g} showImage={puzzle.kind !== 'icon'} />
          ))}
        </ul>
      )}

      {reveal ? (
        <div className={`reveal ${status.solved ? 'reveal--solved' : 'reveal--failed'}`}>
          {reveal.image && <img className="reveal__img" src={asset(reveal.image)} alt="" />}
          <div className="reveal__body">
            <p className="reveal__verdict">
              {status.solved
                ? `Solved in ${guesses.length} · +${puzzle.points} points`
                : 'Out of guesses'}
            </p>
            <p className="reveal__answer">{reveal.answer}</p>
            <p className="reveal__explanation">{reveal.explanation}</p>
          </div>
          <button type="button" className="btn-primary reveal__next" onClick={onNext} autoFocus>
            {isLastOpen ? 'See results →' : 'Next puzzle →'}
          </button>
        </div>
      ) : (
        <GuessInput puzzle={puzzle} busy={busy} onGuess={onGuess} />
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

function GuessRow({ guess, showImage }: { guess: Puzzle['guesses'][number]; showImage: boolean }) {
  const { label, image, correct, chips } = guess
  return (
    <li className={`guess ${correct ? 'guess--right' : 'guess--wrong'}`}>
      <div className="guess__name">
        {image && showImage && <img src={asset(image)} alt="" />}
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

interface GuessInputProps {
  puzzle: Puzzle
  busy: boolean
  onGuess: (label: string) => Promise<string | null>
}

function GuessInput({ puzzle, busy, onGuess }: GuessInputProps) {
  const [text, setText] = useState('')
  const [highlight, setHighlight] = useState(0)
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const suggestions = useMemo(() => {
    const q = norm(text)
    if (!q) return []
    const taken = new Set(puzzle.guesses.map((g) => norm(g.label)))
    const matches = puzzle.options.filter((o) => !taken.has(norm(o.label)) && norm(o.label).includes(q))
    const starts = matches.filter((o) => norm(o.label).startsWith(q))
    const rest = matches.filter((o) => !norm(o.label).startsWith(q))
    return [...starts, ...rest].slice(0, MAX_SUGGESTIONS)
  }, [text, puzzle.guesses, puzzle.options])

  const submit = async (option?: ChoiceView) => {
    if (busy) return
    const label = option?.label ?? suggestions[highlight]?.label ?? text
    // Cleared now rather than after the reply, so typing on isn't wiped.
    setText('')
    setHighlight(0)
    inputRef.current?.focus()
    const problem = await onGuess(label)
    setError(problem)
    if (problem !== null) setText((typed) => typed || label)
  }

  return (
    <div className="guess-input">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <input
          ref={inputRef}
          type="text"
          value={text}
          autoFocus
          maxLength={100}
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
        <button type="submit" className="btn-primary" disabled={!text.trim() || busy}>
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
                onClick={() => void submit(o)}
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
  view: TftordleView
  title: string
  score: number
  maxScore: number
  allDone: boolean
  note: ReactNode
  onResume: () => void
  children: ReactNode
}

function Summary({ view, title, score, maxScore, allDone, note, onResume, children }: SummaryProps) {
  return (
    <article className="summary">
      {allDone ? (
        <>
          <p className="summary__label">TFTordle {title}</p>
          <p className="summary__score">
            {score}
            <small>/{maxScore}</small>
          </p>
          {note}
        </>
      ) : (
        <>
          <p className="summary__label">Not finished yet</p>
          <p className="summary__hint">Finish all {view.puzzles.length} puzzles to get your score.</p>
          <button type="button" className="btn-primary" onClick={onResume}>
            Keep playing →
          </button>
        </>
      )}

      <ul className="summary__rows">
        {view.puzzles.map((p, i) => (
          <li key={i}>
            <span className="summary__kind">
              <GameIcon name={iconFor(p.kind)} /> {KIND_INFO[p.kind].title}
            </span>
            <span className="summary__squares" aria-hidden="true">
              {Array.from({ length: MAX_GUESSES }, (_, j) => {
                const g = p.guesses[j]
                const cls = !g ? 'empty' : g.correct ? 'right' : 'wrong'
                return <span key={j} className={`sq sq--${cls}`} />
              })}
            </span>
            <span className="summary__answer">{p.reveal?.answer ?? '???'}</span>
          </li>
        ))}
      </ul>
      {children}
    </article>
  )
}

interface DailyStatsProps {
  view: TftordleView
  allDone: boolean
  results: DayResult[]
  onExplore: () => void
}

/** Sharing, streaks and the wait for tomorrow. */
function DailyStats({ view, allDone, results, onExplore }: DailyStatsProps) {
  const countdown = useCountdown()
  const [copied, setCopied] = useState(false)
  const stats = statsFrom(results, useToday())

  const share = async () => {
    try {
      await navigator.clipboard.writeText(shareText(view.number, view.puzzles, `${SITE_URL}#tftordle`))
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  return (
    <>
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
          <dd>{stats.streak}</dd>
        </div>
        <div>
          <dt>Best streak</dt>
          <dd>{stats.maxStreak}</dd>
        </div>
        <div>
          <dt>Average</dt>
          <dd>{stats.played ? stats.average.toFixed(1) : '–'}</dd>
        </div>
      </dl>

      <p className="summary__next">
        Next puzzle in <strong>{countdown}</strong>
      </p>

      <div className="summary__explore">
        <p>Want more? Play unlimited TFTordle, Highroll and trivia for any set.</p>
        <button type="button" className="btn-secondary" onClick={onExplore}>
          Explore →
        </button>
      </div>
    </>
  )
}
