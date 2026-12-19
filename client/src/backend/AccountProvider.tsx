import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { AccountContext, type Account } from './account'
import { signInFinished, supabase } from './supabase'

/** Waits for the saved session before showing the games, so they load the right player's progress. */
export function AccountProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(!supabase)
  const [userId, setUserId] = useState<string | null>(null)
  const [profile, setProfile] = useState<{ userId: string; username: string | null } | null>(null)

  useEffect(() => {
    if (!supabase) return
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserId(session && !session.user.is_anonymous ? session.user.id : null)
      void signInFinished.then(() => setReady(true))
    })
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!supabase || !userId) return
    let cancelled = false
    supabase
      .from('profiles')
      .select('username')
      .eq('user_id', userId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!cancelled && !error) setProfile({ userId, username: data?.username ?? null })
      })
    return () => {
      cancelled = true
    }
  }, [userId])

  const account = useMemo<Account>(
    () => ({
      enabled: !!supabase,
      userId,
      username: profile && profile.userId === userId ? profile.username : null,
      async setUsername(name) {
        const { error } = await supabase!.rpc('set_username', { p_username: name })
        if (error) throw new Error(error.message)
        setProfile({ userId: userId!, username: name })
      },
      async signOut() {
        // This device only.
        await supabase!.auth.signOut({ scope: 'local' })
      },
      async deleteAccount() {
        const { error } = await supabase!.rpc('delete_account')
        if (error) throw new Error(error.message)
        await supabase!.auth.signOut({ scope: 'local' })
      },
    }),
    [userId, profile],
  )

  if (!ready) return <p className="page-status">Loading…</p>
  return <AccountContext value={account}>{children}</AccountContext>
}
