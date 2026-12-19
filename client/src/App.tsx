import { useEffect, useState } from 'react'
import { useAccount } from './backend/account'
import { Archive } from './components/Archive'
import { Daily } from './components/Daily'
import { Explore } from './components/Explore'
import { Highroll } from './components/Highroll'
import { Leaderboard } from './components/Leaderboard'
import { Profile } from './components/Profile'
import { SetSelect } from './components/SetSelect'
import { asset, fetchSetIndex } from './data/api'
import type { SetSelection, SetSummary } from './data/types'
import { LAUNCH_DATE } from './daily/date'
import { useToday } from './daily/hooks'
import type { ExploreMode } from './explore/build'

type Page = 'highroll' | 'tftordle' | 'explore' | 'archive' | 'leaderboard' | 'profile'

interface Route {
  page: Page
  /** A past day from the archive; null for today */
  date: string | null
}

const PAGES: Page[] = ['highroll', 'tftordle', 'explore', 'archive', 'leaderboard', 'profile']

/** "#tftordle/2026-12-18" -> that day's TFTordle. Anything unknown is today's Highroll. */
function routeFromHash(): Route {
  const [name, date] = window.location.hash.slice(1).split('/')
  const page = PAGES.find((p) => p === name) ?? 'highroll'
  return { page, date: /^\d{4}-\d{2}-\d{2}$/.test(date ?? '') ? date : null }
}

function hashFor({ page, date }: Route): string {
  if (date) return `#${page}/${date}`
  return page === 'highroll' ? '' : `#${page}`
}

function App() {
  const { enabled, userId, username } = useAccount()
  const today = useToday()
  const [route, setRoute] = useState(routeFromHash)
  /** The Explore game being played, or null while choosing one */
  const [exploring, setExploring] = useState<ExploreMode | null>(null)
  const [selectedSet, setSelectedSet] = useState<SetSelection | null>(null)
  const [sets, setSets] = useState<SetSummary[] | null>(null)

  useEffect(() => {
    fetchSetIndex().then(setSets, () => {})
  }, [])

  // Keep the address bar in step so pages can be bookmarked, and Back works.
  useEffect(() => {
    const onHash = () => setRoute(routeFromHash())
    window.addEventListener('hashchange', onHash)
    window.addEventListener('popstate', onHash)
    return () => {
      window.removeEventListener('hashchange', onHash)
      window.removeEventListener('popstate', onHash)
    }
  }, [])

  const go = (page: Page, date: string | null = null) => {
    const next = { page, date: date === today ? null : date }
    const hash = hashFor(next)
    if (window.location.hash !== hash) {
      history.pushState(null, '', hash || window.location.pathname + window.location.search)
    }
    setRoute(next)
    setExploring(null)
    window.scrollTo(0, 0)
  }

  const { page } = route
  const date = route.date && route.date >= LAUNCH_DATE && route.date < today ? route.date : today
  // A different player or day starts the page afresh.
  const key = `${userId ?? 'guest'}:${date}`

  const tabs: { page: Page; name: string }[] = [
    { page: 'highroll', name: 'Highroll' },
    { page: 'tftordle', name: 'TFTordle' },
    { page: 'explore', name: 'Explore' },
    { page: 'archive', name: 'Archive' },
    ...(enabled ? [{ page: 'leaderboard' as const, name: 'Leaderboard' }] : []),
    { page: 'profile', name: username ?? (enabled && !userId ? 'Sign in' : 'Stats') },
  ]

  return (
    <div className="app">
      <header className="app-header">
        <button type="button" className="logo" onClick={() => go('highroll')}>
          TFT <span>Rolldown</span>
        </button>
        <nav className="app-nav">
          {tabs.map((t) => (
            <button key={t.page} type="button" aria-current={t.page === page ? 'page' : undefined} onClick={() => go(t.page)}>
              {t.name}
            </button>
          ))}
        </nav>
      </header>

      <main className="app-main">
        {page === 'highroll' && (
          <Highroll
            key={key}
            date={date}
            onTftordle={() => go('tftordle')}
            onExplore={() => go('explore')}
            onProfile={() => go('profile')}
          />
        )}
        {page === 'tftordle' && (
          <Daily key={key} date={date} onExplore={() => go('explore')} onProfile={() => go('profile')} />
        )}
        {page === 'archive' && <Archive key={key} onPlay={go} />}
        {page === 'leaderboard' && enabled && <Leaderboard key={key} />}
        {page === 'profile' && <Profile key={key} />}

        {page === 'explore' && !exploring && (
          <SetSelect
            selected={selectedSet}
            onSelect={setSelectedSet}
            onStart={(mode) => {
              setExploring(mode)
              window.scrollTo(0, 0)
            }}
          />
        )}
        {page === 'explore' && exploring && selectedSet !== null && sets && (
          <Explore mode={exploring} selection={selectedSet} sets={sets} onExit={() => setExploring(null)} />
        )}
      </main>

      <footer className="app-footer">
        TFT Rolldown isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone
        officially involved in producing or managing Riot Games properties. Riot Games and all associated properties
        are trademarks or registered trademarks of Riot Games, Inc.
        <br />
        <a href={asset('privacy.html')}>Privacy Policy</a>
      </footer>
    </div>
  )
}

export default App
