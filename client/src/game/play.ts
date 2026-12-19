import { tftordleEngine, type TftordleAction, type TftordleView } from '../daily/engine'
import { highrollEngine, type HighrollAction, type HighrollView } from '../highroll/engine'
import type { Engine } from './engine'

export type GameId = 'highroll' | 'tftordle'
export const GAMES: GameId[] = ['highroll', 'tftordle']
export const GAME_NAMES: Record<GameId, string> = { highroll: 'Highroll', tftordle: 'TFTordle' }

export interface GameTypes {
  highroll: { action: HighrollAction; view: HighrollView }
  tftordle: { action: TftordleAction; view: TftordleView }
}

export interface PlayResult<G extends GameId> {
  view: GameTypes[G]['view']
  /** Why an answer wasn't accepted */
  message?: string
}

type AnyEngine = Engine<unknown, object, unknown, unknown>

/** Engines with their types erased, for code that handles either game's stored JSON. */
export const ENGINES = { highroll: highrollEngine, tftordle: tftordleEngine } as unknown as Record<GameId, AnyEngine>
