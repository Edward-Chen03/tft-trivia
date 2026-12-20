import { useEffect, useEffectEvent, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useGame, type GameSession } from '../backend/useGame'
import { asset, SITE_URL } from '../data/api'
import { formatDateKey, puzzleNumber } from '../daily/date'
import { useCountdown, useToday } from '../daily/hooks'
import { statsFrom, type DayResult } from '../game/stats'
import type { HighrollView, PromptOutcome } from '../highroll/engine'
import { RANKS, rankFor, SECONDS_PER_PROMPT, shareHighroll, TIER_INFO, TIERS, type Answer, type Tier } from '../highroll/prompts'
import { GameIcon } from './GameIcon'
import { PlayerNote } from './PlayerNote'
import './Highroll.css'

interface HighrollProps {
  date: string
  onTftordle: () => void
  onExplore: () => void
  onProfile: () => void
}

const pointsOf = (done: PromptOutcome[]) => done.reduce((sum, p) => sum + p.points, 0)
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
  /** For a round that can start by itself: still show the last answer's rarity before the results */
  startsRevealed?: boolean
}

/** The game itself, for a daily or an Explore round. */
export function HighrollBoard({ session, kicker, intro, note, results, startsRevealed = false }: HighrollBoardProps) {
  const { view, receivedAt, error, busy, act } = session
  const [revealOpen, setRevealOpen] = useState(startsRevealed)
  /** How many answers have had their rarity shown, so the ladder doesn't give one away early */
  const [shown, setShown] = useState(0)
  const [startError, setStartError] = useState<string | null>(null)

  if (error) return <p className="hr-status">{error}</p>
  if (!view) return <p className="hr-status">Loading…</p>

  const { done, current } = view
  const finished = isFinished(view)

  const start = async () => {
    setRevealOpen(true) // so the last answer's rarity is shown before the results
    setStartError(await act({ type: 'start' }))
  }
  const rolling = !current && !!done.at(-1)?.answer && (revealOpen || !finished) && shown < done.length
  const settled = rolling ? done.slice(0, -1) : done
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
      <Reveal outcome={done[done.length - 1]} number={done.length} total={view.total} last={finished} busy={busy} onShown={() => setShown(done.length)} onNext={advance} />
    )
  } else {
    body = (
      <Results kicker={kicker} view={view} score={pointsOf(done)} note={note}>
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
      <Ladder score={pointsOf(settled)} answered={settled.length} total={view.total} />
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
        but the fewer sets it has appeared in, the more it's worth.
      </p>
      <ul className="hr-legend" aria-label="Rarity tiers">
        {TIERS.map((t) => (
          <li key={t} className={`hr-tier hr-tier--${t}`}>
            {TIER_INFO[t].name} +{TIER_INFO[t].points}
          </li>
        ))}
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

/** Until the server has the current rules, it can still send the old tier 2. */
const tierOf = ({ tier }: Answer): Tier => (TIER_INFO[tier] ? tier : ((tier + 1) as Tier))

function AnswerChip({ answer, mine = false }: { answer: Answer; mine?: boolean }) {
  return (
    <span className={`hr-chip hr-tier--${tierOf(answer)}${mine ? ' hr-chip--mine' : ''}`}>
      {answer.image && <img src={asset(answer.image)} alt="" loading="lazy" />}
      {answer.name}
    </span>
  )
}

/** Sparks thrown out when the rarity lands. */
const SPARKS: Record<Tier, number> = { 1: 0, 3: 12, 4: 20, 5: 28, 7: 40 }
/** Times through all the colours before the rarity lands: longer for rarer answers, none for common ones. */
const SPINS: Record<Tier, number> = { 1: 0, 3: 1, 4: 2, 5: 3, 7: 4 }

/** The tier colour to show right now: it runs through them all, slowing down, and stops on `tier`. */
function useRarityRoll(tier: Tier, onLand: () => void): { showing: Tier; landed: boolean } {
  const still = SPINS[tier] === 0 || window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const last = still ? 0 : SPINS[tier] * TIERS.length + TIERS.indexOf(tier)
  const [step, setStep] = useState(0)
  const landed = step >= last
  const land = useEffectEvent(onLand)

  useEffect(() => {
    if (landed) {
      land()
      return
    }
    const id = setTimeout(() => setStep(step + 1), 45 + 165 * (step / last) ** 2)
    return () => clearTimeout(id)
  }, [step, last, landed])

  return { showing: landed ? tier : TIERS[step % TIERS.length], landed }
}

interface RarityBurstProps {
  answer: Answer
  points: number
  onLand: () => void
}

/** The answer spins through the rarity colours, then bursts in its own. */
function RarityBurst({ answer, points, onLand }: RarityBurstProps) {
  const tier = tierOf(answer)
  const { showing, landed } = useRarityRoll(tier, onLand)
  return (
    <div className={`hr-burst hr-tier--${showing} ${landed ? 'is-landed' : 'is-rolling'}`}>
      <div className="hr-burst__stage">
        <div className="hr-burst__fx" aria-hidden="true">
          <i className="hr-burst__glow" />
          {landed && tier > 1 && (
            <>
              <i className="hr-burst__rays" />
              <i className="hr-burst__ring" />
              <i className="hr-burst__ring hr-burst__ring--late" />
            </>
          )}
          {landed &&
            Array.from({ length: SPARKS[tier] }, (_, i) => (
              <i
                key={i}
                className="hr-burst__spark"
                style={{ '--angle': `${(360 / SPARKS[tier]) * i}deg`, '--reach': `${105 + ((i * 37) % 60)}px` } as CSSProperties}
              />
            ))}
        </div>
        <div className="hr-burst__hex">
          <div>
            {answer.image ? (
              <img
                src={asset(answer.image)}
                alt=""
                // Trait icons are 32px and some items 64px: the CSS keeps those from being stretched until they blur.
                onLoad={(e) => e.currentTarget.style.setProperty('--px', `${e.currentTarget.naturalHeight}px`)}
              />
            ) : (
              answer.name[0]
            )}
          </div>
        </div>
      </div>
      <ul className="hr-burst__pips" aria-hidden="true">
        {TIERS.map((t) => (
          <li key={t} className={`hr-tier--${t}${t === showing ? ' is-lit' : ''}`} />
        ))}
      </ul>
      <p className="hr-burst__name">{answer.name}</p>
      <div className="hr-burst__result">
        <p className="hr-burst__tier">{TIER_INFO[tier].name}</p>
        <p className="hr-burst__points">+{points}</p>
        <p className="hr-burst__detail">
          In {answer.appearances} set{answer.appearances === 1 ? '' : 's'}
        </p>
      </div>
    </div>
  )
}

interface RevealProps {
  outcome: PromptOutcome
  number: number
  total: number
  last: boolean
  busy: boolean
  /** The rarity has been revealed */
  onShown: () => void
  onNext: () => void
}

/** How rare the answer was. The other answers wait for the results page. */
function Reveal({ outcome, number, total, last, busy, onShown, onNext }: RevealProps) {
  return (
    <div className="hr-card hr-reveal">
      <div className="hr-card__top">
        <span>
          Prompt {number} of {total}
        </span>
      </div>
      <h2 className="hr-card__prompt hr-card__prompt--small">{outcome.text}</h2>

      {outcome.answer ? (
        <RarityBurst answer={outcome.answer} points={outcome.points} onLand={onShown} />
      ) : (
        <div className="hr-burst hr-burst--miss">
          <p className="hr-burst__tier">Time's up</p>
          <p className="hr-burst__name">No answer</p>
          <p className="hr-burst__points">+0</p>
        </div>
      )}

      <button type="button" className="btn-primary" onClick={onNext} disabled={busy} autoFocus>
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
          <ResultRow key={p.text} outcome={p} />
        ))}
      </ol>
      {children}
    </div>
  )
}

/** A prompt and the player's answer. Click it to see every valid answer, rarest first. */
function ResultRow({ outcome }: { outcome: PromptOutcome }) {
  const { text, answer, answers, points } = outcome
  const row = (
    <>
      <span className="hr-results__prompt">
        {text}
        {answers && <span className="hr-results__more">All {answers.length} possible answers</span>}
      </span>
      {answer ? <AnswerChip answer={answer} /> : <span className="hr-chip hr-chip--miss">No answer</span>}
      <span className="hr-results__points">+{points}</span>
    </>
  )
  if (!answers) {
    return (
      <li>
        <div className="hr-results__row">{row}</div>
      </li>
    )
  }
  return (
    <li>
      <details>
        <summary className="hr-results__row">{row}</summary>
        <ul className="hr-results__answers">
          {[...answers].reverse().map((a) => (
            <li key={a.name}>
              <AnswerChip answer={a} mine={a.name === answer?.name} />
            </li>
          ))}
        </ul>
      </details>
    </li>
  )
}

/** Sharing, streaks and the wait for tomorrow. */
function DailyStats({ view, results }: { view: HighrollView; results: DayResult[] }) {
  const countdown = useCountdown()
  const [copied, setCopied] = useState(false)
  const stats = statsFrom(results, useToday())

  const share = async () => {
    try {
      await navigator.clipboard.writeText(shareHighroll(view.number, pointsOf(view.done), view.done.map((p) => p.answer), SITE_URL))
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
