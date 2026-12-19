// The server side of a game move. Bundled into the Supabase function by scripts/build-function.mjs.
// It has no Supabase or Deno code of its own, so the tests run it against a real Postgres.
import { ENGINES, GAMES, type GameId } from './play'

export interface Attempt {
  state: object
  version: number
}

export interface AttemptWrite {
  state: object
  score: number | null
  finishedAt: string | null
}

export interface PlayStore {
  getDaily(game: GameId, date: string): Promise<unknown | null>
  getAttempt(userId: string, game: GameId, date: string): Promise<Attempt | null>
  /** False if the attempt already exists */
  createAttempt(userId: string, game: GameId, date: string, ranked: boolean, write: AttemptWrite): Promise<boolean>
  /** False if the attempt is no longer at `version` */
  updateAttempt(userId: string, game: GameId, date: string, version: number, write: AttemptWrite): Promise<boolean>
}

export interface PlayResponse {
  status: number
  body: object
}

const HOUR = 3_600_000
const utcDate = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/**
 * Puzzles change at the player's own midnight, so "today" spans every timezone: a date opens
 * when the first place on Earth (UTC+14) reaches it and stays live until the last (UTC-12) leaves it.
 */
export function dateStatus(date: string, now: number): 'future' | 'live' | 'past' {
  if (date > utcDate(now + 14 * HOUR)) return 'future'
  return date >= utcDate(now - 12 * HOUR) ? 'live' : 'past'
}

const fail = (status: number, error: string): PlayResponse => ({ status, body: { error } })

function validAction(game: GameId, action: unknown): boolean {
  if (typeof action !== 'object' || action === null) return false
  const a = action as Record<string, unknown>
  const shortText = (v: unknown) => typeof v === 'string' && v.length > 0 && v.length <= 100
  if (a.type === 'load') return true
  if (game === 'highroll') return a.type === 'start' || a.type === 'timeout' || (a.type === 'answer' && shortText(a.text))
  return a.type === 'guess' && Number.isInteger(a.puzzle) && (a.puzzle as number) >= 0 && shortText(a.label)
}

export async function handlePlay(body: unknown, userId: string | null, store: PlayStore, now: number): Promise<PlayResponse> {
  const { game, date, action } = (body ?? {}) as { game?: GameId; date?: string; action?: unknown }
  if (!game || !GAMES.includes(game)) return fail(400, 'Unknown game.')
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) return fail(400, 'Bad date.')
  if (!validAction(game, action)) return fail(400, 'Bad action.')
  const when = dateStatus(date, now)
  if (when === 'future') return fail(403, "That day isn't open yet.")

  const content = await store.getDaily(game, date)
  if (!content) return fail(404, "That day's puzzles aren't ready yet.")
  const engine = ENGINES[game]

  // Two tabs can move at once: if the attempt changed since we read it, replay the move on the new state.
  for (let tries = 0; tries < 4; tries++) {
    const attempt = userId ? await store.getAttempt(userId, game, date) : null
    const before = attempt?.state ?? engine.empty
    const { state, message } = engine.act(content, before, action, now)
    const reply = { status: 200, body: { view: engine.view(content, state, now), message } }
    if (state === before) return reply
    if (!userId) return fail(401, 'Sign in or play as a guest first.')

    const score = engine.score(content, state)
    const write = { state, score, finishedAt: score === null ? null : new Date(now).toISOString() }
    const saved = attempt
      ? await store.updateAttempt(userId, game, date, attempt.version, write)
      : await store.createAttempt(userId, game, date, when === 'live', write)
    if (saved) return reply
  }
  return fail(409, 'Too many moves at once. Try again.')
}
