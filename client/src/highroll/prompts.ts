import { hashString } from '../daily/date'
import { createRng, pick, shuffle, type Rng } from '../quiz/rng'
import type { SetData } from '../data/types'
import type { HighrollIndex, SetIcons } from './types'
import { match, squash } from './match'

/**
 * Highroll: 7 "name a ..." prompts a day, a short timer each, and any valid answer counts.
 * Rarer answers score more. There are no players to measure rarity from, so it comes from the
 * data: how many sets a champion / trait / item / augment has appeared in. Ashe (18 sets) is
 * a common answer; a champion from one set is a rare one.
 */

export const PROMPTS_PER_DAY = 7
export const SECONDS_PER_PROMPT = 30
export const JACKPOT_POINTS = 150

export type EntityKind = 'champion' | 'trait' | 'item' | 'augment'

/** Rarity tiers, coloured like champion costs: 1-cost grey (common) to 5-cost gold (rarest). */
export type Tier = 1 | 2 | 3 | 4 | 5

export const TIER_INFO: Record<Tier, { name: string; emoji: string }> = {
  1: { name: 'Common', emoji: '⬜' },
  2: { name: 'Uncommon', emoji: '🟩' },
  3: { name: 'Rare', emoji: '🟦' },
  4: { name: 'Epic', emoji: '🟪' },
  5: { name: 'Legendary', emoji: '🟨' },
}

export interface Answer {
  name: string
  image: string | null
  /** Sets it appeared in: lower is rarer */
  appearances: number
  points: number
  tier: Tier
  /** The single rarest answer: the ⭐⭐⭐ */
  jackpot: boolean
}

export interface HighrollPrompt {
  id: string
  kind: EntityKind
  text: string
  /** Valid answers, most common first */
  answers: Answer[]
}

export interface HighrollDay {
  date: string
  prompts: HighrollPrompt[]
}

// --------------------------------------------------------------------------- helpers

const setLabel = (s: { id: string; name: string }) => `Set ${s.id} (${s.name})`

interface Candidate {
  name: string
  image: string | null
  appearances: number
}

/**
 * Score answers by rarity. Rank by appearances (ties share their average rank), map the rank
 * onto 10..100 points, and mark one of the rarest as the jackpot.
 */
export function scoreAnswers(candidates: Candidate[], rng: Rng): Answer[] {
  const sorted = [...candidates].sort((a, b) => b.appearances - a.appearances || a.name.localeCompare(b.name))
  const n = sorted.length
  const rankOf = new Map<number, number>()
  for (let i = 0; i < n; ) {
    let j = i
    while (j + 1 < n && sorted[j + 1].appearances === sorted[i].appearances) j++
    rankOf.set(sorted[i].appearances, (i + j) / 2)
    i = j + 1
  }
  const fewest = sorted[n - 1].appearances
  const rarest = sorted.filter((c) => c.appearances === fewest)
  const jackpot = pick(rng, rarest).name

  return sorted.map((c) => {
    const pct = n > 1 ? rankOf.get(c.appearances)! / (n - 1) : 1
    const tier: Tier = pct < 0.2 ? 1 : pct < 0.45 ? 2 : pct < 0.7 ? 3 : pct < 0.9 ? 4 : 5
    const isJackpot = c.name === jackpot
    return {
      ...c,
      points: isJackpot ? JACKPOT_POINTS : Math.round(10 + 90 * pct),
      tier: isJackpot ? 5 : tier,
      jackpot: isJackpot,
    }
  })
}

type Template = (index: HighrollIndex, rng: Rng) => Omit<HighrollPrompt, 'answers' | 'id'> & { candidates: Candidate[] } | null

const appearancesOf = (e: { sets: Record<string, unknown> | string[] }) =>
  Array.isArray(e.sets) ? e.sets.length : Object.keys(e.sets).length

/** The picture from that set, or the newest one when the prompt isn't about one set. */
const iconIn = (e: { icon: string | null; icons?: SetIcons }, setId?: string) => (setId && e.icons?.[setId]) || e.icon

const champCandidate = (c: HighrollIndex['champions'][number], setId?: string): Candidate => ({
  name: c.name,
  image: iconIn(c, setId),
  appearances: appearancesOf(c),
})

// --------------------------------------------------------------------------- templates

const withArticle = (name: string) => `${/^[AEIOU]/i.test(name) ? 'an' : 'a'} ${name}`

/** "Name a champion who has been a Mage in any set" */
const championWithTraitEver: Template = (index, rng) => {
  const holders = new Map<string, HighrollIndex['champions']>()
  for (const c of index.champions) {
    for (const t of new Set(Object.values(c.sets).flatMap((s) => s.t))) {
      holders.set(t, [...(holders.get(t) ?? []), c])
    }
  }
  const traits = index.traits.filter((t) => t.sets.length >= 2 && (holders.get(t.name)?.length ?? 0) >= 8)
  if (!traits.length) return null
  const t = pick(rng, traits)
  return {
    kind: 'champion',
    text: `Name a champion who has been ${withArticle(t.name)} in any set`,
    candidates: holders.get(t.name)!.map((c) => champCandidate(c)),
  }
}

/** "Name a 4-cost champion from Set 4 (Fates)" */
const championCostInSet: Template = (index, rng) => {
  const set = pick(rng, index.sets.filter((s) => s.full.includes('champion')))
  const cost = pick(rng, [1, 2, 3, 4, 5])
  const champs = index.champions.filter((c) => c.sets[set.id]?.c === cost)
  if (champs.length < 7) return null
  return {
    kind: 'champion',
    text: `Name a ${cost}-cost champion from ${setLabel(set)}`,
    candidates: champs.map((c) => champCandidate(c, set.id)),
  }
}

/** "Name a Bruiser from Set 9 (Runeterra Reforged)" */
const championTraitInSet: Template = (index, rng) => {
  const set = pick(rng, index.sets.filter((s) => s.full.includes('champion')))
  const byTrait = new Map<string, HighrollIndex['champions']>()
  for (const c of index.champions) for (const t of c.sets[set.id]?.t ?? []) byTrait.set(t, [...(byTrait.get(t) ?? []), c])
  const traits = [...byTrait.entries()].filter(([, cs]) => cs.length >= 5)
  if (!traits.length) return null
  const [trait, champs] = pick(rng, traits)
  return {
    kind: 'champion',
    text: `Name ${withArticle(trait)} champion from ${setLabel(set)}`,
    candidates: champs.map((c) => champCandidate(c, set.id)),
  }
}

/** "Name a champion whose name starts with K" */
const championLetter: Template = (index, rng) => {
  const letter = pick(rng, 'ABCDEFGHIJKLMNOPRSTVWXYZ'.split(''))
  const champs = index.champions.filter((c) => c.name.toUpperCase().startsWith(letter))
  if (champs.length < 6) return null
  return {
    kind: 'champion',
    text: `Name a champion whose name starts with "${letter}"`,
    candidates: champs.map((c) => champCandidate(c)),
  }
}

/** "Name a champion who has been a 5-cost in at least one set" */
const championEverCost: Template = (index, rng) => {
  const cost = pick(rng, [1, 5])
  const champs = index.champions.filter((c) => Object.values(c.sets).some((s) => s.c === cost))
  return {
    kind: 'champion',
    text: `Name a champion who has been a ${cost}-cost in at least one set`,
    candidates: champs.map((c) => champCandidate(c)),
  }
}

/** "Name a trait from Set 6 (Gizmos & Gadgets)" */
const traitInSet: Template = (index, rng) => {
  const set = pick(rng, index.sets.filter((s) => s.full.includes('champion')))
  const traits = index.traits.filter((t) => t.sets.includes(set.id))
  if (traits.length < 10) return null
  return {
    kind: 'trait',
    text: `Name a trait from ${setLabel(set)}`,
    candidates: traits.map((t) => ({ name: t.name, image: iconIn(t, set.id), appearances: t.sets.length })),
  }
}

/** "Name a combined item built with a Recurve Bow" */
const itemWithComponent: Template = (index, rng) => {
  const components = [...new Set(index.items.flatMap((i) => i.components))]
  const component = pick(rng, components)
  const items = index.items.filter((i) => i.components.includes(component))
  if (items.length < 6) return null
  return {
    kind: 'item',
    text: `Name a combined item built with ${/^[AEIOU]/i.test(component) ? 'an' : 'a'} ${component}`,
    candidates: items.map((i) => ({ name: i.name, image: i.icon, appearances: i.sets.length })),
  }
}

/** "Name a Prismatic augment from Set 11 (Inkborn Fables)" */
const augmentInSet: Template = (index, rng) => {
  const sets = index.sets.filter((s) => s.full.includes('augment'))
  if (!sets.length) return null
  const set = pick(rng, sets)
  const tier = pick(rng, [2, 3])
  const augments = index.augments.filter((a) => a.tiers[set.id] === tier)
  if (augments.length < 15) return null
  return {
    kind: 'augment',
    text: `Name a ${tier === 3 ? 'Prismatic' : 'Gold'} augment from ${setLabel(set)}`,
    candidates: augments.map((a) => ({ name: a.name, image: iconIn(a, set.id), appearances: a.sets.length })),
  }
}

/** "Name a champion from Set 4 (Fates) whose name starts with K" */
const championLetterInSet: Template = (index, rng) => {
  const set = pick(rng, index.sets)
  const byLetter = new Map<string, HighrollIndex['champions']>()
  for (const c of index.champions.filter((c) => c.sets[set.id])) {
    const letter = c.name[0].toUpperCase()
    byLetter.set(letter, [...(byLetter.get(letter) ?? []), c])
  }
  const letters = [...byLetter.entries()].filter(([, cs]) => cs.length >= 5)
  if (!letters.length) return null
  const [letter, champs] = pick(rng, letters)
  return {
    kind: 'champion',
    text: `Name a champion from ${setLabel(set)} whose name starts with "${letter}"`,
    candidates: champs.map((c) => champCandidate(c, set.id)),
  }
}

/** "Name a combined item from Set 4 (Fates) built with a Recurve Bow" */
const itemInSet: Template = (index, rng) => {
  const built = itemWithComponent(index, rng)
  return built && { ...built, text: built.text.replace('combined item', `combined item from ${setLabel(index.sets[0])}`) }
}

/** One template per slot (or a choice between a few), so every day has a mix. */
const SLOTS: Template[][] = [
  [championWithTraitEver],
  [championCostInSet],
  [itemWithComponent],
  [traitInSet],
  [championTraitInSet],
  [championLetter, championEverCost],
  [augmentInSet, traitInSet],
]

/** The slots for a round about one set. */
const SET_SLOTS: Template[][] = [
  [championCostInSet],
  [championTraitInSet],
  [itemInSet],
  [traitInSet, championLetterInSet, championCostInSet],
  [championTraitInSet, championCostInSet],
  [itemInSet, championCostInSet],
  [augmentInSet, championCostInSet, championTraitInSet],
]

/** The index cut down to one set, with that set's own recipes (Red Buff has had several). */
function indexFor(index: HighrollIndex, set: SetData): HighrollIndex {
  const recipes = new Map(
    set.items
      .filter((i) => i.category === 'combined' && i.composition.length === 2)
      .map((i) => [squash(i.name), i.composition]),
  )
  return {
    sets: index.sets.filter((s) => s.id === set.id && s.full.includes('champion')),
    champions: index.champions.filter((c) => c.sets[set.id]),
    traits: index.traits.filter((t) => t.sets.includes(set.id)),
    items: index.items.flatMap((i) => {
      const components = recipes.get(squash(i.name))
      return components ? [{ ...i, components, icon: iconIn(i, set.id) }] : []
    }),
    augments: index.augments.filter((a) => a.sets.includes(set.id)),
  }
}

/** A random round about one set. Rarity still counts appearances across every set. */
export function buildSetHighroll(date: string, index: HighrollIndex, set: SetData, seed: string): HighrollDay {
  const scoped = indexFor(index, set)
  if (!scoped.sets.length) throw new Error("This set doesn't have enough data for Highroll yet.")
  return buildHighroll(date, scoped, seed, SET_SLOTS)
}

/** A day's prompts. Seeded by the date unless told otherwise (stored days use a random seed). */
export function buildHighroll(date: string, index: HighrollIndex, seed = date, slots = SLOTS): HighrollDay {
  const prompts: HighrollPrompt[] = []
  const seen = new Set<string>()
  slots.forEach((templates, slot) => {
    const rng = createRng(hashString(`${seed}:highroll:${slot}`))
    for (let attempt = 0; attempt < 60; attempt++) {
      const built = pick(rng, templates)(index, rng)
      if (!built || seen.has(built.text)) continue
      const unique = new Map(built.candidates.map((c) => [squash(c.name), c]))
      if (unique.size < 5) continue
      seen.add(built.text)
      prompts.push({
        id: `${slot}`,
        kind: built.kind,
        text: built.text,
        answers: scoreAnswers([...unique.values()], rng),
      })
      break
    }
  })
  return { date, prompts }
}

// --------------------------------------------------------------------------- answering

export type Judgement =
  | { ok: true; answer: Answer }
  /** `names`: what we took the answer to mean */
  | { ok: false; reason: 'unknown' | 'doesnt-fit' | 'unclear'; names: string[] }

/** Every name we recognise per kind, to tell "doesn't fit" from "never heard of it" */
export type NamePools = Partial<Record<EntityKind, string[]>>

export function namePools(index: HighrollIndex, day: HighrollDay): NamePools {
  const all = { champion: index.champions, trait: index.traits, item: index.items, augment: index.augments }
  return Object.fromEntries(day.prompts.map((p) => [p.kind, all[p.kind].map((e) => e.name)]))
}

/**
 * Is the typed answer valid for this prompt? It's matched against every name we know, not just the
 * valid ones, so a real name that doesn't fit is never "corrected" into one that does.
 */
export function judge(prompt: HighrollPrompt, input: string, pools: NamePools): Judgement {
  const { names, exact } = match(input, [...new Set([...prompt.answers.map((a) => a.name), ...(pools[prompt.kind] ?? [])])])
  const fits = prompt.answers.filter((a) => names.includes(a.name))
  // "Cybernetic Implants" can be any of its tiers, but "tactician" could be three different items.
  if (fits.length === 1 || (fits.length > 1 && exact)) return { ok: true, answer: fits[0] }
  if (fits.length > 1) return { ok: false, reason: 'unclear', names }
  return { ok: false, reason: names.length ? 'doesnt-fit' : 'unknown', names }
}

// --------------------------------------------------------------------------- results

export interface PromptResult {
  /** The matched answer name, or null when time ran out */
  answer: string | null
  points: number
}

export const RANKS = [
  { name: 'Iron', min: 0 },
  { name: 'Bronze', min: 60 },
  { name: 'Silver', min: 130 },
  { name: 'Gold', min: 200 },
  { name: 'Platinum', min: 270 },
  { name: 'Emerald', min: 340 },
  { name: 'Diamond', min: 410 },
  { name: 'Master', min: 480 },
  { name: 'Grandmaster', min: 550 },
  { name: 'Challenger', min: 630 },
] as const

export function rankFor(score: number): (typeof RANKS)[number] {
  return [...RANKS].reverse().find((r) => score >= r.min) ?? RANKS[0]
}

export function totalScore(results: PromptResult[]): number {
  return results.reduce((sum, r) => sum + r.points, 0)
}

export function shareHighroll(number: number, answers: (Answer | null)[], url: string): string {
  const score = answers.reduce((sum, a) => sum + (a?.points ?? 0), 0)
  const squares = answers.map((a) => (!a ? '⬛' : a.jackpot ? '⭐' : TIER_INFO[a.tier].emoji)).join('')
  return `TFT Highroll #${number} · ${score} pts · ${rankFor(score).name}\n${squares}\n${url}`
}

/** Reorder helper kept separate so the UI can show a few examples of each end. */
export function examples(prompt: HighrollPrompt, count = 3): { common: Answer[]; rare: Answer[] } {
  const common = prompt.answers.slice(0, count)
  const jackpot = prompt.answers.find((a) => a.jackpot)!
  const rest = shuffle(createRng(hashString(prompt.text)), prompt.answers.filter((a) => a.tier === 5 && !a.jackpot))
  return { common, rare: [jackpot, ...rest].slice(0, count) }
}
