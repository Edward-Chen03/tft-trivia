import { hashString } from '../daily/date'
import { createRng, pick, type Rng } from '../quiz/rng'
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

export type EntityKind = 'champion' | 'trait' | 'item' | 'augment'

/** Rarity tiers, coloured like 1, 3, 4, 5 and 7-cost champions. */
export type Tier = 1 | 3 | 4 | 5 | 7
export const TIERS: Tier[] = [1, 3, 4, 5, 7]

/**
 * `top`: how far down a prompt's answers the tier reaches, rarest first. 0.15 is the rarest 15%.
 * Rarity is judged within the prompt because kinds differ so much: most traits were in one set,
 * most items in ten or more.
 */
export const TIER_INFO: Record<Tier, { name: string; emoji: string; points: number; top: number }> = {
  1: { name: 'Common', emoji: '⬜', points: 20, top: 1 },
  3: { name: 'Rare', emoji: '🟦', points: 50, top: 0.65 },
  4: { name: 'Epic', emoji: '🟪', points: 75, top: 0.45 },
  5: { name: 'Legendary', emoji: '🟨', points: 100, top: 0.3 },
  7: { name: 'Prismatic', emoji: '🌈', points: 150, top: 0.15 },
}

export interface Answer {
  name: string
  image: string | null
  /** Sets it appeared in: lower is rarer */
  appearances: number
  points: number
  tier: Tier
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

export interface Candidate {
  name: string
  image: string | null
  appearances: number
}

/**
 * Put answers into rarity tiers, most common first. Answers in equally many sets share the middle of
 * their places, so they always score the same, and a big tie for rarest isn't an easy Prismatic.
 */
export function scoreAnswers(candidates: Candidate[]): Answer[] {
  return candidates
    .map(({ name, image, appearances }) => {
      const rarer = candidates.filter((c) => c.appearances < appearances).length
      const tied = candidates.filter((c) => c.appearances === appearances).length
      const place = (rarer + tied / 2) / candidates.length
      const tier = [...TIERS].reverse().find((t) => place <= TIER_INFO[t].top)!
      return { name, image, appearances, points: TIER_INFO[tier].points, tier }
    })
    .sort((a, b) => b.appearances - a.appearances || a.name.localeCompare(b.name))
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

/** The newest set where the champion fits the prompt, so its picture is from a set that makes it a right answer. */
const lastSetWhere = (
  index: HighrollIndex,
  c: HighrollIndex['champions'][number],
  fits: (inSet: { c: number; t: string[] }) => boolean,
) => index.sets.filter((s) => c.sets[s.id] && fits(c.sets[s.id])).at(-1)?.id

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
    candidates: holders.get(t.name)!.map((c) => champCandidate(c, lastSetWhere(index, c, (s) => s.t.includes(t.name)))),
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
    candidates: champs.map((c) => champCandidate(c, lastSetWhere(index, c, (s) => s.c === cost))),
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

/** "Name a combined item built with a Recurve Bow in any set" */
const itemWithComponent: Template = (index, rng) => {
  const components = [...new Set(index.items.flatMap((i) => i.components))]
  const component = pick(rng, components)
  const items = index.items.filter((i) => i.components.includes(component))
  if (items.length < 6) return null
  return {
    kind: 'item',
    text: `Name a combined item built with ${component.endsWith('Gloves') ? component : withArticle(component)} in any set, other than emblems`,
    candidates: items.map((i) => ({ name: i.name, image: i.icon, appearances: i.sets.length })),
  }
}

/** "Name a Prismatic augment from Set 11 (Inkborn Fables)" */
const augmentInSet: Template = (index, rng) => {
  const sets = index.sets.filter((s) => s.full.includes('augment'))
  if (!sets.length) return null
  const set = pick(rng, sets)
  const tier = pick(rng, [2, 3])
  const augments = index.augments.filter((a) => a.tiers[set.id]?.includes(tier))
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
  return built && { ...built, text: built.text.replace(' in any set', '').replace('combined item', `combined item from ${setLabel(index.sets[0])}`) }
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
        answers: scoreAnswers([...unique.values()]),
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

export function shareHighroll(number: number, score: number, answers: (Answer | null)[], url: string): string {
  const squares = answers.map((a) => (a ? TIER_INFO[a.tier].emoji : '⬛')).join('')
  return `TFT Highroll #${number} · ${score} pts · ${rankFor(score).name}\n${squares}\n${url}`
}
