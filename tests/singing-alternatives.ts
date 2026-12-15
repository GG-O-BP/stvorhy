// Experimental decoders for the Japanese singing comparison only.
import { expected, type Sound } from '../src/audio/japanese.ts'

// Sum CTC paths ending in the same label prefix. A doubled mora must
// pass through a blank. Retain the strongest path for onset estimates.
type Link = { prev?: Link; id: number; t: number }
type Beam = { key: string; blank: number; sound: number; best: number; tail?: Link }

export function moraBeam(logits: Float32Array, vocab: string[], width = 5, bonus = 0) {
  if (vocab.length !== 161 || logits.length % vocab.length) throw Error('RomajiASR 출력 크기를 확인하세요.')
  let beams: Beam[] = [{ key: '', blank: 1, sound: 0, best: 1 }]
  const n = vocab.length
  for (let i = 0; i < logits.length; i += n) {
    let top = logits[i]
    for (let j = 1; j < n; j++) top = Math.max(top, logits[i + j])
    if (!Number.isFinite(top)) throw Error('RomajiASR에서 잘못된 검출값이 나왔습니다.')
    const active: number[] = []
    for (let j = 1; j < n; j++) if (logits[i + j] >= top - 7) active.push(j)
    const next = new Map<string, Beam>()
    const add = (key: string, mass: number, blank: boolean, tail?: Link) => {
      if (!mass) return
      let entry = next.get(key)
      if (!entry) {
        entry = { key, blank: 0, sound: 0, best: 0 }
        next.set(key, entry)
      }
      if (blank) entry.blank += mass
      else entry.sound += mass
      if (mass > entry.best) {
        entry.best = mass
        entry.tail = tail
      }
    }
    for (const b of beams) {
      const total = b.blank + b.sound
      add(b.key, total * Math.exp(logits[i] - top), true, b.tail)
      for (const id of active) {
        const p = Math.exp(logits[i + id] - top)
        const repeated = b.tail?.id === id
        if (repeated) add(b.key, b.sound * p, false, b.tail)
        const base = repeated ? b.blank : total
        if (base)
          add(b.key + String.fromCharCode(id), base * p * Math.exp(bonus), false, {
            prev: b.tail,
            id,
            t: (i / n) * 0.02,
          })
      }
    }
    beams = Array.from(next.values())
      .sort((a, b) => b.blank + b.sound - a.blank - a.sound)
      .slice(0, width)
    const peak = beams[0].blank + beams[0].sound
    for (const b of beams) {
      b.blank /= peak
      b.sound /= peak
    }
  }
  const out: Sound[] = []
  for (let at = beams[0].tail; at; at = at.prev) if (at.id > 3) out.push({ text: vocab[at.id], t: at.t })
  return out.reverse()
}

// Only lift acoustically plausible labels at the same instant. ZIPA
// never supplies extra lyrics or replaces an unvoiced interval by itself.
export function supportMora(scores: Float32Array, vocab: string[], phones: Sound[], strength = 3) {
  const adjusted = scores.slice()
  let lo = 0
  for (let i = 0; i < scores.length; i += vocab.length) {
    const t = (i / vocab.length) * 0.02
    while (lo < phones.length && phones[lo].t < t - 0.26) lo++
    for (let j = 4; j < vocab.length; j++) {
      if (scores[i + j] < scores[i] - 6) continue
      const name = vocab[j]
      const [head, delay, bias] = expected(name)
      if (!head) continue
      const vowel = expected(name.slice(-1))[0]
      let initial = 0,
        nucleus = 0
      for (let k = lo; k < phones.length && phones[k].t < t + 0.16; k++) {
        const dt = phones[k].t - t
        if (head.includes(phones[k].text))
          initial = Math.max(initial, 1 - Math.abs(dt + (delay - bias) / 1000) / 0.14)
        if (vowel.includes(phones[k].text)) nucleus = Math.max(nucleus, 1 - Math.abs(dt - 0.03) / 0.13)
      }
      adjusted[i + j] += strength * (name.length === 1 ? initial : initial * 0.65 + nucleus * 0.65)
    }
  }
  return adjusted
}
