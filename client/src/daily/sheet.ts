// The reference sheet: everything a puzzle accepts as a guess, grouped and labelled with what
// guesses are compared on (cost, traits, components, tier, ...).
import { presentable } from '../data/complete'
import type { SetData, SetSummary } from '../data/types'
import { champions, norm, TIER_NAMES } from '../quiz/generators'
import { releasedLabel, type PuzzleKind } from './puzzles'

export interface SheetEntry {
  label: string
  image: string | null
  detail?: string
}

export interface SheetGroup {
  /** null when there's nothing to group by */
  title: string | null
  entries: SheetEntry[]
}

/** "Set 4.5: Fates" -> { id: "4.5", name: "Fates" } */
export function parseSetLabel(label: string): { id: string; name: string } | null {
  const match = /^Set ([\d.]+): (.+)$/.exec(label)
  return match && { id: match[1], name: match[2] }
}

interface Placed {
  group: string
  /** Groups are sorted by this */
  order: number
  detail?: string
}

const ITEM_GROUPS = ['combined', 'radiant', 'artifact']

/** Finds an option's group and detail in the set's data. */
function placer(kind: PuzzleKind, set: SetData): (label: string) => Placed | undefined {
  const data = presentable(set)
  const places = new Map<string, Placed>()
  // The first of two with the same name wins, as it does in the puzzle's options.
  const add = (name: string, place: Placed) => {
    if (!places.has(norm(name))) places.set(norm(name), place)
  }
  const champs = champions(data)
  if (kind === 'champion' || kind === 'ability' || kind === 'icon') {
    for (const c of champs) {
      if (c.cost !== null) add(c.name, { group: `${c.cost}-cost`, order: c.cost, detail: c.traits.join(' · ') })
    }
  }
  if (kind === 'item' || kind === 'icon') {
    for (const i of data.items) {
      const order = ITEM_GROUPS.indexOf(i.category)
      if (order === -1) continue
      const group = i.category[0].toUpperCase() + i.category.slice(1)
      add(i.name, { group, order, detail: i.composition.join(' + ') || undefined })
    }
  }
  if (kind === 'trait') {
    const names = new Set(champs.map((c) => c.name))
    for (const t of data.traits) {
      const units = t.champions.filter((n) => names.has(n)).length
      add(t.name, { group: 'Traits', order: 0, detail: `${units} champion${units === 1 ? '' : 's'}` })
    }
  }
  if (kind === 'augment') {
    for (const a of data.augments) {
      if (a.tier) add(a.name, { group: TIER_NAMES[a.tier] ?? `Tier ${a.tier}`, order: a.tier })
    }
  }
  return (label) => places.get(norm(label))
}

/** The sheet for a puzzle about one set. Without the set's data it's a plain list of the options. */
export function buildSheet(kind: PuzzleKind, options: SheetEntry[], set: SetData | null): SheetGroup[] {
  const plain = ({ label, image }: SheetEntry): SheetEntry => ({ label, image })
  if (!set) return [{ title: null, entries: options.map(plain) }]
  const place = placer(kind, set)
  const groups = new Map<string, SheetGroup & { order: number }>()
  for (const option of options) {
    // A stored daily can be older than the data, so a name may be missing from it.
    const { group, order, detail } = place(option.label) ?? { group: 'Other', order: Infinity }
    if (!groups.has(group)) groups.set(group, { title: group, order, entries: [] })
    groups.get(group)!.entries.push({ ...plain(option), detail })
  }
  const sorted = [...groups.values()].sort((a, b) => a.order - b.order)
  return sorted.map(({ title, entries }) => ({ title: sorted.length > 1 ? title : null, entries }))
}

/** The sheet for "which set is this?": every set with its release date. */
export function buildSetSheet(options: SheetEntry[], summaries: SetSummary[]): SheetGroup[] {
  const released = new Map(summaries.map((s) => [s.id, s.released]))
  const entries = options.map(({ label, image }) => {
    const date = released.get(parseSetLabel(label)?.id ?? '')
    return { label, image, detail: date && releasedLabel(date) }
  })
  return [{ title: null, entries }]
}
