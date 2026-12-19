import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { asset } from '../data/api'
import { formatDateKey, puzzleNumber } from '../daily/date'
import { useCountdown, useToday } from '../daily/hooks'
import { createStore, currentStreak, type Stats } from '../daily/storage'
import { fetchHighrollIndex, type HighrollIndex } from '../highroll/data'
import {
  buildHighroll,
  examples,
  judge,
  PROMPTS_PER_DAY,
  RANKS,
  rankFor,
  SECONDS_PER_PROMPT,
  shareHighroll,
  TIER_INFO,
  totalScore,
  type Answer,
  type HighrollDay,
  type HighrollPrompt,
  type PromptResult,
  type Tier,
} from '../highroll/prompts'
import './Highroll.css'

interface HighrollSave {
  results: PromptResult[]
  /** When the current prompt's timer started (ms), or null between prompts */
  startedAt: number | null
}

const store = createStore<HighrollSave>('tft-highroll:v1')
const EMPTY: HighrollSave = { results: [], startedAt: null }

interface HighrollProps {
  onTftordle: () => void
  onPractice: () => void
}

export function Highroll({ onTftordle, onPractice }: HighrollProps) {
  const today = useToday()
  const [index, setIndex] = useState<HighrollIndex | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [save, setSave] = useState<{ date: string; data: HighrollSave }>(() => ({ date: today, data: store.loadDay(today, EMPTY) }))
  const [revealOpen, setRevealOpen] = useState(false)
  const [stats, setStats] = useState<Stats>(() => store.loadStats())

  useEffect(() => {
    fetchHighrollIndex().then(setIndex, (e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  }, [])

  // Midnight passed: switch to the new day's save (state derived during render).
  if (save.date !== today) {
    setSave({ date: today, data: store.loadDay(today, EMPTY) })
    setRevealOpen(false)
  }

  const day = useMemo(() => (index ? buildHighroll(today, index) : null), [index, today])

  if (error) return <p className="hr-status">Couldn't load Highroll: {error}</p>
  if (!index || !day || save.date !== today) return <p className="hr-status">Loading…</p>

  const { results, startedAt } = save.data
  const score = totalScore(results)
  const number = puzzleNumber(today)

  const update = (data: HighrollSave) => {
    store.saveDay(today, data)
    setSave({ date: today, data })
  }

  const start = () => update({ ...save.data, startedAt: Date.now() })

  const finish = (result: PromptResult) => {
    const next = { results: [...results, result], startedAt: null }
    update(next)
    setRevealOpen(true)
    if (next.results.length === day.prompts.length) setStats(store.recordDay(today, totalScore(next.results)))
  }

  const advance = () => {
    setRevealOpen(false)
    if (results.length < day.prompts.length) start()
  }

  let body: ReactNode
  if (startedAt !== null && results.length < day.prompts.length) {
    body = (
      <PromptView
        key={results.length}
        prompt={day.prompts[results.length]}
        number={results.length + 1}
        startedAt={startedAt}
        index={index}
        onAnswer={(answer) => finish({ answer: answer.name, points: answer.points })}
        onTimeout={() => finish({ answer: null, points: 0 })}
      />
    )
  } else if (results.length === 0) {
    body = <Intro number={number} today={today} onStart={start} onTftordle={onTftordle} onPractice={onPractice} />
  } else if (revealOpen || results.length < day.prompts.length) {
    const i = results.length - 1
    body = (
      <Reveal
        prompt={day.prompts[i]}
        result={results[i]}
        number={i + 1}
        last={results.length === day.prompts.length}
        onNext={advance}
      />
    )
  } else {
    body = (
      <Results
        number={number}
        day={day}
        results={results}
        stats={stats}
        today={today}
        onTftordle={onTftordle}
        onPractice={onPractice}
      />
    )
  }

  return (
    <section className="hr">
      <div className="hr__main">{body}</div>
      <Ladder score={score} answered={results.length} />
    </section>
  )
}

// --------------------------------------------------------------------------- intro

function Intro({
  number,
  today,
  onStart,
  onTftordle,
  onPractice,
}: {
  number: number
  today: string
  onStart: () => void
  onTftordle: () => void
  onPractice: () => void
}) {
  return (
    <div className="hr-intro">
      <p className="hr-intro__kicker">
        Daily #{number} · {formatDateKey(today)}
      </p>
      <h1 className="hr-intro__title">
        High<span>roll</span>
      </h1>
      <p className="hr-intro__tagline">
        {PROMPTS_PER_DAY} prompts · {SECONDS_PER_PROMPT} seconds each · rarer answers score higher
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
      <button type="button" className="btn-primary hr-intro__start" onClick={onStart} autoFocus>
        Start rolling
      </button>
      <MoreGames onTftordle={onTftordle} onPractice={onPractice} />
    </div>
  )
}

function MoreGames({ onTftordle, onPractice }: { onTftordle: () => void; onPractice: () => void }) {
  return (
    <div className="hr-more">
      <button type="button" className="hr-more__card" onClick={onTftordle}>
        <strong>🧩 TFTordle</strong>
        <span>7 guess-the-answer puzzles with clues</span>
      </button>
      <button type="button" className="hr-more__card" onClick={onPractice}>
        <strong>📚 Practice</strong>
        <span>Unlimited quizzes for any set</span>
      </button>
    </div>
  )
}

// --------------------------------------------------------------------------- prompt

interface PromptViewProps {
  prompt: HighrollPrompt
  number: number
  startedAt: number
  index: HighrollIndex
  onAnswer: (answer: Answer) => void
  onTimeout: () => void
}

function PromptView({ prompt, number, startedAt, index, onAnswer, onTimeout }: PromptViewProps) {
  const [now, setNow] = useState(() => Date.now())
  const [text, setText] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const timedOut = useRef(false)
  const remaining = Math.max(0, SECONDS_PER_PROMPT - (now - startedAt) / 1000)

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 100)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    if (remaining <= 0 && !timedOut.current) {
      timedOut.current = true
      onTimeout()
    }
  }, [remaining, onTimeout])

  const submit = () => {
    if (!text.trim() || remaining <= 0) return
    const verdict = judge(prompt, text, index)
    if (verdict.ok) {
      timedOut.current = true
      onAnswer(verdict.answer)
      return
    }
    setMessage(
      verdict.reason === 'doesnt-fit'
        ? `${verdict.name} doesn't fit this prompt. Try another.`
        : `"${text.trim()}" isn't a ${prompt.kind} we know. Check the spelling?`,
    )
    setText('')
  }

  const urgent = remaining <= 5
  return (
    <div className="hr-card">
      <div className="hr-card__top">
        <span>
          Prompt {number} of {PROMPTS_PER_DAY}
        </span>
        <span className={`hr-timer${urgent ? ' hr-timer--urgent' : ''}`} aria-live="off">
          {Math.ceil(remaining)}s
        </span>
      </div>
      <div className="hr-timebar" aria-hidden="true">
        <div style={{ width: `${(remaining / SECONDS_PER_PROMPT) * 100}%` }} className={urgent ? 'is-urgent' : ''} />
      </div>
      <h2 className="hr-card__prompt">{prompt.text}</h2>
      <form
        className="hr-answer"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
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
          autoComplete="off"
          spellCheck={false}
          placeholder={`Type a ${prompt.kind}…`}
          aria-label="Your answer"
        />
        <button type="submit" className="btn-primary" disabled={!text.trim()}>
          Lock in
        </button>
      </form>
      <p className="hr-card__message" role="status">
        {message ?? 'Typos and nicknames are fine. Rare answers are worth more.'}
      </p>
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

function Reveal({
  prompt,
  result,
  number,
  last,
  onNext,
}: {
  prompt: HighrollPrompt
  result: PromptResult
  number: number
  last: boolean
  onNext: () => void
}) {
  const answer = result.answer ? prompt.answers.find((a) => a.name === result.answer) ?? null : null
  const { common, rare } = examples(prompt)
  return (
    <div className="hr-card">
      <div className="hr-card__top">
        <span>
          Prompt {number} of {PROMPTS_PER_DAY}
        </span>
      </div>
      <h2 className="hr-card__prompt hr-card__prompt--small">{prompt.text}</h2>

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

      <p className="hr-reveal__count">{prompt.answers.length} valid answers</p>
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

      <button type="button" className="btn-primary hr-reveal__next" onClick={onNext} autoFocus>
        {last ? 'See results →' : 'Next prompt →'}
      </button>
    </div>
  )
}

// --------------------------------------------------------------------------- results

interface ResultsProps {
  number: number
  day: HighrollDay
  results: PromptResult[]
  stats: Stats
  today: string
  onTftordle: () => void
  onPractice: () => void
}

function Results({ number, day, results, stats, today, onTftordle, onPractice }: ResultsProps) {
  const countdown = useCountdown()
  const [copied, setCopied] = useState(false)
  const score = totalScore(results)
  const best = Math.max(0, ...Object.values(stats.history))

  const share = async () => {
    try {
      await navigator.clipboard.writeText(shareHighroll(number, day, results))
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className="hr-card hr-results">
      <p className="hr-results__label">Highroll #{number}</p>
      <p className="hr-results__score">
        {score}
        <small> pts</small>
      </p>
      <p className="hr-results__rank">{rankFor(score).name}</p>

      <ol className="hr-results__rows">
        {day.prompts.map((p, i) => {
          const r = results[i]
          const a = r?.answer ? p.answers.find((x) => x.name === r.answer) : null
          return (
            <li key={p.id}>
              <span className="hr-results__prompt">{p.text}</span>
              {a ? <AnswerChip answer={a} /> : <span className="hr-chip hr-chip--miss">No answer</span>}
              <span className="hr-results__points">+{r?.points ?? 0}</span>
            </li>
          )
        })}
      </ol>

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
          <dd>{currentStreak(stats, today)}</dd>
        </div>
        <div>
          <dt>Best</dt>
          <dd>{best}</dd>
        </div>
      </dl>
      <p className="hr-results__next">
        Next Highroll in <strong>{countdown}</strong>
      </p>
      <MoreGames onTftordle={onTftordle} onPractice={onPractice} />
    </div>
  )
}

// --------------------------------------------------------------------------- ladder

function Ladder({ score, answered }: { score: number; answered: number }) {
  const current = rankFor(score)
  return (
    <aside className="hr-ladder" aria-label="Rank ladder">
      <div className="hr-ladder__score">
        <span>{score}</span>
        <small>
          pts · {answered}/{PROMPTS_PER_DAY}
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
