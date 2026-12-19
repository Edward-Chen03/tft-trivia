import { asset } from '../data/api'

// League of Legends icons, from Riot's Data Dragon and CommunityDragon.
type IconName =
  | 'champion' // Teemo
  | 'trait' // Conqueror
  | 'item' // Doran's Blade
  | 'augment' // Hexflash
  | 'ability' // Flash
  | 'zoom' // Farsight Alteration
  | 'set' // Hextech chest
  | 'results' // Challenger crest
  | 'streak' // Ignite
  | 'locked' // Stopwatch
  | 'tftordle' // Oracle Lens
  | 'practice' // Lost Chapter

/** Decorative: always shown next to its name. */
export function GameIcon({ name }: { name: IconName }) {
  return <img className={`game-icon game-icon--${name}`} src={asset(`ui/${name}.webp`)} alt="" />
}
