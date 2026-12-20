// Builds the content stored for one daily. Used by dailies.ts and the tests.
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { daysBetween } from '../src/daily/date'
import type { SetData, SetSummary } from '../src/data/types'
import { buildDaily, type Clue, type DailyPuzzles } from '../src/daily/puzzles'
import type { HighrollContent } from '../src/highroll/engine'
import { buildHighroll, namePools } from '../src/highroll/prompts'
import type { HighrollIndex } from '../src/highroll/types'

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url))
const cache = new Map<string, unknown>()
function readJson<T>(path: string): T {
  if (!cache.has(path)) cache.set(path, JSON.parse(readFileSync(PUBLIC + path, 'utf-8')))
  return cache.get(path) as T
}

const dataUri = (png: Buffer) => `data:image/webp;base64,${png.toString('base64')}`

/**
 * Crop or blur a clue's pictures for real. In the browser those are only CSS effects over the
 * full icon, whose file name is usually the answer.
 */
async function bakeClue(clue: Clue): Promise<Clue> {
  const { blur, zoom, ...rest } = clue
  if (!clue.images || (!blur && !zoom)) return clue
  const images = await Promise.all(
    clue.images.map(async (image) => {
      const file = PUBLIC + image.src
      if (zoom) {
        const size = 360
        const side = Math.max(1, Math.round(size / zoom.scale))
        const square = await sharp(file).resize(size, size, { fit: 'cover' }).png().toBuffer()
        const crop = sharp(square).extract({
          left: Math.round((zoom.x / 100) * (size - side)),
          top: Math.round((zoom.y / 100) * (size - side)),
          width: side,
          height: side,
        })
        return { ...image, src: dataUri(await crop.resize(200, 200).webp({ quality: 75 }).toBuffer()) }
      }
      // Clue pictures are shown 56px wide; store them at twice that, with twice the blur.
      const small = await sharp(file).resize(112, 112, { fit: 'cover' }).png().toBuffer()
      return { ...image, src: dataUri(await sharp(small).blur(blur! * 2).webp({ quality: 75 }).toBuffer()) }
    }),
  )
  return { ...rest, images, ...(zoom && { zoom: { scale: 1, x: 50, y: 50 } }) }
}

/** The seed is random rather than the date, so future puzzles can't be worked out from the site's code. */
export async function generateTftordle(date: string, seed: string = randomUUID()): Promise<DailyPuzzles> {
  const { sets } = readJson<{ sets: SetSummary[] }>('data/sets/index.json')
  const daily = await buildDaily(date, sets, async (id) => readJson<SetData>(`data/sets/${id}.json`), seed)
  const puzzles = await Promise.all(
    daily.puzzles.map(async (p) => ({ ...p, clues: await Promise.all(p.clues.map(bakeClue)) })),
  )
  return { ...daily, puzzles }
}

/** A Highroll prompt isn't asked again within this many days. */
export const FRESH_DAYS = 30

/** Prompts of the days around `date`, which it shouldn't repeat. `asked`: prompt texts by date. */
export function promptsNear(date: string, asked: ReadonlyMap<string, string[]>): string[] {
  return [...asked].flatMap(([day, texts]) => (day !== date && Math.abs(daysBetween(day, date)) <= FRESH_DAYS ? texts : []))
}

/** `recent`: prompts it shouldn't ask, from promptsNear */
export function generateHighroll(date: string, seed: string = randomUUID(), recent: string[] = []): HighrollContent {
  const index = readJson<HighrollIndex>('data/highroll.json')
  const day = buildHighroll(date, index, seed, recent)
  return { ...day, pools: namePools(index, day) }
}
