import { useEffect, useState } from 'react'
import { Daily } from './components/Daily'
import { Highroll } from './components/Highroll'
import { Quiz } from './components/Quiz'
import { SetSelect } from './components/SetSelect'
import { fetchSetIndex } from './data/api'
import type { SetSelection, SetSummary } from './data/types'

/** Highroll is the home page; TFTordle lives under #tftordle and the set quiz under #practice. */
type Screen = 'highroll' | 'tftordle' | 'select-set' | 'quiz'
type Tab = 'highroll' | 'tftordle' | 'practice'

function screenFromHash(): Screen {
  const hash = window.location.hash
  if (hash.startsWith('#practice')) return 'select-set'
  if (hash.startsWith('#tftordle')) return 'tftordle'
  return 'highroll'
}

const HASH: Record<Tab, string> = { highroll: '', tftordle: '#tftordle', practice: '#practice' }
const tabOf = (screen: Screen): Tab => (screen === 'highroll' || screen === 'tftordle' ? screen : 'practice')

function App() {
  const [screen, setScreen] = useState<Screen>(screenFromHash)
  const [selectedSet, setSelectedSet] = useState<SetSelection | null>(null)
  const [sets, setSets] = useState<SetSummary[] | null>(null)
  const [loadError, setLoadError] = useState(false)

  useEffect(() => {
    fetchSetIndex().then(setSets, () => setLoadError(true))
  }, [])

  // Keep the address bar in step so #practice can be bookmarked, and Back works.
  useEffect(() => {
    const onHash = () => setScreen(screenFromHash())
    window.addEventListener('hashchange', onHash)
    window.addEventListener('popstate', onHash)
    return () => {
      window.removeEventListener('hashchange', onHash)
      window.removeEventListener('popstate', onHash)
    }
  }, [])

  const go = (next: Screen) => {
    const hash = HASH[tabOf(next)]
    if (window.location.hash !== hash) {
      history.pushState(null, '', hash || window.location.pathname + window.location.search)
    }
    setScreen(next)
    window.scrollTo(0, 0)
  }

  const tab = tabOf(screen)

  return (
    <div className="app">
      <header className="app-header">
        <button type="button" className="logo" onClick={() => go('highroll')}>
          TFT <span>Trivia</span>
        </button>
        <nav className="app-nav">
          <button type="button" aria-current={tab === 'highroll' ? 'page' : undefined} onClick={() => go('highroll')}>
            Highroll
          </button>
          <button type="button" aria-current={tab === 'tftordle' ? 'page' : undefined} onClick={() => go('tftordle')}>
            TFTordle
          </button>
          <button type="button" aria-current={tab === 'practice' ? 'page' : undefined} onClick={() => go('select-set')}>
            Practice
          </button>
        </nav>
      </header>

      <main className="app-main">
        {loadError && <p className="daily__status">Couldn't load the set list. Try refreshing the page.</p>}

        {screen === 'highroll' && <Highroll onTftordle={() => go('tftordle')} onPractice={() => go('select-set')} />}

        {screen === 'tftordle' && sets && <Daily sets={sets} onPractice={() => go('select-set')} />}

        {screen === 'select-set' && (
          <SetSelect selected={selectedSet} onSelect={setSelectedSet} onStart={() => setScreen('quiz')} />
        )}

        {screen === 'quiz' && selectedSet !== null && sets && (
          <Quiz selection={selectedSet} sets={sets} onExit={() => setScreen('select-set')} />
        )}
      </main>

      <footer className="app-footer">
        TFT Trivia isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone
        officially involved in producing or managing Riot Games properties. Riot Games and all associated properties
        are trademarks or registered trademarks of Riot Games, Inc.
      </footer>
    </div>
  )
}

export default App
