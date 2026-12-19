// A real Postgres (in-process, via PGlite) with just enough of Supabase's auth schema and roles
// to run our migration, plus the same store the Edge Function uses, written as plain SQL.
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import type { Attempt, PlayStore } from '../src/game/server'

const migrations = fileURLToPath(new URL('../../supabase/migrations/', import.meta.url))

export async function createTestDb() {
  const db = new PGlite()
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key default gen_random_uuid(), is_anonymous boolean not null default false);
    create function auth.jwt() returns jsonb language sql stable as
      $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
    grant usage on schema auth, public to anon, authenticated, service_role;
    -- Like older Supabase projects, where everything is granted automatically unless revoked.
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  `)
  for (const file of readdirSync(migrations).sort()) await db.exec(readFileSync(migrations + file, 'utf-8'))

  return {
    db,
    async addUser(anonymous = false): Promise<string> {
      const { rows } = await db.query<{ id: string }>('insert into auth.users (is_anonymous) values ($1) returning id', [anonymous])
      return rows[0].id
    },
    /** Run one query the way the Data API would for this player (null = signed out). */
    async as<T>(user: { id: string; anonymous?: boolean } | null, sql: string, params: unknown[] = []): Promise<T[]> {
      return db.transaction(async (tx) => {
        const claims = user ? JSON.stringify({ sub: user.id, is_anonymous: !!user.anonymous }) : ''
        await tx.query(`select set_config('request.jwt.claims', $1, true)`, [claims])
        await tx.exec(`set local role ${user ? 'authenticated' : 'anon'}`)
        return (await tx.query<T>(sql, params)).rows
      })
    },
  }
}

export type TestDb = Awaited<ReturnType<typeof createTestDb>>

export function sqlStore(db: PGlite): PlayStore {
  return {
    async getDaily(game, date) {
      const { rows } = await db.query<{ content: unknown }>('select content from dailies where game = $1 and date = $2', [game, date])
      return rows[0]?.content ?? null
    },
    async getAttempt(userId, game, date) {
      const { rows } = await db.query<Attempt>(
        'select state, version from attempts where user_id = $1 and game = $2 and date = $3',
        [userId, game, date],
      )
      return rows[0] ?? null
    },
    async createAttempt(userId, game, date, ranked, w) {
      const { rows } = await db.query(
        `insert into attempts (user_id, game, date, ranked, state, score, finished_at)
         values ($1, $2, $3, $4, $5, $6, $7) on conflict do nothing returning 1`,
        [userId, game, date, ranked, w.state, w.score, w.finishedAt],
      )
      return rows.length === 1
    },
    async updateAttempt(userId, game, date, version, w) {
      const { rows } = await db.query(
        `update attempts set state = $5, score = $6, finished_at = $7, version = version + 1
         where user_id = $1 and game = $2 and date = $3 and version = $4 returning 1`,
        [userId, game, date, version, w.state, w.score, w.finishedAt],
      )
      return rows.length === 1
    },
  }
}
