import { useEffect, useState, type CSSProperties } from 'react'
import { asset, describeSelection, fetchSetIndex, formatReleased } from '../data/api'
import type { SetSelection, SetSummary } from '../data/types'
import './SetSelect.css'

interface SetSelectProps {
  selected: SetSelection | null
  onSelect: (selection: SetSelection) => void
  onStart: () => void
}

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

  return (
    <div className="set-select">
      <header className="set-select__header">
        <h1>Practice: choose a set</h1>
        <p>Questions will only cover the champions, traits, items and augments from the set you pick.</p>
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
          {selected === null ? 'No set selected' : describeSelection(selected, sets ?? [])}
        </span>
        <button type="button" className="btn-primary" disabled={selected === null} onClick={onStart}>
          Start trivia
        </button>
      </div>
    </div>
  )
}
