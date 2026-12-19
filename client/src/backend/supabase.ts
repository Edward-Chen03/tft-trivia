import { createClient } from '@supabase/supabase-js'
import { goToGoogle, googleDirect, readGoogleReply } from './google'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined

/** Read before the client is created, since it tidies the address bar after a sign-in. */
const returned = new URLSearchParams(window.location.search)
new URLSearchParams(window.location.hash.slice(1)).forEach((value, name) => returned.set(name, value))
// Take Google's token out of the address bar and history straight away.
if (returned.has('id_token')) window.history.replaceState(null, '', window.location.pathname)

/** Null when no backend is configured: the games then run entirely in the browser. */
export const supabase = url && key ? createClient(url, key, { auth: { flowType: 'pkce' } }) : null

const redirectTo = window.location.origin + import.meta.env.BASE_URL

const alreadyLinked = (code: string | null | undefined, message: string) =>
  code === 'identity_already_exists' || /already linked/i.test(message)

async function googleSignIn() {
  const { error } = await supabase!.auth.signInWithOAuth({ provider: 'google', options: { redirectTo } })
  if (error) throw new Error(error.message)
}

/** Sign in with Google. A guest's games are kept by turning the guest into the new account. */
export async function signIn() {
  if (googleDirect) return goToGoogle(redirectTo)
  const { data } = await supabase!.auth.getSession()
  if (!data.session?.user.is_anonymous) return googleSignIn()
  const { error } = await supabase!.auth.linkIdentity({ provider: 'google', options: { redirectTo } })
  if (error) throw new Error(error.message)
}

/** What went wrong with the sign-in we just came back from, if anything. */
export let signInError: string | null = null
if (supabase && returned.has('error')) {
  const description = returned.get('error_description') ?? ''
  if (alreadyLinked(returned.get('error_code'), description)) {
    // This Google account already has a player, so the guest can't become it: sign in to that one.
    window.history.replaceState(null, '', window.location.pathname)
    googleSignIn().catch(() => {})
  } else {
    signInError = description || 'Google sign-in was cancelled.'
    window.history.replaceState(null, '', `${window.location.pathname}#profile`)
  }
}

async function finishGoogleSignIn() {
  const reply = readGoogleReply(returned)
  if (!reply) throw new Error("That sign-in couldn't be confirmed. Please try again.")
  const credentials = { provider: 'google', ...reply }
  const { data } = await supabase!.auth.getSession()
  if (data.session?.user.is_anonymous) {
    const { error } = await supabase!.auth.linkIdentity(credentials)
    if (!error) return
    // This Google account already has a player, so the guest can't become it: sign in to that one.
    if (!alreadyLinked(error.code, error.message)) throw new Error(error.message)
  }
  const { error } = await supabase!.auth.signInWithIdToken(credentials)
  if (error) throw new Error(error.message)
}

/** Settles once a sign-in we just came back from is finished. Never rejects: see `signInError`. */
export const signInFinished: Promise<void> =
  supabase && returned.has('id_token')
    ? finishGoogleSignIn().catch((e: unknown) => {
        signInError = e instanceof Error ? e.message : String(e)
        window.location.hash = 'profile'
      })
    : Promise.resolve()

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
