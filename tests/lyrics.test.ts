import assert from 'node:assert/strict'
import test from 'node:test'
import { filterBanks } from '../src/audio/fbank.ts'
import { koreanCues, phoneticCues } from '../src/audio/hangul.ts'

function pronounce(ipa: string, japanese = true) {
  const phones = Array.from(ipa, (text, i) => ({ text, t: i * 0.08 }))
  return phoneticCues(phones, japanese)
    .map((cue) => cue.text)
    .join('')
}

test('Japanese moraic nasal, affricates, geminates, long and devoiced vowels', () => {
  assert.equal(pronounce('konɲitʃiwa'), '콘니치와')
  assert.equal(pronounce('aɾigato'), '아리가토')
  assert.equal(pronounce('daɪskides'), '다이스키데스')
  assert.equal(pronounce('t͡sɯki'), '츠키')
  assert.equal(pronounce('kitto'), '킷토')
  assert.equal(pronounce('iʃʃoni'), '잇쇼니')
  assert.equal(pronounce('kjoː'), '쿄오')
})

test('Foreign sounds use Hangul and preserve the onset across a 12 s boundary', () => {
  assert.equal(pronounce('lʌv', false), '러브')
  assert.equal(pronounce('lʌvju', false), '러브유')
  assert.deepEqual(
    phoneticCues(
      [
        { t: 11.98, text: 'k' },
        { t: 12.04, text: 'a' },
        { t: 13.1, text: 'n' },
      ],
      true,
    ),
    [
      { t: 11.98, text: '카' },
      { t: 13.1, text: '느' },
    ],
  )
})

test('Korean pieces keep Hangul and do not spread syllables over a long pause', () => {
  const cues = koreanCues(
    [
      { t: 0, text: '▁안녕' },
      { t: 0.32, text: '하세요.' },
      { t: 4, text: '▁' },
    ],
    5,
  )
  assert.equal(cues.map((cue) => cue.text).join(''), '안녕하세요')
  assert.equal(cues[1].t, 0.16)
  assert.equal(cues[2].t, 0.32)
  assert.ok(cues.at(-1)!.t < 1)
})

test('Both recognizers get 100 finite frames of 80 log Mel bins per second', () => {
  const samples = new Float32Array(16000)
  const silence = filterBanks(samples)
  assert.equal(silence.length, 100 * 80)
  assert.ok(silence.every((x) => Number.isFinite(x) && x === silence[0]))
  const tone = filterBanks(samples.map((_, i) => Math.sin((i * Math.PI) / 8)))
  assert.ok(tone.every(Number.isFinite))
  const middle = tone.slice(50 * 80, 51 * 80)
  const peak = middle.indexOf(Math.max(...middle))
  assert.ok(peak >= 25 && peak <= 29, String(peak))
})
