// Progress kept in this browser, used when the site runs without a backend. Each game has its
// own key prefix, so Highroll and TFTordle keep separate histories.
import type { DayResult } from '../game/stats'

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage full or disabled (private mode): the game still works, it just won't remember.
  }
}

type Scores = Record<string, number>

export function createStore(prefix: string) {
  const ranked = () => read<{ history?: Scores }>(`${prefix}:stats`)?.history ?? {}
  const archive = () => read<Scores>(`${prefix}:archive`) ?? {}
  return {
    /** Null if nothing has been played that day */
    loadDay: <T extends object>(date: string): T | null => read<T>(`${prefix}:day:${date}`),
    saveDay: (date: string, state: object) => write(`${prefix}:day:${date}`, state),
    /** Record a finished day once. Only days played on the day are ranked. */
    recordDay(date: string, score: number, isRanked: boolean) {
      if (date in ranked() || date in archive()) return
      if (isRanked) write(`${prefix}:stats`, { history: { ...ranked(), [date]: score } })
      else write(`${prefix}:archive`, { ...archive(), [date]: score })
    },
    results(): DayResult[] {
      const list = (scores: Scores, isRanked: boolean) =>
        Object.entries(scores).map(([date, score]) => ({ date, score, ranked: isRanked }))
      return [...list(ranked(), true), ...list(archive(), false)]
    },
  }
}

export const STORES = { highroll: createStore('tft-highroll:v1'), tftordle: createStore('tft-daily:v1') }
