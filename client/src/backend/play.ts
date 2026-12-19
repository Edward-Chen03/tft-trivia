// How the games reach their rules: through the server when there is a backend, else in the browser.
import { FunctionsHttpError } from '@supabase/supabase-js'
import { fetchSet, fetchSetIndex } from '../data/api'
import { dateKey } from '../daily/date'
import { buildDaily } from '../daily/puzzles'
import { STORES } from '../daily/storage'
import { ENGINES, type GameId, type GameTypes, type PlayResult } from '../game/play'
import type { DayResult } from '../game/stats'
import { fetchHighrollIndex } from '../highroll/data'
import { buildHighroll, namePools } from '../highroll/prompts'
import { ensurePlayer, supabase } from './supabase'

const contents = new Map<string, Promise<unknown>>()

async function buildContent(game: GameId, date: string): Promise<unknown> {
  if (game === 'tftordle') return buildDaily(date, await fetchSetIndex(), fetchSet)
  const index = await fetchHighrollIndex()
  const day = buildHighroll(date, index)
  return { ...day, pools: namePools(index, day) }
}

async function playLocal(game: GameId, date: string, action: unknown): Promise<object> {
  const id = `${game}:${date}`
  if (!contents.has(id)) {
    const building = buildContent(game, date)
    contents.set(id, building)
    building.catch(() => contents.delete(id))
  }
  const content = await contents.get(id)!
  const engine = ENGINES[game]
  const store = STORES[game]
  const before = store.loadDay(date) ?? engine.empty
  const now = Date.now()
  const { state, message } = engine.act(content, before, action, now)
  if (state !== before) {
    store.saveDay(date, state)
    const score = engine.score(content, state)
    if (score !== null) store.recordDay(date, score, date === dateKey())
  }
  return { view: engine.view(content, state, now), message }
}

async function playRemote(game: GameId, date: string, action: { type: string }): Promise<object> {
  if (action.type !== 'load') await ensurePlayer()
  const { data, error } = await supabase!.functions.invoke('play', { body: { game, date, action } })
  if (!error) return data
  if (error instanceof FunctionsHttpError) {
    const body = await (error.context as Response).json().catch(() => null)
    throw new Error(body?.error ?? 'Something went wrong on our side. Try again.')
  }
  throw new Error("Couldn't reach the server. Check your connection and try again.")
}

export function play<G extends GameId>(game: G, date: string, action: GameTypes[G]['action']): Promise<PlayResult<G>> {
  return (supabase ? playRemote : playLocal)(game, date, action) as Promise<PlayResult<G>>
}

/** This player's result for every day they've played. */
export async function fetchResults(game: GameId): Promise<DayResult[]> {
  if (!supabase) return STORES[game].results()
  const { data: auth } = await supabase.auth.getSession()
  if (!auth.session) return []
  const { data, error } = await supabase
    .from('attempts')
    .select('date, score, ranked')
    .eq('game', game)
    .order('date', { ascending: false })
  if (error) throw new Error(error.message)
  return data
}

export type Period = 'day' | 'week' | 'month' | 'all'

export interface LeaderboardRow {
  rank: number
  username: string
  score: number
  days: number
  is_me: boolean
}

export async function fetchLeaderboard(game: GameId, period: Period, date: string): Promise<LeaderboardRow[]> {
  const { data, error } = await supabase!.rpc('leaderboard', { p_game: game, p_period: period, p_date: date })
  if (error) throw new Error(error.message)
  return data
}

export interface DaySummary {
  players: number
  average: number | null
  beat_percent: number | null
}

export async function fetchDaySummary(game: GameId, date: string): Promise<DaySummary | null> {
  const { data, error } = await supabase!.rpc('day_summary', { p_game: game, p_date: date })
  if (error) throw new Error(error.message)
  return data[0] ?? null
}
