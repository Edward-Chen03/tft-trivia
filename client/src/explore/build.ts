// Rounds for the Explore tab: the daily games with random content, for one set or all of them.
import { fetchSet, fetchSetIndex } from '../data/api'
import type { SetSelection } from '../data/types'
import { dateKey } from '../daily/date'
import { buildDaily, buildSetPuzzles } from '../daily/puzzles'
import type { GameId } from '../game/play'
import { fetchHighrollIndex } from '../highroll/data'
import { buildHighroll, buildSetHighroll, namePools } from '../highroll/prompts'

export type ExploreMode = 'trivia' | GameId

/** What the game's engine plays: the same shape as a stored daily. */
export async function buildRound(game: GameId, selection: SetSelection): Promise<unknown> {
  const date = dateKey()
  const seed = `${Date.now()}:${Math.random()}`
  if (game === 'tftordle') {
    const sets = await fetchSetIndex()
    if (selection === 'all') return buildDaily(date, sets, fetchSet, seed)
    return { date, number: 0, puzzles: buildSetPuzzles(await fetchSet(selection), sets, seed) }
  }
  const index = await fetchHighrollIndex()
  const day =
    selection === 'all' ? buildHighroll(date, index, seed) : buildSetHighroll(date, index, await fetchSet(selection), seed)
  return { ...day, pools: namePools(index, day) }
}
