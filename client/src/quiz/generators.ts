import type { Champion, Item, SetData, SetSummary, Trait } from '../data/types'
import { pick, sample, shuffle, type Rng } from './rng'
import type { Choice, Question, QuestionKind, QuizImage } from './types'

/**
 * Each generator builds one multiple-choice question from a set's data, or returns null
 * when the set can't support it (e.g. Set 19 launched without trait data). Every generator must
 * guarantee exactly one correct choice.
 */
export type Generator = (set: SetData, rng: Rng) => Question | null

const CHOICES = 4

// --------------------------------------------------------------------------- helpers

function img(src: string | null, alt: string): QuizImage[] {
  return src ? [{ src, alt }] : []
}

/** Shuffle the correct choice in with 3 distractors whose labels differ from it and each other. */
function withChoices(rng: Rng, correct: Choice, pool: Choice[]): { choices: Choice[]; answer: number } | null {
  const seen = new Set([norm(correct.label)])
  const distinct: Choice[] = []
  for (const c of shuffle(rng, pool)) {
    const key = norm(c.label)
    if (seen.has(key)) continue
    seen.add(key)
    distinct.push(c)
    if (distinct.length === CHOICES - 1) break
  }
  if (distinct.length < CHOICES - 1) return null
  const choices = shuffle(rng, [correct, ...distinct])
  return { choices, answer: choices.indexOf(correct) }
}

export function norm(s: string): string {
  return s.trim().toLowerCase()
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Replace a name in a description so it doesn't give the answer away. Single-word names
 * also match words built on them ("Ionia" -> "Ionians", "Assassin" -> "Assassins").
 * Lookarounds instead of \b so names ending in "." (A.M.P.) still match.
 */
export function redact(text: string, name: string): string {
  const stem = /^[A-Za-z]{5,}$/.test(name) ? name.replace(/[aeiouy]$/i, '') : null
  const pattern = stem
    ? `${escapeRegExp(stem)}[A-Za-z]*`
    : `${escapeRegExp(name)}(?:s|es|ns|ans|ians|ites|ers)?` // Zaun -> Zaunites
  return text.replace(new RegExp(`(?<![A-Za-z0-9])${pattern}(?![A-Za-z0-9])`, 'gi'), '____')
}

/** "At the start of combat, they gain:" introduces a list we don't show. */
export const cutOff = (text: string) => /[:,]$/.test(text)

/** A description short and clean enough to quote: no unresolved values, not too long. */
export function quotable(text: string, min = 25, max = 240): string | null {
  const t = text.split('\n')[0].trim()
  if (t.length < min || t.length > max || t.includes('?') || cutOff(t)) return null
  return t
}

/**
 * One entry per champion name. Some champions are listed once per form with different
 * traits (Set 2 Qiyana's elements, Set 7.5 Nomsy), so their traits are merged.
 */
export function champions(set: SetData): Champion[] {
  const byName = new Map<string, Champion>()
  for (const c of set.champions) {
    const key = norm(c.name)
    const prev = byName.get(key)
    byName.set(key, prev ? { ...prev, traits: [...new Set([...prev.traits, ...c.traits])] } : c)
  }
  return [...byName.values()]
}

const champChoice = (c: Champion): Choice => ({ label: c.name, image: c.icon })
const traitChoice = (t: Trait): Choice => ({ label: t.name, image: t.icon })
const itemChoice = (i: Item): Choice => ({ label: i.name, image: i.icon })

/** Combined items whose recipe makes exactly one item in this set. */
export function recipeItems(set: SetData): Item[] {
  const combined = set.items.filter((i) => i.category === 'combined' && i.composition.length === 2)
  const counts = new Map<string, number>()
  for (const i of combined) counts.set(recipeKey(i), (counts.get(recipeKey(i)) ?? 0) + 1)
  return combined.filter((i) => counts.get(recipeKey(i)) === 1)
}

function recipeKey(i: Item): string {
  return [...i.composition].map(norm).sort().join('+')
}

export function firstSentence(text: string): string {
  const line = text.split('\n')[0]
  const m = line.match(/^.*?[.!](\s|$)/)
  return (m ? m[0] : line).trim()
}

export const TIER_NAMES: Record<number, string> = { 1: 'Silver', 2: 'Gold', 3: 'Prismatic' }

// --------------------------------------------------------------------------- champions

export const championCost: Generator = (set, rng) => {
  // A Set 7 Dragon is bought for more than its cost tier: 4-cost Idas took 8 gold, and 7 in Set 7.5.
  const pricey = (c: Champion) => set.set === 7 && c.traits.includes('Dragon')
  const pool = champions(set).filter((c) => c.cost !== null && c.cost >= 1 && c.cost <= 5 && !pricey(c))
  if (pool.length === 0) return null
  const c = pick(rng, pool)
  const label = (n: number) => `${n} gold`
  const built = withChoices(
    rng,
    { label: label(c.cost!), image: null },
    [1, 2, 3, 4, 5].filter((n) => n !== c.cost).map((n) => ({ label: label(n), image: null })),
  )
  if (!built) return null
  // Keep cost choices in ascending order: it reads better than a shuffle.
  const correct = built.choices[built.answer]
  const choices = [...built.choices].sort((a, b) => parseInt(a.label) - parseInt(b.label))
  return {
    kind: 'champion-cost',
    key: `champion-cost:${set.id}:${c.apiName}`,
    setId: set.id,
    prompt: `How much does ${c.name} cost?`,
    images: img(c.icon, c.name),
    choices,
    answer: choices.indexOf(correct),
    explanation: `${c.name} is a ${c.cost}-cost champion.`,
  }
}

export const championTrait: Generator = (set, rng) => {
  const traitsByName = new Map(set.traits.map((t) => [t.name, t]))
  const pool = champions(set).filter((c) => c.traits.some((t) => traitsByName.has(t)))
  if (pool.length === 0) return null
  const c = pick(rng, pool)
  const answer = traitsByName.get(pick(rng, c.traits.filter((t) => traitsByName.has(t))))!
  const built = withChoices(
    rng,
    traitChoice(answer),
    set.traits.filter((t) => !c.traits.includes(t.name)).map(traitChoice),
  )
  if (!built) return null
  return {
    kind: 'champion-trait',
    key: `champion-trait:${set.id}:${c.apiName}`,
    setId: set.id,
    prompt: `Which of these traits does ${c.name} have?`,
    images: img(c.icon, c.name),
    ...built,
    explanation: `${c.name}'s traits: ${c.traits.join(', ')}.`,
  }
}

export const traitChampion: Generator = (set, rng) => {
  const champs = champions(set)
  const byName = new Map(champs.map((c) => [c.name, c]))
  const pool = set.traits.filter((t) => t.champions.some((n) => byName.has(n)) && t.champions.length <= champs.length - 3)
  if (pool.length === 0) return null
  const t = pick(rng, pool)
  const answer = byName.get(pick(rng, t.champions.filter((n) => byName.has(n))))!
  const built = withChoices(
    rng,
    champChoice(answer),
    // A champion whose traits aren't known might have this one too.
    champs.filter((c) => c.traits.length > 0 && !c.traits.includes(t.name)).map(champChoice),
  )
  if (!built) return null
  return {
    kind: 'trait-champion',
    key: `trait-champion:${set.id}:${t.apiName}`,
    setId: set.id,
    prompt: `Which of these champions has the ${t.name} trait?`,
    images: img(t.icon, t.name),
    ...built,
    explanation: `${t.name}: ${t.champions.join(', ')}.`,
  }
}

export const championAbility: Generator = (set, rng) => {
  const champs = champions(set)
  const abilityCount = new Map<string, number>()
  for (const c of champs) {
    const n = norm(c.ability?.name ?? '')
    if (n) abilityCount.set(n, (abilityCount.get(n) ?? 0) + 1)
  }
  const pool = champs.filter((c) => {
    const name = c.ability?.name ?? ''
    // Skip abilities that are shared or that contain the champion's own name.
    return name.length > 1 && abilityCount.get(norm(name)) === 1 && !norm(name).includes(norm(c.name))
  })
  if (pool.length === 0) return null
  const c = pick(rng, pool)
  const built = withChoices(rng, champChoice(c), champs.filter((o) => o !== c && o.ability?.name).map(champChoice))
  if (!built) return null
  return {
    kind: 'champion-ability',
    key: `champion-ability:${set.id}:${c.apiName}`,
    setId: set.id,
    prompt: `Which champion's ability is called "${c.ability!.name}"?`,
    images: [],
    ...built,
    explanation: `"${c.ability!.name}" is ${c.name}'s ability.`,
  }
}

export const championIcon: Generator = (set, rng) => {
  const champs = champions(set)
  const pool = champs.filter((c) => c.icon)
  if (pool.length === 0) return null
  const c = pick(rng, pool)
  // Text-only choices: the icon is the question.
  const built = withChoices(
    rng,
    { label: c.name, image: null },
    champs.filter((o) => o !== c).map((o) => ({ label: o.name, image: null })),
  )
  if (!built) return null
  return {
    kind: 'champion-icon',
    key: `champion-icon:${set.id}:${c.apiName}`,
    setId: set.id,
    prompt: 'Which champion is this?',
    images: img(c.icon, 'Mystery champion'),
    ...built,
    explanation: `That's ${c.name}${c.cost ? `, a ${c.cost}-cost` : ''}${c.traits.length ? ` ${c.traits.join(' ')}` : ''}.`,
  }
}

// --------------------------------------------------------------------------- items

export const itemRecipe: Generator = (set, rng) => {
  const pool = recipeItems(set)
  if (pool.length < CHOICES) return null
  const it = pick(rng, pool)
  const components = new Map(set.items.filter((i) => i.category === 'component').map((i) => [norm(i.name), i]))
  const [a, b] = it.composition
  const built = withChoices(
    rng,
    itemChoice(it),
    set.items
      .filter((o) => o.category === 'combined' && o.composition.length === 2 && recipeKey(o) !== recipeKey(it))
      .map(itemChoice),
  )
  if (!built) return null
  const ca = components.get(norm(a))
  const cb = components.get(norm(b))
  return {
    kind: 'item-recipe',
    key: `item-recipe:${set.id}:${it.apiName}`,
    setId: set.id,
    prompt: `What do ${a} and ${b} combine into?`,
    images: [...img(ca?.icon ?? null, a), ...img(cb?.icon ?? null, b)],
    ...built,
    explanation: `${a} + ${b} = ${it.name}.`,
  }
}

export const itemComponents: Generator = (set, rng) => {
  const pool = recipeItems(set)
  if (pool.length < CHOICES) return null
  const it = pick(rng, pool)
  const label = (i: Item) => i.composition.join(' + ')
  const built = withChoices(
    rng,
    { label: label(it), image: null },
    pool.filter((o) => recipeKey(o) !== recipeKey(it)).map((o) => ({ label: label(o), image: null })),
  )
  if (!built) return null
  return {
    kind: 'item-components',
    key: `item-components:${set.id}:${it.apiName}`,
    setId: set.id,
    prompt: `What is ${it.name} built from?`,
    images: img(it.icon, it.name),
    ...built,
    explanation: `${it.name} = ${label(it)}.`,
  }
}

const ICON_CATEGORIES = new Set(['combined', 'emblem', 'radiant', 'artifact', 'support', 'shadow'])

export const itemIcon: Generator = (set, rng) => {
  const pool = set.items.filter((i) => i.icon && ICON_CATEGORIES.has(i.category))
  if (pool.length < CHOICES) return null
  const it = pick(rng, pool)
  // Distractors from the same category when possible (radiant vs radiant, etc).
  const same = pool.filter((o) => o.category === it.category && o !== it)
  const others = same.length >= CHOICES - 1 ? same : pool.filter((o) => o !== it)
  const built = withChoices(
    rng,
    { label: it.name, image: null },
    others.map((o) => ({ label: o.name, image: null })),
  )
  if (!built) return null
  const summary = it.desc ? firstSentence(it.desc) : ''
  return {
    kind: 'item-icon',
    key: `item-icon:${set.id}:${it.apiName}`,
    setId: set.id,
    prompt: 'Which item is this?',
    images: img(it.icon, 'Mystery item'),
    ...built,
    explanation: summary && !summary.includes('?') ? `${it.name}: ${summary}` : `That's ${it.name}.`,
  }
}

// --------------------------------------------------------------------------- traits

export const traitDescription: Generator = (set, rng) => {
  const pool = set.traits
    .map((t) => ({ t, text: quotable(t.desc) }))
    .filter((x): x is { t: Trait; text: string } => x.text !== null)
  if (pool.length === 0) return null
  const { t, text } = pick(rng, pool)
  const built = withChoices(rng, traitChoice(t), set.traits.filter((o) => o !== t).map(traitChoice))
  if (!built) return null
  return {
    kind: 'trait-description',
    key: `trait-description:${set.id}:${t.apiName}`,
    setId: set.id,
    prompt: 'Which trait is this?',
    quote: redact(text, t.name),
    images: [],
    ...built,
    explanation: `That's ${t.name}${t.champions.length ? ` (${t.champions.join(', ')})` : ''}.`,
  }
}

/** Units needed for each step. Some steps are listed twice (Battle Academia 3/5/7/7). */
export function breakpointsOf(t: Trait): number[] {
  return [...new Set(t.breakpoints.map((b) => b.minUnits).filter((n): n is number => !!n))].sort((a, b) => a - b)
}

export const traitBreakpoint: Generator = (set, rng) => {
  const pool = set.traits.filter((t) => {
    const mins = breakpointsOf(t)
    // Unique one-champion traits (minimum of 1) make dull questions.
    // Set 7.5's Terra has Monolith (3) all alone, because Dragons count as 3.
    const enough = t.champions.length === 0 || t.champions.length >= mins[0]
    return mins.length >= 2 && mins[0] >= 2 && mins[0] <= 9 && enough
  })
  if (pool.length === 0) return null
  const t = pick(rng, pool)
  const mins = breakpointsOf(t)
  const first = mins[0]
  const options = [first - 2, first - 1, first + 1, first + 2, first + 3].filter((n) => n >= 1)
  const correct: Choice = { label: String(first), image: null }
  const built = withChoices(rng, correct, options.map((n) => ({ label: String(n), image: null })))
  if (!built) return null
  const choices = [...built.choices].sort((a, b) => Number(a.label) - Number(b.label))
  return {
    kind: 'trait-breakpoint',
    key: `trait-breakpoint:${set.id}:${t.apiName}`,
    setId: set.id,
    prompt: `How many ${t.name} champions do you need to activate the trait?`,
    images: img(t.icon, t.name),
    choices,
    answer: choices.indexOf(correct),
    explanation: `${t.name} breakpoints: ${mins.join(' / ')}.`,
  }
}

// --------------------------------------------------------------------------- augments

/** "Cybernetic Implants II" -> "cybernetic implants" */
function augmentFamily(name: string): string {
  return norm(name.replace(/\s+(I{1,3}|IV|\+)$/i, ''))
}

export const augmentDescription: Generator = (set, rng) => {
  // Only texts one augment has: counted as shown, since the rest of the description may differ.
  const shown = set.augments
    .map((a) => ({ a, text: quotable(a.desc, 30, 220) }))
    .filter((x): x is { a: (typeof set.augments)[number]; text: string } => x.text !== null)
  const pool = shown.filter((x) => shown.filter((o) => norm(o.text) === norm(x.text)).length === 1)
  if (pool.length === 0) return null
  const { a, text } = pick(rng, pool)
  const family = augmentFamily(a.name)
  const others = set.augments.filter((o) => augmentFamily(o.name) !== family)
  const sameTier = others.filter((o) => o.tier === a.tier)
  const built = withChoices(
    rng,
    { label: a.name, image: a.icon },
    (sameTier.length >= CHOICES - 1 ? sameTier : others).map((o) => ({ label: o.name, image: o.icon })),
  )
  if (!built) return null
  return {
    kind: 'augment-description',
    key: `augment-description:${set.id}:${a.apiName}`,
    setId: set.id,
    prompt: 'Which augment does this?',
    quote: redact(text, family),
    images: [],
    ...built,
    explanation: `That's ${a.name}${a.tier ? ` (${TIER_NAMES[a.tier]})` : ''}.`,
  }
}

// --------------------------------------------------------------------------- cross-set

/** "Which set's mechanic was Chosen?" Only used in All Sets mode. */
export function setMechanic(summaries: SetSummary[], rng: Rng): Question | null {
  // One entry per base set number; mid-sets usually share their set's mechanic.
  const bySet = new Map<number, { set: number; name: string; mechanics: Set<string> }>()
  for (const s of summaries) {
    if (!s.mechanic || s.mechanic === 'Original ruleset') continue
    const entry = bySet.get(s.set) ?? { set: s.set, name: s.name, mechanics: new Set() }
    if (s.id === String(s.set)) entry.name = s.name
    entry.mechanics.add(s.mechanic)
    bySet.set(s.set, entry)
  }
  const sets = [...bySet.values()]
  // A mechanic is only askable if exactly one set had it.
  const owners = new Map<string, number[]>()
  for (const s of sets) for (const m of s.mechanics) owners.set(m, [...(owners.get(m) ?? []), s.set])
  const askable = [...owners.entries()].filter(([, o]) => o.length === 1)
  if (askable.length === 0) return null
  const [mechanic, [owner]] = pick(rng, askable)
  const label = (s: { set: number; name: string }) => `Set ${s.set}: ${s.name}`
  const ownerEntry = bySet.get(owner)!
  const built = withChoices(
    rng,
    { label: label(ownerEntry), image: null },
    sample(rng, sets.filter((s) => s.set !== owner && !s.mechanics.has(mechanic)), 10).map((s) => ({ label: label(s), image: null })),
  )
  if (!built) return null
  return {
    kind: 'set-mechanic',
    key: `set-mechanic:all:${mechanic}`,
    setId: 'all',
    prompt: `Which set had ${mechanic} as its main mechanic?`,
    images: [],
    ...built,
    explanation: `${mechanic} was the mechanic of ${label(ownerEntry)}.`,
  }
}

// --------------------------------------------------------------------------- registry

export const GENERATORS: { kind: QuestionKind; weight: number; generate: Generator }[] = [
  { kind: 'champion-trait', weight: 3, generate: championTrait },
  { kind: 'trait-champion', weight: 3, generate: traitChampion },
  { kind: 'item-recipe', weight: 2, generate: itemRecipe },
  { kind: 'item-components', weight: 2, generate: itemComponents },
  { kind: 'champion-cost', weight: 2, generate: championCost },
  { kind: 'trait-description', weight: 2, generate: traitDescription },
  { kind: 'augment-description', weight: 2, generate: augmentDescription },
  { kind: 'champion-ability', weight: 2, generate: championAbility },
  { kind: 'item-icon', weight: 2, generate: itemIcon },
  { kind: 'trait-breakpoint', weight: 1, generate: traitBreakpoint },
  { kind: 'champion-icon', weight: 1, generate: championIcon },
]
