export type QuestionKind =
  | 'champion-cost'
  | 'champion-trait'
  | 'trait-champion'
  | 'champion-ability'
  | 'champion-icon'
  | 'item-recipe'
  | 'item-components'
  | 'item-icon'
  | 'trait-description'
  | 'trait-breakpoint'
  | 'augment-description'
  | 'set-mechanic'

export interface QuizImage {
  /** Path under public/, e.g. data/icons/4/champions/tft4_jinx.png */
  src: string
  alt: string
}

export interface Choice {
  label: string
  image: string | null
}

export interface Question {
  kind: QuestionKind
  /** `${kind}:${setId}:${subject}`: the same key never appears twice in one quiz */
  key: string
  /** The set the question is about ('all' for cross-set questions) */
  setId: string
  prompt: string
  /** Optional quote shown under the prompt (a description to identify) */
  quote?: string
  images: QuizImage[]
  choices: Choice[]
  /** Index into `choices` */
  answer: number
  explanation: string
}
