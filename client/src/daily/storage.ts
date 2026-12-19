// Daily progress and stats live in localStorage: no accounts, no server. Each game gets its
// own store (its own key prefix), so TFTordle and Highroll keep separate streaks.
import { addDays } from './date'

export interface Stats {
  played: number
  streak: number
  maxStreak: number
  /** Last day the game was finished */
  lastDate: string | null
  /** Score per finished day */
  history: Record<string, number>
}

const EMPTY_STATS: Stats = { played: 0, streak: 0, maxStreak: 0, lastDate: null, history: {} }

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? ({ ...fallback, ...JSON.parse(raw) } as T) : fallback
  } catch {
    return fallback
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage full or disabled (private mode): the game still works, it just won't remember.
  }
}

export function createStore<Day extends object>(prefix: string) {
  return {
    loadDay(date: string, fallback: Day): Day {
      return read<Day>(`${prefix}:day:${date}`, fallback)
    },
    saveDay(date: string, day: Day) {
      write(`${prefix}:day:${date}`, day)
    },
    loadStats(): Stats {
      return read<Stats>(`${prefix}:stats`, EMPTY_STATS)
    },
    /** Record a finished day once. A streak continues if yesterday was finished too. */
    recordDay(date: string, score: number): Stats {
      const stats = this.loadStats()
      if (stats.history[date] !== undefined) return stats
      const streak = stats.lastDate === addDays(date, -1) ? stats.streak + 1 : 1
      const next: Stats = {
        played: stats.played + 1,
        streak,
        maxStreak: Math.max(stats.maxStreak, streak),
        lastDate: date,
        history: { ...stats.history, [date]: score },
      }
      write(`${prefix}:stats`, next)
      return next
    },
  }
}

/** The streak as of `today`: it's broken if neither today nor yesterday was finished. */
export function currentStreak(stats: Stats, today: string): number {
  return stats.lastDate === today || stats.lastDate === addDays(today, -1) ? stats.streak : 0
}

// --------------------------------------------------------------------------- TFTordle

export interface DayProgress {
  /** Guessed labels, one list per puzzle in PUZZLE_ORDER */
  guesses: string[][]
}

const tftordle = createStore<DayProgress>('tft-daily:v1')

export function loadProgress(date: string, puzzles: number): DayProgress {
  const saved = tftordle.loadDay(date, { guesses: [] })
  const guesses = Array.from({ length: puzzles }, (_, i) => (Array.isArray(saved.guesses[i]) ? saved.guesses[i] : []))
  return { guesses }
}

export const saveProgress = (date: string, progress: DayProgress) => tftordle.saveDay(date, progress)
export const loadStats = () => tftordle.loadStats()
export const recordDay = (date: string, score: number) => tftordle.recordDay(date, score)
