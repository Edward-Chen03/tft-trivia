// Builds a year of daily puzzles from the real generated data and checks each one is playable:
// the answer is guessable, clues don't give it away, and the same date always gives the same puzzles.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it } from 'vitest'
import type { SetData, SetSummary } from '../src/data/types'
import { tftordleEngine } from '../src/daily/engine'
import {
  addDays,
  addMonths,
  daysBetween,
  formatCountdown,
  LAUNCH_DATE,
  monthDays,
  msUntilMidnight,
  puzzleNumber,
  weekday,
} from '../src/daily/date'
import {
  buildDaily,
  buildSetPuzzles,
  feedback,
  findOption,
  MAX_GUESSES,
  PUZZLE_ORDER,
  puzzlePoints,
  puzzleStatus,
  shareText,
  type DailyPuzzles,
} from '../src/daily/puzzles'
import { buildSetSheet, buildSheet, parseSetLabel } from '../src/daily/sheet'
import { createStore } from '../src/daily/storage'
import { statsFrom } from '../src/game/stats'

const dataDir = fileURLToPath(new URL('../public/data/sets/', import.meta.url))
const readJson = <T>(name: string): T => JSON.parse(readFileSync(dataDir + name, 'utf-8')) as T
const summaries = readJson<{ sets: SetSummary[] }>('index.json').sets
const cache = new Map<string, SetData>()
const load = async (id: string) => {
  if (!cache.has(id)) cache.set(id, readJson<SetData>(`${id}.json`))
  return cache.get(id)!
}

const DAYS = 365
const dates = Array.from({ length: DAYS }, (_, i) => addDays(LAUNCH_DATE, i))
let year: DailyPuzzles[] = []

const norm = (s: string) => s.toLowerCase()

describe('daily puzzles', () => {
  it('builds a full set of 7 puzzles every day for a year', async () => {
    year = await Promise.all(dates.map((d) => buildDaily(d, summaries, load)))
    for (const daily of year) {
      expect(daily.puzzles.map((p) => p.kind)).toEqual(PUZZLE_ORDER)
    }
  })

  it('uses the complete parts of a half-updated set, and nothing else', async () => {
    // Set 19 launched with names and pictures but no traits, recipes or tiers.
    const bare = async (id: string): Promise<SetData> => {
      const set = await load(id)
      if (id !== '13') return set
      return {
        ...set,
        champions: set.champions.map((c) => ({ ...c, traits: [], ability: null })),
        traits: set.traits.map((t) => ({ ...t, desc: '', champions: [], breakpoints: [] })),
        augments: set.augments.map((a) => ({ ...a, tier: null })),
      }
    }
    const days = await Promise.all(dates.slice(0, 200).map((d) => buildDaily(d, summaries, bare)))
    const kinds = new Set(days.flatMap((d) => d.puzzles.filter((p) => p.setId === '13').map((p) => p.kind)))
    expect([...kinds].sort()).toEqual(['icon', 'item'])
    for (const day of days) {
      expect(day.puzzles).toHaveLength(7)
      for (const p of day.puzzles) {
        for (const o of p.options) {
          expect(o.image, `${p.setLabel} ${o.label}`).toBeTruthy()
          expect(o.label).not.toMatch(/[<>@]|%i:/)
          if (p.kind === 'augment') expect(o.facts?.tier).toBeTruthy()
          if (p.kind === 'trait') expect(o.facts?.units).toBeGreaterThan(0)
        }
      }
    }
  })

  it('is the same puzzle for the same date, and changes day to day', async () => {
    const again = await buildDaily(dates[10], summaries, load)
    expect(JSON.stringify(again)).toBe(JSON.stringify(year[10]))
    const answers = (d: DailyPuzzles) => d.puzzles.map((p) => p.answer).join('|')
    const distinct = new Set(year.map(answers))
    expect(distinct.size).toBe(DAYS)
  })

  it('numbers puzzles from launch day', () => {
    expect(year[0].number).toBe(1)
    expect(year[DAYS - 1].number).toBe(DAYS)
  })

  it('always has the answer among the guessable options, with sane clues', () => {
    for (const daily of year) {
      for (const p of daily.puzzles) {
        const where = `${daily.date} ${p.kind} (${p.setId}) ${p.answer}`
        expect(findOption(p, p.answer), where).toBeDefined()
        expect(p.options.length, where).toBeGreaterThanOrEqual(10)
        expect(new Set(p.options.map((o) => norm(o.label))).size, where).toBe(p.options.length)
        expect(p.clues.length, where).toBeGreaterThanOrEqual(4)
        expect(p.clues.length, where).toBeLessThanOrEqual(MAX_GUESSES)
        for (const c of p.clues) expect(c.text || c.images?.length, where).toBeTruthy()
      }
    }
  })

  it("never spells out the answer in a text clue", () => {
    const leaks: string[] = []
    for (const daily of year) {
      for (const p of daily.puzzles) {
        // For sets the answer is "Set 4.5: Fates"; the name part is what must stay hidden.
        // Mid-sets: "Galaxies: Return to the Stars" must hide "Galaxies" too.
        const name = p.kind === 'set' ? p.answer.replace(/^Set [\d.]+: /, '') : p.answer
        const secrets = p.kind === 'set' ? [name, ...name.split(':').map((s) => s.trim())] : [name]
        for (const secret of secrets) {
          const pattern = new RegExp(`(?<![A-Za-z0-9])${secret.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9])`, 'i')
          for (const c of p.clues) {
            if (c.text && pattern.test(c.text)) leaks.push(`${daily.date} ${p.kind}: "${c.text}" reveals ${p.answer}`)
          }
        }
      }
    }
    expect(leaks).toEqual([])
  })

  it('gives clues that are finished, fair, and free of parts of the name', () => {
    for (const p of year.flatMap((d) => d.puzzles)) {
      for (const c of p.clues) {
        expect(c.text ?? '', p.answer).not.toMatch(/[:,]$|\w_[A-Z]|\s[.,](\s|$)|%i:|@/)
        if (p.kind !== 'ability' && !(p.kind === 'champion' && c.quote)) continue
        // "Jarvan IV" is called just "Jarvan" in his ability's text
        for (const word of p.answer.replace(/\s*\(.*/, '').split(/[\s&]+/)) {
          if (word.length >= 4) expect(c.text ?? '').not.toMatch(new RegExp(`\\b${word}\\b`, 'i'))
        }
      }
      if (p.kind === 'augment') expect(p.options.find((o) => o.label === p.answer)?.facts?.tier).toBe(p.answerFacts.tier)
    }
  })

  it('spreads the 7 puzzles across different sets', () => {
    for (const daily of year) {
      const ids = daily.puzzles.map((p) => p.setId).filter(Boolean)
      expect(new Set(ids).size).toBe(ids.length)
    }
  })

  it('gives all-green feedback when guessing the answer itself', () => {
    for (const p of year.slice(0, 60).flatMap((d) => d.puzzles)) {
      const chips = feedback(p, findOption(p, p.answer)!)
      expect(chips.every((c) => c.state === 'hit')).toBe(true)
    }
  })

  it('points cost/tier/release arrows towards the answer', () => {
    for (const p of year.flatMap((d) => d.puzzles)) {
      for (const o of p.options) {
        const g = o.facts
        const a = p.answerFacts
        for (const chip of feedback(p, o)) {
          if (!chip.arrow) continue
          const [gv, av] =
            g?.cost != null && chip.label.endsWith('-cost')
              ? [g.cost, a.cost!]
              : g?.units != null && chip.label.endsWith('champions')
                ? [g.units, a.units!]
                : g?.tier != null && a.tier != null
                  ? [g.tier, a.tier]
                  : [g!.order!, a.order!]
          expect(chip.arrow).toBe(av > gv ? 'up' : 'down')
        }
      }
    }
  })
})

describe('unlimited puzzles for one set', () => {
  it.each(summaries.map((s) => s.id))('Set %s always gives 7 different, answerable puzzles', async (id) => {
    const set = await load(id)
    for (let seed = 0; seed < 25; seed++) {
      const puzzles = buildSetPuzzles(set, summaries, `${seed}`)
      expect(puzzles).toHaveLength(7)
      expect(new Set(puzzles.map((p) => norm(p.answer))).size).toBe(7)
      for (const p of puzzles) {
        expect(p.setId).toBe(id)
        expect(p.options.some((o) => norm(o.label) === norm(p.answer)), p.answer).toBe(true)
      }
    }
  })
})

describe('scoring', () => {
  it('scores 6 for a first-guess solve down to 0 for a miss', () => {
    const p = year[0].puzzles[0]
    const wrong = p.options.filter((o) => o.label !== p.answer).map((o) => o.label)
    expect(puzzlePoints(p, [p.answer])).toBe(6)
    expect(puzzlePoints(p, [...wrong.slice(0, 5), p.answer])).toBe(1)
    expect(puzzlePoints(p, wrong.slice(0, 6))).toBe(0)
    expect(puzzleStatus(p, wrong.slice(0, 6))).toEqual({ solved: false, done: true, wrong: 6 })
    expect(puzzleStatus(p, wrong.slice(0, 2))).toEqual({ solved: false, done: false, wrong: 2 })
  })

  it('builds a share grid with one row per puzzle', () => {
    const d = year[0]
    const guesses = d.puzzles.map((p, i) =>
      i === 0 ? [p.answer] : p.options.filter((o) => o.label !== p.answer).slice(0, 6).map((o) => o.label),
    )
    const view = tftordleEngine.view(d, { guesses }, 0)
    const text = shareText(view.number, view.puzzles, 'https://site/#tftordle')
    const lines = text.split('\n')
    expect(lines[0]).toBe('TFTordle #1 · 6/42')
    expect(lines).toHaveLength(9)
    expect(lines[8]).toBe('https://site/#tftordle')
    expect(lines[1]).toContain('🟩⬛⬛⬛⬛⬛')
    expect(lines[2]).toContain('🟥🟥🟥🟥🟥🟥 ✗')
  })
})

describe('dates', () => {
  it('lays out calendar months', () => {
    expect(monthDays('2026-12')).toHaveLength(31)
    expect(monthDays('2027-02').at(-1)).toBe('2027-02-28')
    expect(monthDays('2028-02')).toHaveLength(29)
    expect(addMonths('2026-12', 1)).toBe('2027-01')
    expect(addMonths('2027-01', -1)).toBe('2026-12')
    expect(weekday('2026-12-18')).toBe(5)
  })

  it('counts calendar days', () => {
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1)
    expect(daysBetween('2027-03-01', '2027-04-01')).toBe(31) // across a DST change
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(puzzleNumber(LAUNCH_DATE)).toBe(1)
  })

  it('counts down to local midnight', () => {
    expect(msUntilMidnight(new Date(2027, 0, 1, 23, 59, 0))).toBe(60_000)
    expect(formatCountdown(3_723_000)).toBe('01:02:03')
  })
})

describe('storage', () => {
  beforeEach(() => {
    const store = new Map<string, string>()
    globalThis.localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
      clear: () => store.clear(),
      key: () => null,
      get length() {
        return store.size
      },
    } as Storage
  })

  const store = createStore('test')

  it('remembers progress per day', () => {
    store.saveDay('2027-01-01', { guesses: [['Jinx']] })
    expect(store.loadDay('2027-01-01')).toEqual({ guesses: [['Jinx']] })
    expect(store.loadDay('2027-01-02')).toBeNull()
  })

  it('tracks streaks over days played on the day, and records each day once', () => {
    store.recordDay('2027-01-01', 30, true)
    store.recordDay('2027-01-02', 20, true)
    store.recordDay('2027-01-02', 99, true)
    expect(statsFrom(store.results(), '2027-01-03')).toEqual({ played: 2, streak: 2, maxStreak: 2, best: 30, average: 25 })
    expect(statsFrom(store.results(), '2027-01-04').streak).toBe(0)

    // Filling the gap from the archive later doesn't repair the streak.
    store.recordDay('2027-01-04', 10, true)
    store.recordDay('2027-01-03', 42, false)
    expect(store.results()).toHaveLength(4)
    expect(statsFrom(store.results(), '2027-01-04')).toMatchObject({ played: 3, streak: 1, maxStreak: 2, best: 30 })
  })

  it('ignores unfinished days', () => {
    expect(statsFrom([{ date: '2027-01-01', score: null, ranked: true }], '2027-01-01').played).toBe(0)
  })
})

describe('reference sheet', () => {
  it('places every guessable option, for every set and kind of puzzle', async () => {
    const rounds = await Promise.all(summaries.map(async (s) => buildSetPuzzles(await load(s.id), summaries, 'sheet')))
    const daily = await buildDaily(LAUNCH_DATE, summaries, load) // has the "which set" puzzle
    for (const p of [...rounds.flat(), ...daily.puzzles]) {
      const setId = p.setLabel ? parseSetLabel(p.setLabel)!.id : null
      expect(setId).toBe(p.setId)
      const groups = setId ? buildSheet(p.kind, p.options, await load(setId)) : buildSetSheet(p.options, summaries)
      const labels = groups.flatMap((g) => g.entries.map((e) => e.label))
      expect(labels.sort()).toEqual(p.options.map((o) => o.label).sort())
      expect(groups.map((g) => g.title)).not.toContain('Other')
      const factsOf = new Map(p.options.map((o) => [o.label, o.facts]))
      for (const entry of groups.flatMap((g) => g.entries)) {
        const facts = factsOf.get(entry.label)
        if (facts?.units != null) expect(parseInt(entry.detail!)).toBe(facts.units)
        if (facts?.traits) expect(entry.detail).toBe(facts.traits.join(' · '))
        if (p.kind === 'set') expect(entry.detail).toBeTruthy()
      }
    }
  })

  it('falls back to a plain list without the set data', () => {
    const options = [{ label: 'Annie', image: null }]
    expect(buildSheet('champion', options, null)).toEqual([{ title: null, entries: options }])
  })
})
