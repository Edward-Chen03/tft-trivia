import { useState } from 'react'
import { describeSelection } from '../data/api'
import type { SetSelection, SetSummary } from '../data/types'
import type { ExploreMode } from '../explore/build'
import { useRound } from '../explore/useRound'
import { TftordleBoard } from './Daily'
import { HighrollBoard } from './Highroll'
import { Quiz } from './Quiz'
import './Pages.css'

interface ExploreProps {
  mode: ExploreMode
  selection: SetSelection
  sets: SetSummary[]
  onExit: () => void
}

/** A game from the Explore tab. Each round is random, and there's always another one. */
export function Explore({ mode, selection, sets, onExit }: ExploreProps) {
  const [round, setRound] = useState(0)
  const label = describeSelection(selection, sets)
  const roundProps = { selection, label, replay: round > 0, onPlayAgain: () => setRound(round + 1) }
  return (
    <>
      <div className="explore-bar">
        <button type="button" className="btn-secondary" onClick={onExit}>
          ← Change set or game
        </button>
        <span>{label}</span>
      </div>
      {mode === 'trivia' && <Quiz selection={selection} sets={sets} onExit={onExit} />}
      {mode === 'highroll' && <UnlimitedHighroll key={round} {...roundProps} />}
      {mode === 'tftordle' && <UnlimitedTftordle key={round} {...roundProps} />}
    </>
  )
}

interface RoundProps {
  selection: SetSelection
  label: string
  /** Not the first round in a row */
  replay: boolean
  onPlayAgain: () => void
}

function PlayAgain({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="btn-primary" onClick={onClick} autoFocus>
      Play again
    </button>
  )
}

function UnlimitedHighroll({ selection, label, replay, onPlayAgain }: RoundProps) {
  return (
    <HighrollBoard
      session={useRound('highroll', selection, replay)}
      kicker={`Unlimited · ${label}`}
      startsRevealed
      results={() => <PlayAgain onClick={onPlayAgain} />}
    />
  )
}

function UnlimitedTftordle({ selection, label, onPlayAgain }: RoundProps) {
  return (
    <TftordleBoard
      session={useRound('tftordle', selection)}
      title="Unlimited"
      subtitle={label}
      results={(_, allDone) => allDone && <PlayAgain onClick={onPlayAgain} />}
    />
  )
}
