import { useState } from 'react'
import { useAccount } from '../backend/account'
import { signIn, signInError } from '../backend/supabase'
import { useResults } from '../backend/useResults'
import { formatDateKey } from '../daily/date'
import { useToday } from '../daily/hooks'
import { GAME_NAMES, GAMES } from '../game/play'
import { statsFrom, type DayResult } from '../game/stats'
import './Pages.css'

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

export function Profile() {
  const { enabled, userId, username } = useAccount()
  const { results, error } = useResults()
  return (
    <section className="page">
      <h1>{username ?? 'Your stats'}</h1>
      {enabled && (userId ? <UsernameForm key={username} /> : <SignIn />)}
      {error && <p className="page-status">Couldn't load your stats. Try again in a moment.</p>}
      {results && GAMES.map((game) => <GameStats key={game} name={GAME_NAMES[game]} results={results[game]} />)}
      {enabled && userId && <AccountActions />}
      {!enabled && <p className="page__hint">Stats are saved in this browser.</p>}
    </section>
  )
}

function SignIn() {
  const [error, setError] = useState(signInError)
  return (
    <div className="panel">
      <p>
        Sign in to keep your stats on every device and join the leaderboards. Games you've already played as a guest
        come with you if this is your first time signing in.
      </p>
      <button type="button" className="btn-primary" onClick={() => signIn().catch((e: unknown) => setError(messageOf(e)))}>
        Continue with Google
      </button>
      <p className="page__hint">Other players only ever see the username you choose, never your Google name or email.</p>
      {error && <p role="alert">{error}</p>}
    </div>
  )
}

function UsernameForm() {
  const { username, setUsername } = useAccount()
  const [name, setName] = useState(username ?? '')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const save = async () => {
    setSaving(true)
    setError(null)
    try {
      await setUsername(name)
    } catch (e) {
      setError(messageOf(e))
    }
    setSaving(false)
  }

  return (
    <form
      className="panel"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <label htmlFor="username">{username ? 'Username' : 'Choose a username to appear on the leaderboards'}</label>
      <div className="panel__row">
        <input
          id="username"
          value={name}
          onChange={(e) => setName(e.target.value)}
          minLength={3}
          maxLength={20}
          pattern="[A-Za-z0-9_]+"
          title="Letters, numbers and underscores"
          autoComplete="off"
          required
        />
        <button type="submit" className="btn-primary" disabled={saving || name === (username ?? '')}>
          Save
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
    </form>
  )
}

function GameStats({ name, results }: { name: string; results: DayResult[] }) {
  const stats = statsFrom(results, useToday())
  const recent = results
    .filter((r) => r.ranked && r.score !== null)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 7)
  const tiles = [
    ['Played', stats.played],
    ['Streak', stats.streak],
    ['Best streak', stats.maxStreak],
    ['Best score', stats.best],
    ['Average', stats.played ? stats.average.toFixed(1) : '–'],
  ]
  return (
    <div className="panel">
      <h2>{name}</h2>
      <dl className="stats">
        {tiles.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {recent.length > 0 && (
        <ul className="recent">
          {recent.map((r) => (
            <li key={r.date}>
              <span>{formatDateKey(r.date)}</span>
              <strong>{r.score}</strong>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function AccountActions() {
  const { signOut, deleteAccount } = useAccount()
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = (action: () => Promise<void>) => action().catch((e: unknown) => setError(messageOf(e)))
  return (
    <div className="page__actions">
      <button type="button" className="btn-secondary" onClick={() => void run(signOut)}>
        Sign out
      </button>
      {confirming ? (
        <>
          <span>Delete your account, scores and stats for good?</span>
          <button type="button" className="btn-secondary btn-danger" onClick={() => void run(deleteAccount)}>
            Yes, delete everything
          </button>
          <button type="button" className="btn-secondary" onClick={() => setConfirming(false)}>
            Cancel
          </button>
        </>
      ) : (
        <button type="button" className="btn-secondary" onClick={() => setConfirming(true)}>
          Delete account
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
