// New sets arrive in pieces, and older ones have gaps. Instead of skipping a whole set, the
// games skip just the champions, traits, items and augments that lack what a question needs.
import type { SetData } from './types'

/** Some entries have raw game code for a name: "<b>Spend all %i:Set16Ixtal%". */
const readable = (name: string) => name.trim().length > 1 && !/[<>@{}]|%i:/.test(name)

/** Without anything that has no proper name or picture. Each question checks for the rest itself. */
export function presentable(set: SetData): SetData {
  const keep = <T extends { name: string; icon: string | null }>(list: T[]) => list.filter((e) => e.icon && readable(e.name))
  return {
    ...set,
    champions: keep(set.champions),
    traits: keep(set.traits),
    items: keep(set.items),
    augments: keep(set.augments),
  }
}
