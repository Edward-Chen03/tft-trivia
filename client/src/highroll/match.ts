// Free-text answer matching: forgiving about case, punctuation, accents, small typos and
// common nicknames, because there's no list to pick from (a list would give answers away).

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

/** Levenshtein distance, stopping early once it exceeds `max`. */
export function distance(a: string, b: string, max = 3): number {
  if (Math.abs(a.length - b.length) > max) return max + 1
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    let best = i
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      best = Math.min(best, cur[j])
    }
    if (best > max) return max + 1
    prev = cur
  }
  return prev[b.length]
}

/** Typos allowed for a name of this length. */
function tolerance(length: number): number {
  return length >= 9 ? 2 : length >= 5 ? 1 : 0
}

/**
 * The name in `names` the input means, or null. Exact matches (including nicknames) win;
 * otherwise the closest name within the typo tolerance, if exactly one is closest.
 */
export function resolve(input: string, names: string[]): string | null {
  const typed = squash(input)
  if (!typed) return null
  const table = names.map((name) => ({ name, keys: aliases(name) }))
  // The name as typed wins over a nickname: Set 12 has plain "Nunu", not "Nunu & Willump".
  const exact =
    table.find((e) => squash(e.name) === typed) ??
    table.find((e) => e.keys.includes(typed)) ??
    table.find((e) => e.keys.includes(NICKNAMES[typed] ?? ''))
  if (exact) return exact.name
  const q = NICKNAMES[typed] ?? typed

  let best: string | null = null
  let bestDist = Infinity
  let tie = false
  for (const e of table) {
    for (const k of e.keys) {
      const d = distance(q, k)
      if (d > tolerance(k.length)) continue
      if (d < bestDist) {
        best = e.name
        bestDist = d
        tie = false
      } else if (d === bestDist && best !== e.name) {
        tie = true
      }
    }
  }
  return tie ? null : best
}
