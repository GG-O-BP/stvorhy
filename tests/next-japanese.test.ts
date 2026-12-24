import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'fflate'
import { lexicon } from '../src/audio/reading.ts'
import { liveMora, moraLoop, reading } from '../src/audio/kana.ts'
import { detectedVowels, targets, dictionSequence } from '../src/audio/articulation.ts'
import {
  blanks,
  examples,
  makePhrase,
  denseMora,
  editReading,
  phraseSlots,
  phraseNotes,
  phrasePlan,
  cueLead,
  rephrase,
  beatLocation,
  vowelSpan,
  partitionWord,
} from '../src/coach/next/mora.ts'
import { type LogItem, daysAfter } from '../src/coach/tools/log.ts'
import {
  contrastPool,
  randomContrast,
  replaceMora,
  heardWord,
  clipLevel,
  substitution,
  oneTone,
} from '../src/coach/next/speech.ts'
import { timedLyrics } from '../src/coach/next/material.ts'
import { discover, symptoms } from '../src/coach/next/finder.ts'
import { originals } from '../src/coach/next/originals.ts'
import { activities } from '../src/coach/next/registry.ts'
import { mergeLine, wordDifferences, timing, cueMatches, keepDiction } from '../src/coach/tools/words.ts'
import { evaluate } from '../src/coach/performance.ts'
import { passages, notePositions } from '../src/coach/notes.ts'
import { SR, step, type Cue, type Song } from '../src/audio/core.ts'
import { voiced, requiredPitchPairs } from '../src/coach/analysis.ts'
import { conditions, take, tones, track } from './next-fixtures.ts'
const sample = makePhrase(examples[0], 60, 440)
const cues = sample.lyrics!.cues
test('Japanese local dictionary distinguishes spelling and spoken particles', () => {
  const resource = (name: string) => gunzipSync(readFileSync('public/dictionaries/' + name + '.bin'))
  const a = resource('connections')
  const lex = lexicon(
    new TextDecoder().decode(resource('ipadic')),
    new Int16Array(a.buffer, a.byteOffset, a.length / 2),
  )
  for (const [text, out] of [
    ['明日は晴れる', 'あしたわはれる'],
    ['空へ', 'そらえ'],
    ['今日も君と歌う', 'きょーもきみとうたう'],
  ]) {
    assert.equal(
      lex(text)
        .map((x) => x.sound)
        .join(''),
      out,
    )
  }
  assert.equal(
    lex('🪶')
      .map((x) => x.word)
      .join(''),
    '🪶',
  )
  assert.throws(() => lex('き'.repeat(8001)))
})
test('Only twelve sourced group originals. Every song is accessible from global search', () => {
  assert.equal(examples.length, 12)
  assert.equal(new Set(examples.map((a) => a.citation)).size, 12)
  for (const [title, korean, id] of originals) {
    const sample = examples.find((a) => a.name === title)!
    assert.equal(sample.citation, 'https://www.uta-net.com/song/' + id + '/')
    for (const q of [title, korean.split(' ')[0], '스토푸리', 'すとぷり']) {
      assert.equal(discover(q)[0]?.id, 'JP', q)
    }
    assert.ok(sample.words.length && sample.words.every((v) => v[0] && v[1] && v[2]))
    assert.ok(sample.writer && sample.focus)
  }
})
test('Japanese planned slots remain separate during capture, closures are not pitch targets', () => {
  for (const example of examples) {
    const song = makePhrase(example, 60, 440)
    const slots = phraseSlots(song, [0, song.duration])
    assert.ok(slots.every((x) => x.origin === 'plan'))
    const live = liveMora(song.lyrics!.cues, song.duration)!
    assert.deepEqual(
      live.map((x) => x.text),
      slots.map((x) => x.m.kana),
    )
    for (const x of slots.filter((x) => x.m.kind === 'stop'))
      assert.ok(
        !song.guide!.frames.filter((f) => f.t >= x.range[0] && f.t < x.range[1]).some((f) => f.hz > 0),
      )
  }
  assert.equal(liveMora([{ t: 0, text: 'もっと' }], 1), undefined)
  assert.equal(reading(cues[0]).roman, 'motto')
})
test('JP piano attacks stay distinct in review even when the release is shorter than a frame', () => {
  for (const example of examples) {
    for (const tempo of new Set([32, example.bpm, 128, 196, 260])) {
      const plan = phrasePlan(example, 60, 440, tempo)
      const range: [number, number] = [0, plan.duration]
      const { tones } = phraseNotes(example, 60, tempo)
      const label = example.name + ' @ ' + tempo
      for (const targets of [passages(plan.frames, range), notePositions(plan.frames, range)]) {
        assert.equal(targets.length, tones.length, label)
        for (const [i, actual] of targets.entries()) {
          const expected = tones[i]
          assert.ok(
            actual.start >= expected.start - 1e-8 && actual.start < expected.start + step + 1e-8,
            label,
          )
          assert.ok(Math.abs(actual.pitch - expected.note) < 0.01, label)
        }
      }
    }
  }
})

test('JP the recording tail is never part of the final beat or its question', () => {
  for (const example of [
    ...examples,
    { ...examples[0], words: [['あ', 'あ', '']] as (typeof examples)[number]['words'] },
  ]) {
    for (const tempo of [example.bpm, 196]) {
      const song = makePhrase(example, 60, 440, tempo)
      const slots = phraseSlots(song, [0, song.duration])
      const live = liveMora(song.lyrics!.cues, song.duration)!
      const last = slots.at(-1)!
      const step = (60 * example.beats) / tempo
      assert.ok(slots.every((q) => Math.abs(q.range[1] - q.range[0] - step) < 1e-7))
      assert.ok(Math.abs(song.duration - last.range[1] - 0.32) < 1e-7)
      assert.equal(live.at(-1)!.until, last.range[1])
      const replay = moraPlayback(slots, last, [0, song.duration], song.guide)
      assert.deepEqual(replay?.clip, last.range)
      for (const [i, q] of slots.entries()) {
        const { range, context } = moraLoop(live, i, song.duration)!
        assert.ok(range[0] <= q.range[0] && range[1] >= q.range[1] - 1e-7 && range[1] <= song.duration)
        assert.equal(context, slots.length > 1 && (q.m.kind === 'stop' || step < 0.25 - 1e-6))
        if (context) assert.ok(range[1] - range[0] >= 0.25 - 1e-7)
      }
    }
  }
  // A malformed pair of very close marks surrounded by a long rest cannot
  // send context expansion to an unrelated word on the other side of it.
  const pair = [0, 4, 4.01, 4.02, 10].map((t) => ({ t, text: 'あ', until: t + 0.01 }))
  assert.deepEqual(moraLoop(pair, 1, 12), { range: [4, 4.25], context: true })
})
test('Japanese multi-mora acoustic alignment retains missing nuclei and exact onset positions', () => {
  const p = dictionSequence(cues, sample.duration)
  assert.equal(p.rows[0].text, 'もっ')
  assert.equal(p.rows[1].text, 'と')
  const d = { vowel: 1.3, evidence: 0.9, phones: 'o' }
  const result = p.collect([null, d])
  assert.equal(result[0]?.vowel, undefined)
  assert.equal(result[0]?.parts?.[2]?.vowel, 1.3)
  const t = track([])
  t.diction = result
  assert.equal(timing(t, cues, 0, true), undefined)
  assert.equal(timing(t, cues, 0, true, undefined, 2)?.delta, 43)
})
test('N008 N033 timing names the actual target and leaves an unanchored interior vowel ungraded', () => {
  const f = { vowel: 0.39, evidence: 0.8, phones: 'a' }
  const t = track([])
  t.diction = [{ ...f, parts: [f, { ...f, vowel: 0.64 }] }]
  const test = (cue: Cue, part = 0, checked = true) => timing(t, [cue], 0, checked, undefined, part)
  const c: Cue = { t: 0.32, text: 'ああ' }
  assert.deepEqual(test(c)?.reference, { source: 'lyric', at: 0.32 })
  assert.equal(test(c, 1)?.delta, undefined)
  const planned = { ...c, marks: [0.32, 0.62], planned: true }
  assert.deepEqual(test(planned, 1)?.reference, { source: 'beat', at: 0.62 })
  assert.equal(test(planned, 1)?.delta, 20)
  assert.equal(test(planned, 1, false)?.delta, undefined)
  assert.equal(test({ ...planned, planned: false })?.reference?.source, 'marked')
  const guided = { ...planned, alignment: { ...f, vowel: 0.41 } }
  assert.deepEqual(test(guided)?.reference, { source: 'aligned', at: 0.41 })
  assert.equal(test(guided)?.delta, -20)
  assert.equal(test({ ...guided, alignment: { ...f, evidence: 0.149 } })?.reference?.source, 'beat')
  assert.deepEqual(test({ ...guided, vowel: 0.38 })?.reference, { source: 'manual', at: 0.38 })
  const asr = {
    ...c,
    mora: [
      { roman: 'a', offset: 0.02 },
      { roman: 'a', offset: 0.29 },
    ],
  }
  assert.deepEqual(test(asr, 1)?.reference, { source: 'estimated', at: 0.61 })
  assert.equal(test(asr, 1)?.delta, 30)
  assert.equal(test({ ...asr, spoken: 'あい' }, 1)?.delta, undefined)
  assert.equal(test({ ...c, marks: [0.3, 0.6] }, 1)?.delta, undefined)
  t.diction = [{ ...f, vowel: Number.NaN }]
  assert.equal(test(c), undefined)
})
test('N033 N142 alternate pronunciation, stable melody, unscored speech', () => {
  const c = { ...cues[0], allowed: 'もと' }
  const alt = substitution(c, 'もた')
  assert.equal(alt?.allowed, 'もと')
  assert.equal(alt?.spoken, 'もた')
  assert.equal(c.text, 'もっと')
  for (const root of [57, 60]) {
    const a = oneTone(sample, [0, sample.duration], root, 440, cues)!
    const b: Song = oneTone(sample, [0, sample.duration], root, 440, [alt!, ...cues.slice(1)])!
    assert.deepEqual(a.guide?.samples, b.guide?.samples)
  }
  const g = tones([60])
  assert.equal(
    evaluate(g, g, [0, 1.6], { ...conditions(), intent: '낭독 재현' }).summary.assessment?.pass,
    undefined,
  )
})
test('N034 spaced blanks rotate through every item and freeze for shared assignments', () => {
  for (const n of [1, 3, 4, 17]) {
    assert.equal(new Set([0, 1, 2].flatMap((i) => blanks(n, i))).size, n)
    assert.deepEqual(blanks(n, 1, [], 'task'), blanks(n, 23, [2], 'task'))
  }
  assert.ok(blanks(8, 1, [2]).includes(2))
})
test('N035 N036 identical words have separate times, half beat follows speed', () => {
  assert.deepEqual(
    timedLyrics('[00:01.00][00:07.00]空へ|そらえ|하늘로', 8).map((q) => [q.t, q.meaning]),
    [
      [1, '하늘로'],
      [7, '하늘로'],
    ],
  )
  assert.equal(cueLead(0.5, 120, 1), 0.25)
  assert.equal(cueLead(0.5, 120, 0.5), 0.5)
  assert.equal(cueLead(0.5, 120, 1.25), 0.2)
})
test('N037 split Japanese and English, locked reading cannot be replaced by recognition', () => {
  const x = partitionWord([{ t: 0, text: '星 Love' }], 0, 0.75, '星', 'Love', 2)!
  const next = rephrase(x, 1, { locked: true, lang: 'en', ipa: 'lʌv' })
  const y = mergeLine(
    next,
    [0, 2],
    [
      { t: 0, text: 'ほし' },
      { t: 0.75, text: 'らぶ' },
    ],
  )
  assert.equal(y[1].ipa, 'lʌv')
  assert.equal(y[1].t, 0.75)
  assert.equal(partitionWord(y, 1, 1, 'L', 'ove', 2), undefined)
})
test('N038 N039 word accent and pitch are independent, melisma and vowel stability', () => {
  const c = rephrase(cues, 0, {
    accent: 'LHH',
    stress: true,
    melisma: [0.32, 0.42, 0.52, 0.62],
    vowel: 0.36,
    turns: [0.81],
    coda: 1.1,
  })[0]
  assert.equal(c.stress, true)
  assert.equal(c.accent, 'LHH')
  assert.equal(reading(c).m.length, 3)
  assert.deepEqual(vowelSpan(c, 1.4), [0.39, 0.78])
  assert.equal(beatLocation(undefined, 0.5, 120, 1)?.beat, 2)
})
test('N040 authorized counts cannot mask a missing required word', () => {
  const a: Cue[] = [
    { t: 0, text: 'お', repeat: [2, 3] },
    { t: 1, text: 'きみ' },
    { t: 2, text: 'ね', adlib: true },
  ]
  for (const n of [2, 3]) {
    const b = [{ t: 0, text: 'お'.repeat(n) }]
    assert.equal(wordDifferences(a, b).length, 2)
    assert.deepEqual(wordDifferences(a, [...b, a[1]]), [])
    assert.ok(wordDifferences(a, [{ t: 0, text: 'お' }, a[1]]).length)
  }
})
test('N041 equalized audio and silent refusal', () => {
  const a = new Float32Array(SR).fill(0.2),
    b = a.map((x) => x * 0.25)
  assert.deepEqual(clipLevel(a), clipLevel(b))
  assert.equal(clipLevel(new Float32Array(2048)), undefined)
})
test('N042 only confirmed onsets count and note ornaments do not create more morae', () => {
  for (const n of [4, 8]) {
    const c: Cue = {
      text: 'か'.repeat(n),
      t: 0,
      marks: Array.from({ length: n }, (_, i) => i / n),
      melisma: [0.04, 0.12, 0.26, 0.33],
    }
    const g: Song = { duration: 1, kind: 'x', name: 'n', lyrics: { language: 'ja', cues: [c] } }
    assert.equal(denseMora(phraseSlots(g, [0, 1]))?.rate, n)
    delete c.marks
    assert.equal(denseMora(phraseSlots(g, [0, 1])), undefined)
  }
})
test('N123 direct ID, problem search, alternate scripts, spaces and jamo', () => {
  assert.equal(activities.length, 146)
  for (const a of activities) {
    assert.equal(discover(a.id)[0].id, a.id)
    assert.ok(a.text.split('|').every(Boolean))
  }
  for (const [x, id] of [
    ['삑사리', 'N064'],
    ['가사 까먹음', 'N034'],
    ['박자 밀림', 'N077'],
    ['내키', 'N025'],
    ['ㅃㅅㄹ', 'N064'],
    ['ㄱㅅ ㄲㅁㅇ', 'N034'],
    ['ㄴㅋ', 'N025'],
    ['ｵﾌﾗｲﾝ', 'N128'],
    ['リズムが遅れる', 'N077'],
    ['自分のキー', 'N025'],
    ['がいどなし', 'N017'],
    ['ふりがな', 'JP'],
    ['しゃくり', 'N043'],
    ['샤쿠리', 'N043'],
    ['가사빈칸', 'N034'],
  ]) {
    assert.equal(discover(x)[0]?.id, id, x)
  }
  assert.deepEqual(
    symptoms('후렴만 가면 자꾸 처져요').map((d) => d.issue),
    ['pitch', 'rhythm'],
  )
  assert.equal(discover('ㅂㅈㅁㄹ')[0].id, 'N077')
  assert.deepEqual(
    symptoms('계속 처집니다').map((d) => d.issue),
    ['pitch', 'rhythm'],
  )
  assert.equal(symptoms('ㅃ ㅅ ㄹ').length, 1)
})
test('N124 timed lyric import respects timestamps, spelling and meaning', () => {
  const a = timedLyrics('[offset:100]\n[00:01.00]風|かぜ|바람', 3)
  assert.deepEqual(a, [{ t: 1.1, text: 'かぜ', original: '風', kana: 'かぜ', meaning: '바람' }])
  assert.throws(() => timedLyrics('[00:10]字', 5))
})

import {
  requestedPhrase,
  recordedPart,
  contextWindow,
  moraPlayback,
  moraReview,
  slowerPhrase,
  japaneseCue,
} from '../src/coach/next/jpReview.ts'
import { slotID } from '../src/coach/next/mora.ts'
import { heardPhrase, type Feedback } from '../src/coach/next/earReview.ts'
test('JP title and local aliases point to the same original without interpreting ordinary piano note names', () => {
  originals.forEach(([jp, ko], i) => {
    for (const name of [jp, ...ko.split(' ')]) assert.equal(requestedPhrase(name), i)
  })
  assert.equal(requestedPhrase('っ'), -1)
  assert.equal(requestedPhrase('JP'), -1)
  assert.equal(requestedPhrase('스토푸리'), -1)
  assert.ok(!japaneseCue({ t: 0, text: 'C4' }))
  assert.ok(!japaneseCue({ t: 0, text: 'C4', lang: 'other' }))
  assert.ok(japaneseCue({ t: 0, text: 'あ' }))
  assert.ok(japaneseCue({ t: 0, text: '手' }))
})
test('JP slow preview preserves the root, original and position, and never substitutes an edited take', () => {
  const song = makePhrase(examples[10], 63, 442, 154)
  const slots = phraseSlots(song, [0, song.duration])
  const q = slots[2]
  assert.deepEqual(slowerPhrase(song, 442, 0, 1, q), {
    index: 10,
    root: 63,
    bpm: 120,
    from: 154,
    slot: slotID(q),
  })
  assert.equal(slowerPhrase(song, 442, 0, 1, slots[1]), undefined)
  assert.equal(slowerPhrase(song, 440, 0, 1, q), undefined)
  assert.equal(slowerPhrase(song, 442, 1, 1, q), undefined)
  assert.equal(slowerPhrase(song, 442, 0, 1.1, q), undefined)
  assert.equal(slowerPhrase({ ...song, uid: 'own' }, 442, 0, 1, q), undefined)
  assert.equal(slowerPhrase(song, 442, 0, 1, { ...q, origin: 'draft' }), undefined)
  const slower = makePhrase(examples[10], 63, 442, 120)
  assert.equal(slowerPhrase(slower, 442, 0, 1, phraseSlots(slower, [0, slower.duration])[2]), undefined)
  song.lyrics!.cues.at(-1)!.meaning = 'edited'
  assert.equal(slowerPhrase(song, 442, 0, 1, q), undefined)
})

test('JP keeps local short sounds and insufficient phrase coverage separate from incorrect pitches', () => {
  const song = makePhrase(examples[10], 60, 440, 154)
  const span: [number, number] = [0, song.duration]
  const slots = phraseSlots(song, span)
  const guide = song.guide!.frames
  const goals = passages(guide, span)
  const summary = take('threshold', { ...conditions(span), bpm: 154, checked: false })
  const check = (budget: number[]) => {
    // Keep the pitch and timeline intact. Independently control how many
    // frames per target pass the confidence gate.
    const voice = guide.map((frame) => {
      const i = goals.findIndex((n) => n.start <= frame.t && frame.t < n.end)
      if (i < 0 || !voiced(frame)) return frame
      const confidence = budget[i]-- > 0 ? 0.95 : 0.1
      return { ...frame, confidence }
    })
    const { stats } = evaluate(voice, guide, span, summary.conditions)
    const { notes, hold } = heardPhrase({ ...song, student: track(voice) }, summary, span)
    const result = moraReview(slots, notes)
    assert.equal(notes.length, 10)
    assert.equal(result.pitch + result.held, 10)
    assert.equal(result.holds.size, result.held)
    assert.equal(result.faults.length, 0)
    assert.equal(result.hits.size, 0)
    assert.equal(result.holds.has(slotID(slots[1])), false) // っ
    return { stats, result, hold, notes }
  }
  const oneShort = check([4, 8, 8, 8, 8, 8, 8, 8, 8, 8])
  assert.equal(oneShort.hold, undefined)
  assert.equal(oneShort.result.pitch, 9)
  assert.equal(oneShort.result.holds.get(slotID(slots[0]))?.[0].holdReason, 'short')
  assert.equal(check([5, 8, 8, 8, 8, 8, 8, 8, 8, 8]).result.pitch, 10)

  // Even with enough frames in each note, the whole take must clear 55%.
  const sparse = check([6, 7, 6, 7, 6, 7, 6, 7, 6, 6])
  assert.deepEqual([sparse.stats.total, sparse.stats.targets], [64, 118])
  assert.equal(sparse.stats.match, null)
  assert.equal(sparse.result.held, 10)
  assert.deepEqual(sparse.hold, { kind: 'coverage', paired: 64, targets: 118, required: 65 })
  assert.ok(sparse.notes.every((x) => x.holdReason === 'coverage'))
  const both = check([4, 7, 6, 7, 6, 7, 6, 7, 6, 6])
  assert.equal(both.notes[0].holdReason, 'short')
  assert.deepEqual(both.hold, { kind: 'coverage', paired: 62, targets: 118, required: 65 })
  const enough = check([6, 7, 6, 7, 6, 7, 6, 7, 6, 7])
  assert.deepEqual([enough.stats.total, enough.stats.targets], [65, 118])
  assert.equal(enough.result.pitch, 10)
  assert.equal(enough.hold, undefined)
})
test('JP N001 N131 eligibility counts use exact simultaneous frames even around rounded percentages', () => {
  for (let n = 1; n <= 60000; n++) {
    const required = requiredPitchPairs(n)
    const before = required - 1
    assert.ok(before < 5 || 100 * before < 55 * n)
    assert.ok(required >= 5 && 100 * required >= 55 * n)
  }
  assert.equal(requiredPitchPairs(2), 5)
  assert.equal(requiredPitchPairs(118), 65)
  assert.equal(requiredPitchPairs(200), 110)
})

test('JP replay keeps mora boundaries, only matches confirmed pitched targets, limits review to recorded samples', () => {
  const all = phraseSlots(sample, [0, sample.duration])
  const target = all[2].range
  const ok: Feedback = {
    range: all[3].range,
    syllable: '',
    index: 1,
    target,
    fault: true,
    missing: false,
    unchecked: true,
    delta: 60,
  }
  const notes = [
    ok,
    { ...ok, target: all[1].range },
    { ...ok, target: all[3].range, missing: true, fault: false },
    { ...ok, target: all[4].range, fault: false },
  ]
  const out = moraReview(all, notes)
  assert.equal(all[1].m.kind, 'stop')
  assert.deepEqual([...out.hits.keys()], [slotID(all[2])])
  assert.equal(out.held, 1)
  assert.deepEqual([...out.holds.keys()], [slotID(all[3])])
  const lost = { ...ok, missing: true, delta: undefined, fault: false, holdReason: 'short' as const }
  assert.equal(moraReview(all, [lost]).holds.get(slotID(all[2]))?.[0]?.holdReason, 'short')
  assert.equal(moraReview(all, [{ ...lost, target: all[1].range }]).holds.size, 0)
  assert.equal(moraReview(all, [{ ...lost, target: undefined }]).holds.size, 0)
  assert.equal(
    moraReview(
      all.map((q) => ({ ...q, origin: 'draft' })),
      [lost],
    ).holds.size,
    0,
  )
  assert.equal(
    moraReview(all, [{ ...lost, target: [all[2].range[1] - 0.04, all[2].range[1] + 0.04] }]).holds.size,
    0,
  )
  assert.equal(moraReview(all, [{ ...ok, fault: false }]).holds.size, 0)
  assert.equal(out.faults.length, 2)
  assert.equal(out.pitch, 3)
  assert.equal(out.partial, 3)
  assert.equal(out.complete, 0)
  assert.equal(out.rhythm, 0)
  const unknown = moraReview(all, [{ ...ok, delta: undefined, fault: false }])
  assert.deepEqual([unknown.complete, unknown.partial, unknown.held], [0, 0, 1])
  const free = moraReview(all, [{ ...ok, entry: 0, delta: undefined, unchecked: false, fault: false }])
  assert.deepEqual([free.pitch, free.rhythm, free.complete, free.held], [0, 1, 1, 0])
  assert.equal(
    moraReview(
      all.map((q) => ({ ...q, origin: 'draft' })),
      notes,
    ).hits.size,
    0,
  )
  const overlap = all[3].range[0]
  assert.equal(moraReview(all, [{ ...ok, target: [overlap - 0.07, overlap + 0.07] }]).hits.size, 0)
  const range = contextWindow(all, all[2], [all[0].range[0], sample.duration])
  assert.ok(range[0] < target[0] && range[1] > target[1] && range[1] < sample.duration)
  const take = { start: 1, frames: [], samples: new Float32Array(SR) }
  assert.deepEqual(recordedPart([0, 4], take), [1, 2])
  assert.deepEqual(recordedPart([1.2, 4], take), [1.2, 2])
  assert.equal(recordedPart([0, 0.6], take), undefined)
})
test('N033 N142 selected mora and reading metadata remain local. No target match for speech and rhythm-only takes', () => {
  const word = { ...cues[1], readingKo: 'x' }
  const text = replaceMora(word, 0, 'きゃ')
  const other = substitution(word, text)
  assert.equal(other?.readingKo, undefined)
  assert.equal(reading(other!).m.length, reading(word).m.length)
  assert.equal(word.readingKo, 'x')
  const g = tones([60])
  for (const intent of ['낭독 재현', '리듬만']) {
    const x = evaluate(g, g, [0, 1.6], { ...conditions(), intent })
    assert.equal(x.stats.match, null)
    assert.equal(x.stats.error, null)
    if (intent === '낭독 재현') assert.equal(x.summary.targets, 0)
  }
})
test('N037 split preserves a later locked word and its original voice timing', () => {
  const reference = cues.map((x, i) => ({ ...x, locked: i === 1 }))
  const data = reference.map((x) => ({ phones: 'a', vowel: x.t, evidence: 0.9 }))
  const split = partitionWord(reference, 0, 0.9, 'も', 'っと', sample.duration)!
  assert.deepEqual(cueMatches(reference, split), [-1, -1, 1, 2])
  const kept = keepDiction(reference, split, data)!
  assert.deepEqual(kept, [null, null, data[1], data[2]])
  assert.equal(kept[2], data[1])
  const shifted = split.map((x, i) => (i === 3 ? { ...x, t: x.t + 0.1 } : x))
  assert.deepEqual(cueMatches(reference, shifted), [-1, -1, -1, -1])
})
test('N041 new word reviews have both sides and stop after a different word is recognized', () => {
  const now = Date.now()
  const model = (tag: string, id: string, text: string): LogItem => ({
    tag,
    id,
    tool: 'N041',
    author: id,
    text,
    at: now,
    tempo: 1,
    key: 0,
    range: [0, 1],
  })
  const a = model('A', 'one', 'あ'),
    b = model('B', 'two', 'い'),
    c = model('A', 'three', 'ああ')
  const missed = { ...model('?', 'wrong', ''), done: false, due: daysAfter(now, 1), link: 'one' }
  const pool = [a, b, c]
  assert.deepEqual(contrastPool(pool, [missed], true, now).pool, [])
  assert.deepEqual(contrastPool([a, b], [missed], true, daysAfter(now, 1)).pool, [])
  assert.deepEqual(contrastPool(pool, [missed], true, daysAfter(now, 1)).pool, [b, c])
  assert.equal(
    randomContrast(pool, missed, () => 0),
    c,
  )
  assert.equal(
    randomContrast(pool, missed, () => 0.8),
    b,
  )
  assert.equal(heardWord(' アア。'), heardWord(c.text))
  const hit = { ...missed, link: 'three', at: daysAfter(now, 1), done: true }
  assert.deepEqual(contrastPool(pool, [hit, missed], true, daysAfter(now, 2)).pool, [])
})

test('JP playback brackets a closure but preserves the exact selected question and hard clip boundaries', () => {
  const all = phraseSlots(sample, [0, sample.duration]),
    stop = all[1],
    v = sample.guide!
  const out = moraPlayback(all, stop, [0, sample.duration], v)!
  assert.ok(out.wider)
  assert.deepEqual(out.guide, [all[0].range[0], all[2].range[1]])
  assert.deepEqual(out.replay, out.guide)
  assert.deepEqual(out.clip, stop.range)
  assert.ok(
    v.samples
      .slice(Math.ceil(out.guide![0] * SR), Math.floor(stop.range[0] * SR))
      .some((x) => Math.abs(x) > 0.01),
  )
  assert.ok(
    v.samples
      .slice(Math.ceil(stop.range[1] * SR), Math.floor(out.guide![1] * SR))
      .some((x) => Math.abs(x) > 0.01),
  )
  assert.equal(moraPlayback(all, stop, stop.range, v)?.guide, undefined)
  const partial: [number, number] = [stop.range[0] + 0.07, stop.range[1] + 0.12]
  assert.deepEqual(moraPlayback(all, stop, partial, v)?.clip, [partial[0], stop.range[1]])
  assert.deepEqual(moraPlayback(all, stop, partial, v)?.replay, partial)
  assert.equal(moraPlayback(all, stop, all[0].range, v), undefined)
  assert.equal(
    moraPlayback(all, stop, [0, sample.duration], { ...v, start: all[2].range[0] })?.replay,
    undefined,
  )
  assert.deepEqual(moraPlayback(all, all[2], [0, sample.duration], v)?.guide, all[2].range)
})

test('N037 stale labels, allowed readings and same-size timings cannot follow changed kana', () => {
  const original: Cue = {
    t: 0.2,
    text: '카나',
    mora: [
      { roman: 'ka', offset: 0 },
      { roman: 'na', offset: 0.25 },
    ],
    readingKo: '카나',
    allowed: 'かな',
  }
  const unchanged = editReading(original, { original: 'カナ', kana: '', spoken: '' })
  assert.deepEqual(unchanged.mora, original.mora)
  assert.equal(unchanged.readingKo, '카나')
  const spoken = { ...unchanged, spoken: 'かな' }
  assert.deepEqual(liveMora([spoken], 1), [
    { t: 0.2, text: 'か' },
    { t: 0.45, text: 'な' },
  ])
  assert.equal(reading(spoken).m[1].offset, 0.25)
  const replacement = editReading(
    { ...original, marks: [0.2, 0.45], planned: true, plannedEnd: 0.7 },
    { original: 'あい', kana: '', spoken: '' },
  )
  assert.equal(reading(replacement).kana, 'あい')
  for (const key of ['mora', 'readingKo', 'allowed', 'marks', 'planned', 'plannedEnd'] as const)
    assert.equal(replacement[key], undefined)
  // Imported data might contain the old count of model frames.
  const mismatched = { ...original, spoken: 'あい' }
  assert.equal(liveMora([mismatched], 1), undefined)
  assert.ok(reading(mismatched).m.every((x) => x.offset === undefined))
  assert.equal(original.mora?.[1].offset, 0.25)
})

test('N008 N033 N037 N142 Japanese vowel targets use the sung kana, independent of the Hangul display', () => {
  const model = new Set(
    readFileSync('public/models/zipa.txt', 'utf8')
      .trim()
      .split('\n')
      .map((x) => x.split(' ')[0]),
  )
  const japanese: Cue = { t: 0, text: '表記', lang: 'ja', kana: 'は', spoken: 'わ', readingKo: '표시' }
  const a = targets([japanese], 0, 1)
  assert.deepEqual(a, targets([{ ...japanese, readingKo: '이' }], 0, 1))
  assert.ok(a.find((x) => x.kind === 'consonant')?.letters.includes('w'))
  const dictation = (kana: string) => targets([{ ...japanese, spoken: kana }], 0, 1)
  for (const [kana, c, v] of [
    ['つ', 's', 'ɯ'],
    ['ふ', 'ɸ', 'ɯ'],
    ['ひ', 'ç', 'i'],
    ['や', 'j', 'a'],
    ['し', 'ɕ', 'i'],
    ['くぁ', 'k', 'a'],
    ['りゃ', 'ɾ', 'a'],
  ]) {
    const labels = dictation(kana)
    assert.ok(labels.find((x) => x.kind === 'consonant')?.letters.includes(c), kana)
    assert.ok(labels.find((x) => x.kind === 'vowel')?.letters.includes(v), kana)
  }
  for (const e of examples) {
    const song = makePhrase(e, 60, 440),
      cues = song.lyrics!.cues
    const source = JSON.stringify(cues)
    const plan = dictionSequence(cues, song.duration)
    const labels = targets(plan.rows, 0, song.duration)
    const sounds = phraseSlots(song, [0, song.duration]).map((x) => x.m)
    assert.equal(
      labels.filter((v) => v.kind === 'vowel').length,
      sounds.filter((m) => m.vowel && m.kind !== 'long').length,
      e.name,
    )
    assert.equal(
      labels.filter((v) => v.kind === 'coda').length,
      sounds.filter((m) => ['stop', 'nasal'].includes(m.kind)).length,
      e.name,
    )
    for (const v of labels)
      assert.ok(
        [...v.letters].some((ch) => model.has(ch)),
        v.letters,
      )
    const heard = plan.collect(plan.rows.map((x) => ({ evidence: 0.9, phones: '', vowel: x.t })))
    assert.equal(detectedVowels(heard), labels.filter((v) => v.kind === 'vowel').length, e.name)
    assert.equal(JSON.stringify(cues), source)
  }
  const changed: Cue = {
    t: 0,
    text: '',
    kana: 'かめ',
    mora: [
      { roman: 'ka', offset: 0 },
      { roman: 'mi', offset: 0.4 },
    ],
  }
  const stale = dictionSequence([changed], 1)
  assert.deepEqual(targets(stale.rows, 0, 1), [])
  assert.deepEqual(dictation('っ'), [])
  assert.deepEqual(dictation('ん'), [])
  assert.deepEqual(dictation('ー'), [])
  assert.equal(
    detectedVowels([
      null,
      { phones: '', evidence: 0.5, parts: [null, { phones: 'i', evidence: 0.5, vowel: 0 }] },
    ]),
    1,
  )
})
