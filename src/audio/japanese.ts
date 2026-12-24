import type { Cue } from './core.ts'
import { addFinal, syllable } from './hangul.ts'

// Each CTC emission is a mora, a moraic nasal, a closure or a partial
// consonant. Keep the romaji until after the two time axes are aligned.
export type Sound = Pick<Cue, 'text' | 't'>
const heads: Record<string, string> = {
  k: 'ㅋ',
  g: 'ㄱ',
  s: 'ㅅ',
  sh: 'ㅅ',
  z: 'ㅈ',
  j: 'ㅈ',
  t: 'ㅌ',
  ts: 'ㅊ',
  ch: 'ㅊ',
  d: 'ㄷ',
  n: 'ㄴ',
  h: 'ㅎ',
  f: 'ㅎ',
  b: 'ㅂ',
  p: 'ㅍ',
  m: 'ㅁ',
  y: 'ㅇ',
  r: 'ㄹ',
  w: 'ㅇ',
  v: 'ㅂ',
  '': 'ㅇ',
}
const plain: Record<string, string> = { a: 'ㅏ', i: 'ㅣ', u: 'ㅜ', e: 'ㅔ', o: 'ㅗ' }
const glide: Record<string, string> = { a: 'ㅑ', i: 'ㅣ', u: 'ㅠ', e: 'ㅖ', o: 'ㅛ' }
const rounded: Record<string, string> = { a: 'ㅘ', i: 'ㅟ', u: 'ㅜ', e: 'ㅞ', o: 'ㅗ' }

export function hangulMora(token: string) {
  const vowel = token.slice(-1)
  let lead = token.slice(0, -1)
  const palatal = lead === 'sh' || lead.endsWith('y')
  if (lead.length > 1 && lead.endsWith('y')) lead = lead.slice(0, -1)
  const initial = heads[lead]
  if (!initial || !plain[vowel]) return ''
  let middle = plain[vowel]
  if (lead === 'w' || (lead === 'f' && vowel !== 'u')) middle = rounded[vowel]
  else if (palatal) middle = glide[vowel]
  else if (vowel === 'u' && ['s', 'z', 'ts'].includes(lead)) middle = 'ㅡ'
  return syllable(initial, middle)
}

export function normalizeMora(tokens: Sound[]) {
  const result: Sound[] = []
  for (let i = 0; i < tokens.length; i++) {
    let { text, t } = tokens[i]
    const next = tokens[i + 1]
    if (text !== 'cl' && text !== 'N' && !/[aiueo]$/.test(text)) {
      if (next && /^[aiueo]$/.test(next.text) && next.t - t <= 0.32 && hangulMora(text + next.text)) {
        text += next.text
        i++
      } else if (['s', 'ts', 'sh', 'ch', 'k', 't', 'h', 'f'].includes(text)) {
        text += ['sh', 'ch'].includes(text) ? 'i' : 'u'
      } else continue
    }
    if (text === 'N' || text === 'cl' || hangulMora(text)) result.push({ text, t })
  }
  return result
}

export function renderMora(mora: Sound[], keepTiming = false) {
  const result: Cue[] = []
  for (const [i, { text, t }] of mora.entries()) {
    if (text === 'cl' || text === 'N') {
      const previous = result.at(-1)
      const next = mora[i + 1]?.text ?? ''
      const final = text === 'N' ? 'ㄴ' : /^[kg]/.test(next) ? 'ㄱ' : /^[pbm]/.test(next) ? 'ㅂ' : 'ㅅ'
      if (previous && t >= previous.t && t - previous.t < 0.85 && addFinal(previous, final)) {
        previous.mora?.push({ roman: text, offset: t - previous.t })
        continue
      }
      if (keepTiming) result.push({ t, text: text === 'N' ? '응' : 'っ', mora: [{ roman: text, offset: 0 }] })
      else if (text === 'N') result.push({ t, text: '응' })
      continue
    }
    const letter = hangulMora(text)
    if (letter)
      result.push(keepTiming ? { t, text: letter, mora: [{ roman: text, offset: 0 }] } : { t, text: letter })
  }
  return result
}

export function peaks(values: Float32Array, vocab: string[]) {
  if (!vocab.length || values.length % vocab.length) throw Error('발음 모델 출력 크기가 올바르지 않습니다.')
  const out: Sound[] = []
  let last = 0
  for (let i = 0; i < values.length; i += vocab.length) {
    let id = 0
    for (let k = 1; k < vocab.length; k++) if (values[i + k] > values[i + id]) id = k
    if (!Number.isFinite(values[i + id])) throw Error('발음 모델 검출값이 올바르지 않습니다.')
    if (id > 3 && last !== id) out.push({ t: 0.02 * (i / vocab.length), text: vocab[id] })
    last = id
  }
  return out
}

// For mora-sized CTC labels the spike often lands near the vowel. IPA
// consonant peaks generally arrive earlier. Offsets use the development
// set's median delays (ms), with similar consonants pooled for rare labels.
const onset: Record<string, [string, number, number]> = {
  k: ['kɡgq', 15, 0],
  g: ['gɡkɣŋ', 25, 0],
  s: ['sɕʃʂz', 80, 30],
  sh: ['sɕʃʂz', 80, 30],
  t: ['tdʈ', 15, 5],
  d: ['dtɾ', 20, 0],
  ts: ['tsʃɕz', 40, 0],
  ch: ['tcʃɕsʒ', 40, 0],
  n: ['nɲɳɴ', 45, 10],
  m: ['mɱ', 55, 10],
  h: ['hɦxçɸf', 55, 10],
  f: ['hɸfx', 55, 10],
  r: ['ɾɹrldɽ', 20, -10],
  b: ['bpβv', 30, 0],
  p: ['pb', 20, 0],
  v: ['vbβ', 25, 0],
  y: ['jɥ', 20, 0],
  w: ['wʋ', 20, 0],
  z: ['zʒdʑ', 35, 0],
  j: ['ʒzʑdtɟ', 35, 0],
  a: ['aæɐɑ', 10, 15],
  i: ['iɪy', 10, 15],
  u: ['uɯɨʊʉyø', 10, 15],
  e: ['eɛæ', 10, 15],
  o: ['oɔɒ', 10, 15],
}
export function expected(text: string): [string, number, number] {
  const initial = text.slice(0, -1)
  const head = initial.length > 1 && initial.endsWith('y') ? initial.slice(0, -1) : initial
  return onset[head || text] ?? ['', 0, 0]
}

type Anchor = { i: number; j: number; score: number; prev?: Anchor }
// Maximum-weight monotone matching. A ZIPA observation can start only
// one syllable. Missing or implausible matches leave the mora intact.
export function alignMora(
  roman: Sound[],
  phones: Sound[],
  duration: number,
  amount = 0.25,
  calibrated = true,
) {
  const tree: (Anchor | undefined)[] = new Array(phones.length + 1)
  const best = (j: number) => {
    let win: Anchor | undefined
    for (; j > 0; j -= j & -j) if ((tree[j]?.score ?? 0) > (win?.score ?? 0)) win = tree[j]
    return win
  }
  let lo = 0
  const times = roman.map(({ text, t }, i) => {
    const [family, delay, bias] = expected(text)
    const predicted = t - (calibrated ? delay / 1000 : 0)
    if (!family) return predicted
    const target = t + (bias - delay) / 1000
    while (lo < phones.length && phones[lo].t < t - 0.3) lo++
    const candidates: Anchor[] = []
    for (let j = lo; j < phones.length && phones[j].t <= t + 0.1; j++) {
      if (!family.includes(phones[j].text)) continue
      const gain = 1 - ((phones[j].t - target) / 0.135) ** 2
      if (gain <= 0) continue
      const prev = best(j)
      candidates.push({ i, j, score: gain + (prev?.score ?? 0), prev })
    }
    for (const choice of candidates) {
      for (let k = choice.j + 1; k < tree.length; k += k & -k)
        if (choice.score > (tree[k]?.score ?? 0)) tree[k] = choice
    }
    return predicted
  })
  for (let link = best(phones.length); link; link = link.prev) {
    const { i, j } = link
    const bias = calibrated ? expected(roman[i].text)[2] / 1000 : 0
    times[i] += amount * (phones[j].t - bias - times[i])
  }
  return roman.map(({ text, t }, i) => {
    const left = i ? (roman[i - 1].t + t) / 2 : 0
    const right = i + 1 < roman.length ? (roman[i + 1].t + t) / 2 : duration
    return { text, t: Math.max(left, Math.min(right - 0.001, times[i])) }
  })
}

// Absolute time is assigned only to the central section of each padded
// window. A repeated prediction at the seam should not create a new mora.
export class JapaneseLine {
  private roman: Sound[] = []
  private anchors: Sound[] = []

  append(pcm: Float32Array, mora: Sound[], phones: Sound[], start: number, end: number) {
    const core = (items: Sound[], list: Sound[]) => {
      for (const item of items) {
        const t = start + (item.t - 1)
        if (t < start || t >= end) continue
        const center = Math.round(item.t * 16000)
        if (!pcm.subarray(center - 2400, center + 2400).some((s) => Math.abs(s) > 0.001)) continue
        const last = list.at(-1)
        if (last && last.t < start && last.text === item.text && t - last.t < 0.061) continue
        list.push({ text: item.text, t })
      }
    }
    core(phones, this.anchors)
    core(mora, this.roman)
  }
  cues(duration: number) {
    return renderMora(alignMora(normalizeMora(this.roman), this.anchors, duration), true)
  }
}
