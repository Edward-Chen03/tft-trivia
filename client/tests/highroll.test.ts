// Builds a year of Highroll days from the real index and checks prompts, scoring and matching.
import { highrollEngine } from '../src/highroll/engine'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { addDays, LAUNCH_DATE } from '../src/daily/date'
import type { SetData } from '../src/data/types'
import type { HighrollIndex } from '../src/highroll/types'
import { distance, match, squash } from '../src/highroll/match'
import {
  buildHighroll,
  judge,
  namePools,
  PROMPTS_PER_DAY,
  rankFor,
  scoreAnswers,
  shareHighroll,
  TIER_INFO,
  type HighrollPrompt,
} from '../src/highroll/prompts'
import { FRESH_DAYS, generateHighroll, promptsNear } from '../scripts/generate'
import { withNote } from '../src/highroll/notes'
import { SEEN_LIMIT } from '../src/explore/seen'
import { buildSetHighroll, setFamilies } from '../src/highroll/setPrompts'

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
        const built = p.text.match(/built with (.+), other than emblems$/)?.[1]
        if (!built) continue
        const components = built.split(' or ').map((c) => c.replace(/^an? /, ''))
        for (const a of p.answers) {
          const recipe = recipes.get(squash(a.name))
          expect(components.some((c) => recipe?.includes(c)), `${p.text}: ${a.name}`).toBe(true)
        }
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

  it.each(index.sets.map((s) => s.id))('Set %s has plenty to ask, and nothing comes back for 5 rounds', (id) => {
    const set = readSet(id)
    const texts = setFamilies(index, set).flatMap((f) => f.prompts.map((p) => p.text))
    expect(new Set(texts).size).toBe(texts.length)
    expect(texts.length).toBeGreaterThan(150)
    for (let player = 0; player < 5; player++) {
      const played: string[] = []
      for (let round = 0; round < 15; round++) {
        const { prompts } = buildSetHighroll('2026-12-18', index, set, `${player}:${round}`, played.slice(-SEEN_LIMIT))
        const lately = played.slice(-5 * PROMPTS_PER_DAY)
        for (const p of prompts) expect(lately, `round ${round}`).not.toContain(p.text)
        expect(prompts.map((p) => p.kind)).toEqual(expect.arrayContaining(['champion', 'item', 'trait']))
        played.push(...prompts.map((p) => p.text))
      }
    }
  })

  it('refuses a set whose champions and traits are missing', () => {
    const set = { ...readSet('13'), id: '99' }
    expect(() => buildSetHighroll('2026-12-18', index, set, 'x')).toThrow(/enough data/)
  })
})

describe('what the index knows', () => {
  it.each(index.sets.map((s) => s.id))('Set %s has every trait, champion and normal item of the set', (id) => {
    const set = readSet(id)
    const named = (list: { name: string; sets: string[] | Record<string, unknown> }[]) =>
      new Set(list.filter((e) => (Array.isArray(e.sets) ? e.sets.includes(id) : id in e.sets)).map((e) => squash(e.name)))
    const traits = named(index.traits)
    for (const t of set.traits) expect(traits, t.name).toContain(squash(t.name))
    const items = named(index.items)
    for (const i of set.items) if (i.category === 'combined') expect(items, i.name).toContain(squash(i.name))
    const champions = named(index.champions)
    for (const c of set.champions) {
      const name = squash(c.name.replace(/\s*\(.*?\)\s*$/, ''))
      if (c.cost! <= 10) expect(champions, c.name).toContain(name === 'nunu' ? 'nunuwillump' : name)
    }
  })

  it('has the ones that were missed before', () => {
    const trait = (name: string) => index.traits.find((t) => t.name === name)?.sets
    expect(trait('Exalted')).toEqual(['11']) // its champions are random, so no champion lists it
    expect(trait('Avatar')).toContain('2') // only on 7-cost Lux
    expect(index.items.find((i) => i.name === 'Shroud of Stillness')?.sets).toContain('4')
    expect(index.augments.find((a) => a.name === 'Portable Forge')?.tiers['11']).toEqual([2])
  })
})

describe('notes', () => {
  it('says what item prompts leave out, and is right about it', () => {
    const items = year.flatMap((d) => d.prompts).filter((p) => p.kind === 'item')
    expect(items.length).toBeGreaterThan(0)
    for (const p of items) {
      const { text, note } = withNote(p.kind, p.text)
      expect(text).not.toContain('emblems')
      expect(note).toContain('Excludes emblems')
      for (const a of p.answers) expect(a.name).not.toMatch(/emblem/i)
    }
    // The other way round: everything left out as an emblem says so in its name.
    for (const s of index.sets) {
      for (const i of readSet(s.id).items) {
        if (i.category === 'emblem' && i.composition.length === 2) expect(i.name, `Set ${s.id}`).toMatch(/emblem/i)
      }
    }
  })

  it('names the champion a shared-trait prompt leaves out', () => {
    expect(withNote('champion', "Name a champion who shares a trait with Kai'Sa in Set 9 (Runeterra Reforged)").note).toBe("Excludes Kai'Sa.")
    expect(withNote('champion', 'Name a champion whose name starts with "K"').note).toBeNull()
  })

  it('accepts traits that only one champion has', () => {
    const { id } = index.sets.find((s) => s.id === '9.5')!
    const only = index.traits.filter((t) => t.sets.includes(id) && index.champions.filter((c) => c.sets[id]?.t.includes(t.name)).length === 1)
    expect(only.length).toBeGreaterThan(0)
  })
})

describe('daily prompts', () => {
  it('accepts every item that was ever built with the component, however its recipe changed', () => {
    const everBuilt = new Map<string, Set<string>>()
    for (const item of index.sets.flatMap((s) => readSet(s.id).items)) {
      if (item.category !== 'combined' || item.composition.length !== 2) continue
      for (const c of item.composition.map(squash)) everBuilt.set(c, (everBuilt.get(c) ?? new Set()).add(squash(item.name)))
    }
    const asked = new Set<string>()
    for (const p of year.flatMap((d) => d.prompts)) {
      const built = p.text.match(/built with (.+) in any set, other than emblems$/)?.[1]
      if (!built || asked.has(built)) continue
      const components = built.split(' or ').map((c) => c.replace(/^an? /, ''))
      for (const name of [built, ...components]) asked.add(name)
      const expected = new Set(components.flatMap((c) => [...everBuilt.get(squash(c))!]))
      expect(new Set(p.answers.map((a) => squash(a.name))), p.text).toEqual(expected)
    }
    expect(asked).toContain('B.F. Sword')
  })

  it('has 7 distinct prompts every day for a year', () => {
    for (const day of year) {
      expect(day.prompts, day.date).toHaveLength(PROMPTS_PER_DAY)
      expect(new Set(day.prompts.map((p) => p.text)).size, day.date).toBe(PROMPTS_PER_DAY)
    }
  })

  it(`doesn't ask anything again within ${FRESH_DAYS} days`, () => {
    const asked = new Map<string, string[]>()
    for (let i = 0; i < 200; i++) {
      const date = addDays(LAUNCH_DATE, i)
      const near = promptsNear(date, asked)
      expect(near).toHaveLength(Math.min(i, FRESH_DAYS) * PROMPTS_PER_DAY)
      const texts = generateHighroll(date, `${i}`, near).prompts.map((p) => p.text)
      for (const t of texts) expect(near, date).not.toContain(t)
      asked.set(date, texts)
    }
  })

  it("doesn't repeat itself over 10 unlimited rounds of all sets", () => {
    let seen: string[] = []
    for (let round = 0; round < 200; round++) {
      const texts = buildHighroll('2026-12-18', index, `${round}`, seen).prompts.map((p) => p.text)
      expect(texts).toHaveLength(PROMPTS_PER_DAY)
      for (const t of texts) expect(seen, `round ${round}`).not.toContain(t)
      seen = [...seen, ...texts].slice(-SEEN_LIMIT)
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

  it('shows champions as they looked in the last set where they fit the prompt', () => {
    const champions = new Map(index.champions.map((c) => [c.name, c]))
    const seen = new Set<string>()
    for (const p of year.flatMap((d) => d.prompts)) {
      const trait = p.text.match(/has been an? (.+) in any set$/)?.[1]
      const cost = p.text.match(/has been a (\d)-cost in at least one set$/)?.[1]
      if (!trait && !cost) continue
      seen.add(trait ? 'trait' : 'cost')
      for (const a of p.answers) {
        const c = champions.get(a.name)!
        const pictures = Object.entries(c.sets)
          .filter(([, s]) => (trait ? s.t.includes(trait) : s.c === Number(cost)))
          .sort(([x], [y]) => Number(x) - Number(y))
          .map(([id]) => c.icons?.[id] ?? c.icon)
        expect(a.image, `${p.text}: ${a.name}`).toBe(pictures.at(-1))
      }
    }
    expect(seen.size).toBe(2)
  })

  it('mixes prompt kinds', () => {
    for (const day of year) {
      expect(new Set(day.prompts.map((p) => p.kind)).size, day.date).toBeGreaterThanOrEqual(3)
    }
  })

  it('gives every answer the standard points of its tier, and rarer answers never less', () => {
    const tiers = new Set<number>()
    for (const p of year.flatMap((d) => d.prompts)) {
      expect(p.answers.length, p.text).toBeGreaterThanOrEqual(5)
      expect(new Set(p.answers.map((a) => squash(a.name))).size, p.text).toBe(p.answers.length)
      for (const [i, a] of p.answers.entries()) {
        tiers.add(a.tier)
        expect(a.points, p.text).toBe(TIER_INFO[a.tier].points)
        const prev = p.answers[i - 1]
        if (!prev) continue
        expect(a.appearances, p.text).toBeLessThanOrEqual(prev.appearances)
        expect(a.tier, p.text).toBeGreaterThanOrEqual(prev.tier)
        if (a.appearances === prev.appearances) expect(a.tier, p.text).toBe(prev.tier)
      }
      // Prismatic stays special: never more than 30% of the answers.
      expect(p.answers.filter((a) => a.tier === 7).length / p.answers.length, p.text).toBeLessThanOrEqual(0.3)
    }
    expect([...tiers].sort()).toEqual([1, 3, 4, 5, 7])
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
  const tiersFor = (...appearances: number[]) =>
    scoreAnswers(appearances.map((n, i) => ({ name: `${i}`, image: null, appearances: n }))).map((a) => a.tier)

  it('sorts answers into 1, 3, 4, 5 and 7-cost rarities', () => {
    expect(tiersFor(9, 7, 5, 3, 1)).toEqual([1, 1, 3, 5, 7])
    expect(tiersFor(8, 7, 6, 5, 4, 3, 2, 1)).toEqual([1, 1, 1, 3, 4, 4, 5, 7])
    expect(tiersFor(10, 5, 5, 1)).toEqual([1, 3, 3, 7])
  })

  it("doesn't make a big tie for rarest Prismatic", () => {
    expect(tiersFor(3, 1, 1, 1, 1)).toEqual([1, 4, 4, 4, 4])
  })

  it('maps scores to ranks', () => {
    expect(rankFor(0).name).toBe('Iron')
    expect(rankFor(299).name).toBe('Silver')
    expect(rankFor(300).name).toBe('Gold')
    expect(rankFor(10_000).name).toBe('Challenger')
  })

  it('scores games saved under the old rules with the standard points', () => {
    const { prompts } = year[0]
    const results = prompts.map((p) => ({ answer: p.answers[0].name, points: 82 }))
    const content = { ...year[0], pools }
    const { done } = highrollEngine.view(content, { results, startedAt: null }, 0)
    for (const d of done) expect(d.points).toBe(TIER_INFO[d.answer!.tier].points)
    expect(highrollEngine.score(content, { results, startedAt: null })).toBe(done.reduce((sum, d) => sum + d.points, 0))
  })

  it('builds a share line with one square per prompt', () => {
    const day = year[0]
    const answers = day.prompts.map((p, i) => (i === 0 ? p.answers.at(-1)! : null))
    const text = shareHighroll(1, 150, answers, 'https://site/')
    expect(text.split('\n')[0]).toBe('TFT Highroll #1 · 150 pts · Bronze')
    expect([...text.split('\n')[1]]).toEqual([TIER_INFO[answers[0]!.tier].emoji, '⬛', '⬛', '⬛', '⬛', '⬛', '⬛'])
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
      ),
    }
    expect(judge(prompt, 'ahri', pools).ok).toBe(true)
    expect(judge(prompt, 'Garen', pools)).toEqual({ ok: false, reason: 'doesnt-fit', names: ['Garen'] })
    expect(judge(prompt, 'qwertyuiop', pools)).toEqual({ ok: false, reason: 'unknown', names: [] })
  })
})
