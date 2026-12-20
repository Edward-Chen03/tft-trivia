import { hashString } from '../daily/date'
import { createRng, pick, shuffle } from '../quiz/rng'
import type { SetData } from '../data/types'
import { squash } from './match'
import {
  champCandidate,
  EMBLEM_RULE,
  iconIn,
  scoreAnswers,
  setLabel,
  withArticle,
  type Candidate,
  type EntityKind,
  type HighrollDay,
} from './prompts'
import type { HighrollIndex } from './types'

/**
 * Highroll rounds about one set. One set only has so much to ask about, so instead of rolling random
 * prompts this lists every prompt the set can make, and draws from the ones not seen lately.
 */

interface SetPrompt {
  text: string
  candidates: Candidate[]
}

/** Prompts of the same form. A round uses each family once, so big families don't crowd out small ones. */
interface Family {
  kind: EntityKind
  prompts: SetPrompt[]
}

const MIN_ANSWERS = 5
const COSTS = [1, 2, 3, 4, 5]
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')
const TIER_NAMES: Record<number, string> = { 1: 'Silver', 2: 'Gold', 3: 'Prismatic' }

/**
 * What a round asks about. Null is any kind but traits: some sets have only 11 trait prompts, and two a
 * round would use them up. Shuffled, so the order is different every time.
 */
const ROUND: (EntityKind | null)[] = ['champion', 'champion', 'champion', 'champion', 'item', 'trait', null]

const pairs = <T>(list: T[]): [T, T][] => list.flatMap((a, i) => list.slice(i + 1).map((b): [T, T] => [a, b]))

/** Champion names without the form: "Nidalee (Cougar)" -> "nidalee" */
const baseName = (name: string) => squash(name.replace(/\s*\(.*?\)\s*$/, ''))

/** Every prompt that can be asked about a set. */
export function setFamilies(index: HighrollIndex, set: SetData): Family[] {
  const summary = index.sets.find((s) => s.id === set.id && s.full.includes('champion'))
  if (!summary) return []
  const { id } = summary
  const label = setLabel(summary)
  const families: Family[] = []
  const add = (kind: EntityKind, prompts: SetPrompt[]) => {
    const usable = prompts.filter((p) => new Set(p.candidates.map((c) => squash(c.name))).size >= MIN_ANSWERS)
    if (usable.length) families.push({ kind, prompts: usable })
  }

  // Champions
  const champions = index.champions.filter((c) => c.sets[id])
  type Champion = (typeof champions)[number]
  const champs = (text: string, fits: (c: Champion) => boolean): SetPrompt => ({
    text,
    candidates: champions.filter(fits).map((c) => champCandidate(c, id)),
  })
  const traitsOf = (c: Champion) => c.sets[id].t
  const held = [...new Set(champions.flatMap(traitsOf))].map((name) => ({
    name,
    size: champions.filter((c) => traitsOf(c).includes(name)).length,
  }))
  const otherSets = index.sets.filter((s) => s.id !== id)

  add('champion', COSTS.map((cost) => champs(`Name a ${cost}-cost champion from ${label}`, (c) => c.sets[id].c === cost)))
  add('champion', held.map((t) => champs(`Name ${withArticle(t.name)} champion from ${label}`, (c) => traitsOf(c).includes(t.name))))
  add(
    'champion',
    pairs(held.filter((t) => t.size >= 3)).map(([a, b]) =>
      champs(
        `Name a champion from ${label} who is ${withArticle(a.name)} or ${withArticle(b.name)}`,
        (c) => traitsOf(c).includes(a.name) || traitsOf(c).includes(b.name),
      ),
    ),
  )
  add(
    'champion',
    champions.map((other) =>
      champs(
        `Name a champion who shares a trait with ${other.name} in ${label}`,
        (c) => c !== other && traitsOf(c).some((t) => traitsOf(other).includes(t)),
      ),
    ),
  )
  add(
    'champion',
    LETTERS.map((l) => champs(`Name a champion from ${label} whose name starts with "${l}"`, (c) => c.name.toUpperCase().startsWith(l))),
  )
  add(
    'champion',
    otherSets
      .filter((s) => s.full.includes('champion'))
      .map((s) => champs(`Name a champion who was in both ${label} and ${setLabel(s)}`, (c) => s.id in c.sets)),
  )
  add(
    'champion',
    COSTS.map((cost) =>
      champs(`Name a champion from ${label} who was a ${cost}-cost in a different set`, (c) =>
        Object.entries(c.sets).some(([other, s]) => other !== id && s.c === cost),
      ),
    ),
  )
  const ranges = new Map<Champion, number[]>(
    champions.map((c) => {
      // Set 12 calls Nunu & Willump just "Nunu".
      const names = [squash(c.name), squash(c.name.split('&')[0])]
      return [c, set.champions.filter((s) => names.includes(baseName(s.name))).flatMap((s) => s.stats.range ?? [])]
    }),
  )
  if ([...ranges.values()].every((r) => r.length)) {
    add(
      'champion',
      COSTS.flatMap((cost) => [
        champs(`Name a melee (1 range) ${cost}-cost champion from ${label}`, (c) => c.sets[id].c === cost && ranges.get(c)!.includes(1)),
        champs(`Name a ranged (2+ range) ${cost}-cost champion from ${label}`, (c) => c.sets[id].c === cost && ranges.get(c)!.some((r) => r > 1)),
      ]),
    )
  }

  // Traits
  const traits = index.traits.filter((t) => t.sets.includes(id))
  const traitPrompt = (text: string, fits: (t: (typeof traits)[number]) => boolean): SetPrompt => ({
    text,
    candidates: traits.filter(fits).map((t) => ({ name: t.name, image: iconIn(t, id), appearances: t.sets.length })),
  })
  const bonusAt = new Map<string, Set<number | null>>()
  for (const t of set.traits) {
    const at = bonusAt.get(squash(t.name)) ?? new Set()
    for (const b of t.breakpoints) at.add(b.minUnits)
    bonusAt.set(squash(t.name), at)
  }
  add('trait', [traitPrompt(`Name a trait from ${label}`, () => true)])
  add(
    'trait',
    COSTS.map((cost) =>
      traitPrompt(`Name a trait from ${label} that a ${cost}-cost champion had`, (t) =>
        champions.some((c) => c.sets[id].c === cost && traitsOf(c).includes(t.name)),
      ),
    ),
  )
  add(
    'trait',
    [2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) =>
      traitPrompt(`Name a trait from ${label} with a breakpoint at exactly ${n} units`, (t) => bonusAt.get(squash(t.name))?.has(n) ?? false),
    ),
  )
  add('trait', LETTERS.map((l) => traitPrompt(`Name a trait from ${label} that starts with "${l}"`, (t) => t.name.toUpperCase().startsWith(l))))
  add('trait', otherSets.map((s) => traitPrompt(`Name a trait that was in both ${label} and ${setLabel(s)}`, (t) => t.sets.includes(s.id))))

  // Items, by this set's own recipes (Red Buff has had several)
  const recipes = new Map(
    set.items
      .filter((i) => i.category === 'combined' && i.composition.length === 2)
      .map((i) => [squash(i.name), i.composition]),
  )
  const items = index.items.filter((i) => recipes.has(squash(i.name)))
  const itemPrompt = (text: string, fits: (name: string, recipe: string[]) => boolean): SetPrompt => ({
    text: `${text}${EMBLEM_RULE}`,
    candidates: items
      .filter((i) => fits(i.name, recipes.get(squash(i.name))!))
      .map((i) => ({ name: i.name, image: iconIn(i, id), appearances: i.sets.length })),
  })
  const components = [...new Set(items.flatMap((i) => recipes.get(squash(i.name))!))]
  const some = (component: string) => (component.endsWith('Gloves') ? component : withArticle(component))
  add('item', components.map((c) => itemPrompt(`Name a combined item from ${label} built with ${some(c)}`, (_, recipe) => recipe.includes(c))))
  add(
    'item',
    pairs(components).map(([a, b]) =>
      itemPrompt(`Name a combined item from ${label} built with ${some(a)} or ${some(b)}`, (_, recipe) => recipe.includes(a) || recipe.includes(b)),
    ),
  )
  add('item', LETTERS.map((l) => itemPrompt(`Name a combined item from ${label} that starts with "${l}"`, (name) => name.toUpperCase().startsWith(l))))

  // Augments, where we know them all
  if (summary.full.includes('augment')) {
    const augments = index.augments.filter((a) => a.sets.includes(id))
    const augmentPrompt = (text: string, fits: (a: (typeof augments)[number]) => boolean): SetPrompt => ({
      text,
      candidates: augments.filter(fits).map((a) => ({ name: a.name, image: iconIn(a, id), appearances: a.sets.length })),
    })
    add('augment', [1, 2, 3].map((tier) => augmentPrompt(`Name a ${TIER_NAMES[tier]} augment from ${label}`, (a) => a.tiers[id]?.includes(tier) ?? false)))
    add('augment', LETTERS.map((l) => augmentPrompt(`Name an augment from ${label} that starts with "${l}"`, (a) => a.name.toUpperCase().startsWith(l))))
    add(
      'augment',
      otherSets
        .filter((s) => s.full.includes('augment'))
        .map((s) => augmentPrompt(`Name an augment that was in both ${label} and ${setLabel(s)}`, (a) => a.sets.includes(s.id))),
    )
  }
  return families
}

/**
 * A random round about one set. Rarity still counts appearances across every set.
 * `recent`: prompts already played, oldest first. They only come back once their kind has nothing new left.
 */
export function buildSetHighroll(
  date: string,
  index: HighrollIndex,
  set: SetData,
  seed: string,
  recent: readonly string[] = [],
): HighrollDay {
  const families = setFamilies(index, set)
  if (!families.length) throw new Error("This set doesn't have enough data for Highroll yet.")
  const rng = createRng(hashString(`${seed}:highroll:${set.id}`))
  const lastSeen = new Map(recent.map((text, i) => [text, i]))
  const used = new Set<Family>()

  const chosen = shuffle(rng, ROUND).map((slot) => {
    const kinds = [...new Set(families.filter((f) => f.kind !== 'trait' && !used.has(f)).map((f) => f.kind))]
    const kind = slot ?? pick(rng, kinds)
    const open = families.filter((f) => f.kind === kind && !used.has(f))
    const fresh = open
      .map((family) => ({ family, prompts: family.prompts.filter((p) => !lastSeen.has(p.text)) }))
      .filter((f) => f.prompts.length)
    let family: Family
    let prompt: SetPrompt
    if (fresh.length) {
      const from = pick(rng, fresh)
      family = from.family
      prompt = pick(rng, from.prompts)
    } else {
      const seen = open.flatMap((f) => f.prompts.map((p) => ({ family: f, prompt: p })))
      ;({ family, prompt } = seen.reduce((a, b) => (lastSeen.get(b.prompt.text)! < lastSeen.get(a.prompt.text)! ? b : a)))
    }
    used.add(family)
    return { kind, ...prompt }
  })

  return {
    date,
    prompts: chosen.map(({ kind, text, candidates }, i) => ({
      id: `${i}`,
      kind,
      text,
      answers: scoreAnswers([...new Map(candidates.map((c) => [squash(c.name), c])).values()]),
    })),
  }
}
