// Free-text answer matching: forgiving about case, punctuation, accents, small typos, shortened
// names and common nicknames, because there's no list to pick from (a list would give answers away).

/** "Kai'Sa" -> "kaisa", "Rabadon's Deathcap" -> "rabadonsdeathcap" */
export function squash(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
}

/** Nicknames players actually type. Keys and values are squashed. */
const NICKNAMES: Record<string, string> = {
  tf: 'twistedfate',
  mf: 'missfortune',
  j4: 'jarvaniv',
  jarvan: 'jarvaniv',
  asol: 'aurelionsol',
  gp: 'gangplank',
  tk: 'tahmkench',
  lb: 'leblanc',
  kog: 'kogmaw',
  yi: 'masteryi',
  ww: 'warwick',
  cass: 'cassiopeia',
  morg: 'morgana',
  ez: 'ezreal',
  cait: 'caitlyn',
  heimer: 'heimerdinger',
  mundo: 'drmundo',
  noc: 'nocturne',
  nunu: 'nunuwillump',
  xin: 'xinzhao',
  rek: 'reksai',
  mord: 'mordekaiser',
  fiddle: 'fiddlesticks',
  dcap: 'rabadonsdeathcap',
  deathcap: 'rabadonsdeathcap',
  rabadons: 'rabadonsdeathcap',
  ie: 'infinityedge',
  bt: 'bloodthirster',
  qss: 'quicksilver',
  jg: 'jeweledgauntlet',
  hoj: 'handofjustice',
  shiv: 'statikkshiv',
  rfc: 'rapidfirecannon',
  lw: 'lastwhisper',
  gs: 'giantslayer',
  rb: 'guinsoosrageblade',
  rageblade: 'guinsoosrageblade',
  guinsoo: 'guinsoosrageblade',
  ga: 'guardianangel',
  dclaw: 'dragonsclaw',
  bramble: 'bramblevest',
  sunfire: 'sunfirecape',
  zz: 'zzrotportal',
  zzrot: 'zzrotportal',
  shojin: 'spearofshojin',
  bb: 'bluebuff',
  morello: 'morellonomicon',
  morellos: 'morellonomicon',
  titans: 'titansresolve',
  nashor: 'nashorstooth',
  nashors: 'nashorstooth',
  archangels: 'archangelsstaff',
  ionic: 'ionicspark',
  red: 'redbuff',
  botrk: 'bladeoftheruinedking',
  bork: 'bladeoftheruinedking',
  cho: 'chogath',
  kha: 'khazix',
  vel: 'velkoz',
}

/** The ways a name can be typed: full, without "(form)", before " & ", nickname. */
export function aliases(name: string): string[] {
  const out = new Set<string>([squash(name)])
  out.add(squash(name.replace(/\s*\(.*?\)\s*$/, '')))
  if (name.includes('&')) out.add(squash(name.split('&')[0]))
  // Augments: "Cybernetic Implants II" can be typed without the tier.
  out.add(squash(name.replace(/\s+(I{1,3}|\+{1,3})$/, '')))
  out.delete('')
  return [...out]
}

/** Edit distance (swapping two neighbouring letters counts as one), stopping early once it exceeds `max`. */
export function distance(a: string, b: string, max = 3): number {
  if (Math.abs(a.length - b.length) > max) return max + 1
  let before: number[] = []
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    let best = i
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cur[j] = Math.min(cur[j], before[j - 2] + 1)
      best = Math.min(best, cur[j])
    }
    if (best > max + 1) return max + 1 // a swap can still win one back
    before = prev
    prev = cur
  }
  return prev[b.length]
}

/** Typos allowed for a name of this length. */
function tolerance(length: number): number {
  return length >= 9 ? 2 : length >= 5 ? 1 : 0
}

const SMALL_WORDS = new Set(['of', 'the', 'and', 'a'])

/** Every run of words in a name, squashed: "Sterak's Gage" -> steraks, steraksgage, gage */
function wordRuns(name: string): string[] {
  const words = name.split(/[\s&-]+/).map(squash).filter(Boolean)
  return words.flatMap((w, i) =>
    SMALL_WORDS.has(w) ? [] : words.slice(i).map((_, n) => words.slice(i, i + n + 1).join('')),
  )
}

export interface Match {
  /** Every name that matches equally well; empty if nothing does */
  names: string[]
  /** Typed in full or by nickname, rather than shortened or corrected */
  exact: boolean
}

/**
 * The names the input could mean. Tries, in order: the name as typed, a nickname, part of a name
 * ("steraks"), and the closest spelling of a name or part of one ("raleblade").
 */
export function match(input: string, names: string[]): Match {
  const typed = squash(input)
  if (!typed) return { names: [], exact: false }
  const nickname = NICKNAMES[typed]
  for (const same of [
    // The name as typed wins over a nickname: Set 12 has plain "Nunu", not "Nunu & Willump".
    (name: string) => squash(name) === typed,
    (name: string) => aliases(name).includes(typed),
    (name: string) => nickname !== undefined && aliases(name).includes(nickname),
  ]) {
    const found = names.filter(same)
    if (found.length) return { names: found, exact: true }
  }

  if (typed.length >= 4) {
    const found = names.filter((name) => wordRuns(name).some((run) => run.startsWith(typed)))
    if (found.length) return { names: found, exact: false }
  }

  let closest: string[] = []
  let least = Infinity
  for (const name of names) {
    const full = aliases(name)
    for (const key of new Set([...full, ...wordRuns(name)])) {
      // Four-letter names are easy to mix up, so one typo counts only in a whole name that starts the same.
      const short = key.length === 4 && typed.length >= 4 && typed[0] === key[0] && full.includes(key)
      const allowed = short ? 1 : tolerance(key.length)
      const d = distance(typed, key, allowed)
      if (d > allowed) continue
      const score = full.includes(key) ? d : d + 0.5 // the whole name beats a part of one
      if (score < least) closest = []
      if (score <= least && !closest.includes(name)) closest.push(name)
      least = Math.min(least, score)
    }
  }
  return { names: closest, exact: false }
}
