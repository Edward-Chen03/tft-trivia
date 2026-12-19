// Every move in a daily game goes through here: the answers and the scoring stay on the server.
// The rules are in client/src/game/server.ts; `npm run build:function` bundles them into game.js.
import { createClient } from '@supabase/supabase-js'
import { handlePlay } from './game.js'

const secretKeys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}')
const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  // The second name is the older key, for projects that don't have the new ones yet.
  secretKeys.default ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false, autoRefreshToken: false } },
)

function check<T>({ data, error }: { data: T; error: { message: string } | null }): T {
  if (error) throw new Error(error.message)
  return data
}

const row = (userId: string, game: string, date: string) => ({ user_id: userId, game, date })

const store = {
  async getDaily(game: string, date: string) {
    const daily = check(await admin.from('dailies').select('content').match({ game, date }).maybeSingle())
    return daily?.content ?? null
  },
  async getAttempt(userId: string, game: string, date: string) {
    return check(await admin.from('attempts').select('state, version').match(row(userId, game, date)).maybeSingle())
  },
  async createAttempt(userId: string, game: string, date: string, ranked: boolean, write: Write) {
    const { error } = await admin.from('attempts').insert({ ...row(userId, game, date), ranked, ...columns(write) })
    if (error?.code === '23505') return false // another tab got there first
    check({ data: null, error })
    return true
  },
  async updateAttempt(userId: string, game: string, date: string, version: number, write: Write) {
    const updated = check(
      await admin
        .from('attempts')
        .update({ ...columns(write), version: version + 1 })
        .match({ ...row(userId, game, date), version })
        .select('version'),
    )
    return (updated ?? []).length === 1
  },
}

interface Write {
  state: object
  score: number | null
  finishedAt: string | null
}
const columns = (w: Write) => ({ state: w.state, score: w.score, finished_at: w.finishedAt })

/** An API key instead of a player's token means nobody has signed in yet. */
function isApiKey(token: string): boolean {
  if (!token || token.startsWith('sb_')) return true
  try {
    return JSON.parse(atob(token.split('.')[1])).role === 'anon'
  } catch {
    return false
  }
}

Deno.serve(async (req: Request) => {
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': req.headers.get('Access-Control-Request-Headers') ?? 'authorization, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  }
  const reply = (body: object, status = 200) => Response.json(body, { status, headers })
  if (req.method === 'OPTIONS') return new Response('ok', { headers })
  if (req.method !== 'POST') return reply({ error: 'Use POST.' }, 405)

  try {
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
    let userId: string | null = null
    if (!isApiKey(token)) {
      const { data, error } = await admin.auth.getUser(token)
      if (error) return reply({ error: 'Your session has expired. Sign in again.' }, 401)
      userId = data.user.id
    }
    const body = await req.json().catch(() => null)
    const result = await handlePlay(body, userId, store, Date.now())
    return reply(result.body, result.status)
  } catch (e) {
    console.error(e)
    return reply({ error: 'Something went wrong on our side. Try again.' }, 500)
  }
})
