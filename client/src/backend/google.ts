/**
 * Sign-in that goes to Google and straight back to this site, so Google's screen names the site rather than
 * the Supabase project. Google returns a signed token, which Supabase then checks.
 */
const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined
const STORAGE_KEY = 'google-sign-in'

/** Without a client ID, sign-in goes through Supabase's own address instead. */
export const googleDirect = !!clientId

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
const random = () => hex(crypto.getRandomValues(new Uint8Array(32)))

export async function goToGoogle(redirectTo: string) {
  // `state` proves the reply is to a sign-in started here; `nonce` ties the token to it.
  const state = random()
  const nonce = random()
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ state, nonce }))
  const hashed = hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(nonce))))
  const params = new URLSearchParams({
    client_id: clientId!,
    redirect_uri: redirectTo,
    response_type: 'id_token',
    scope: 'openid email',
    prompt: 'select_account',
    state,
    nonce: hashed,
  })
  window.location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${params}`)
}

/** The token Google sent back, or null if the reply doesn't belong to a sign-in started in this tab. */
export function readGoogleReply(returned: URLSearchParams): { token: string; nonce: string } | null {
  const saved = sessionStorage.getItem(STORAGE_KEY)
  sessionStorage.removeItem(STORAGE_KEY)
  const token = returned.get('id_token')
  if (!saved || !token) return null
  const { state, nonce } = JSON.parse(saved) as { state: string; nonce: string }
  return returned.get('state') === state ? { token, nonce } : null
}
