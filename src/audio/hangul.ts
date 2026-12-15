import type { Cue } from './core.ts'

// The Korean recognizer emits word pieces. Spread each piece up to the next
// onset, without stretching the last few syllables across a long rest.
export function koreanCues(pieces: Cue[], duration: number) {
  const cues: Cue[] = []
  for (const [i, { t, text }] of pieces.entries()) {
    const letters = text.replace(/[^가-힣]/g, '')
    if (!letters) continue
    const end = pieces[i + 1]?.t ?? duration
    const step = Math.min(0.22, (end - t) / letters.length)
    for (let j = 0; j < letters.length; j++) cues.push({ t: t + j * step, text: letters[j] })
  }
  return cues
}

function table(rows: Record<string, string>) {
  const values = new Map<string, string>()
  for (const [letter, phones] of Object.entries(rows)) for (const p of phones) values.set(p, letter)
  return values
}
const vowels = table({
  ㅏ: 'aɑɐ',
  ㅐ: 'æ',
  ㅓ: 'əʌɜɞɤ',
  ㅔ: 'eɛœø',
  ㅗ: 'oɔɒɵɶ',
  ㅜ: 'uʊʉyʏ',
  ㅡ: 'ɯɨɘ',
  ㅣ: 'iɪ',
})
const consonants = table({
  ㄱ: 'gɡɢɣɠ',
  ㄴ: 'nɲɳɴ',
  ㄷ: 'dðɖɗ',
  ㄹ: 'rlɾɹɻɭɽʀʁɺʎʟ',
  ㅁ: 'mɱ',
  ㅂ: 'bvβʋɓ',
  ㅅ: 'sθʃɕʂ',
  ㅇ: 'ŋ',
  ㅈ: 'zʒʑʐɟʝ',
  ㅊ: 'c',
  ㅋ: 'kq',
  ㅌ: 'tʈ',
  ㅍ: 'pf',
  ㅎ: 'hxçɸħɦχ',
})
const finals: Record<string, string> = {
  ㄱ: 'ㄱ',
  ㅋ: 'ㄱ',
  ㄴ: 'ㄴ',
  ㄷ: 'ㅅ',
  ㅌ: 'ㅅ',
  ㄹ: 'ㄹ',
  ㅁ: 'ㅁ',
  ㅂ: 'ㅂ',
  ㅍ: 'ㅂ',
  ㅇ: 'ㅇ',
}
const palatal: Record<string, string> = { ㅏ: 'ㅑ', ㅓ: 'ㅕ', ㅔ: 'ㅖ', ㅐ: 'ㅒ', ㅗ: 'ㅛ', ㅜ: 'ㅠ' }
const rounded: Record<string, string> = { ㅏ: 'ㅘ', ㅓ: 'ㅝ', ㅔ: 'ㅞ', ㅐ: 'ㅙ', ㅣ: 'ㅟ' }
export function syllable(initial: string, vowel: string) {
  const lead = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'.indexOf(initial)
  const middle = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ'.indexOf(vowel)
  return String.fromCharCode(0xac00 + (lead * 21 + middle) * 28)
}
export function addFinal(cue: Cue, letter: string) {
  const code = cue.text.charCodeAt(0)
  if ((code - 0xac00) % 28) return false
  cue.text = String.fromCharCode(
    code + ' ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ'.indexOf(letter),
  )
  return true
}

// Keep the onset of the first phone in each syllable. In particular, assemble
// across inference blocks, but never attach a consonant across a rest.
export function phoneticCues(phones: Cue[], japanese: boolean) {
  const cues: Cue[] = []
  const sounds = phones.filter(
    ({ text }) => vowels.has(text) || consonants.has(text) || 'jwɥː'.includes(text),
  )
  for (let i = 0; i < sounds.length; i++) {
    const { text: p, t } = sounds[i]
    const previous = sounds[i - 1]
    const next = (n = 1) => (sounds[i + n]?.t - sounds[i].t < 0.32 ? sounds[i + n].text : '')
    let initial = consonants.get(p)
    let glide = ''
    let v = p
    if (p === 'ː') {
      v = previous?.text
      if (!japanese || !vowels.has(v) || t - previous.t > 0.55 || next() === v) continue
    } else if (initial) {
      const pair = p + next()
      const ts = pair === 'ts'
      if (ts || /^[tʈ][ʃɕʂ]$/.test(pair) || /^d[ʒʑz]$/.test(pair)) {
        initial = p === 'd' ? 'ㅈ' : 'ㅊ'
        i++
      }
      // Devoiced /i/ and /u/ are often absent in Japanese (e.g. desu, shite).
      const after = next()
      if (initial === 'ㅊ' && after === 'w') {
        cues.push({ t, text: '치' })
        continue
      }
      if (after && 'jwɥ'.includes(after) && vowels.has(next(2)) && !/[vf]/.test(p)) {
        glide = after
        i++
      } else if (
        japanese &&
        after === 'i' &&
        /[aou]/.test(next(2)) &&
        sounds[i + 2].t - sounds[i + 1].t <= 0.06
      ) {
        glide = 'j'
        i++
      }
      if (initial !== 'ㅇ' && vowels.has(next())) {
        v = next()
        i++
        if (ts && (japanese || /[ɯu]/.test(v))) {
          v = 'ɯ'
        } else if (japanese && (initial === 'ㅅ' || initial === 'ㅈ') && /[uɯʊ]/.test(v)) v = 'ɯ'
        else if (japanese && /[yɯ]/.test(v)) v = 'u'
        if (/[ʃɕɲ]/.test(p)) glide = 'j'
      } else {
        const last = cues.at(-1)
        const close = last && t - previous.t < 0.55
        const doubled = initial === consonants.get(after)
        if (japanese && doubled && initial === 'ㄹ') continue
        const coda = japanese
          ? doubled
            ? (finals[initial] ?? 'ㅅ')
            : /[mnŋɲɴ]/.test(p)
              ? 'ㄴ'
              : undefined
          : /[vf]/.test(p)
            ? undefined
            : finals[initial]
        if (close && coda && addFinal(last, coda)) continue
        if (initial === 'ㅇ' || initial === 'ㅎ') continue
        v = /[ʃɕ]/.test(p) || (japanese && initial === 'ㅊ' && !ts) ? 'i' : 'ɯ'
      }
    } else if ('jwɥ'.includes(p)) {
      if (!vowels.has(next())) continue
      glide = p
      v = next()
      i++
    }
    let vowel = vowels.get(v)!
    if (japanese && !initial && vowel === 'ㅡ') vowel = 'ㅜ'
    if (japanese && vowel === 'ㅐ') vowel = 'ㅔ'
    if (glide === 'j') vowel = palatal[vowel] ?? vowel
    if (glide === 'w' || glide === 'ɥ') vowel = rounded[vowel] ?? vowel
    cues.push({ t, text: syllable(initial ?? 'ㅇ', vowel) })
  }
  return cues
}
