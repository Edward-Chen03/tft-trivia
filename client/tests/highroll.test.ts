// Builds a year of Highroll days from the real index and checks prompts, scoring and matching.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { addDays, LAUNCH_DATE } from '../src/daily/date'
import type { SetData } from '../src/data/types'
import type { HighrollIndex } from '../src/highroll/types'
import { distance, match, squash } from '../src/highroll/match'
import {
  buildHighroll,
  buildSetHighroll,
  JACKPOT_POINTS,
  judge,
  namePools,
  PROMPTS_PER_DAY,
  rankFor,
  scoreAnswers,
  shareHighroll,
  type HighrollPrompt,
} from '../src/highroll/prompts'
import { createRng } from '../src/quiz/rng'

const index = JSON.parse(
  readFileSync(fileURLToPath(new URL('../public/data/highroll.json', import.meta.url)), 'utf-8'),
) as HighrollIndex

const DAYS = 365
const year = Array.from({ length: DAYS }, (_, i) => buildHighroll(addDays(LAUNCH_DATE, i), index))

const pools = namePools(index, {
  date: '',
  prompts: (['champion', 'trait', 'item', 'augment'] as const).map((kind) => ({ id: kind, kind, text: '', answers: [] })),
})

const readSet = (id: string) =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../public/data/sets/${id}.json`, import.meta.url)), 'utf-8')) as SetData

describe('unlimited prompts for one set', () => {
  it.each(index.sets.map((s) => s.id))('Set %s always gives 7 different prompts about that set', (id) => {
    const set = readSet(id)
    const recipes = new Map(set.items.map((i) => [squash(i.name), i.composition]))
    for (let seed = 0; seed < 150; seed++) {
      const { prompts } = buildSetHighroll('2026-12-18', index, set, `${seed}`)
      expect(new Set(prompts.map((p) => p.text)).size).toBe(PROMPTS_PER_DAY)
      for (const p of prompts) {
        expect(p.text).toContain(`Set ${id} (`)
        expect(p.answers.length, p.text).toBeGreaterThanOrEqual(5)
        const component = p.text.match(/built with an? (.+)$/)?.[1]
        if (!component) continue
        for (const a of p.answers) expect(recipes.get(squash(a.name)), `${p.text}: ${a.name}`).toContain(component)
      }
    }
  })

  it.each(index.sets.map((s) => s.id))("Set %s's answers show the pictures from that set", (id) => {
    const set = readSet(id)
    const bytes = (path: string) => readFileSync(fileURLToPath(new URL(`../public/${path}`, import.meta.url))).toString('base64')
    const own = new Map<string, Set<string>>()
    for (const e of [...set.champions, ...set.traits, ...set.items, ...set.augments]) {
      if (!e.icon) continue
      const name = squash(e.name.replace(/\s*\(.*?\)\s*$/, ''))
      own.set(name, (own.get(name) ?? new Set()).add(bytes(e.icon)))
    }
    const seen = new Set<string>()
    for (let seed = 0; seed < 20; seed++) {
      for (const a of buildSetHighroll('2026-12-18', index, set, `${seed}`).prompts.flatMap((p) => p.answers)) {
        const pictures = own.get(squash(a.name))
        if (!a.image || !pictures || seen.has(a.name)) continue
        seen.add(a.name)
        expect(pictures.has(bytes(a.image)), `${a.name}: ${a.image}`).toBe(true)
      }
    }
    expect(seen.size).toBeGreaterThan(30)
  })

  it('refuses a set whose champions and traits are missing', () => {
    const set = { ...readSet('13'), id: '99' }
    expect(() => buildSetHighroll('2026-12-18', index, set, 'x')).toThrow(/enough data/)
  })
})

describe('daily prompts', () => {
  it('has 7 distinct prompts every day for a year', () => {
    for (const day of year) {
      expect(day.prompts, day.date).toHaveLength(PROMPTS_PER_DAY)
      expect(new Set(day.prompts.map((p) => p.text)).size, day.date).toBe(PROMPTS_PER_DAY)
    }
  })

  it('is the same for the same date and varies between dates', () => {
    expect(JSON.stringify(buildHighroll(year[3].date, index))).toBe(JSON.stringify(year[3]))
    const days = new Set(year.map((d) => d.prompts.map((p) => p.text).join('|')))
    expect(days.size).toBe(DAYS)
  })

  it('only asks for lists from sets complete enough to know every answer', () => {
    for (const p of year.flatMap((d) => d.prompts)) {
      const set = index.sets.find((s) => p.text.includes(`Set ${s.id} (`))
      if (set) expect(set.full, p.text).toContain(p.kind === 'augment' ? 'augment' : 'champion')
    }
  })

  it('mixes prompt kinds', () => {
    for (const day of year) {
      expect(new Set(day.prompts.map((p) => p.kind)).size, day.date).toBeGreaterThanOrEqual(3)
    }
  })

  it('scores answers by rarity with exactly one jackpot', () => {
    for (const p of year.flatMap((d) => d.prompts)) {
      expect(p.answers.length, p.text).toBeGreaterThanOrEqual(5)
      expect(new Set(p.answers.map((a) => squash(a.name))).size, p.text).toBe(p.answers.length)
      const jackpots = p.answers.filter((a) => a.jackpot)
      expect(jackpots, p.text).toHaveLength(1)
      const fewest = Math.min(...p.answers.map((a) => a.appearances))
      expect(jackpots[0].appearances, p.text).toBe(fewest)
      expect(jackpots[0].points).toBe(JACKPOT_POINTS)
      for (const a of p.answers) {
        if (a.jackpot) continue
        expect(a.points, p.text).toBeGreaterThanOrEqual(10)
        expect(a.points, p.text).toBeLessThanOrEqual(100)
      }
      // Rarer (fewer appearances) always scores more, jackpot aside. Answers are sorted most common first.
      const regular = p.answers.filter((a) => !a.jackpot)
      for (let i = 1; i < regular.length; i++) {
        const [prev, cur] = [regular[i - 1], regular[i]]
        expect(cur.appearances, p.text).toBeLessThanOrEqual(prev.appearances)
        if (cur.appearances < prev.appearances) expect(cur.points, p.text).toBeGreaterThan(prev.points)
        else expect(cur.points, p.text).toBe(prev.points)
      }
    }
  })

  it('accepts every answer typed exactly', () => {
    for (const p of year.slice(0, 40).flatMap((d) => d.prompts)) {
      for (const a of p.answers) {
        const v = judge(p, a.name, pools)
        expect(v.ok && v.answer.name, `${p.text}: ${a.name}`).toBe(a.name)
      }
    }
  })
})

describe('scoring helpers', () => {
  it('gives tied appearances the same points', () => {
    const answers = scoreAnswers(
      [
        { name: 'A', image: null, appearances: 10 },
        { name: 'B', image: null, appearances: 5 },
        { name: 'C', image: null, appearances: 5 },
        { name: 'D', image: null, appearances: 1 },
      ],
      createRng(1),
    )
    const pts = Object.fromEntries(answers.map((a) => [a.name, a.points]))
    expect(pts.A).toBe(10)
    expect(pts.B).toBe(pts.C)
    expect(pts.D).toBe(JACKPOT_POINTS)
  })

  it('maps scores to ranks', () => {
    expect(rankFor(0).name).toBe('Iron')
    expect(rankFor(205).name).toBe('Gold')
    expect(rankFor(10_000).name).toBe('Challenger')
  })

  it('builds a share line with one square per prompt', () => {
    const day = year[0]
    const answers = day.prompts.map((p, i) => (i === 0 ? p.answers.find((a) => a.jackpot)! : null))
    const text = shareHighroll(1, answers, 'https://site/')
    expect(text.split('\n')[0]).toBe(`TFT Highroll #1 · ${JACKPOT_POINTS} pts · Silver`)
    expect([...text.split('\n')[1]]).toEqual(['⭐', '⬛', '⬛', '⬛', '⬛', '⬛', '⬛'])
    expect(text.split('\n')[2]).toBe('https://site/')
  })
})

describe('answer matching', () => {
  const champs = index.champions.map((c) => c.name)
  const items = index.items.map((i) => i.name)
  const only = (input: string, names: string[]) => {
    const found = match(input, names).names
    return found.length === 1 ? found[0] : null
  }

  it('ignores case, punctuation and accents', () => {
    expect(only('kaisa', champs)).toBe("Kai'Sa")
    expect(only('CHO GATH', champs)).toBe("Cho'Gath")
    expect(only('dr mundo', champs)).toBe('Dr. Mundo')
  })

  it('understands nicknames', () => {
    expect(only('tf', champs)).toBe('Twisted Fate')
    expect(only('j4', champs)).toBe('Jarvan IV')
    expect(only('IE', items)).toBe('Infinity Edge')
  })

  it('forgives small typos but not wrong names', () => {
    expect(only('Pantheom', champs)).toBe('Pantheon')
    expect(only('Heimerdingr', champs)).toBe('Heimerdinger')
    expect(only('Morgnaa', champs)).toBe('Morgana')
    expect(only('Jihn', champs)).toBe('Jhin')
    expect(match('Ahir', champs).names).toEqual(['Ahri', 'Azir'])
    expect(match('Zzzzzz', champs).names).toEqual([])
    expect(distance('kitten', 'sitting')).toBe(3)
    expect(distance('shojin', 'shoijn')).toBe(1)
  })

  it.each([
    ['steraks', "Sterak's Gage"],
    ['steraks gauge', "Sterak's Gage"],
    ['raleblade', "Guinsoo's Rageblade"],
    ['guinsos', "Guinsoo's Rageblade"],
    ['infinty', 'Infinity Edge'],
    ['gunblde', 'Hextech Gunblade'],
    ['warmog', "Warmog's Armor"],
    ['last wisper', 'Last Whisper'],
  ])('reads "%s" as %s', (typed, name) => {
    expect(only(typed, items)).toBe(name)
  })

  it('never turns one real name into another', () => {
    for (const names of Object.values(pools)) {
      for (const name of names) expect(match(name, names)).toEqual({ names: [name], exact: true })
    }
  })

  it('asks which one when a short name could be several valid answers', () => {
    const answers = scoreAnswers(
      ["Protector's Vow", "Protector's Chestguard", 'Crownguard'].map((name) => ({ name, image: null, appearances: 1 })),
      createRng(1),
    )
    const prompt: HighrollPrompt = { id: 't', kind: 'item', text: 'test', answers }
    expect(judge(prompt, 'protectors', pools)).toMatchObject({ ok: false, reason: 'unclear' })
    // "crown" could also be Tactician's Crown, but only one of them fits.
    expect(judge(prompt, 'crown', pools)).toMatchObject({ ok: true, answer: { name: 'Crownguard' } })
  })

  it("tells a real answer that doesn't fit apart from an unknown one", () => {
    const prompt: HighrollPrompt = {
      id: 't',
      kind: 'champion',
      text: 'test',
      answers: scoreAnswers(
        ['Ahri', 'Jinx', 'Lux', 'Zed', 'Vi'].map((name) => ({ name, image: null, appearances: 1 })),
        createRng(2),
      ),
    }
    expect(judge(prompt, 'ahri', pools).ok).toBe(true)
    expect(judge(prompt, 'Garen', pools)).toEqual({ ok: false, reason: 'doesnt-fit', names: ['Garen'] })
    expect(judge(prompt, 'qwertyuiop', pools)).toEqual({ ok: false, reason: 'unknown', names: [] })
  })
})
