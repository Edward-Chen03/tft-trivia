import { useCallback, useEffect, useState } from 'react'
import { asset, fetchSet } from '../data/api'
import type { SetSelection, SetSummary } from '../data/types'
import { generateQuiz, pickSetsToLoad, quizSetIds } from '../quiz/buildQuiz'
import { createRng } from '../quiz/rng'
import type { Question } from '../quiz/types'
import './Quiz.css'

interface QuizProps {
  selection: SetSelection
  sets: SetSummary[]
  onExit: () => void
}

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'playing'; questions: Question[]; index: number; picks: number[] }
  | { status: 'done'; questions: Question[]; picks: number[] }

async function loadQuiz(selection: SetSelection, sets: SetSummary[]): Promise<Question[]> {
  const rng = createRng()
  const ids = pickSetsToLoad(quizSetIds(selection, sets), rng)
  const data = await Promise.all(ids.map(fetchSet))
  const questions = generateQuiz(data, { rng, summaries: selection === 'all' ? sets : undefined })
  if (questions.length === 0) throw new Error('This set does not have enough data for questions yet.')
  return questions
}

export function Quiz({ selection, sets, onExit }: QuizProps) {
  const [state, setState] = useState<State>({ status: 'loading' })
  const [round, setRound] = useState(0)

  useEffect(() => {
    let cancelled = false
    loadQuiz(selection, sets)
      .then((questions) => !cancelled && setState({ status: 'playing', questions, index: 0, picks: [] }))
      .catch((e: unknown) => !cancelled && setState({ status: 'error', message: e instanceof Error ? e.message : String(e) }))
    return () => {
      cancelled = true
    }
  }, [selection, sets, round])

  const playAgain = () => {
    setState({ status: 'loading' })
    setRound((r) => r + 1)
  }

  if (state.status === 'loading') return <p className="quiz__status">Building your quiz…</p>
  if (state.status === 'error') {
    return (
      <div className="quiz__status">
        <p>Couldn't build a quiz: {state.message}</p>
        <button type="button" className="btn-secondary" onClick={onExit}>
          ← Change set or game
        </button>
      </div>
    )
  }
  if (state.status === 'done') {
    return <Results questions={state.questions} picks={state.picks} sets={sets} onPlayAgain={playAgain} onExit={onExit} />
  }
  return (
    <QuestionView
      key={state.index}
      question={state.questions[state.index]}
      number={state.index + 1}
      total={state.questions.length}
      score={state.picks.filter((p, i) => p === state.questions[i].answer).length}
      setLabel={setLabel(state.questions[state.index].setId, sets, selection === 'all')}
      onAnswered={(pick) => setState({ ...state, picks: [...state.picks, pick] })}
      onNext={() =>
        setState(
          state.index + 1 >= state.questions.length
            ? { status: 'done', questions: state.questions, picks: state.picks }
            : { ...state, index: state.index + 1 },
        )
      }
    />
  )
}

/** In All Sets mode each question shows which set it's about. */
function setLabel(setId: string, sets: SetSummary[], show: boolean): string | null {
  if (!show || setId === 'all') return null
  const s = sets.find((x) => x.id === setId)
  return s ? `Set ${s.id} · ${s.name}` : `Set ${setId}`
}

interface QuestionViewProps {
  question: Question
  number: number
  total: number
  score: number
  setLabel: string | null
  onAnswered: (pick: number) => void
  onNext: () => void
}

function QuestionView({ question, number, total, score, setLabel, onAnswered, onNext }: QuestionViewProps) {
  const [picked, setPicked] = useState<number | null>(null)
  const answered = picked !== null
  const isLast = number === total

  const choose = useCallback(
    (i: number) => {
      if (picked !== null) return
      setPicked(i)
      onAnswered(i)
    },
    [picked, onAnswered],
  )

  // Keyboard: 1-4 to answer, Enter or → for the next question.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return
      const n = Number(e.key)
      if (!answered && n >= 1 && n <= question.choices.length) choose(n - 1)
      else if (answered && (e.key === 'Enter' || e.key === 'ArrowRight')) {
        e.preventDefault()
        onNext()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [answered, choose, onNext, question.choices.length])

  const correct = picked === question.answer

  return (
    <div className="quiz">
      <div className="quiz__progress">
        <span>
          Question {number} of {total}
        </span>
        <span>Score: {score}</span>
      </div>
      <div className="quiz__bar" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={number - 1}>
        <div style={{ width: `${((number - (answered ? 0 : 1)) / total) * 100}%` }} />
      </div>

      <section className="quiz__card">
        {setLabel && <p className="quiz__set">{setLabel}</p>}
        {question.images.length > 0 && (
          <div className="quiz__images">
            {question.images.map((im, i) => (
              <img key={i} src={asset(im.src)} alt={im.alt} />
            ))}
          </div>
        )}
        <h2 className="quiz__prompt">{question.prompt}</h2>
        {question.quote && <blockquote className="quiz__quote">{question.quote}</blockquote>}

        <div className="quiz__choices">
          {question.choices.map((c, i) => {
            const state = !answered ? '' : i === question.answer ? 'correct' : i === picked ? 'wrong' : 'dim'
            return (
              <button
                key={i}
                type="button"
                className={`choice ${state ? `choice--${state}` : ''}`}
                onClick={() => choose(i)}
                aria-disabled={answered}
              >
                <kbd className="choice__key">{i + 1}</kbd>
                {c.image && <img className="choice__img" src={asset(c.image)} alt="" />}
                <span className="choice__label">{c.label}</span>
              </button>
            )
          })}
        </div>

        <div className="quiz__feedback" aria-live="polite">
          {answered && (
            <>
              <p className={`quiz__verdict quiz__verdict--${correct ? 'right' : 'wrong'}`}>{correct ? 'Correct!' : 'Not quite.'}</p>
              <p className="quiz__explanation">{question.explanation}</p>
              <button type="button" className="btn-primary" onClick={onNext} autoFocus>
                {isLast ? 'See results' : 'Next question →'}
              </button>
            </>
          )}
        </div>
      </section>
    </div>
  )
}

interface ResultsProps {
  questions: Question[]
  picks: number[]
  sets: SetSummary[]
  onPlayAgain: () => void
  onExit: () => void
}

function Results({ questions, picks, sets, onPlayAgain, onExit }: ResultsProps) {
  const score = picks.filter((p, i) => p === questions[i].answer).length
  const ratio = score / questions.length
  const verdict =
    ratio === 1 ? 'Flawless. Challenger-tier knowledge.' : ratio >= 0.7 ? 'Solid top 4.' : ratio >= 0.4 ? 'Not bad, keep playing.' : 'Rough lobby. Try again?'

  return (
    <div className="results">
      <p className="results__score">
        {score} <span>/ {questions.length}</span>
      </p>
      <p className="results__verdict">{verdict}</p>
      <div className="results__actions">
        <button type="button" className="btn-primary" onClick={onPlayAgain}>
          Play again
        </button>
        <button type="button" className="btn-secondary" onClick={onExit}>
          Change set or game
        </button>
      </div>

      <ol className="results__review">
        {questions.map((q, i) => {
          const right = picks[i] === q.answer
          const label = setLabel(q.setId, sets, q.setId !== 'all' && questions.some((o) => o.setId !== q.setId))
          return (
            <li key={q.key} className={right ? 'is-right' : 'is-wrong'}>
              <span className="results__mark" aria-label={right ? 'correct' : 'wrong'}>
                {right ? '✓' : '✗'}
              </span>
              <div>
                <p className="results__q">
                  {label && <span className="results__set">{label}</span>}
                  {q.prompt}
                  {q.quote && <span className="results__quote"> "{q.quote}"</span>}
                </p>
                <p className="results__a">
                  {!right && (
                    <>
                      You said <s>{q.choices[picks[i]]?.label}</s> ·{' '}
                    </>
                  )}
                  Answer: <strong>{q.choices[q.answer].label}</strong>
                </p>
              </div>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
