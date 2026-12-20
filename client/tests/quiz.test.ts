// Runs every question generator many times against the real generated set data and checks
// that each question is well-formed and has exactly one correct answer.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { SetData, SetSummary } from '../src/data/types'
import { generateQuiz, quizSetIds } from '../src/quiz/buildQuiz'
import { GENERATORS, setMechanic } from '../src/quiz/generators'
import { createRng } from '../src/quiz/rng'
import type { Question } from '../src/quiz/types'

const dataDir = fileURLToPath(new URL('../public/data/sets/', import.meta.url))
const readJson = <T>(name: string): T => JSON.parse(readFileSync(dataDir + name, 'utf-8')) as T

const summaries = readJson<{ sets: SetSummary[] }>('index.json').sets
const sets = summaries.map((s) => readJson<SetData>(`${s.id}.json`))
const RUNS = 150

function subject(q: Question): string {
  return q.key.split(':').slice(2).join(':')
}

function checkShape(q: Question) {
  expect(q.choices).toHaveLength(4)
  expect(q.answer).toBeGreaterThanOrEqual(0)
  expect(q.answer).toBeLessThan(4)
  const labels = q.choices.map((c) => c.label.trim().toLowerCase())
  expect(new Set(labels).size).toBe(4)
  expect(q.prompt.length).toBeGreaterThan(0)
  for (const c of q.choices) expect(c.label.trim()).not.toBe('')
}

/** Semantic check: the marked answer is right and no other choice is also right. */
function checkCorrectness(q: Question, set: SetData) {
  const chosen = q.choices[q.answer].label
  const others = q.choices.filter((_, i) => i !== q.answer).map((c) => c.label)
  const champ = () => set.champions.find((c) => c.apiName === subject(q))!
  const trait = () => set.traits.find((t) => t.apiName === subject(q))!
  const item = () => set.items.find((i) => i.apiName === subject(q))!

  switch (q.kind) {
    case 'champion-cost':
      expect(chosen).toBe(`${champ().cost} gold`)
      if (set.set === 7) expect(champ().traits).not.toContain('Dragon') // priced above their cost tier
      break
    case 'champion-trait': {
      // Traits across every form of the champion (e.g. Set 2 Qiyana's elements).
      const name = champ().name
      const traits = set.champions.filter((c) => c.name === name).flatMap((c) => c.traits)
      expect(traits).toContain(chosen)
      for (const o of others) expect(traits).not.toContain(o)
      break
    }
    case 'trait-champion': {
      const t = trait()
      expect(t.champions).toContain(chosen)
      for (const o of others) expect(t.champions).not.toContain(o)
      break
    }
    case 'champion-ability':
    case 'champion-icon':
      expect(chosen).toBe(champ().name)
      break
    case 'item-recipe': {
      const it = item()
      expect(chosen).toBe(it.name)
      const key = [...it.composition].sort().join('+')
      for (const o of others) {
        const other = set.items.find((i) => i.name === o && i.category === 'combined')!
        expect([...other.composition].sort().join('+')).not.toBe(key)
      }
      break
    }
    case 'item-components': {
      const it = item()
      expect(chosen).toBe(it.composition.join(' + '))
      const key = [...it.composition].sort().join('+')
      for (const o of others) expect(o.split(' + ').sort().join('+')).not.toBe(key)
      break
    }
    case 'item-icon':
      expect(chosen).toBe(item().name)
      break
    case 'trait-description':
      expect(chosen).toBe(trait().name)
      expect(q.quote?.toLowerCase()).not.toContain(trait().name.toLowerCase())
      break
    case 'trait-breakpoint':
      expect(Number(chosen)).toBe(trait().breakpoints[0].minUnits)
      if (trait().champions.length) expect(trait().champions.length).toBeGreaterThanOrEqual(Number(chosen))
      break
    case 'augment-description': {
      const a = set.augments.find((x) => x.apiName === subject(q))!
      expect(chosen).toBe(a.name)
      expect(q.quote).not.toMatch(/\?|[:,]$/)
      for (const o of others) {
        const first = (name: string) => set.augments.filter((x) => x.name === name).map((x) => x.desc.split('\n')[0].trim())
        expect(first(o)).not.toContain(a.desc.split('\n')[0].trim())
      }
      break
    }
    default:
      throw new Error(`no correctness check for ${q.kind}`)
  }
}

describe.each(sets.map((s) => [s.id, s] as const))('set %s', (_id, set) => {
  it.each(GENERATORS.map((g) => [g.kind, g] as const))('%s questions are valid', (_kind, gen) => {
    const rng = createRng(1234)
    for (let i = 0; i < RUNS; i++) {
      const q = gen.generate(set, rng)
      if (!q) continue
      expect(q.setId).toBe(set.id)
      checkShape(q)
      checkCorrectness(q, set)
    }
  })

  it('builds a full quiz with no repeated subjects', () => {
    for (let seed = 0; seed < 20; seed++) {
      const quiz = generateQuiz([set], { rng: createRng(seed) })
      expect(quiz).toHaveLength(10)
      expect(new Set(quiz.map((q) => q.key)).size).toBe(10)
      for (let i = 1; i < quiz.length; i++) expect(quiz[i].kind).not.toBe(quiz[i - 1].kind)
    }
  })
})

describe('all sets mode', () => {
  const full = sets.filter((s) => quizSetIds('all', summaries).includes(s.id))

  it('skips what has missing information, not the whole set', () => {
    // Knock a different field out of every few entries, as in a half-updated set.
    const set = sets.find((s) => s.id === '13')!
    const bare = {
      ...set,
      champions: set.champions.map((c, i) => (i % 3 === 0 ? { ...c, traits: [], ability: null } : i % 7 === 0 ? { ...c, icon: null } : c)),
      items: set.items.map((it, i) => (i % 3 === 0 ? { ...it, composition: [], desc: '' } : it)),
      augments: set.augments.map((a, i) => (i % 3 === 0 ? { ...a, name: '<b>Spend all %i:Set13%</b>' } : a)),
    }
    const unknown = new Set(bare.champions.filter((c) => !c.traits.length || !c.icon).map((c) => c.name))
    for (let seed = 0; seed < 60; seed++) {
      const quiz = generateQuiz([bare], { rng: createRng(seed) })
      expect(quiz).toHaveLength(10)
      for (const q of quiz) {
        checkShape(q)
        expect(JSON.stringify(q)).not.toContain('%i:')
        if (q.kind !== 'trait-champion' && q.kind !== 'champion-ability') continue
        const wrong = q.choices.filter((_, i) => i !== q.answer)
        for (const c of wrong) expect(unknown.has(c.label), `${q.prompt} ${c.label}`).toBe(false)
      }
    }
  })

  it('builds quizzes mixing sets, with cross-set questions', () => {
    const kinds = new Set<string>()
    for (let seed = 0; seed < 30; seed++) {
      const quiz = generateQuiz(full, { rng: createRng(seed), summaries })
      expect(quiz).toHaveLength(10)
      for (const q of quiz) {
        checkShape(q)
        kinds.add(q.kind)
      }
    }
    expect(kinds.has('set-mechanic')).toBe(true)
  })

  it('set-mechanic questions have one right answer', () => {
    const rng = createRng(7)
    for (let i = 0; i < RUNS; i++) {
      const q = setMechanic(summaries, rng)!
      checkShape(q)
      const mechanic = q.prompt.match(/had (.+) as its main mechanic/)![1]
      const owners = new Set(summaries.filter((s) => s.mechanic === mechanic).map((s) => s.set))
      expect(owners.size).toBe(1)
      const chosenSet = Number(q.choices[q.answer].label.match(/^Set (\d+)/)![1])
      expect(owners.has(chosenSet)).toBe(true)
      for (const [j, c] of q.choices.entries()) {
        if (j !== q.answer) expect(owners.has(Number(c.label.match(/^Set (\d+)/)![1]))).toBe(false)
      }
    }
  })
})
