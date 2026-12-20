import { EMBLEM_RULE, type EntityKind } from './prompts'

/**
 * The small print under a prompt: what does and doesn't count. Worked out from the prompt's text, which
 * stays as it was written, so days that are already stored get notes too and repeats are still recognised.
 */
export function withNote(kind: EntityKind, text: string): { text: string; note: string | null } {
  if (kind === 'item') {
    const anySet = text.includes(' in any set')
    return {
      text: text.replace(EMBLEM_RULE, ''),
      note:
        'Excludes emblems (any item with "Emblem" in its name), and radiant, artifact and support items.' +
        (anySet ? ' Old recipes and retired items count.' : ''),
    }
  }
  if (kind === 'trait') return { text, note: 'Traits that only one champion has count too.' }
  if (kind === 'augment') return { text, note: null }

  const shares = text.match(/ shares a trait with (.+) in Set /)?.[1]
  if (shares) return { text, note: `Excludes ${shares}.` }
  if (/\d-cost champion from Set /.test(text)) return { text, note: 'Goes by their cost in that set, not in other sets.' }
  return { text, note: null }
}
