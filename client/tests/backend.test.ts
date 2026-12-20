// The backend rules, run against the real migration: who can see and change what, how the
// server scores, and what the leaderboards count.
import { beforeAll, describe, expect, it } from 'vitest'
import { generateHighroll, generateTftordle } from '../scripts/generate'
import { addDays } from '../src/daily/date'
import type { TftordleView } from '../src/daily/engine'
import type { DailyPuzzles } from '../src/daily/puzzles'
import { GRACE_MS, highrollEngine, type HighrollContent, type HighrollView } from '../src/highroll/engine'
import { SECONDS_PER_PROMPT } from '../src/highroll/prompts'
import type { GameId } from '../src/game/play'
import { dateStatus, handlePlay } from '../src/game/server'
import { createTestDb, sqlStore, type TestDb } from './supabase'

const NOW = Date.now()
const TODAY = new Date(NOW).toISOString().slice(0, 10)
const PAST = addDays(TODAY, -5)
const FUTURE = addDays(TODAY, 5)

let t: TestDb
let highroll: HighrollContent
let tftordle: DailyPuzzles

async function play(user: string | null, game: GameId, action: object, { date = TODAY, at = NOW } = {}) {
  const r = await handlePlay({ game, date, action }, user, sqlStore(t.db), at)
  return { status: r.status, ...(r.body as { view: never; message?: string; error?: string }) }
}
const playHighroll = async (user: string | null, action: object, opts = {}) =>
  (await play(user, 'highroll', action, opts)) as unknown as { status: number; view: HighrollView; message?: string }
const playTftordle = async (user: string | null, action: object, opts = {}) =>
  (await play(user, 'tftordle', action, opts)) as unknown as { status: number; view: TftordleView; message?: string }

async function finishHighroll(user: string, right: number, date = TODAY) {
  for (let i = 0; i < 7; i++) {
    await playHighroll(user, { type: 'start' }, { date })
    await playHighroll(user, i < right ? { type: 'answer', text: highroll.prompts[i].answers[0].name } : { type: 'timeout' }, { date })
  }
}

beforeAll(async () => {
  t = await createTestDb()
  highroll = generateHighroll(TODAY, 'test')
  tftordle = await generateTftordle(TODAY, 'test')
  for (const date of [PAST, TODAY, FUTURE]) {
    await t.db.query('insert into dailies values ($1, $2, $3)', ['highroll', date, highroll])
    await t.db.query('insert into dailies values ($1, $2, $3)', ['tftordle', date, tftordle])
  }
}, 60_000)

describe('stored dailies', () => {
  it('cannot be changed or deleted once they have opened', async () => {
    for (const date of [PAST, TODAY]) {
      await expect(t.db.query(`update dailies set content = '{}' where date = $1`, [date])).rejects.toThrow(/already opened/)
      await expect(t.db.query('delete from dailies where date = $1', [date])).rejects.toThrow(/already opened/)
    }
    await t.db.query('update dailies set content = content where date = $1', [FUTURE])
  })

  it('are never readable by players', async () => {
    const id = await t.addUser()
    await expect(t.as({ id }, 'select * from dailies')).rejects.toThrow(/permission denied/)
    await expect(t.as(null, 'select * from dailies')).rejects.toThrow(/permission denied/)
  })

  it("hide the pictures' file names, which contain the answer", () => {
    for (const clue of tftordle.puzzles.flatMap((p) => p.clues)) {
      if (!/^(blurry|less blurry|zoom|full)/i.test(clue.label)) continue
      for (const image of clue.images!) expect(image.src).toMatch(/^data:image\/webp;base64,/)
      expect(clue.blur).toBeUndefined()
    }
  })
})

describe('what the server reveals', () => {
  it('shows a Highroll prompt only once its timer is running, and answers only afterwards', async () => {
    const user = await t.addUser()
    const before = await playHighroll(null, { type: 'load' })
    expect(before.view).toMatchObject({ done: [], current: null, total: 7 })
    expect(JSON.stringify(before)).not.toContain(highroll.prompts[0].text)

    const started = await playHighroll(user, { type: 'start' })
    expect(started.view.current).toMatchObject({ text: highroll.prompts[0].text, remainingMs: SECONDS_PER_PROMPT * 1000 })
    expect(JSON.stringify(started)).not.toContain(highroll.prompts[0].answers[0].name)
    expect(JSON.stringify(started)).not.toContain(highroll.prompts[1].text)
  })

  it('scores days stored under older rules by the current ones', () => {
    const stored = { ...highroll, prompts: highroll.prompts.map((p) => ({ ...p, answers: p.answers.map((a) => ({ ...a, points: 7, tier: 2, jackpot: true })) })) }
    const state = { results: highroll.prompts.map(() => ({ answer: null, points: 0 })), startedAt: null }
    const view = highrollEngine.view(stored as unknown as HighrollContent, state, NOW)
    expect(view.done.map((p) => p.answers)).toEqual(highroll.prompts.map((p) => p.answers))
  })

  it('lists every valid Highroll answer only once all the prompts are over', async () => {
    const user = await t.addUser()
    for (let i = 0; i < 7; i++) {
      await playHighroll(user, { type: 'start' })
      const { view } = await playHighroll(user, { type: 'timeout' })
      expect(view.done).toHaveLength(i + 1)
      for (const [n, p] of view.done.entries()) expect(p.answers).toEqual(i < 6 ? undefined : highroll.prompts[n].answers)
    }
  })

  it('keeps TFTordle answers and locked clues back until the puzzle is over', async () => {
    const user = await t.addUser()
    const { view } = await playTftordle(null, { type: 'load' })
    for (const p of view.puzzles) {
      expect(p.reveal).toBeNull()
      expect(p.clues).toHaveLength(1)
      expect(Object.keys(p.options[0]).sort()).toEqual(['image', 'label'])
    }
    const answer = tftordle.puzzles[0].answer
    const wrong = tftordle.puzzles[0].options.find((o) => o.label !== answer)!.label
    expect((await playTftordle(user, { type: 'guess', puzzle: 0, label: wrong })).view.puzzles[0].clues).toHaveLength(2)
    const solved = (await playTftordle(user, { type: 'guess', puzzle: 0, label: answer })).view.puzzles[0]
    expect(solved).toMatchObject({ points: 5, reveal: { answer } })
  })
})

describe('server rules', () => {
  it('refuses future days, unknown days, junk and moves without a player', async () => {
    const user = await t.addUser()
    expect((await play(user, 'highroll', { type: 'load' }, { date: FUTURE })).status).toBe(403)
    expect((await play(user, 'highroll', { type: 'load' }, { date: '2020-01-01' })).status).toBe(404)
    expect((await play(user, 'highroll', { type: 'load' }, { date: '2026-99-99' })).status).toBe(400)
    expect((await play(user, 'highroll', { type: 'answer', text: 'x'.repeat(101) })).status).toBe(400)
    expect((await play(user, 'tftordle', { type: 'guess', puzzle: -1, label: 'x' })).status).toBe(400)
    expect((await play(user, 'chess' as GameId, { type: 'load' })).status).toBe(400)
    expect((await play(null, 'highroll', { type: 'start' })).status).toBe(401)
  })

  it("times prompts on the server's clock", async () => {
    const limit = SECONDS_PER_PROMPT * 1000
    const answer = { type: 'answer', text: highroll.prompts[0].answers[0].name }
    const [quick, slow] = [await t.addUser(), await t.addUser()]
    for (const u of [quick, slow]) await playHighroll(u, { type: 'start' })
    expect((await playHighroll(quick, answer, { at: NOW + limit + GRACE_MS })).view.done[0].points).toBeGreaterThan(0)
    expect((await playHighroll(slow, answer, { at: NOW + limit + GRACE_MS + 1 })).view.done[0]).toMatchObject({ answer: null, points: 0 })
  })

  it('does not restart a running timer or accept an answer before the start', async () => {
    const user = await t.addUser()
    expect((await playHighroll(user, { type: 'answer', text: 'Ahri' })).view.done).toEqual([])
    await playHighroll(user, { type: 'start' })
    expect((await playHighroll(user, { type: 'start' }, { at: NOW + 10_000 })).view.current!.remainingMs).toBe(20_000)
  })

  it('keeps every guess when two arrive at the same moment', async () => {
    const user = await t.addUser()
    const wrong = tftordle.puzzles[0].options.filter((o) => o.label !== tftordle.puzzles[0].answer).slice(0, 3)
    await Promise.all(wrong.map((o) => playTftordle(user, { type: 'guess', puzzle: 0, label: o.label })))
    expect((await playTftordle(user, { type: 'load' })).view.puzzles[0].guesses).toHaveLength(3)
  })

  it('treats a day as live while it is that date anywhere on Earth', () => {
    const noon = Date.UTC(2027, 0, 10, 11)
    expect(dateStatus('2027-01-11', noon)).toBe('live') // 1am in UTC+14
    expect(dateStatus('2027-01-12', noon)).toBe('future')
    expect(dateStatus('2027-01-09', noon)).toBe('live') // 11pm in UTC-12
    expect(dateStatus('2027-01-08', noon)).toBe('past')
  })
})

describe('accounts', () => {
  it('lets players read only their own attempts and never write one', async () => {
    const [a, b] = [await t.addUser(), await t.addUser()]
    await finishHighroll(a, 1)
    expect(await t.as({ id: a }, 'select * from attempts')).toHaveLength(1)
    expect(await t.as({ id: b }, 'select * from attempts')).toHaveLength(0)
    await expect(t.as({ id: a }, 'update attempts set score = 9999')).rejects.toThrow(/permission denied/)
    await expect(
      t.as({ id: b }, `insert into attempts (user_id, game, date, state, ranked, score) values ($1, 'highroll', $2, '{}', true, 9999)`, [b, TODAY]),
    ).rejects.toThrow(/permission denied/)
    await expect(t.as(null, 'select * from attempts')).rejects.toThrow(/permission denied/)
  })

  it('checks usernames and keeps them unique', async () => {
    const [a, b, guest] = [await t.addUser(), await t.addUser(), await t.addUser(true)]
    const set = (user: { id: string; anonymous?: boolean } | null, name: string) => t.as(user, 'select set_username($1)', [name])
    await set({ id: a }, 'Penguin')
    await set({ id: a }, 'Penguin_2')
    await expect(set({ id: b }, 'penguin_2')).rejects.toThrow(/taken/)
    await expect(set({ id: b }, 'no')).rejects.toThrow(/3 to 20/)
    await expect(set({ id: b }, '<b>hi</b>')).rejects.toThrow(/3 to 20/)
    await expect(set({ id: guest, anonymous: true }, 'Guest')).rejects.toThrow(/Sign in/)
    await expect(set(null, 'Nobody')).rejects.toThrow(/permission denied/)
  })

  it('deletes only the caller and everything they stored', async () => {
    const [a, b] = [await t.addUser(), await t.addUser()]
    await finishHighroll(a, 1)
    await finishHighroll(b, 1)
    await t.as({ id: a }, 'select delete_account()')
    const { rows } = await t.db.query<{ user_id: string }>('select user_id from attempts where user_id in ($1, $2)', [a, b])
    expect(rows).toEqual([{ user_id: b }])
  })
})

describe('leaderboards', () => {
  it('counts finished live games of named players, with ties sharing a rank', async () => {
    await t.db.exec('delete from auth.users')
    const named = async (name: string) => {
      const id = await t.addUser()
      await t.as({ id }, 'select set_username($1)', [name])
      return id
    }
    const [top, tieA, tieB, archive, unfinished] = [
      await named('Top'), await named('TieA'), await named('TieB'), await named('Archive'), await named('Unfinished'),
    ]
    const guest = await t.addUser(true)
    await finishHighroll(top, 7)
    await finishHighroll(tieA, 2)
    await finishHighroll(tieB, 2)
    await finishHighroll(guest, 7)
    await finishHighroll(archive, 7, PAST)
    await playHighroll(unfinished, { type: 'start' })

    const board = (period: string, as: string | null = null) =>
      t.as<{ rank: number; username: string; is_me: boolean }>(as ? { id: as } : null, 'select * from leaderboard($1, $2, $3)', ['highroll', period, TODAY])
    const expected = [[1, 'Top'], [2, 'TieA'], [2, 'TieB']]
    for (const period of ['day', 'week', 'month', 'all']) {
      expect((await board(period)).map((r) => [Number(r.rank), r.username])).toEqual(expected)
    }
    expect(await board('nonsense')).toEqual([])
    expect((await board('day', tieB)).filter((r) => r.is_me).map((r) => r.username)).toEqual(['TieB'])

    // 4 players finished today, the guest included; Top beat the two on 2 answers and tied the guest.
    const [summary] = await t.as<{ players: number; beat_percent: number }>({ id: top }, 'select * from day_summary($1, $2)', ['highroll', TODAY])
    expect(Number(summary.players)).toBe(4)
    expect(summary.beat_percent).toBe(67)
  })
})
