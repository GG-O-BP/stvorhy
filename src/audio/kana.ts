import type { Cue, Segment } from './core.ts'
import { hangulMora } from './japanese.ts'

// Transliteration is a reading aid. Neither spelling nor a dictionary accent
// can be inferred from a sung contour. Keep the two inputs independent.
export type Mora = {
  kana: string
  roman: string
  ko: string
  vowel: string
  kind: 'plain' | 'glide' | 'long' | 'stop' | 'nasal' | 'unknown'
  weak?: boolean
  sustain?: boolean
  offset?: number
}
const forward = new Map<string, string>(),
  reverse = new Map<string, string>()
function group(kana: string, roman: string) {
  const units = kana.includes(' ') ? kana.split(' ') : Array.from(kana)
  roman.split(' ').forEach((r, i) => {
    forward.set(units[i], r)
    if (!reverse.has(r)) reverse.set(r, units[i])
  })
}
group('あいうえお', 'a i u e o')
group('かきくけこ', 'ka ki ku ke ko')
group('さしすせそ', 'sa shi su se so')
group('たちつてと', 'ta chi tsu te to')
group('なにぬねの', 'na ni nu ne no')
group('はひふへほ', 'ha hi fu he ho')
group('まみむめも', 'ma mi mu me mo')
group('やゆよ', 'ya yu yo')
group('らりるれろ', 'ra ri ru re ro')
group('わをんっー', 'wa wo N cl -')
group('がぎぐげご', 'ga gi gu ge go')
group('ざじずぜぞ', 'za ji zu ze zo')
group('だぢづでど', 'da ji zu de do')
group('ばびぶべぼ', 'ba bi bu be bo')
group('ぱぴぷぺぽ', 'pa pi pu pe po')
for (const [i, ch] of Array.from('きぎしじちぢにひびぴみり').entries()) {
  const root = ['ky', 'gy', 'sh', 'j', 'ch', 'j', 'ny', 'hy', 'by', 'py', 'my', 'ry'][i]
  for (const [end, v] of Object.entries({ ゃ: 'a', ゅ: 'u', ょ: 'o', ぇ: 'e' })) {
    const key = ch + end
    forward.set(key, root + v)
    if (!reverse.has(root + v)) reverse.set(root + v, key)
  }
}
group('ふぁ ふぃ ふぇ ふぉ ふゅ', 'fa fi fe fo fyu')
group('うぃ うぇ うぉ いぇ', 'wi we wo ye')
group('てぃ でぃ とぅ どぅ てゅ でゅ', 'ti di tu du tyu dyu')
group('すぃ ずぃ つぁ つぃ つぇ つぉ', 'si zi tsa tsi tse tso')
group('ゔぁ ゔぃ ゔ ゔぇ ゔぉ ゔゅ', 'va vi vu ve vo vyu')
group('くぁ くぃ くぇ くぉ ぐぁ ぐぃ ぐぇ ぐぉ', 'kwa kwi kwe kwo gwa gwi gwe gwo')
group('ぁぃぅぇぉゃゅょゎゐゑゕゖ', 'a i u e o ya yu yo wa wi we ka ke')
for (const [r, k] of Object.entries({
  hu: 'ふ',
  tya: 'ちゃ',
  wu: 'う',
  yi: 'い',
  sya: 'しゃ',
  syu: 'しゅ',
  syo: 'しょ',
  tyo: 'ちょ',
  zya: 'じゃ',
  zyu: 'じゅ',
  zyo: 'じょ',
}))
  reverse.set(r, k)
export const hiragana = (s: string) =>
  s.normalize('NFKC').replace(/[ァ-ヶ]/g, (x) => String.fromCodePoint(x.charCodeAt(0) - 96))
export function fromRomaji(text: string) {
  const s = text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[āīūēō]/g, (x) => 'aiueo'['āīūēō'.indexOf(x)] + 'ー')
  let out = ''
  for (let i = 0; i < s.length;) {
    const a = s[i],
      b = s[i + 1] ?? ''
    if (a === 'n' && (!b || !/[aiueoy]/.test(b))) {
      out += 'ん'
      i += b === "'" || b === '’' || (b === 'n' && !/[aiueoy]/.test(s[i + 2] ?? '')) ? 2 : 1
    } else if ((a === b && /[bcdfghjkmprstz]/.test(a)) || s.slice(i, i + 3) === 'tch') {
      out += 'っ'
      i++
    } else {
      const part = [3, 2, 1].map((n) => s.slice(i, i + n)).find((r) => reverse.has(r))
      out += part ? reverse.get(part) : a
      i += part?.length ?? 1
    }
  }
  return out
}
function enrich(tokens: { kana: string; roman: string; offset?: number; breakBefore?: boolean }[]) {
  const list: Mora[] = []
  tokens.forEach(({ kana, roman, offset, breakBefore }, i) => {
    const next = tokens[i + 1],
      after = next && !next.breakBefore ? next.roman : ''
    const prev = !breakBefore ? list.at(-1) : undefined
    const kind: Mora['kind'] =
      roman === 'N'
        ? 'nasal'
        : roman === 'cl'
          ? 'stop'
          : roman === '-'
            ? 'long'
            : !roman
              ? 'unknown'
              : kana.length > 1
                ? 'glide'
                : 'plain'
    const vowel = kind === 'long' ? (prev?.vowel ?? '') : (roman.match(/[aiueo]$/)?.[0] ?? '')
    const weak = /^(?:[kshtfp]|ch|ts|sh).*?[iu]$/.test(roman) && /^(?:[kshtfp]|ch|ts|sh)/.test(after)
    const sustain =
      !!prev &&
      !!vowel &&
      /^[aiueo]$/.test(roman) &&
      (prev.vowel === vowel || (prev.vowel === 'o' && roman === 'u') || (prev.vowel === 'e' && roman === 'i'))
    const ko =
      kind === 'stop'
        ? /^[kg]/.test(after)
          ? 'ㄱ'
          : /^[pb]/.test(after)
            ? 'ㅂ'
            : 'ㅅ'
        : kind === 'nasal'
          ? 'ㄴ'
          : kind === 'long'
            ? hangulMora(vowel)
            : hangulMora(roman) || kana
    list.push({ kana, roman, ko, vowel, kind, weak, sustain, offset })
  })
  return list
}
/** In particular きゃ is one mora, きや is two, っ/ん/ー are independent.
 * Leave unparsed kanji and non-Japanese text visible but out of rates. */
export function parseKana(text: string) {
  const chars = Array.from(hiragana(text))
  const tokens: { kana: string; roman: string; breakBefore: boolean }[] = []
  let boundary = false
  for (let i = 0; i < chars.length; i++) {
    const first = chars[i]
    if (/[\p{P}\p{Z}\s]/u.test(first)) {
      boundary = true
      continue
    }
    const pair = first + (chars[i + 1] ?? '')
    let kana = first
    if (chars[i + 1] && forward.has(pair)) {
      kana = pair
      i++
    }
    tokens.push({ kana, roman: forward.get(kana) ?? '', breakBefore: boundary })
    boundary = false
  }
  return enrich(tokens)
}
export function morae(cue: Cue) {
  if (!cue.spoken?.trim() && !cue.kana?.trim() && cue.mora?.length)
    return enrich(cue.mora.map(({ roman, offset }) => ({ roman, kana: reverse.get(roman) ?? roman, offset })))
  const m = parseKana(cue.spoken?.trim() || cue.kana?.trim() || cue.text)
  if (cue.mora?.length === m.length && m.every((x, i) => x.roman === cue.mora?.[i].roman))
    m.forEach((x, i) => (x.offset = cue.mora![i].offset))
  return m
}
export function romanize(m: Mora[]) {
  return m
    .map(({ roman, kana, vowel }, i) => {
      const next = m[i + 1]?.roman ?? ''
      return roman === 'N'
        ? /^[aiueoy]/.test(next)
          ? "n'"
          : 'n'
        : roman === 'cl'
          ? next.startsWith('ch')
            ? 't'
            : next[0] || '·'
          : roman === '-'
            ? vowel || 'ー'
            : roman || kana
    })
    .join('')
}
export function hangulReading(m: Mora[]) {
  return m
    .map((x) => x.ko)
    .join('')
    .replace(/([가-힣])([ㄴㄱㅂㅅ])/g, (s, ch, f: string) => {
      const code = ch.charCodeAt(0)
      return (code - 0xac00) % 28 === 0
        ? String.fromCharCode(code + ({ ㄴ: 4, ㄱ: 1, ㅂ: 17, ㅅ: 19 }[f] ?? 0))
        : s
    })
}
export function reading(cue: Cue) {
  const m = morae(cue)
  return {
    m,
    kana: m.map((x) => x.kana).join(''),
    roman: romanize(m),
    ko: cue.readingKo || hangulReading(m),
    ready: m.length > 0 && m.every((x) => x.kind !== 'unknown'),
  }
}

// Keep the recording tail available to the singer, outside the final beat.
export function beatEnd(cue: Cue, end: number) {
  const last = cue.marks?.at(-1)
  return cue.planned && last != null && cue.plannedEnd != null && cue.plannedEnd > last
    ? Math.min(end, cue.plannedEnd)
    : end
}

type LiveUnit = { t: number; text: string; until?: number }
export function moraLoop(items: LiveUnit[], index: number, duration: number) {
  const item = items[index]
  if (!item) return
  const end = (i: number) => Math.min(items[i + 1]?.t ?? duration, items[i].until ?? duration, items[i].t + 2)
  // Capture needs at least 200 ms. For a closure or a shorter beat, include
  // its neighbours instead of cutting halfway into the next syllable.
  let first = index,
    last = index
  if (item.text === 'っ' || end(index) - item.t < 0.25 - 1e-6) {
    do {
      const before = last - first
      if (first > 0 && items[first - 1].t >= item.t - 2) first--
      if (last + 1 < items.length && items[last + 1].t <= item.t + 2) last++
      if (last - first === before) break
    } while (end(last) - items[first].t < 0.25 - 1e-6 && (first > 0 || last + 1 < items.length))
  }
  const range: Segment = [items[first].t, Math.min(duration, Math.max(end(last), items[first].t + 0.25))]
  return { range, context: first !== index || last !== index }
}

// Use a cue as a whole until the subreading has real, authored or marked
// boundaries. Do not present an equal-spacing editor draft as live timing.
export function liveMora(cues: Cue[], duration: number): LiveUnit[] | undefined {
  let found = false
  const items = cues.flatMap((cue, i) => {
    const end = cues[i + 1]?.t ?? duration
    const r = reading(cue)
    if (!r.ready || (cue.lang && cue.lang !== 'ja')) return [{ t: cue.t, text: cue.text }]
    // Same length is not sufficient after a pronunciation correction.
    const times =
      cue.marks ?? (r.m.every((m) => m.offset != null) ? r.m.map((m) => cue.t + m.offset!) : undefined)
    if (
      times?.length === r.m.length &&
      times.every((t, j) => t >= cue.t && t < end && (!j || t > times[j - 1]))
    ) {
      found = true
      const until = beatEnd(cue, end)
      return times.map((t, j) => ({
        t,
        text: r.m[j].kana,
        ...(j + 1 === times.length && until < end ? { until } : {}),
      }))
    }
    if (r.m.length === 1) found = true
    return [{ t: cue.t, text: r.kana }]
  })
  return found ? items : undefined
}
