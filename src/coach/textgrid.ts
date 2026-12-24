import type { Segment, Cue } from '../audio/core.ts'
export type Entry = { a: number; b: number; text: string }
export type Tier = { name: string; kind: 'TextTier' | 'IntervalTier'; domain: Segment; items: Entry[] }
export type Grid = { domain: Segment; tiers: Tier[] }
const invalid = () => Error('TextGrid의 구간 순서, 경계, 문자열과 파일 형식을 확인하세요.')
const domain = (d: Segment) => Array.isArray(d) && d.length === 2 && d.every(Number.isFinite) && d[0] < d[1]
const str = (s: string) => typeof s === 'string' && s.length < 100000
export function checkGrid(g: Grid) {
  if (!domain(g.domain) || !Array.isArray(g.tiers) || g.tiers.length > 256) throw invalid()
  for (const t of g.tiers) {
    const point = t.kind === 'TextTier'
    if (
      !domain(t.domain) ||
      !str(t.name) ||
      (!point && t.kind !== 'IntervalTier') ||
      !Array.isArray(t.items) ||
      t.items.length > 100000
    )
      throw invalid()
    let end = -Infinity
    for (const { a, b, text } of t.items) {
      if (
        ![a, b].every(Number.isFinite) ||
        !str(text) ||
        a < t.domain[0] - 1e-7 ||
        b > t.domain[1] + 1e-7 ||
        (point ? a !== b || a <= end : b <= a || a < end - 1e-7)
      )
        throw invalid()
      end = b
    }
  }
  return g
}
// A Praat text file is an ordered stream of free-standing values. Bracketed
// indices and field names are comments. Doubled quotes represent a single quote.
export function parseGrid(bytes: Uint8Array): Grid {
  if (bytes.length > 8 * 1024 * 1024) throw Error('TextGrid 파일은 8MB까지 지원합니다.')
  const charset =
    bytes[0] === 254 || bytes[0] === 0
      ? 'utf-16be'
      : bytes[0] === 255 || bytes[1] === 0
        ? 'utf-16le'
        : 'utf-8'
  const source = new TextDecoder(charset, { fatal: true }).decode(bytes).replace(/\r\n?/g, '\n')
  const re =
    /"(?:[^"]|"")*"|![^\n]*|(?:^|\s)(?:<exists>|<absent>|[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)(?=\s|$)/gi
  function next() {
    for (;;) {
      const match = re.exec(source)
      if (!match) return ''
      if (!match[0].startsWith('!')) return match[0].trim()
    }
  }
  function word() {
    const k = next()
    if (k[0] !== '"') throw invalid()
    return k.slice(1, -1).replaceAll('""', '"')
  }
  function num() {
    const k = next()
    if (!k || !Number.isFinite(+k)) throw invalid()
    return +k
  }
  function many<T>(limit: number, fn: () => T) {
    const n = num()
    if (!Number.isInteger(n) || n < 0 || n > limit) throw invalid()
    return Array.from({ length: n }, fn)
  }
  const header = word()
  if (!['ooTextFile', 'ooTextFile short'].includes(header) || word() !== 'TextGrid') throw invalid()
  const domain: Segment = [num(), num()]
  const exists = next()
  if (exists === '<absent>') return checkGrid({ domain, tiers: [] })
  if (exists !== '<exists>') throw invalid()
  const tiers = many<Tier>(256, () => {
    const kind = word(),
      name = word(),
      domain: Segment = [num(), num()]
    if (kind !== 'TextTier' && kind !== 'IntervalTier') throw invalid()
    const items = many(100000, () => {
      const a = num(),
        b = kind === 'IntervalTier' ? num() : a
      return { a, b, text: word() }
    })
    return { kind, name, domain, items }
  })
  if (next()) throw invalid()
  return checkGrid({ domain, tiers })
}
export function scaleGrid(g: Grid, factor: number, shift = 0): Grid {
  const time = (t: number) => t * factor + shift
  const range = (r: Segment): Segment => [time(r[0]), time(r[1])]
  return {
    ...g,
    domain: range(g.domain),
    tiers: g.tiers.map((t) => ({
      ...t,
      domain: range(t.domain),
      items: t.items.map((e) => ({ ...e, a: time(e.a), b: time(e.b) })),
    })),
  }
}
export function formatGrid(grid: Grid) {
  checkGrid(grid)
  const q = (s: string) => '"' + s.replaceAll('"', '""') + '"'
  const d = grid.domain
  const lines = [
    'File type = "ooTextFile"',
    'Object class = "TextGrid"',
    '',
    'xmin = ' + d[0],
    'xmax = ' + d[1],
    'tiers? <exists>',
    'size = ' + grid.tiers.length,
    'item []:',
  ]
  for (const [i, t] of grid.tiers.entries()) {
    const point = t.kind === 'TextTier',
      key = point ? 'points' : 'intervals'
    const items: Entry[] = []
    let end = t.domain[0]
    for (const e of t.items) {
      if (!point && e.a > end + 1e-7) items.push({ a: end, b: e.a, text: '' })
      items.push(!point && Math.abs(e.a - end) < 1e-7 ? { ...e, a: end } : e)
      end = e.b
    }
    if (!point && end < t.domain[1]) items.push({ a: end, b: t.domain[1], text: '' })
    lines.push(
      '    item [' + (i + 1) + ']:',
      '        class = ' + q(t.kind),
      '        name = ' + q(t.name),
      '        xmin = ' + t.domain[0],
      '        xmax = ' + t.domain[1],
      '        ' + key + ': size = ' + items.length,
    )
    items.forEach(({ a, b, text }, j) => {
      lines.push(
        '        ' + key + ' [' + (j + 1) + ']:',
        '            ' + (point ? 'number' : 'xmin') + ' = ' + a,
      )
      if (!point) lines.push('            xmax = ' + b)
      lines.push('            ' + (point ? 'mark' : 'text') + ' = ' + q(text))
    })
  }
  return lines.join('\n') + '\n'
}
export const defaultTiers = ['음절', '첫 자음', '모음', '끝 자음', '강사 주석']
export function fromLyrics(cues: Cue[], duration: number): Grid {
  const domain: Segment = [0, duration]
  const tiers: Tier[] = defaultTiers.map((name, i) => ({
    name,
    domain,
    kind: i ? 'TextTier' : 'IntervalTier',
    items: [],
  }))
  cues.forEach((cue, i) => {
    const a = cue.t,
      b = Math.min(duration, cues[i + 1]?.t ?? duration)
    if (a < 0 || b <= a) return
    tiers[0].items.push({ a, b, text: cue.original || cue.text })
    ;[cue.consonant, cue.vowel, cue.coda].forEach((t, j) => {
      if (t != null && t >= 0 && t <= duration && t > (tiers[j + 1].items.at(-1)?.a ?? -1))
        tiers[j + 1].items.push({ a: t, b: t, text: cue.text })
    })
  })
  return checkGrid({ domain, tiers })
}
