import { useEffect, useState } from 'react'
import { asset, fetchSet, fetchSetIndex } from '../data/api'
import type { PuzzleView } from '../daily/engine'
import { buildSetSheet, buildSheet, type SheetGroup } from '../daily/sheet'

interface ReferenceSheetProps {
  id: string
  puzzle: PuzzleView
  /** null when the set is what's being guessed */
  setId: string | null
}

/** Everything that can be guessed in a puzzle, for players who don't know the set by heart. */
export function ReferenceSheet({ id, puzzle, setId }: ReferenceSheetProps) {
  const { kind, options } = puzzle
  const [groups, setGroups] = useState<SheetGroup[] | null>(null)

  useEffect(() => {
    let stale = false
    const load =
      setId === null
        ? fetchSetIndex().then((sets) => buildSetSheet(options, sets))
        : fetchSet(setId).then((set) => buildSheet(kind, options, set))
    load
      .catch(() => buildSheet(kind, options, null))
      .then((built) => {
        if (!stale) setGroups(built)
      })
    return () => {
      stale = true
    }
  }, [kind, options, setId])

  return (
    <section id={id} className="sheet" aria-label="Reference sheet" tabIndex={0}>
      {!groups && <p className="sheet__note">Loading…</p>}
      {groups && <p className="sheet__note">Everything you can guess in this puzzle ({options.length})</p>}
      {groups?.map((g) => (
        <div key={g.title ?? ''} className="sheet__group">
          {g.title && (
            <h3 className="sheet__title">
              {g.title} <small>{g.entries.length}</small>
            </h3>
          )}
          <ul className="sheet__list">
            {g.entries.map((e) => (
              <li key={e.label}>
                {/* In the zoom puzzle, the pictures would be the answer. */}
                {e.image && kind !== 'icon' && <img src={asset(e.image)} alt="" loading="lazy" />}
                <span>
                  <span className="sheet__name">{e.label}</span>
                  {e.detail && <span className="sheet__detail">{e.detail}</span>}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  )
}
