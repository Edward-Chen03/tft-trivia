import { createContext, useContext } from 'react'

export interface Account {
  /** False when the site runs without a backend: no sign-in or leaderboards */
  enabled: boolean
  /** The signed-in player's id; null for guests */
  userId: string | null
  /** Null until they choose one */
  username: string | null
  setUsername: (name: string) => Promise<void>
  signOut: () => Promise<void>
  deleteAccount: () => Promise<void>
}

export const AccountContext = createContext<Account | null>(null)

export function useAccount(): Account {
  const account = useContext(AccountContext)
  if (!account) throw new Error('useAccount needs an AccountProvider')
  return account
}
