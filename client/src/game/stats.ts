import { addDays } from '../daily/date'

export interface DayResult {
  date: string
  /** Null while the day is unfinished */
  score: number | null
  /** Played on the day itself. Archive plays don't count towards stats. */
  ranked: boolean
}

export interface Stats {
  played: number
  streak: number
  maxStreak: number
  best: number
  average: number
}

export function statsFrom(results: DayResult[], today: string): Stats {
  const days = results
    .filter((r): r is DayResult & { score: number } => r.ranked && r.score !== null)
    .sort((a, b) => a.date.localeCompare(b.date))
  let run = 0
  let maxStreak = 0
  days.forEach((d, i) => {
    run = i > 0 && days[i - 1].date === addDays(d.date, -1) ? run + 1 : 1
    maxStreak = Math.max(maxStreak, run)
  })
  // A streak is still alive if the last day was yesterday: today can still be played.
  const last = days.at(-1)?.date
  const scores = days.map((d) => d.score)
  return {
    played: days.length,
    streak: last !== undefined && last >= addDays(today, -1) ? run : 0,
    maxStreak,
    best: Math.max(0, ...scores),
    average: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 0,
  }
}
