import type { Engine } from '../game/engine'
import {
  feedback,
  findOption,
  isCorrect,
  puzzlePoints,
  puzzleStatus,
  type Chip,
  type Clue,
  type DailyPuzzles,
  type PuzzleKind,
  type PuzzleStatus,
} from './puzzles'

export interface TftordleState {
  /** Guessed labels, one list per puzzle in PUZZLE_ORDER */
  guesses: string[][]
}

export type TftordleAction = { type: 'load' } | { type: 'guess'; puzzle: number; label: string }

export interface ChoiceView {
  label: string
  image: string | null
}

export interface PuzzleView {
  kind: PuzzleKind
  setLabel: string | null
  prompt: string
  options: ChoiceView[]
  /** Unlocked clues only */
  clues: Clue[]
  clueCount: number
  guesses: (ChoiceView & { correct: boolean; chips: Chip[] })[]
  status: PuzzleStatus
  points: number
  /** Only once the puzzle is over */
  reveal: { answer: string; image: string | null; explanation: string } | null
}

export interface TftordleView {
  date: string
  number: number
  puzzles: PuzzleView[]
}

const guessesFor = (state: TftordleState, i: number) => state.guesses[i] ?? []

export const tftordleEngine: Engine<DailyPuzzles, TftordleState, TftordleAction, TftordleView> = {
  empty: { guesses: [] },

  act(content, state, action) {
    if (action.type !== 'guess') return { state }
    const puzzle = content.puzzles[action.puzzle]
    if (!puzzle) return { state }
    const guesses = guessesFor(state, action.puzzle)
    if (puzzleStatus(puzzle, guesses).done) return { state }
    const option = findOption(puzzle, action.label)
    if (!option) return { state, message: 'Pick one of the suggestions.' }
    if (guesses.includes(option.label)) return { state, message: 'You already guessed that.' }
    return {
      state: {
        guesses: content.puzzles.map((_, i) =>
          i === action.puzzle ? [...guesses, option.label] : guessesFor(state, i),
        ),
      },
    }
  },

  view: (content, state) => ({
    date: content.date,
    number: content.number,
    puzzles: content.puzzles.map((p, i) => {
      const guesses = guessesFor(state, i)
      const status = puzzleStatus(p, guesses)
      return {
        kind: p.kind,
        setLabel: p.setLabel,
        prompt: p.prompt,
        options: p.options.map(({ label, image }) => ({ label, image })),
        clues: status.done ? p.clues : p.clues.slice(0, status.wrong + 1),
        clueCount: p.clues.length,
        guesses: guesses.map((label) => {
          const option = findOption(p, label)
          return {
            label,
            image: option?.image ?? null,
            correct: isCorrect(p, label),
            chips: option ? feedback(p, option) : [],
          }
        }),
        status,
        points: puzzlePoints(p, guesses),
        reveal: status.done ? { answer: p.answer, image: p.answerImage, explanation: p.explanation } : null,
      }
    }),
  }),

  score(content, state) {
    if (!content.puzzles.every((p, i) => puzzleStatus(p, guessesFor(state, i)).done)) return null
    return content.puzzles.reduce((sum, p, i) => sum + puzzlePoints(p, guessesFor(state, i)), 0)
  },
}
