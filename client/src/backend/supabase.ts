import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined

/** Read before the client is created, since it tidies the address bar after a sign-in. */
const returned = new URLSearchParams(window.location.search)
new URLSearchParams(window.location.hash.slice(1)).forEach((value, name) => returned.set(name, value))

/** Null when no backend is configured: the games then run entirely in the browser. */
export const supabase = url && key ? createClient(url, key, { auth: { flowType: 'pkce' } }) : null

const redirectTo = window.location.origin + import.meta.env.BASE_URL

async function googleSignIn() {
  const { error } = await supabase!.auth.signInWithOAuth({ provider: 'google', options: { redirectTo } })
  if (error) throw new Error(error.message)
}

/** Sign in with Google. A guest's games are kept by turning the guest into the new account. */
export async function signIn() {
  const { data } = await supabase!.auth.getSession()
  if (!data.session?.user.is_anonymous) return googleSignIn()
  const { error } = await supabase!.auth.linkIdentity({ provider: 'google', options: { redirectTo } })
  if (error) throw new Error(error.message)
}

/** What went wrong with the sign-in we just came back from, if anything. */
export let signInError: string | null = null
if (supabase && returned.has('error')) {
  const description = returned.get('error_description') ?? ''
  if (returned.get('error_code') === 'identity_already_exists' || /already linked/i.test(description)) {
    // This Google account already has a player, so the guest can't become it: sign in to that one.
    window.history.replaceState(null, '', window.location.pathname)
    googleSignIn().catch(() => {})
  } else {
    signInError = description || 'Google sign-in was cancelled.'
    window.history.replaceState(null, '', `${window.location.pathname}#profile`)
  }
}

let guest: Promise<void> | null = null

/** Make sure there's a player to save moves for, creating a guest if nobody is signed in. */
export async function ensurePlayer() {
  const { data } = await supabase!.auth.getSession()
  if (data.session) return
  guest ??= supabase!.auth
    .signInAnonymously()
    .then(({ error }) => {
      if (error) throw new Error("Couldn't start a guest game. Try again in a minute.")
    })
    .finally(() => {
      guest = null
    })
  await guest
}
