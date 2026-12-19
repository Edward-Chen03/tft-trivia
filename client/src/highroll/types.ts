/** Shape of public/data/highroll.json, written by scripts/build_highroll_index.py. */
export interface HighrollIndex {
  /** Sets with full data, in release order */
  sets: { id: string; name: string; released: string }[]
  champions: { name: string; icon: string | null; sets: Record<string, { c: number; t: string[] }> }[]
  traits: { name: string; icon: string | null; sets: string[] }[]
  items: { name: string; icon: string | null; components: string[]; sets: string[] }[]
  augments: { name: string; icon: string | null; tiers: Record<string, number>; sets: string[] }[]
}
