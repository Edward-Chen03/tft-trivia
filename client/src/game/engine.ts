/**
 * The rules of a daily game, with no storage or UI. The same engine runs in the browser (when
 * no backend is configured) and in the Supabase function (which keeps the answers secret), so
 * `view` must only return what the player is allowed to see at this point.
 */
export interface Engine<Content, State, Action, View> {
  empty: State
  /** Returns the same `state` object when the action changes nothing. */
  act(content: Content, state: State, action: Action, now: number): { state: State; message?: string }
  view(content: Content, state: State, now: number): View
  /** The final score, or null while unfinished */
  score(content: Content, state: State): number | null
}
