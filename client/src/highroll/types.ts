/** Pictures by set id, for sets whose picture isn't the newest one (`icon`) */
export type SetIcons = Record<string, string>

/** Shape of public/data/highroll.json, written by scripts/build_highroll_index.py. */
export interface HighrollIndex {
  /** In release order. `full`: what the set is complete enough to ask for a list of */
  sets: { id: string; name: string; released: string; full: ('champion' | 'augment')[] }[]
  champions: { name: string; icon: string | null; icons?: SetIcons; sets: Record<string, { c: number; t: string[] }> }[]
  traits: { name: string; icon: string | null; icons?: SetIcons; sets: string[] }[]
  /** `components`: everything it has been built with in any set */
  items: { name: string; icon: string | null; icons?: SetIcons; components: string[]; sets: string[] }[]
  augments: { name: string; icon: string | null; icons?: SetIcons; tiers: Record<string, number[]>; sets: string[] }[]
}
