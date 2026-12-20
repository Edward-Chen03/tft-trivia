// Highroll prompts this browser got lately in unlimited rounds, so the next rounds ask something else.

/** `set`: a set id, or 'all' */
const key = (set: string) => `tft-highroll-seen:v1:${set}`

/** Prompts remembered per set (and for all sets): 10 rounds. */
export const SEEN_LIMIT = 70

/** Oldest first */
export function seenPrompts(set: string): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key(set)) ?? '[]')
    return Array.isArray(saved) ? saved.filter((t) => typeof t === 'string') : []
  } catch {
    return []
  }
}

export function addSeen(set: string, texts: string[]): void {
  try {
    const before = seenPrompts(set).filter((t) => !texts.includes(t))
    localStorage.setItem(key(set), JSON.stringify([...before, ...texts].slice(-SEEN_LIMIT)))
  } catch {
    // Storage is off or full: rounds are still random, they just might repeat.
  }
}
