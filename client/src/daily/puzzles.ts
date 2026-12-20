import { presentable } from '../data/complete'
import type { Augment, Champion, Item, SetData, SetSummary, Trait } from '../data/types'
import {
  breakpointsOf,
  champions,
  cutOff,
  firstSentence,
  norm,
  quotable,
  recipeItems,
  redact,
  TIER_NAMES,
} from '../quiz/generators'
import { createRng, pick, sample, shuffle, type Rng } from '../quiz/rng'
import { hashString, puzzleNumber } from './date'

/**
 * The daily game: 7 puzzles, each a "guess the thing" with up to 6 guesses. The first clue is
 * shown up front and every wrong guess unlocks the next one. Guesses are picked from a list,
 * and most kinds give feedback that compares the guess with the answer (cost higher/lower,
 * shared traits, ...), Wordle style.
 */

export type PuzzleKind = 'champion' | 'trait' | 'item' | 'augment' | 'ability' | 'icon' | 'set'

export const MAX_GUESSES = 6

export const PUZZLE_ORDER: PuzzleKind[] = ['champion', 'trait', 'item', 'augment', 'ability', 'icon', 'set']

export const KIND_INFO: Record<PuzzleKind, { title: string; emoji: string }> = {
  champion: { title: 'Champion', emoji: '🦸' },
  trait: { title: 'Trait', emoji: '🔷' },
  item: { title: 'Item', emoji: '⚔️' },
  augment: { title: 'Augment', emoji: '✨' },
  ability: { title: 'Ability', emoji: '🌀' },
  icon: { title: 'Zoom', emoji: '🔍' },
  set: { title: 'Set', emoji: '📦' },
}

/** What a guess is compared on. Only the fields a puzzle kind uses are filled in. */
export interface Facts {
  cost?: number | null
  traits?: string[]
  units?: number
  components?: string[]
  tier?: number | null
  /** Release order, for sets */
  order?: number
  released?: string
}

export interface GuessOption {
  label: string
  image: string | null
  facts?: Facts
}

export interface ClueImage {
  src: string
  alt: string
  caption?: string
}

export interface Clue {
  label: string
  text?: string
  /** Show `text` as a quoted description */
  quote?: boolean
  images?: ClueImage[]
  /** Blur the images by this many pixels */
  blur?: number
  /** Zoomed-in view of a single image: scale and focus point (percent) */
  zoom?: { scale: number; x: number; y: number }
}

export interface Puzzle {
  kind: PuzzleKind
  setId: string | null
  /** "Set 4.5: Fates" */
  setLabel: string | null
  prompt: string
  answer: string
  answerImage: string | null
  answerFacts: Facts
  options: GuessOption[]
  clues: Clue[]
  explanation: string
}

export interface DailyPuzzles {
  date: string
  number: number
  puzzles: Puzzle[]
}

interface Context {
  summaries: SetSummary[]
  summary: SetSummary
}

type Builder = (set: SetData, rng: Rng, ctx: Context) => Puzzle | null

// --------------------------------------------------------------------------- helpers

const setLabel = (s: { id: string; name: string }) => `Set ${s.id}: ${s.name}`

/** Options with unique labels (first wins), sorted for the dropdown. */
function uniqueOptions(options: GuessOption[]): GuessOption[] {
  const byLabel = new Map<string, GuessOption>()
  for (const o of options) if (o.label.trim() && !byLabel.has(norm(o.label))) byLabel.set(norm(o.label), o)
  return [...byLabel.values()].sort((a, b) => a.label.localeCompare(b.label))
}

function images(...list: (ClueImage | null)[]): ClueImage[] {
  return list.filter((i): i is ClueImage => i !== null && !!i.src)
}

function img(src: string | null, alt: string, caption?: string): ClueImage | null {
  return src ? { src, alt, caption } : null
}

/** `Starts with "R" · 2 words` */
function shapeClue(name: string): Clue {
  const words = name.trim().split(/\s+/).length
  return { label: 'Name', text: `Starts with "${name.trim()[0].toUpperCase()}" · ${words} word${words === 1 ? '' : 's'}` }
}

/** Description text safe to show: one sentence or a quotable line, with the answer redacted. */
function safeDesc(desc: string, ...names: string[]): string | null {
  const text = quotable(desc) ?? (desc ? firstSentence(desc) : '')
  if (!text || text.length < 20 || text.includes('?') || text.length > 260 || cutOff(text)) return null
  return names.reduce((t, n) => (n ? redact(t, n) : t), text)
}

function prettyRole(role: string | null): string | null {
  if (!role) return null
  return role.replace(/HighMana$/, '').replace(/^(AP|AD)(?=[A-Z])/, '$1 ')
}

function championFacts(c: Champion): Facts {
  return { cost: c.cost, traits: c.traits }
}

function championOptions(champs: Champion[]): GuessOption[] {
  return uniqueOptions(champs.map((c) => ({ label: c.name, image: c.icon, facts: championFacts(c) })))
}

/** Champions that make good answers: a normal shop cost and at least one trait. */
function realChampions(set: SetData): Champion[] {
  return champions(set).filter((c) => c.cost !== null && c.cost >= 1 && c.cost <= 5 && c.traits.length > 0)
}

/** What gives a champion away in a text: "Jarvan IV" is just "Jarvan" in his ability, "Lux (Fae)" is "Lux". */
function nameParts(name: string): string[] {
  const plain = name.replace(/\s*\(.*\)$/, '')
  return [name, plain, ...plain.split(/[\s&]+/).filter((w) => w.length >= 4)]
}

/** Ability name worth showing: unique in the set and not containing the champion's name. */
function usableAbilityName(c: Champion, champs: Champion[]): string | null {
  const name = c.ability?.name?.trim() ?? ''
  if (name.length < 2 || nameParts(c.name).some((n) => norm(name).includes(norm(n)))) return null
  if (champs.filter((o) => norm(o.ability?.name ?? '') === norm(name)).length !== 1) return null
  return name
}

const augmentFamily = (name: string) => name.replace(/\s+(I{1,3}|\+{1,3})$/, '').trim()

// --------------------------------------------------------------------------- builders

const championPuzzle: Builder = (set, rng, { summary }) => {
  const champs = realChampions(set)
  if (champs.length < 15) return null
  const c = pick(rng, champs)
  const traits = shuffle(rng, c.traits)
  const range = c.stats.range
  const role = prettyRole(c.role)
  const abilityName = usableAbilityName(c, champs)
  const abilityDesc = c.ability ? safeDesc(c.ability.desc, ...nameParts(c.name), abilityName ?? '') : null

  const hints: Clue[] = []
  if (range) {
    const reach = range <= 1 ? 'Melee' : 'Ranged'
    hints.push({ label: 'Range', text: `${reach} · ${range >= 10 ? 'whole board' : `${range} hex${range === 1 ? '' : 'es'}`}${role ? ` · ${role}` : ''}` })
  }
  hints.push({ label: 'Cost', text: `${c.cost}-cost` })
  hints.push({ label: 'Trait', text: traits[0] })
  if (abilityName) hints.push({ label: 'Ability name', text: abilityName })
  if (abilityDesc) hints.push({ label: 'Ability', text: abilityDesc, quote: true })
  if (traits.length > 1) hints.push({ label: 'Another trait', text: traits[1] })
  const clues = hints.slice(0, MAX_GUESSES - 1)
  if (c.icon) clues.push({ label: 'Blurry picture', images: images(img(c.icon, 'Mystery champion')), blur: 7 })

  return {
    kind: 'champion',
    setId: set.id,
    setLabel: setLabel(summary),
    prompt: 'Guess the champion. Each guess shows how its cost and traits compare.',
    answer: c.name,
    answerImage: c.icon,
    answerFacts: championFacts(c),
    options: championOptions(realChampions(set)),
    clues,
    explanation: `${c.name}: ${c.cost}-cost ${c.traits.join(' / ')}.`,
  }
}

const traitPuzzle: Builder = (set, rng, { summary }) => {
  const champByName = new Map(champions(set).map((c) => [c.name, c]))
  // Champions safe to show as clues: not named after the trait (Set 7.5 "Lux (Blossom)").
  const showable = (t: Trait) =>
    t.champions.filter((n) => champByName.has(n) && !norm(n).includes(norm(t.name))).map((n) => champByName.get(n)!)
  const pool = set.traits.filter(
    (t) => showable(t).length >= 2 && t.breakpoints.some((b) => b.minUnits) && safeDesc(t.desc, t.name),
  )
  if (pool.length < 10) return null
  const t = pick(rng, pool)
  const members = t.champions.filter((n) => champByName.has(n))
  const shown = shuffle(rng, showable(t))
  const steps = breakpointsOf(t)
  const champClue = (c: Champion, label: string): Clue => ({
    label,
    text: c.name,
    images: images(img(c.icon, c.name)),
  })

  const clues: Clue[] = [
    { label: 'Breakpoints', text: steps.join(' / ') },
    { label: 'Champions', text: `${members.length} champion${members.length === 1 ? '' : 's'} have it` },
    { label: 'Description', text: safeDesc(t.desc, t.name)!, quote: true },
    champClue(shown[0], 'One of them'),
    champClue(shown[1], 'Another one'),
  ]
  if (t.icon) clues.push({ label: 'Blurry icon', images: images(img(t.icon, 'Mystery trait')), blur: 3 })

  return {
    kind: 'trait',
    setId: set.id,
    setLabel: setLabel(summary),
    prompt: 'Guess the trait. Each guess shows whether it has more or fewer champions.',
    answer: t.name,
    answerImage: t.icon,
    answerFacts: { units: members.length },
    options: uniqueOptions(
      set.traits.filter((o) => o.champions.length > 0).map((o) => ({
        label: o.name,
        image: o.icon,
        facts: { units: o.champions.filter((n) => champByName.has(n)).length },
      })),
    ),
    clues,
    explanation: `${t.name} (${steps.join('/')}): ${t.champions.join(', ')}.`,
  }
}

const itemPuzzle: Builder = (set, rng, { summary }) => {
  const pool = recipeItems(set).filter((i) => i.icon && safeDesc(i.desc, i.name))
  if (pool.length < 10) return null
  const it = pick(rng, pool)
  const components = new Map(set.items.filter((i) => i.category === 'component').map((i) => [norm(i.name), i]))
  const [a, b] = shuffle(rng, it.composition)
  const compClue = (name: string, label: string): Clue => ({
    label,
    text: name,
    images: images(img(components.get(norm(name))?.icon ?? null, name)),
  })
  const clues: Clue[] = [
    { label: 'Description', text: safeDesc(it.desc, it.name)!, quote: true },
    compClue(a, 'One component'),
    shapeClue(it.name),
    norm(a) === norm(b)
      ? { ...compClue(b, 'Other component'), text: `${b} again: both components are the same` }
      : compClue(b, 'Other component'),
    { label: 'Blurry picture', images: images(img(it.icon, 'Mystery item')), blur: 6 },
  ]
  const itemFacts = (i: Item): Facts => ({ components: i.composition })
  return {
    kind: 'item',
    setId: set.id,
    setLabel: setLabel(summary),
    prompt: 'Guess the combined item. Each guess shows which components it shares.',
    answer: it.name,
    answerImage: it.icon,
    answerFacts: itemFacts(it),
    options: uniqueOptions(
      set.items
        .filter((i) => i.category === 'combined' && i.composition.length === 2)
        .map((i) => ({ label: i.name, image: i.icon, facts: itemFacts(i) })),
    ),
    clues,
    explanation: `${it.name} = ${it.composition.join(' + ')}.`,
  }
}

const augmentPuzzle: Builder = (set, rng, { summary }) => {
  const count = (key: (a: Augment) => string) => {
    const counts = new Map<string, number>()
    for (const a of set.augments) counts.set(key(a), (counts.get(key(a)) ?? 0) + 1)
    return (a: Augment) => counts.get(key(a))!
  }
  const named = count((a) => norm(a.name)) // "Pandora's Bench" comes in two tiers
  const described = count((a) => `${a.tier} ${norm(safeDesc(a.desc) ?? a.apiName)}`)
  const pool = set.augments.filter(
    (a) =>
      a.icon &&
      a.tier &&
      a.name.length >= 4 &&
      !norm(`${TIER_NAMES[a.tier]} augment`).includes(norm(a.name)) && // "Silver Augment" is one
      named(a) === 1 &&
      described(a) === 1 &&
      safeDesc(a.desc, augmentFamily(a.name)),
  )
  if (pool.length < 20) return null
  const a = pick(rng, pool)
  const clues: Clue[] = [
    { label: 'Tier', text: `${TIER_NAMES[a.tier!]} augment` },
    { label: 'Description', text: safeDesc(a.desc, augmentFamily(a.name))!, quote: true },
    shapeClue(a.name),
    { label: 'Blurry icon', images: images(img(a.icon, 'Mystery augment')), blur: 8 },
    { label: 'Less blurry icon', images: images(img(a.icon, 'Mystery augment')), blur: 3 },
  ]
  return {
    kind: 'augment',
    setId: set.id,
    setLabel: setLabel(summary),
    prompt: 'Guess the augment. Each guess shows whether its tier is higher or lower.',
    answer: a.name,
    answerImage: a.icon,
    answerFacts: { tier: a.tier },
    options: uniqueOptions(set.augments.filter((o) => o.tier).map((o) => ({ label: o.name, image: o.icon, facts: { tier: o.tier } }))),
    clues,
    explanation: `${a.name} (${TIER_NAMES[a.tier!]}): ${firstSentence(a.desc)}`,
  }
}

const abilityPuzzle: Builder = (set, rng, { summary }) => {
  const champs = realChampions(set)
  const pool = champs.filter((c) => usableAbilityName(c, champs) && c.ability && safeDesc(c.ability.desc, c.name))
  if (pool.length < 10) return null
  const c = pick(rng, pool)
  const abilityName = usableAbilityName(c, champs)!
  const clues: Clue[] = [
    { label: 'Ability', text: safeDesc(c.ability!.desc, ...nameParts(c.name), abilityName)!, quote: true },
    { label: 'Ability name', text: abilityName },
    { label: 'Cost', text: `${c.cost}-cost` },
    { label: 'Trait', text: pick(rng, c.traits) },
  ]
  if (c.icon) clues.push({ label: 'Blurry picture', images: images(img(c.icon, 'Mystery champion')), blur: 7 })
  return {
    kind: 'ability',
    setId: set.id,
    setLabel: setLabel(summary),
    prompt: "Whose ability is this? Each guess shows how the champion's cost and traits compare.",
    answer: c.name,
    answerImage: c.icon,
    answerFacts: championFacts(c),
    options: championOptions(champs),
    clues,
    explanation: `"${abilityName}" is ${c.name}'s ability.`,
  }
}

const ZOOM_STEPS = [6, 4.2, 3, 2.2, 1.6, 1]

const iconPuzzle: Builder = (set, rng, { summary }) => {
  const champs = realChampions(set).filter((c) => c.icon)
  const items = set.items
    .filter((i) => i.icon && (i.category === 'combined' || i.category === 'radiant' || i.category === 'artifact'))
    // Set 18's Spirit Visage and its Radiant version have the same picture.
    .filter((i, _, all) => all.filter((o) => o.iconSource === i.iconSource).length === 1)
  const useChampion = items.length < 10 || (champs.length >= 15 && rng() < 0.5)
  if (useChampion && champs.length < 15) return null

  const x = Math.round(25 + rng() * 50)
  const y = Math.round(25 + rng() * 50)
  const stages = (src: string, alt: string): Clue[] =>
    ZOOM_STEPS.map((scale, i) => ({
      label: i === ZOOM_STEPS.length - 1 ? 'Full picture' : `Zoom ×${scale}`,
      images: [{ src, alt }],
      zoom: { scale, x, y },
    }))

  if (useChampion) {
    const c = pick(rng, champs)
    return {
      kind: 'icon',
      setId: set.id,
      setLabel: setLabel(summary),
      prompt: 'Which champion is this? Every wrong guess zooms out.',
      answer: c.name,
      answerImage: c.icon,
      answerFacts: championFacts(c),
      options: championOptions(realChampions(set)),
      clues: stages(c.icon!, 'Mystery champion'),
      explanation: `That's ${c.name}, a ${c.cost}-cost ${c.traits.join(' / ')}.`,
    }
  }
  const it = pick(rng, items)
  return {
    kind: 'icon',
    setId: set.id,
    setLabel: setLabel(summary),
    prompt: 'Which item is this? Every wrong guess zooms out.',
    answer: it.name,
    answerImage: it.icon,
    answerFacts: {},
    options: uniqueOptions(items.map((i) => ({ label: i.name, image: i.icon }))),
    clues: stages(it.icon!, 'Mystery item'),
    explanation: it.composition.length ? `That's ${it.name} (${it.composition.join(' + ')}).` : `That's ${it.name}.`,
  }
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

export function releasedLabel(released: string): string {
  const [y, m] = released.split('-').map(Number)
  return m ? `${MONTHS[m - 1].slice(0, 3)} ${y}` : String(y)
}

/** Sets in release order; mid-sets come right after their main set. */
export function releaseOrder(summaries: SetSummary[]): SetSummary[] {
  return [...summaries].sort((a, b) => a.released.localeCompare(b.released) || parseFloat(a.id) - parseFloat(b.id))
}

const setPuzzle: Builder = (set, rng, { summaries, summary }) => {
  const traits = set.traits.filter((t) => t.champions.length >= 2)
  const fiveCosts = champions(set).filter((c) => c.cost === 5 && c.icon)
  if (traits.length < 6 || fiveCosts.length < 2 || !summary.mechanic) return null
  const ordered = releaseOrder(summaries)
  const order = new Map(ordered.map((s, i) => [s.id, i]))
  const year = summary.released.slice(0, 4)

  // Mid-sets reuse the main set's name ("Galaxies: Return to the Stars"), so hide both parts.
  const nameParts = [summary.name, ...summary.name.split(':').map((part) => part.trim())]
  const hideName = (text: string) => nameParts.reduce((t, n) => (n ? redact(t, n) : t), text)

  const clues: Clue[] = [
    {
      label: 'Three of its traits',
      text: sample(rng, traits.filter((t) => hideName(t.name) === t.name), 3).map((t) => t.name).join(' · '),
    },
    {
      label: 'Its 5-cost champions',
      images: sample(rng, fiveCosts, 5).map((c) => ({ src: c.icon!, alt: c.name, caption: c.name })),
    },
    { label: 'Released', text: year },
  ]
  // Some mechanics share the set's name (Set 3 Galaxies): describe those instead of naming them.
  const mechanic = hideName(summary.mechanic)
  const mechanicDesc = set.mechanic?.desc ? safeDesc(set.mechanic.desc, ...nameParts) : null
  if (/[A-Za-z]{3}/.test(mechanic.replace(/_+/g, ''))) clues.push({ label: 'Set mechanic', text: mechanic })
  else if (mechanicDesc) clues.push({ label: 'Set mechanic', text: mechanicDesc, quote: true })
  clues.push(shapeClue(summary.name))
  return {
    kind: 'set',
    setId: null,
    setLabel: null,
    prompt: 'Which set is this? Each guess shows whether the answer came out earlier or later.',
    answer: setLabel(summary),
    answerImage: summary.cover,
    answerFacts: { order: order.get(summary.id), released: summary.released },
    options: ordered.map((s) => ({
      label: setLabel(s),
      image: s.cover,
      facts: { order: order.get(s.id), released: s.released },
    })),
    clues,
    explanation: `${setLabel(summary)} came out in ${releasedLabel(summary.released)}. Mechanic: ${summary.mechanic}.`,
  }
}

const BUILDERS: Record<PuzzleKind, Builder> = {
  champion: championPuzzle,
  trait: traitPuzzle,
  item: itemPuzzle,
  augment: augmentPuzzle,
  ability: abilityPuzzle,
  icon: iconPuzzle,
  set: setPuzzle,
}

// --------------------------------------------------------------------------- daily

/**
 * Today's 7 puzzles. Everything is seeded by the date, so every player gets the same puzzles
 * on the same day (as long as the generated data is the same). Each puzzle tries sets in a
 * seeded order, preferring sets no earlier puzzle used, until one has enough data.
 */
export async function buildDaily(
  date: string,
  summaries: SetSummary[],
  load: (id: string) => Promise<SetData>,
  seed = date,
): Promise<DailyPuzzles> {
  const used = new Set<string>()
  const puzzles: Puzzle[] = []

  for (const kind of PUZZLE_ORDER) {
    const rng = createRng(hashString(`${seed}:${kind}`))
    const order = shuffle(rng, summaries)
    const tryOrder = [...order.filter((s) => !used.has(s.id)), ...order.filter((s) => used.has(s.id))]
    for (const summary of tryOrder) {
      const puzzle = BUILDERS[kind](presentable(await load(summary.id)), rng, { summaries, summary })
      if (puzzle) {
        used.add(summary.id)
        puzzles.push(puzzle)
        break
      }
    }
  }
  return { date, number: puzzleNumber(date), puzzles }
}

/**
 * A random round about one set. Goes through the puzzle kinds the set has the data for, and round
 * again until there are 7 (older sets have no augments). No answer comes up twice.
 */
export function buildSetPuzzles(set: SetData, summaries: SetSummary[], seed: string): Puzzle[] {
  const summary = summaries.find((s) => s.id === set.id)
  if (!summary) throw new Error(`Unknown set: ${set.id}`)
  const data = presentable(set)
  const kinds = PUZZLE_ORDER.filter((k) => k !== 'set') // you already know which set it is
  const puzzles: Puzzle[] = []
  const answers = new Set<string>()
  for (let i = 0; puzzles.length < PUZZLE_ORDER.length && i < kinds.length * 20; i++) {
    const rng = createRng(hashString(`${seed}:${i}`))
    const puzzle = BUILDERS[kinds[i % kinds.length]](data, rng, { summaries, summary })
    if (!puzzle || answers.has(norm(puzzle.answer))) continue
    answers.add(norm(puzzle.answer))
    puzzles.push(puzzle)
  }
  if (!puzzles.length) throw new Error("This set doesn't have enough data for puzzles yet.")
  return puzzles
}

// --------------------------------------------------------------------------- guessing

export interface Chip {
  label: string
  state: 'hit' | 'miss'
  /** Which way the answer lies: up = higher cost / more units / newer */
  arrow?: 'up' | 'down'
}

function compare(label: string, guess: number, answer: number): Chip {
  if (guess === answer) return { label, state: 'hit' }
  return { label, state: 'miss', arrow: answer > guess ? 'up' : 'down' }
}

/** How a guess compares with the answer, as chips shown under the guess. */
export function feedback(puzzle: Puzzle, guess: GuessOption): Chip[] {
  const g = guess.facts
  const a = puzzle.answerFacts
  if (!g) return []
  const chips: Chip[] = []
  if (g.cost != null && a.cost != null) chips.push(compare(`${g.cost}-cost`, g.cost, a.cost))
  if (g.traits && a.traits) {
    const answerTraits = new Set(a.traits.map(norm))
    for (const t of g.traits) chips.push({ label: t, state: answerTraits.has(norm(t)) ? 'hit' : 'miss' })
  }
  if (g.units != null && a.units != null) chips.push(compare(`${g.units} champions`, g.units, a.units))
  if (g.components && a.components) {
    const answerComponents = new Set(a.components.map(norm))
    for (const c of g.components) chips.push({ label: c, state: answerComponents.has(norm(c)) ? 'hit' : 'miss' })
  }
  if (g.tier != null && a.tier != null) chips.push(compare(TIER_NAMES[g.tier] ?? `Tier ${g.tier}`, g.tier, a.tier))
  if (g.order != null && a.order != null && g.released) chips.push(compare(releasedLabel(g.released), g.order, a.order))
  return chips
}

export function findOption(puzzle: Puzzle, label: string): GuessOption | undefined {
  return puzzle.options.find((o) => norm(o.label) === norm(label))
}

export function isCorrect(puzzle: Puzzle, label: string): boolean {
  return norm(label) === norm(puzzle.answer)
}

export interface PuzzleStatus {
  solved: boolean
  done: boolean
  /** Number of wrong guesses so far: also how many extra clues are unlocked */
  wrong: number
}

export function puzzleStatus(puzzle: Puzzle, guesses: string[]): PuzzleStatus {
  const solved = guesses.some((g) => isCorrect(puzzle, g))
  const wrong = guesses.filter((g) => !isCorrect(puzzle, g)).length
  return { solved, done: solved || guesses.length >= MAX_GUESSES, wrong }
}

/** 6 points for a first-guess solve, down to 1 for the sixth guess, 0 for a miss. */
export function puzzlePoints(puzzle: Puzzle, guesses: string[]): number {
  return puzzleStatus(puzzle, guesses).solved ? MAX_GUESSES + 1 - guesses.length : 0
}

export const MAX_SCORE = MAX_GUESSES * PUZZLE_ORDER.length

export function shareText(
  number: number,
  puzzles: { kind: PuzzleKind; points: number; guesses: { correct: boolean }[]; status: PuzzleStatus }[],
  url: string,
): string {
  const score = puzzles.reduce((sum, p) => sum + p.points, 0)
  const rows = puzzles.map((p) => {
    const squares = p.guesses.map((g) => (g.correct ? '🟩' : '🟥')).join('')
    const pad = '⬛'.repeat(Math.max(0, MAX_GUESSES - p.guesses.length))
    return `${KIND_INFO[p.kind].emoji} ${squares}${pad}${p.status.solved ? '' : ' ✗'}`
  })
  return [`TFTordle #${number} · ${score}/${puzzles.length * MAX_GUESSES}`, ...rows, url].join('\n')
}
