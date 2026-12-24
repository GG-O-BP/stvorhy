import { readFileSync } from 'node:fs'
import { moraBeam, supportMora } from './singing-alternatives.ts'
import { join } from 'node:path'
import { phoneticCues } from '../src/audio/hangul.ts'
import {
  normalizeMora,
  renderMora,
  peaks,
  alignMora,
  JapaneseLine,
  type Sound,
} from '../src/audio/japanese.ts'

const root = process.argv[2]
const split = process.argv[3] ?? 'dev'
const index: { key: string; split: string; labels: Sound[] }[] = JSON.parse(
  readFileSync(join(root, 'index.json'), 'utf8'),
)
const readVocab = (name: string) =>
  readFileSync('public/models/' + name + '.txt', 'utf8')
    .trim()
    .split(/\r?\n/)
    .map((x) => x.split(' ')[0])
const rv = readVocab('romaji'),
  zv = readVocab('zipa')
function truth(phones: Sound[]) {
  const items: Sound[] = []
  let head: Sound | undefined
  for (const p of phones) {
    if (['pau', 'sil', 'GlottalStop', 'Edge'].includes(p.text)) {
      head = undefined
      continue
    }
    if (/^[aiueoIU]$/.test(p.text)) {
      items.push({ text: (head?.text ?? '') + p.text.toLowerCase(), t: head?.t ?? p.t })
      head = undefined
    } else if (['cl', 'N'].includes(p.text)) {
      items.push(p)
      head = undefined
    } else head = p
  }
  return items
}

// Minimize unit-cost edits. Resolve ties with capped onset distance to
// distinguish adjacent repeated syllables without changing the edit count.
function measure(ref: Sound[], hyp: Sound[], onMatch?: (token: string, dtMs: number) => void) {
  const n = ref.length,
    m = hyp.length
  const dp = Array.from({ length: n + 1 }, () => new Float64Array(m + 1))
  const path = Array.from({ length: n + 1 }, () => new Int8Array(m + 1))
  for (let i = 0; i <= n; i++) dp[i][0] = i
  for (let j = 0; j <= m; j++) dp[0][j] = j
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= m; j++) {
      const x = ref[i - 1],
        y = hyp[j - 1]
      const delta = Math.abs(x.t - y.t)
      let cost = dp[i - 1][j - 1] + +(x.text !== y.text) + Math.min(delta, 1) * 1e-4
      let k = 0
      if (dp[i - 1][j] + 1 < cost) {
        cost = dp[i - 1][j] + 1
        k = 1
      }
      if (dp[i][j - 1] + 1 < cost) {
        cost = dp[i][j - 1] + 1
        k = 2
      }
      dp[i][j] = cost
      path[i][j] = k
    }
  const offsets: number[] = []
  for (let i = n, j = m; i && j;) {
    if (path[i][j] === 1) i--
    else if (path[i][j] === 2) j--
    else {
      const x = ref[--i],
        y = hyp[--j]
      if (x.text === y.text) {
        const dt = (y.t - x.t) * 1000
        offsets.push(dt)
        onMatch?.(x.text, dt)
      }
    }
  }
  return { n, m, errors: Math.round(dp[n][m]), offsets }
}

// The legacy Hangul view can combine two sounds into one block. Also
// evaluate the sounds actually timed by JP, before that lossy display step.
// Count っ and ん only when they match within the full ordered sequence.
const special = new Map(['cl', 'N'].map((k) => [k, { reference: 0, hypothesis: 0, matched: 0, within50: 0 }]))
const stats = new Map<string, ReturnType<typeof measure>>()
for (const { key, labels } of index.filter((v) => v.split === split)) {
  const sounds = truth(labels)
  const ref = renderMora(sounds)
  function score(name: string, hyp: Sound[], target = ref, onMatch?: (token: string, dtMs: number) => void) {
    const result = measure(target, hyp, onMatch)
    const total = stats.get(name) ?? { n: 0, m: 0, errors: 0, offsets: [] }
    total.n += result.n
    total.m += result.m
    total.errors += result.errors
    total.offsets.push(...result.offsets)
    stats.set(name, total)
  }
  function data(start: number, ext: string) {
    const file = readFileSync(join(root, key + '-' + start + '.' + ext))
    return new Float32Array(file.buffer, file.byteOffset, file.byteLength / 4)
  }
  const audio = [data(0, 'pcm'), data(12, 'pcm')]
  function collect(get: (start: number) => Sound[]) {
    return [0, 12].flatMap((start, index) =>
      get(start)
        .filter((v) => {
          if (v.t < 1 || v.t >= 13) return false
          const center = Math.round(v.t * 16000)
          return audio[index].subarray(center - 2400, center + 2400).some((x) => Math.abs(x) > 0.001)
        })
        .map((v) => ({ ...v, t: start + (v.t - 1) })),
    )
  }
  const z = collect((start) => peaks(data(start, 'z'), zv))
  const r = normalizeMora(collect((start) => peaks(data(start, 'r'), rv)))
  for (const useBeam of [false, true]) {
    const line = new JapaneseLine()
    for (const start of [0, 12]) {
      const phones = peaks(data(start, 'z'), zv)
      const raw = data(start, 'r')
      const tokens = useBeam ? moraBeam(supportMora(raw, rv, phones), rv) : peaks(raw, rv)
      line.append(audio[start / 12], tokens, phones, start, start + 12)
    }
    const cues = line.cues(24)
    score(useBeam ? 'rescore' : 'timing', cues)
    if (!useBeam) {
      const mora = cues.flatMap((c) => c.mora!.map((m) => ({ text: m.roman, t: c.t + m.offset })))
      for (const [k, total] of special) {
        total.reference += sounds.filter((x) => x.text === k).length
        total.hypothesis += mora.filter((x) => x.text === k).length
      }
      score('mora', mora, sounds, (text, dt) => {
        const total = special.get(text)
        if (!total) return
        total.matched++
        if (Math.abs(dt) <= 50.00001) total.within50++
      })
      score('timing-with-closure', cues, renderMora(sounds, true))
    }
  }
  score('ZIPA', phoneticCues(z, true))
  score('RomajiASR', renderMora(r))
  for (const weight of [0, 0.25, 0.5, 0.75, 1])
    score('aligned-' + weight, renderMora(alignMora(r, z, 24, weight)))
  score('uncalibrated', renderMora(alignMora(r, z, 24, 1, false)))
  if (split !== 'dev') continue
  for (const boost of [0.5, 1, 1.5, 2, 2.5, 3, 4]) {
    const seq = normalizeMora(
      collect((start) => {
        const raw = data(start, 'r')
        for (let i = 0; i < raw.length; i += rv.length) raw[i] -= boost
        return peaks(raw, rv)
      }),
    )
    score('boost-' + boost, renderMora(alignMora(seq, z, 24, 0.25)))
  }
  for (const b of [-0.5, 0, 0.5, 1, 1.5, 2]) {
    const seq = normalizeMora(collect((start) => moraBeam(data(start, 'r'), rv, 5, b)))
    score('beam-' + b, renderMora(alignMora(seq, z, 24, 0.25)))
  }
  for (const strength of [0.5, 1, 1.5, 2, 2.5, 3, 4]) {
    const seq = normalizeMora(
      collect((start) =>
        moraBeam(supportMora(data(start, 'r'), rv, peaks(data(start, 'z'), zv), strength), rv, 5, 0),
      ),
    )
    for (const amount of [0, 0.25, 0.5, 0.75, 1])
      score('supported-' + strength + '-' + amount, renderMora(alignMora(seq, z, 24, amount)))
  }
  score(
    'nearest',
    renderMora(
      r.map((x) => {
        const best = z
          .filter((p) => Math.abs(p.t - x.t) < 0.18)
          .sort((a, b) => Math.abs(a.t - x.t) - Math.abs(b.t - x.t))[0]
        return { ...x, t: best?.t ?? x.t }
      }),
    ),
  )
}
if (!stats.size) throw Error('No recordings in this partition')
for (const [name, { n, m, errors, offsets }] of stats) {
  const late = offsets.slice().sort((a, b) => a - b),
    abs = late.map(Math.abs).sort((a, b) => a - b)
  const ok = abs.filter((t) => t <= 50.00001).length
  const pct = (v: number) => Number((100 * v).toFixed(2))
  const q = (arr: number[], f: number) => Math.round(arr[Math.floor(f * arr.length)])
  console.log(
    name,
    JSON.stringify({
      n,
      m,
      errors,
      cer: pct(errors / n),
      matched: abs.length,
      median: q(abs, 0.5),
      p90: q(abs, 0.9),
      bias: q(late, 0.5),
      ok,
      f1: pct((2 * ok) / (m + n)),
    }),
  )
}
for (const [key, total] of special) console.log('mora-' + key, JSON.stringify(total))
