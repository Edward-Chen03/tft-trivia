import { presentable } from '../data/complete'
import type { SetData, SetSummary } from '../data/types'
import { GENERATORS, setMechanic } from './generators'
import { pick, weightedPick, type Rng } from './rng'
import type { Question, QuestionKind } from './types'

export const QUIZ_LENGTH = 10

interface QuizOptions {
  count?: number
  rng: Rng
  /** All Sets mode: passing summaries enables cross-set questions */
  summaries?: SetSummary[]
}

/**
 * Builds a quiz from already-loaded sets. With several sets, each question picks a random
 * set. The same subject is never asked twice and the same question type never twice in a row.
 * May return fewer than `count` questions if the data runs out.
 */
export function generateQuiz(loaded: SetData[], { count = QUIZ_LENGTH, rng, summaries }: QuizOptions): Question[] {
  if (loaded.length === 0) return []
  const sets = loaded.map(presentable)
  const questions: Question[] = []
  const used = new Set<string>()
  let lastKind: QuestionKind | null = null

  for (let attempts = 0; questions.length < count && attempts < count * 40; attempts++) {
    let q: Question | null
    if (summaries && rng() < 0.1) {
      q = setMechanic(summaries, rng)
    } else {
      const set = pick(rng, sets)
      const options = GENERATORS.filter((g) => g.kind !== lastKind).map((g) => ({ value: g, weight: g.weight }))
      q = weightedPick(rng, options).generate(set, rng)
    }
    if (!q || used.has(q.key) || q.kind === lastKind) continue
    used.add(q.key)
    lastKind = q.kind
    questions.push(q)
  }
  return questions
}

/** Sets a quiz can draw from: one set, or all of them. */
export function quizSetIds(selection: string, summaries: SetSummary[]): string[] {
  if (selection !== 'all') return [selection]
  return summaries.map((s) => s.id)
}

/** For All Sets mode: only load as many sets as there are questions. */
export function pickSetsToLoad(ids: string[], rng: Rng, count = QUIZ_LENGTH): string[] {
  if (ids.length <= count) return ids
  const chosen = new Set<string>()
  while (chosen.size < count) chosen.add(pick(rng, ids))
  return [...chosen]
}
