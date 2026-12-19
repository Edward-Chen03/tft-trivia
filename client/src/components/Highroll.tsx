import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useGame, type GameSession } from '../backend/useGame'
import { asset, SITE_URL } from '../data/api'
import { formatDateKey, puzzleNumber } from '../daily/date'
import { useCountdown, useToday } from '../daily/hooks'
import { statsFrom, type DayResult } from '../game/stats'
import type { HighrollView, PromptOutcome } from '../highroll/engine'
import { RANKS, rankFor, SECONDS_PER_PROMPT, shareHighroll, TIER_INFO, type Answer, type Tier } from '../highroll/prompts'
import { GameIcon } from './GameIcon'
import { PlayerNote } from './PlayerNote'
import './Highroll.css'

interface HighrollProps {
  date: string
  onTftordle: () => void
  onExplore: () => void
  onProfile: () => void
}

const isFinished = (view: HighrollView) => view.done.length >= view.total

/** The daily game. */
export function Highroll({ date, onTftordle, onExplore, onProfile }: HighrollProps) {
  const session = useGame('highroll', date, isFinished)
  const archived = date !== useToday()
  const more = <MoreGames onTftordle={onTftordle} onExplore={onExplore} />
  return (
    <HighrollBoard
      session={session}
      kicker={`${archived ? 'Archive' : 'Daily'} #${puzzleNumber(date)} · ${formatDateKey(date)}`}
      intro={more}
      note={<PlayerNote game="highroll" date={date} results={session.results} onProfile={onProfile} />}
      results={(view) => (
        <>
          <DailyStats view={view} results={session.results} />
          {more}
        </>
      )}
    />
  )
}

interface HighrollBoardProps {
  session: GameSession<'highroll'>
  /** Which game this is, above the title and the final score */
  kicker: string
  /** Under the start button */
  intro?: ReactNode
  /** Under the final score */
  note?: ReactNode
  /** Under the list of answers at the end */
  results: (view: HighrollView) => ReactNode
  /** For a round that can start by itself: still show the last prompt's answers before the results */
  startsRevealed?: boolean
}

/** The game itself, for a daily or an Explore round. */
export function HighrollBoard({ session, kicker, intro, note, results, startsRevealed = false }: HighrollBoardProps) {
  const { view, receivedAt, error, busy, act } = session
  const [revealOpen, setRevealOpen] = useState(startsRevealed)
  const [startError, setStartError] = useState<string | null>(null)

  if (error) return <p className="hr-status">{error}</p>
  if (!view) return <p className="hr-status">Loading…</p>

  const { done, current } = view
  const finished = isFinished(view)
  const score = done.reduce((sum, p) => sum + p.points, 0)

  const start = async () => {
    setRevealOpen(true) // so the last prompt's answers are shown before the results
    setStartError(await act({ type: 'start' }))
  }
  const advance = () => (finished ? setRevealOpen(false) : void start())

  let body: ReactNode
  if (current) {
    body = (
      <PromptView
        key={done.length}
        prompt={current.text}
        kind={current.kind}
        number={done.length + 1}
        total={view.total}
        endsAt={receivedAt + current.remainingMs}
        onAnswer={(text) => act({ type: 'answer', text })}
        onTimeout={() => act({ type: 'timeout' })}
      />
    )
  } else if (done.length === 0) {
    body = (
      <Intro kicker={kicker} total={view.total} busy={busy} onStart={start}>
        {intro}
      </Intro>
    )
  } else if (revealOpen || !finished) {
    body = (
      <Reveal outcome={done[done.length - 1]} number={done.length} total={view.total} last={finished} busy={busy} onNext={advance} />
    )
  } else {
    body = (
      <Results kicker={kicker} view={view} score={score} note={note}>
        {results(view)}
      </Results>
    )
  }

  return (
    <section className="hr">
      <div className="hr__main">
        {body}
        {startError && (
          <p className="hr-status" role="alert">
            {startError}
          </p>
        )}
      </div>
      <Ladder score={score} answered={done.length} total={view.total} />
    </section>
  )
}

// --------------------------------------------------------------------------- intro

interface IntroProps {
  kicker: string
  total: number
  busy: boolean
  onStart: () => void
  children?: ReactNode
}

function Intro({ kicker, total, busy, onStart, children }: IntroProps) {
  return (
    <div className="hr-intro">
      <p className="hr-intro__kicker">{kicker}</p>
      <h1 className="hr-intro__title">
        High<span>roll</span>
      </h1>
      <p className="hr-intro__tagline">
        {total} prompts · {SECONDS_PER_PROMPT} seconds each · rarer answers score higher
      </p>
      <p className="hr-intro__how">
        Each prompt asks you to name something from TFT: a champion, trait, item or augment. Any valid answer counts,
        but the fewer sets it has appeared in, the more it's worth. Find the rarest answer to hit the{' '}
        <strong>⭐⭐⭐</strong>.
      </p>
      <ul className="hr-legend" aria-label="Rarity tiers">
        {([1, 2, 3, 4, 5] as Tier[]).map((t) => (
          <li key={t} className={`hr-tier hr-tier--${t}`}>
            {TIER_INFO[t].name}
          </li>
        ))}
        <li className="hr-tier hr-tier--jackpot">⭐⭐⭐ 150</li>
      </ul>
      <button type="button" className="btn-primary hr-intro__start" onClick={onStart} disabled={busy} autoFocus>
        Start rolling
      </button>
      {children}
    </div>
  )
}

function MoreGames({ onTftordle, onExplore }: { onTftordle: () => void; onExplore: () => void }) {
  return (
    <div className="hr-more">
      <button type="button" className="hr-more__card" onClick={onTftordle}>
        <strong>
          <GameIcon name="tftordle" /> TFTordle
        </strong>
        <span>7 guess-the-answer puzzles with clues</span>
      </button>
      <button type="button" className="hr-more__card" onClick={onExplore}>
        <strong>
          <GameIcon name="explore" /> Explore
        </strong>
        <span>Unlimited games and trivia for any set</span>
      </button>
    </div>
  )
}

// --------------------------------------------------------------------------- prompt

interface PromptViewProps {
  prompt: string
  kind: string
  number: number
  total: number
  /** When the timer runs out, on this device's clock */
  endsAt: number
  /** Both resolve to why the move didn't count, or null if it did */
  onAnswer: (text: string) => Promise<string | null>
  onTimeout: () => Promise<string | null>
}

function PromptView({ prompt, kind, number, total, endsAt, onAnswer, onTimeout }: PromptViewProps) {
  const [now, setNow] = useState(() => Date.now())
  const [text, setText] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [stuck, setStuck] = useState(false)
  const timedOut = useRef(false)
  const queued = useRef('')
  const remaining = Math.max(0, (endsAt - now) / 1000)

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 100)
    return () => clearInterval(id)
  }, [])

  const timeUp = () =>
    onTimeout().then((problem) => {
      if (problem === null) return
      setMessage(problem)
      setStuck(true)
    })

  // An answer sent just in time gets its reply before the prompt is given up.
  useEffect(() => {
    if (remaining > 0 || sending || timedOut.current) return
    timedOut.current = true
    void timeUp()
  })

  const submit = async () => {
    if (!text.trim() || remaining <= 0) return
    setText('') // now rather than after the reply, so typing on isn't wiped
    if (sending) {
      queued.current = text // sent as soon as the current answer has its reply
      return
    }
    setSending(true)
    for (let next = text; next; ) {
      const problem = await onAnswer(next)
      if (problem === null) return // this prompt is over, and so is this component
      setMessage(problem)
      next = queued.current
      queued.current = ''
    }
    setSending(false)
  }

  const urgent = remaining <= 5
  return (
    <div className="hr-card">
      <div className="hr-card__top">
        <span>
          Prompt {number} of {total}
        </span>
        <span className={`hr-timer${urgent ? ' hr-timer--urgent' : ''}`} aria-live="off">
          {Math.ceil(remaining)}s
        </span>
      </div>
      <div className="hr-timebar" aria-hidden="true">
        <div style={{ width: `${(remaining / SECONDS_PER_PROMPT) * 100}%` }} className={urgent ? 'is-urgent' : ''} />
      </div>
      <h2 className="hr-card__prompt">{prompt}</h2>
      <form
        className="hr-answer"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <input
          type="text"
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setMessage(null)
          }}
          autoFocus
          maxLength={100}
          autoComplete="off"
          spellCheck={false}
          placeholder={`Type a ${kind}…`}
          aria-label="Your answer"
        />
        <button type="submit" className="btn-primary" disabled={!text.trim()}>
          Lock in
        </button>
      </form>
      <p className="hr-card__message" role="status">
        {message ?? 'Typos, nicknames and short names are fine. Rare answers are worth more.'}
      </p>
      {stuck && (
        <button type="button" className="btn-secondary" onClick={() => void timeUp()}>
          Try again
        </button>
      )}
    </div>
  )
}

// --------------------------------------------------------------------------- reveal

function AnswerChip({ answer }: { answer: Answer }) {
  return (
    <span className={`hr-chip hr-tier--${answer.jackpot ? 'jackpot' : answer.tier}`}>
      {answer.image && <img src={asset(answer.image)} alt="" />}
      {answer.name}
    </span>
  )
}

interface RevealProps {
  outcome: PromptOutcome
  number: number
  total: number
  last: boolean
  busy: boolean
  onNext: () => void
}

function Reveal({ outcome, number, total, last, busy, onNext }: RevealProps) {
  const { answer, common, rare } = outcome
  return (
    <div className="hr-card">
      <div className="hr-card__top">
        <span>
          Prompt {number} of {total}
        </span>
      </div>
      <h2 className="hr-card__prompt hr-card__prompt--small">{outcome.text}</h2>

      {answer ? (
        <div className={`hr-verdict hr-tier--${answer.jackpot ? 'jackpot' : answer.tier}`}>
          {answer.image && <img src={asset(answer.image)} alt="" />}
          <div>
            <p className="hr-verdict__tier">
              {answer.jackpot ? '⭐⭐⭐ The rarest answer!' : TIER_INFO[answer.tier].name}
            </p>
            <p className="hr-verdict__name">{answer.name}</p>
            <p className="hr-verdict__detail">
              In {answer.appearances} set{answer.appearances === 1 ? '' : 's'}
            </p>
          </div>
          <p className="hr-verdict__points">+{answer.points}</p>
        </div>
      ) : (
        <div className="hr-verdict hr-verdict--miss">
          <div>
            <p className="hr-verdict__tier">Time's up</p>
            <p className="hr-verdict__name">No answer</p>
          </div>
          <p className="hr-verdict__points">+0</p>
        </div>
      )}

      <p className="hr-reveal__count">{outcome.validAnswers} valid answers</p>
      <div className="hr-reveal__lists">
        <div>
          <h3>Most common</h3>
          <div className="hr-reveal__chips">
            {common.map((a) => (
              <AnswerChip key={a.name} answer={a} />
            ))}
          </div>
        </div>
        <div>
          <h3>Rarest</h3>
          <div className="hr-reveal__chips">
            {rare.map((a) => (
              <AnswerChip key={a.name} answer={a} />
            ))}
          </div>
        </div>
      </div>

      <button type="button" className="btn-primary hr-reveal__next" onClick={onNext} disabled={busy} autoFocus>
        {last ? 'See results →' : 'Next prompt →'}
      </button>
    </div>
  )
}

// --------------------------------------------------------------------------- results

interface ResultsProps {
  kicker: string
  view: HighrollView
  score: number
  note: ReactNode
  children: ReactNode
}

function Results({ kicker, view, score, note, children }: ResultsProps) {
  return (
    <div className="hr-card hr-results">
      <p className="hr-results__label">{kicker}</p>
      <p className="hr-results__score">
        {score}
        <small> pts</small>
      </p>
      <p className="hr-results__rank">{rankFor(score).name}</p>
      {note}

      <ol className="hr-results__rows">
        {view.done.map((p) => (
          <li key={p.text}>
            <span className="hr-results__prompt">{p.text}</span>
            {p.answer ? <AnswerChip answer={p.answer} /> : <span className="hr-chip hr-chip--miss">No answer</span>}
            <span className="hr-results__points">+{p.points}</span>
          </li>
        ))}
      </ol>
      {children}
    </div>
  )
}

/** Sharing, streaks and the wait for tomorrow. */
function DailyStats({ view, results }: { view: HighrollView; results: DayResult[] }) {
  const countdown = useCountdown()
  const [copied, setCopied] = useState(false)
  const stats = statsFrom(results, useToday())

  const share = async () => {
    try {
      await navigator.clipboard.writeText(shareHighroll(view.number, view.done.map((p) => p.answer), SITE_URL))
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  return (
    <>
      <button type="button" className="btn-primary" onClick={share}>
        {copied ? 'Copied!' : 'Copy result to share'}
      </button>

      <dl className="hr-results__stats">
        <div>
          <dt>Played</dt>
          <dd>{stats.played}</dd>
        </div>
        <div>
          <dt>Streak</dt>
          <dd>{stats.streak}</dd>
        </div>
        <div>
          <dt>Best</dt>
          <dd>{stats.best}</dd>
        </div>
      </dl>
      <p className="hr-results__next">
        Next Highroll in <strong>{countdown}</strong>
      </p>
    </>
  )
}

// --------------------------------------------------------------------------- ladder

function Ladder({ score, answered, total }: { score: number; answered: number; total: number }) {
  const current = rankFor(score)
  return (
    <aside className="hr-ladder" aria-label="Rank ladder">
      <div className="hr-ladder__score">
        <span>{score}</span>
        <small>
          pts · {answered}/{total}
        </small>
      </div>
      <ol>
        {[...RANKS].reverse().map((r) => (
          <li
            key={r.name}
            className={`hr-ladder__rank${r.name === current.name ? ' is-current' : ''}${score >= r.min ? ' is-reached' : ''}`}
          >
            <span>{r.name}</span>
            <small>{r.min}</small>
          </li>
        ))}
      </ol>
    </aside>
  )
}
