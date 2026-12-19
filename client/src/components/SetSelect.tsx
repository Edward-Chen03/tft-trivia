import { useEffect, useState, type CSSProperties } from 'react'
import { asset, describeSelection, fetchSetIndex, formatReleased } from '../data/api'
import type { SetSelection, SetSummary } from '../data/types'
import type { ExploreMode } from '../explore/build'
import './SetSelect.css'

interface SetSelectProps {
  selected: SetSelection | null
  onSelect: (selection: SetSelection) => void
  onStart: (mode: ExploreMode) => void
}

const MODES: { mode: ExploreMode; name: string }[] = [
  { mode: 'highroll', name: 'Highroll' },
  { mode: 'tftordle', name: 'TFTordle' },
  { mode: 'trivia', name: 'Trivia' },
]

export function SetSelect({ selected, onSelect, onStart }: SetSelectProps) {
  const [sets, setSets] = useState<SetSummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetchSetIndex()
      .then(setSets)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  }, [])

  // Newest set first, since that's what most players will be looking for.
  const ordered = sets ? [...sets].reverse() : []
  const first = sets?.[0]
  const last = sets?.[sets.length - 1]
  // Highroll asks for lists of champions and traits, which a partial set doesn't have yet.
  const noHighroll = sets?.some((s) => s.id === selected && s.partial) ?? false

  return (
    <div className="set-select">
      <header className="set-select__header">
        <h1>Explore</h1>
        <p>
          Pick a set, or all of them, then play as much Highroll, TFTordle or trivia as you like. These games don't count
          towards streaks or leaderboards.
        </p>
      </header>

      {error && <p className="set-select__status set-select__status--error">Couldn't load sets: {error}</p>}
      {!sets && !error && <p className="set-select__status">Loading sets…</p>}

      {sets && (
        <div className="set-grid" role="group" aria-label="TFT sets">
          <button
            type="button"
            className="set-card set-card--all"
            aria-pressed={selected === 'all'}
            onClick={() => onSelect('all')}
          >
            <span className="set-card__eyebrow">Every set</span>
            <span className="set-card__name">All Sets</span>
            <span className="set-card__meta">
              Set {first?.id} – Set {last?.id}
            </span>
          </button>

          {ordered.map((set) => (
            <button
              key={set.id}
              type="button"
              className="set-card"
              style={{ '--accent': set.accent } as CSSProperties}
              aria-pressed={selected === set.id}
              onClick={() => onSelect(set.id)}
            >
              {set.cover && <img className="set-card__cover" src={asset(set.cover)} alt="" loading="lazy" />}
              <span className="set-card__eyebrow">
                Set {set.id}
                {set.partial && <span className="set-card__badge">Partial data</span>}
              </span>
              <span className="set-card__name">{set.name}</span>
              <span className="set-card__meta">
                {formatReleased(set.released)}
                {set.mechanic && <> · {set.mechanic}</>}
              </span>
              <span className="set-card__counts">
                {set.counts.champions} champions · {set.counts.traits} traits · {set.counts.items} items
              </span>
            </button>
          ))}
        </div>
      )}

      <div className="start-bar">
        <span className="start-bar__label">
          {selected === null ? 'Pick a set to play' : describeSelection(selected, sets ?? [])}
          {noHighroll && <small>No Highroll until this set's trait data is out</small>}
        </span>
        <div className="start-bar__modes">
          {MODES.map(({ mode, name }) => (
            <button
              key={mode}
              type="button"
              className="btn-primary"
              disabled={selected === null || (mode === 'highroll' && noHighroll)}
              onClick={() => onStart(mode)}
            >
              {name}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
