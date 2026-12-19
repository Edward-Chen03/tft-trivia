// The daily puzzle follows the player's local calendar, like Wordle: a new one at local midnight.

/** The first daily puzzle (#1). */
export const LAUNCH_DATE = '2026-12-18'

const pad = (n: number) => String(n).padStart(2, '0')

/** Local date as "YYYY-MM-DD". */
export function dateKey(date: Date = new Date()): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** Whole days from a to b, both "YYYY-MM-DD". Calendar arithmetic, so DST can't shift it. */
export function daysBetween(a: string, b: string): number {
  const utc = (k: string) => {
    const [y, m, d] = k.split('-').map(Number)
    return Date.UTC(y, m - 1, d)
  }
  return Math.round((utc(b) - utc(a)) / 86_400_000)
}

export function puzzleNumber(key: string): number {
  return daysBetween(LAUNCH_DATE, key) + 1
}

/** The "YYYY-MM-DD" key `days` days after `key`. */
export function addDays(key: string, days: number): string {
  const [y, m, d] = key.split('-').map(Number)
  return dateKey(new Date(y, m - 1, d + days))
}

export function msUntilMidnight(now: Date = new Date()): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  return next.getTime() - now.getTime()
}

export function formatCountdown(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`
}

/** "2026-12-18" -> "Dec 18, 2026" */
export function formatDateKey(key: string): string {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

/** Every day of a "YYYY-MM" month, as "YYYY-MM-DD" keys. */
export function monthDays(month: string): string[] {
  const [y, m] = month.split('-').map(Number)
  return Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) => `${month}-${pad(i + 1)}`)
}

/** "2026-12" plus 1 -> "2027-01" */
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number)
  return dateKey(new Date(y, m - 1 + n, 1)).slice(0, 7)
}

/** 0 = Sunday */
export function weekday(key: string): number {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d).getDay()
}

/** "2026-12" -> "December 2026" */
export function formatMonth(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
}

/** FNV-1a: turns "2026-12-18:champion" into a seed for the puzzle's random choices. */
export function hashString(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}
