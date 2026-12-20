import { puzzleNumber } from '../daily/date'
import type { Engine } from '../game/engine'
import {
  judge,
  scoreAnswers,
  SECONDS_PER_PROMPT,
  type Answer,
  type EntityKind,
  type HighrollDay,
  type HighrollPrompt,
  type Judgement,
  type NamePools,
  type PromptResult,
} from './prompts'

/** A stored Highroll day: the prompts with all answers, plus every name we recognise. */
export interface HighrollContent extends HighrollDay {
  pools: NamePools
}

export interface HighrollState {
  results: PromptResult[]
  /** When the current prompt's timer started (ms), or null between prompts */
  startedAt: number | null
}

export type HighrollAction =
  | { type: 'load' }
  | { type: 'start' }
  | { type: 'answer'; text: string }
  | { type: 'timeout' }

/** A finished prompt */
export interface PromptOutcome {
  text: string
  kind: EntityKind
  answer: Answer | null
  points: number
  /** Every valid answer, most common first. Only sent once the whole game is over. */
  answers?: Answer[]
}

export interface HighrollView {
  date: string
  number: number
  total: number
  done: PromptOutcome[]
  /** The prompt being played. Later prompts are never included, so they can't be read early. */
  current: { text: string; kind: EntityKind; remainingMs: number } | null
}

const PROMPT_MS = SECONDS_PER_PROMPT * 1000
/** Extra time before an answer is refused, to allow for a slow connection. */
export const GRACE_MS = 2500

/** Why an answer didn't count. */
function explain({ reason, names }: Extract<Judgement, { ok: false }>, typed: string, kind: EntityKind): string {
  if (reason === 'unclear') {
    return names.length <= 3 ? `Did you mean ${names.join(' or ')}?` : `"${typed}" could be several things. Type a bit more.`
  }
  if (reason === 'doesnt-fit') return `${names.length === 1 ? names[0] : `"${typed}"`} doesn't fit this prompt. Try another.`
  return `"${typed}" isn't ${kind === 'item' || kind === 'augment' ? 'an' : 'a'} ${kind} we know. Check the spelling?`
}

/** Graded here rather than when the day was stored, so days stored under older rules score the same. */
const graded = (prompt: HighrollPrompt): HighrollPrompt => ({ ...prompt, answers: scoreAnswers(prompt.answers) })

/** The player's answer to a prompt, worth what its rarity is worth now: games from before the standard scores saved odd ones. */
const answerIn = (prompt: HighrollPrompt, result: PromptResult) =>
  prompt.answers.find((a) => a.name === result.answer) ?? null

export const highrollEngine: Engine<HighrollContent, HighrollState, HighrollAction, HighrollView> = {
  empty: { results: [], startedAt: null },

  act(content, state, action, now) {
    const { results, startedAt } = state
    const finish = (result: PromptResult) => ({ results: [...results, result], startedAt: null })
    const miss = () => finish({ answer: null, points: 0 })

    if (action.type === 'start') {
      if (startedAt !== null || results.length >= content.prompts.length) return { state }
      return { state: { results, startedAt: now } }
    }
    if (startedAt === null) return { state }
    if (action.type === 'timeout') return { state: miss() }
    if (action.type === 'answer') {
      if (now - startedAt > PROMPT_MS + GRACE_MS) return { state: miss() }
      const prompt = graded(content.prompts[results.length])
      const verdict = judge(prompt, action.text, content.pools)
      if (verdict.ok) return { state: finish({ answer: verdict.answer.name, points: verdict.answer.points }) }
      return { state, message: explain(verdict, action.text.trim(), prompt.kind) }
    }
    return { state }
  },

  view(content, { results, startedAt }, now) {
    const over = results.length >= content.prompts.length
    const playing = startedAt !== null ? content.prompts[results.length] : undefined
    return {
      date: content.date,
      number: puzzleNumber(content.date),
      total: content.prompts.length,
      done: results.map((r, i) => {
        const p = graded(content.prompts[i])
        const answer = answerIn(p, r)
        return {
          text: p.text,
          kind: p.kind,
          answer,
          points: answer?.points ?? 0,
          answers: over ? p.answers : undefined,
        }
      }),
      current: playing
        ? { text: playing.text, kind: playing.kind, remainingMs: Math.max(0, PROMPT_MS - (now - startedAt!)) }
        : null,
    }
  },

  score: (content, { results }) =>
    results.length >= content.prompts.length
      ? results.reduce((sum, r, i) => sum + (answerIn(graded(content.prompts[i]), r)?.points ?? 0), 0)
      : null,
}
