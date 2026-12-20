// Generates dailies and stores them in Supabase. Days that are already stored are left alone.
//
//   npm run dailies                          fill every day from launch to 90 days ahead
//   npm run dailies -- --days 30             ... to 30 days ahead
//   npm run dailies -- --replace-future      also regenerate days that haven't opened yet
//   npm run dailies -- --preview 2027-01-05  print one new day without storing it
//
// Needs SUPABASE_URL and SUPABASE_SECRET_KEY in the .env file in the repo root.
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { addDays, dateKey, daysBetween, LAUNCH_DATE } from '../src/daily/date'
import { GAMES, type GameId } from '../src/game/play'
import { dateStatus } from '../src/game/server'
import { PROMPTS_PER_DAY } from '../src/highroll/prompts'
import { FRESH_DAYS, generateHighroll, generateTftordle, promptsNear } from './generate'

const { values: args } = parseArgs({
  options: {
    days: { type: 'string', default: '90' },
    'replace-future': { type: 'boolean', default: false },
    preview: { type: 'string' },
  },
})

/** Highroll prompts already stored from `from` to `to`, by date. Only the texts: whole days are big. */
async function storedPrompts(db: SupabaseClient, from: string, to: string): Promise<Map<string, string[]>> {
  const slots = Array.from({ length: PROMPTS_PER_DAY }, (_, i) => `p${i}`)
  const columns = ['date', ...slots.map((p, i) => `${p}:content->prompts->${i}->>text`)].join(', ')
  const asked = new Map<string, string[]>()
  // The API returns at most 1000 rows at a time.
  for (let start = 0; ; start += 1000) {
    const { data, error } = await db
      .from('dailies')
      .select(columns)
      .eq('game', 'highroll')
      .gte('date', from)
      .lte('date', to)
      .order('date')
      .range(start, start + 999)
    if (error) throw new Error(error.message)
    const rows = data as unknown as Record<string, string | null>[]
    for (const row of rows) asked.set(row.date!, slots.flatMap((p) => row[p] ?? []))
    if (rows.length < 1000) return asked
  }
}

async function preview(date: string) {
  for (const p of generateHighroll(date).prompts) {
    console.log(`Highroll  ${p.text}  (${p.answers.length} answers, rarest: ${p.answers.at(-1)!.name})`)
  }
  for (const p of (await generateTftordle(date)).puzzles) {
    console.log(`TFTordle  ${p.kind} ${p.setLabel ?? ''} => ${p.answer}`)
  }
}

async function upload() {
  const days = Number(args.days)
  if (!Number.isInteger(days) || days < 1) throw new Error('--days must be a whole number above 0')
  const envFile = fileURLToPath(new URL('../../.env', import.meta.url))
  if (existsSync(envFile)) process.loadEnvFile(envFile)
  const { SUPABASE_URL, SUPABASE_SECRET_KEY } = process.env
  if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) {
    throw new Error('Set SUPABASE_URL and SUPABASE_SECRET_KEY in the .env file in the repo root.')
  }
  const db = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, { auth: { persistSession: false } })

  const last = addDays(dateKey(), days)
  const dates = Array.from({ length: daysBetween(LAUNCH_DATE, last) + 1 }, (_, i) => addDays(LAUNCH_DATE, i))
  for (const game of GAMES) {
    const stored = new Set<string>()
    // The API returns at most 1000 rows at a time.
    for (let from = 0; ; from += 1000) {
      const { data, error } = await db.from('dailies').select('date').eq('game', game).order('date').range(from, from + 999)
      if (error) throw new Error(error.message)
      for (const row of data) stored.add(row.date as string)
      if (data.length < 1000) break
    }
    const now = Date.now()
    const todo = dates.filter((d) => !stored.has(d) || (args['replace-future'] && dateStatus(d, now) === 'future'))
    const asked =
      game === 'highroll' && todo.length
        ? await storedPrompts(db, addDays(todo[0], -FRESH_DAYS), addDays(todo.at(-1)!, FRESH_DAYS))
        : new Map<string, string[]>()
    for (const date of todo) asked.delete(date) // about to be replaced
    const generate = (game: GameId, date: string) => {
      if (game === 'tftordle') return generateTftordle(date)
      const day = generateHighroll(date, undefined, promptsNear(date, asked))
      asked.set(date, day.prompts.map((p) => p.text))
      return day
    }
    for (let i = 0; i < todo.length; i += 10) {
      const rows = await Promise.all(
        todo.slice(i, i + 10).map(async (date) => ({ game, date, content: await generate(game, date) })),
      )
      const { error } = await db.from('dailies').upsert(rows, { ignoreDuplicates: !args['replace-future'] })
      if (error) throw new Error(error.message)
    }
    console.log(`${game}: stored ${todo.length} new or replaced days, ready until ${last}`)
  }
}

try {
  await (args.preview ? preview(args.preview) : upload())
} catch (e) {
  console.error(e instanceof Error ? e.message : e)
  process.exitCode = 1
}
