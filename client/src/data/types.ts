// Shapes of the files written by scripts/build_set_data.py into public/data/sets.

export interface SetSummary {
  /** "4", "4.5", ... */
  id: string
  /** Base set number (4 for both 4 and 4.5) */
  set: number
  name: string
  /** "YYYY-MM" */
  released: string
  accent: string
  /** Path to a champion icon, relative to the site root */
  cover: string | null
  mechanic: string | null
  /** True when only names and pictures are available (no traits or stats) */
  partial: boolean
  patch: string
  counts: { champions: number; traits: number; items: number; augments: number }
}

export interface Champion {
  apiName: string
  name: string
  cost: number | null
  traits: string[]
  role: string | null
  stats: Partial<Record<'hp' | 'damage' | 'armor' | 'magicResist' | 'attackSpeed' | 'range' | 'mana' | 'initialMana' | 'critChance' | 'critMultiplier', number>>
  ability: { name: string; desc: string; iconSource: string | null } | null
  icon: string | null
  iconSource: string | null
  splashSource: string | null
}

export interface Trait {
  apiName: string
  name: string
  desc: string
  breakpoints: { minUnits: number | null; maxUnits: number | null; style: number | null }[]
  champions: string[]
  icon: string | null
  iconSource: string | null
}

export type ItemCategory =
  | 'component'
  | 'combined'
  | 'emblem'
  | 'radiant'
  | 'shadow'
  | 'artifact'
  | 'support'
  | 'shimmerscale'
  | 'mechanic'
  | 'consumable'
  | 'other'

export interface Item {
  apiName: string
  name: string
  desc: string
  category: ItemCategory
  /** Component names, e.g. ["B.F. Sword", "Sparring Gloves"] */
  composition: string[]
  unique: boolean
  icon: string | null
  iconSource: string | null
}

export interface Augment {
  apiName: string
  name: string
  desc: string
  /** 1 = silver, 2 = gold, 3 = prismatic, when known */
  tier: number | null
  icon: string | null
  iconSource: string | null
}

export interface SetData {
  id: string
  set: number
  name: string
  released: string
  mechanic: { name: string; desc: string } | null
  partial: boolean
  champions: Champion[]
  traits: Trait[]
  items: Item[]
  augments: Augment[]
  source: { name: string; patch: string; url: string }
}

/** `'all'` means questions are drawn from every set. */
export type SetSelection = string | 'all'
