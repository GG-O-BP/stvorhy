import { savedTools } from './next/backupScope.ts'
import { saveSong, removeSong, type SongInfo, type Original, type SongBackground } from '../library.ts'
import { mergeSubmission, mergeReply } from './next/lessonFlow.ts'
import { validSnippet } from './next/assignment.ts'
import { validStage } from './next/stage.ts'
import { ui, term, notice } from '../i18n/index.ts'
import { matchingTake, receiptOf, submittedTake, retainSubmissions } from './submissions.ts'
import { validTools, validCriteria, validSetup } from './tools/validate.ts'
import { validMap } from './followMap.ts'
import { validSpeech } from './acoustics.ts'
import { validEar } from './ear.ts'
import { validStudy } from './study.ts'
import { validCourse } from './course.ts'
import { buildSight } from './sight.ts'
import { template } from './book.ts'
import { beatMap } from './meter.ts'
import { checkGrid } from './textgrid.ts'
import { validPaper } from './page.ts'
import { checkScore } from './score.ts'
import { read, readAsset, restoreEntries, undoRestore, type Entry, type Summary } from '../history.ts'
import { type Song, type Track, type Segment } from '../audio/core.ts'
import { type Book, blank, type Material, isModel, storageKey, genres } from './book.ts'
import type { Session } from './session.ts'
import { saveFile } from '../audio/io.ts'

export type Archive = {
  version: 1
  mode: '백업' | '과제' | '제출' | '교재' | '피드백'
  response?: { id: string; type: 'audio' | 'video' }
  feedback?: {
    parent?: string
    revision?: number
    id: string
    task: string
    source: string
    receipt: string
    reply: string
    at: number
  }
  book: Book
  entries: Entry[]
  media?: [string, unknown][]
  assets: [string, Material | Blob][]
}
export type Selection = {
  takes: string[]
  lessons: boolean
  privateNotes: boolean
  notes?: boolean
  audio: boolean
  video: boolean
  attachment?: File
}
const limit = 512 * 1024 * 1024
const encoder = new TextEncoder()
const invalid = () => Error('파일의 형식, 크기 또는 참조를 확인하세요.')
// Binary buffers remain binary. Hash the complete manifest and payload before trusting offsets.
export async function pack(data: Archive) {
  const buffers: (Blob | Float32Array<ArrayBuffer>)[] = []
  let size = 0
  const manifest = encoder.encode(
    JSON.stringify(data, (_, v) => {
      if (!(v instanceof Float32Array || v instanceof Blob)) return v
      const offset = size
      const bytes = v instanceof Blob ? v.size : v.byteLength
      buffers.push(v as Blob | Float32Array<ArrayBuffer>)
      size += bytes
      if (size > limit) throw Error('녹음을 더 적게 선택하세요. 백업 한도는 512MB입니다.')
      return { binary: offset, bytes, type: v instanceof Blob ? v.type : 'pcm' }
    }),
  )
  if (size + manifest.length + 36 > limit) throw invalid()
  const result = new Uint8Array(36 + manifest.length + size)
  new DataView(result.buffer).setUint32(32, manifest.length)
  result.set(manifest, 36)
  let offset = 36 + manifest.length
  for (const b of buffers) {
    const bytes =
      b instanceof Blob
        ? new Uint8Array(await b.arrayBuffer())
        : new Uint8Array(b.buffer, b.byteOffset, b.byteLength)
    result.set(bytes, offset)
    offset += bytes.length
  }
  result.set(new Uint8Array(await crypto.subtle.digest('SHA-256', result.subarray(32))))
  return result
}
function range(v: Segment) {
  return (
    Array.isArray(v) &&
    v.length === 2 &&
    v.every(Number.isFinite) &&
    v[0] >= 0 &&
    v[1] >= v[0] &&
    v[1] < 86400
  )
}
const str = (v: unknown) => typeof v === 'string'
function checkDiction(d?: import('../audio/articulation.ts').Diction | null) {
  return (
    d == null ||
    (str(d.phones) &&
      (d.parts == null ||
        (Array.isArray(d.parts) &&
          d.parts.length <= 10000 &&
          d.parts.every(
            (p) =>
              p == null ||
              (str(p.phones) &&
                Number.isFinite(p.evidence) &&
                [p.vowel, p.consonant, p.coda].every((x) => x == null || Number.isFinite(x))),
          ))) &&
      Number.isFinite(d.evidence) &&
      [d.vowel, d.consonant, d.coda].every((x) => x == null || Number.isFinite(x)))
  )
}
export function validSong(s: Song) {
  const ref = s?.reference,
    groove = s?.groove
  const track = (t?: Track) =>
    !t ||
    (t.samples instanceof Float32Array &&
      Number.isFinite(t.start) &&
      t.start >= 0 &&
      Array.isArray(t.frames) &&
      t.frames.every((f) => [f.t, f.hz, f.level, f.peak].every(Number.isFinite)) &&
      (t.effectReturn == null ||
        (t.effectReturn instanceof Float32Array && t.effectReturn.length === t.samples.length)) &&
      (!t.preRoll || t.preRoll instanceof Float32Array) &&
      (!t.originalFrames ||
        (Array.isArray(t.originalFrames) &&
          t.originalFrames.every((f) => [f.t, f.hz, f.level, f.peak].every(Number.isFinite)))) &&
      (!t.priorFrames ||
        (Array.isArray(t.priorFrames) &&
          t.priorFrames.every((f) => [f.t, f.hz, f.level, f.peak].every(Number.isFinite)))) &&
      (!t.diction || (Array.isArray(t.diction) && t.diction.every(checkDiction))) &&
      (!t.pitch ||
        (t.pitch.hz instanceof Float32Array &&
          t.pitch.confidence instanceof Float32Array &&
          (t.pitch.confidence.length === 0 || t.pitch.hz.length === t.pitch.confidence.length))))
  return (
    s &&
    (!s.catalog || (typeof s.catalog === 'object' && Object.values(s.catalog).every(str))) &&
    str(s.name) &&
    str(s.kind) &&
    (s.bedName == null || str(s.bedName)) &&
    (s.backingVocals == null || s.backingVocals instanceof Float32Array) &&
    (!ref ||
      ([ref.onsets, ref.attack, ref.chroma].every((v) => v instanceof Float32Array) &&
        [ref.samples, ref.leadingZeros, ref.tuning, ref.concentration].every(Number.isFinite))) &&
    (!groove ||
      (str(groove.text) &&
        Array.isArray(groove.pattern) &&
        groove.pattern.every(Number.isFinite) &&
        [groove.bpm, groove.swing, groove.late, groove.root].every(Number.isFinite))) &&
    (!s.pulse || !!beatMap(s.pulse)) &&
    (!s.sheet || !!checkScore(s.sheet)) &&
    (!s.follow || validMap(s.follow)) &&
    Number.isFinite(s.duration) &&
    s.duration > 0 &&
    s.duration < 86400 &&
    track(s.student) &&
    (!s.student?.parts ||
      (s.student.parts.length <= 5 && s.student.parts.every((p) => p && !p.parts && track(p)))) &&
    track(s.guide) &&
    track(s.duet) &&
    (!s.duet ||
      (s.duet.start === s.guide?.start &&
        s.duet.samples.length === s.guide.samples.length &&
        s.duet.frames.length === s.guide.frames.length)) &&
    (s.bgv == null || (s.bgv instanceof Float32Array && s.bgv.length === s.guide?.samples.length)) &&
    (s.wetGuide == null ||
      (s.wetGuide instanceof Float32Array && s.wetGuide.length === s.guide?.samples.length)) &&
    (!s.backing || s.backing instanceof Float32Array) &&
    (!s.lyrics ||
      (Array.isArray(s.lyrics.cues) &&
        s.lyrics.cues.every(
          (v) =>
            str(v.text) &&
            (v.locked == null || typeof v.locked === 'boolean') &&
            (!v.melisma || (Array.isArray(v.melisma) && v.melisma.every(Number.isFinite))) &&
            Number.isFinite(v.t) &&
            (v.planned == null || typeof v.planned === 'boolean') &&
            (v.plannedEnd == null || (Number.isFinite(v.plannedEnd) && v.plannedEnd > v.t)) &&
            (v.stress == null || typeof v.stress === 'boolean') &&
            (v.strongBeat == null || typeof v.strongBeat === 'boolean') &&
            (v.response == null || typeof v.response === 'boolean') &&
            (v.repeat == null ||
              (Array.isArray(v.repeat) &&
                v.repeat.length === 2 &&
                v.repeat.every(Number.isInteger) &&
                v.repeat[0] >= 0 &&
                v.repeat[0] <= v.repeat[1] &&
                v.repeat[1] <= 32)) &&
            (v.marks == null ||
              (Array.isArray(v.marks) &&
                v.marks.length <= 10000 &&
                v.marks.every((x, i, a) => Number.isFinite(x) && x >= 0 && (!i || x > a[i - 1])))) &&
            (v.adlib == null || typeof v.adlib === 'boolean') &&
            (v.lang == null || ['ja', 'en', 'other'].includes(v.lang)) &&
            (v.turns == null || (Array.isArray(v.turns) && v.turns.every(Number.isFinite))) &&
            (v.mora == null ||
              (Array.isArray(v.mora) &&
                v.mora.every(
                  (m, i, a) =>
                    m &&
                    str(m.roman) &&
                    /^(?:N|cl|[a-z]{1,6})$/.test(m.roman) &&
                    Number.isFinite(m.offset) &&
                    m.offset >= 0 &&
                    m.offset < 86400 &&
                    (!i || m.offset >= a[i - 1].offset),
                ))) &&
            [
              v.direction,
              v.spoken,
              v.readingKo,
              v.allowed,
              v.kana,
              v.accent,
              v.ipa,
              v.original,
              v.meaning,
              v.diction,
              v.breath,
              v.alternate,
            ].every((x) => x == null || str(x)) &&
            [v.vowel, v.consonant, v.coda].every((x) => x == null || Number.isFinite(x)) &&
            checkDiction(v.alignment),
        )))
  )
}
// The single-file song importer validates each audio snapshot separately.
// Shared index validation must not require keeping every decoded take alive.
export type ArchiveIndex = Omit<Archive, 'entries'> & { entries: Pick<Entry, 'summary'>[] }
export function validate(data: Archive) {
  validateIndex(data)
  for (const { song } of data.entries) if (!validSong(song) || !song.student) throw invalid()
  return data
}
export function validMaterial(v: Material) {
  return v && validSong(v.song) && !v.song.student && validOriginal(v.song, v.raw)
}
export function validateIndex(data: ArchiveIndex) {
  const b = data.book
  if (
    data.version !== 1 ||
    !['백업', '과제', '제출', '교재', '피드백'].includes(data.mode) ||
    !Array.isArray(data.entries) ||
    !Array.isArray(data.assets) ||
    !b
  )
    throw invalid()
  const feedback = data.feedback
  if (data.mode === '피드백') {
    if (
      !feedback ||
      (feedback.parent != null && (!str(feedback.parent) || !feedback.parent.trim())) ||
      (feedback.revision != null && (!Number.isSafeInteger(feedback.revision) || feedback.revision < 1)) ||
      ![feedback.id, feedback.task, feedback.source, feedback.receipt, feedback.reply].every(
        (x) => str(x) && x.trim(),
      ) ||
      !Number.isFinite(feedback.at) ||
      data.entries.length ||
      data.assets.length !== (data.response ? 1 : 0) ||
      b.tasks.length ||
      b.privateNote
    )
      throw invalid()
  } else if (feedback) throw invalid()
  for (const [k, v] of Object.entries(blank())) {
    const actual = b[k as keyof Book]
    if (Array.isArray(v) ? !Array.isArray(actual) : typeof actual !== typeof v) throw invalid()
  }
  if (
    (b.speech && !validSpeech(b.speech)) ||
    !validCourse(b) ||
    !validStudy(b.study) ||
    !validEar(b.ear) ||
    (b.cues &&
      (!Array.isArray(b.cues) ||
        b.cues.some(
          (c) =>
            !str(c.name) ||
            !Array.isArray(c.notes) ||
            c.notes.length < 2 ||
            c.notes.length > 32 ||
            c.notes.some((n) => !Number.isInteger(n) || n < 21 || n > 108),
        ))) ||
    (b.sight &&
      (!str(b.sight.voice) ||
        !Number.isInteger(b.sight.seed) ||
        !Number.isInteger(b.sight.bpm) ||
        !buildSight(b.sight))) ||
    (b.naming != null && (!Number.isInteger(b.naming) || b.naming < 0 || b.naming >= 4)) ||
    (b.examples != null && (!Array.isArray(b.examples) || !b.examples.every(str))) ||
    !Object.hasOwn(genres, b.genre) ||
    !Number.isInteger(b.focus) ||
    b.focus < 0 ||
    b.focus > 7 ||
    b.order.slice().sort().join() !== '0,1,2' ||
    (b.pitchWindow &&
      (!range(b.pitchWindow) ||
        b.pitchWindow[0] < 21 ||
        b.pitchWindow[1] > 108 ||
        b.pitchWindow[1] - b.pitchWindow[0] < 5)) ||
    (b.sweep != null && (!Number.isFinite(b.sweep) || b.sweep < 1 || b.sweep > 35)) ||
    (b.comfort && !range(b.comfort))
  )
    throw invalid()
  if (
    b.voices &&
    (!Array.isArray(b.voices) ||
      b.voices.some(
        (v) =>
          !str(v.name) ||
          !str(v.id) ||
          !str(v.take) ||
          !(v.gain >= 0 && v.gain <= 1) ||
          !(Math.abs(v.shift) <= 5000),
      ))
  )
    throw invalid()
  if (
    b.templates &&
    (!Array.isArray(b.templates) ||
      b.templates.some(
        (t) =>
          ![t.name, t.goal, t.criteria, t.genre, t.intent].every(str) ||
          !Object.hasOwn(genres, t.genre) ||
          !Number.isInteger(t.focus) ||
          t.focus < 0 ||
          t.focus > 7 ||
          !Number.isInteger(t.minutes) ||
          t.minutes < 3 ||
          t.minutes > 120 ||
          !Number.isInteger(t.repeats) ||
          t.repeats < 1 ||
          t.repeats > 12 ||
          !Array.isArray(t.order) ||
          t.order.slice().sort().join() !== '0,1,2',
      ))
  )
    throw invalid()
  if (data.mode === '교재' && (data.entries.length || data.assets.length || b.tasks.length || b.privateNote))
    throw invalid()
  const ids = new Set<string>()
  for (const { summary: r } of data.entries) {
    if (
      !str(r.id) ||
      !str(r.title) ||
      (r.alias != null && !str(r.alias)) ||
      (r.folder != null && !str(r.folder)) ||
      (r.link != null &&
        (![r.link.id, r.link.source, r.link.label].every(str) ||
          !Number.isInteger(r.link.index) ||
          r.link.index < 0)) ||
      !str(r.goal) ||
      !Array.isArray(r.notes) ||
      ids.has(r.id) ||
      !Number.isFinite(r.created) ||
      !Number.isFinite(r.seconds) ||
      (r.conditions && !range(r.conditions.range)) ||
      (r.observation?.issues != null &&
        (!Array.isArray(r.observation.issues) ||
          r.observation.issues.some(
            (x) => !x || !range([x.start, x.end]) || !['pitch', 'rhythm', 'hold'].includes(x.kind),
          ))) ||
      (r.observation?.assessment?.missing != null &&
        (!Array.isArray(r.observation.assessment.missing) ||
          !r.observation.assessment.missing.every(Number.isSafeInteger))) ||
      (r.conditions?.criteria && !validCriteria(r.conditions.criteria, range)) ||
      (r.conditions?.input && !validSetup(r.conditions.input)) ||
      (r.conditions?.speech && !validSpeech(r.conditions.speech)) ||
      r.edits?.some(
        (e) =>
          !range(e.range) ||
          !['제외', '목표음', '내 옥타브', '목표 옥타브', '확인', '보류', '목표 음표', '내 음표'].includes(
            e.action,
          ) ||
          !Number.isFinite(e.value),
      )
    )
      throw invalid()
    ids.add(r.id)
  }
  if (b.voices?.some((v) => !ids.has(v.take) || (v.model && !ids.has(v.model)))) throw invalid()
  const media = new Set<string>()
  for (const [id, v] of data.assets) {
    if (
      !str(id) ||
      media.has(id) ||
      ids.has(id) ||
      !(v instanceof Blob ? /^(audio\/|video\/|application\/pdf)/.test(v.type) : validMaterial(v))
    )
      throw invalid()
    media.add(id)
  }
  if (
    !validTools(b, range, ids, data.mode === '백업', data.media ?? [], validSong) ||
    data.media?.some(([k]) => media.has(k) || ids.has(k))
  )
    throw invalid()
  if (data.response) {
    const r = data.response,
      file = data.assets.find((x) => x[0] === r.id)?.[1]
    if (
      !['제출', '피드백'].includes(data.mode) ||
      !['audio', 'video'].includes(r.type) ||
      !(file instanceof Blob) ||
      !file.type.startsWith(r.type + '/')
    )
      throw invalid()
  }
  if (
    b.journal &&
    (!Array.isArray(b.journal) ||
      b.journal.some(
        (x) =>
          !str(x.date) ||
          !str(x.note) ||
          !str(x.next) ||
          !Number.isFinite(x.minutes) ||
          (x.take && !ids.has(x.take)),
      ))
  )
    throw invalid()
  if (
    b.comps &&
    (!Array.isArray(b.comps) ||
      b.comps.some(
        (x) =>
          !str(x.source) ||
          !Number.isFinite(x.key) ||
          !Number.isFinite(x.tempo) ||
          (x.fade != null &&
            (![x.fade.ms, x.fade.balance, x.fade.margin].every(Number.isFinite) ||
              !Number.isInteger(x.fade.ms) ||
              !Number.isInteger(x.fade.balance) ||
              x.fade.ms < 0 ||
              x.fade.ms > 100 ||
              x.fade.balance < 0 ||
              x.fade.balance > 100 ||
              x.fade.margin < 0.05 ||
              x.fade.margin > 3)) ||
          !Array.isArray(x.cuts) ||
          x.cuts.some(
            (v, i) =>
              !ids.has(v.take) ||
              !range(v.range) ||
              v.range[1] <= v.range[0] ||
              (i > 0 && v.range[0] < x.cuts[i - 1].range[1]),
          ),
      ))
  )
    throw invalid()
  if (
    b.readings &&
    (!Array.isArray(b.readings) ||
      b.readings.some((x) => ![x.id, x.source, x.name, x.mode].every(str) || !media.has(x.id)))
  )
    throw invalid()
  if (b.grids && (!Array.isArray(b.grids) || b.grids.some((x) => !str(x.source) || !checkGrid(x.grid))))
    throw invalid()
  if (!Array.isArray(b.sheets) || b.sheets.some((f) => !validPaper(f) || !media.has(f.id))) throw invalid()
  for (const x of b.sections)
    if (
      x.commands &&
      (!Array.isArray(x.commands) ||
        x.commands.length === 0 ||
        x.commands.at(-1)?.pause ||
        x.commands.some(
          (e, i) =>
            !Number.isInteger(e.at) ||
            e.at < 0 ||
            e.at > 44100 * 86400 ||
            e.at < (i ? x.commands![i - 1].at : 0) ||
            typeof e.pause !== 'boolean' ||
            !Number.isFinite(e.rate) ||
            e.rate < 0.55 ||
            e.rate > 1.4 ||
            !Number.isFinite(e.guide) ||
            e.guide < 0 ||
            e.guide > 2,
        ))
    )
      throw invalid()
  for (const x of b.holds) if (!str(x.source) || !Number.isFinite(x.t)) throw invalid()
  for (const x of [...b.tasks, ...b.sections]) {
    if (
      !str(x.id) ||
      !str(x.source) ||
      !range(x.range) ||
      !x.mix ||
      !(x.tempo > 0 && x.tempo <= 4) ||
      !Number.isFinite(x.key) ||
      (x.backingKey !== undefined && !Number.isInteger(x.backingKey)) ||
      !(x.bpm >= 40 && x.bpm <= 220) ||
      !(x.count >= 0 && x.count <= 8) ||
      ![x.mix.guide, x.mix.backing, x.mix.student, x.mix.reverb ?? 0, x.mix.duet ?? 0, x.mix.bgv ?? 0].every(
        (v) => Number.isFinite(v) && v >= 0 && v <= 4,
      )
    )
      throw invalid()
  }
  for (const x of b.tasks) {
    if (
      !media.has(x.id) ||
      (x.revision != null && (!Number.isSafeInteger(x.revision) || x.revision < 1)) ||
      (x.parent != null && !str(x.parent)) ||
      (x.excerpt != null && !validSnippet(x.excerpt)) ||
      !str(x.goal) ||
      (x.part != null && !str(x.part)) ||
      (x.initialKey != null && !Number.isFinite(x.initialKey)) ||
      (x.initialBed != null && !Number.isFinite(x.initialBed)) ||
      (x.rubric != null &&
        (!Array.isArray(x.rubric) ||
          x.rubric.some(
            (v) => !v || !str(v.goal) || !str(v.criteria) || (v.example && !ids.has(v.example)),
          ))) ||
      (x.attempt != null && !['자유 재시도', '한 번만 확인'].includes(x.attempt)) ||
      (x.aid != null && !['설정 유지', '첫 음만', '시범 전체', '시창', '가사만', '무반주'].includes(x.aid)) ||
      (x.prompt != null && !str(x.prompt)) ||
      (x.origin != null && !str(x.origin)) ||
      (x.clip != null &&
        (!media.has(x.clip.id) || !str(x.clip.name) || !['audio', 'video'].includes(x.clip.type))) ||
      (x.receipt != null && (!str(x.receipt) || !x.receipt.trim())) ||
      (x.submittedAt != null && !Number.isFinite(x.submittedAt)) ||
      (x.answeredAt != null && !Number.isFinite(x.answeredAt)) ||
      (x.question != null && !str(x.question)) ||
      (x.reply != null && !str(x.reply)) ||
      (x.prior != null &&
        (!Array.isArray(x.prior) ||
          x.prior.some(
            (row) =>
              !ids.has(row.take) ||
              !str(row.receipt) ||
              !row.receipt.trim() ||
              !str(row.question) ||
              !Number.isFinite(row.at) ||
              row.receipt === receiptOf(x),
          ) ||
          new Set(x.prior.map((row) => row.receipt)).size !== x.prior.length)) ||
      (x.replies != null &&
        (!Array.isArray(x.replies) ||
          x.replies.some((v) => !str(v.id) || !str(v.receipt) || !str(v.reply) || !Number.isFinite(v.at)))) ||
      !str(x.criteria) ||
      !Number.isInteger(x.repeats) ||
      x.repeats < 1 ||
      x.repeats > 12 ||
      (x.demo && !ids.has(x.demo)) ||
      (x.submission && !ids.has(x.submission))
    )
      throw invalid()
  }
  if (b.sets.some((x) => x.stage != null && !validStage(x.stage))) throw invalid()
  for (const x of [...b.comments, ...b.marks, ...b.sets])
    if (!ids.has(x.take) || !range(x.range)) throw invalid()
  for (const x of b.comments)
    if (
      !str(x.text) ||
      !str(x.author) ||
      (x.media && !media.has(x.id)) ||
      (x.sync != null && !Number.isFinite(x.sync)) ||
      (x.loop && !range(x.loop)) ||
      (x.marks && (!Array.isArray(x.marks) || x.marks.some((m) => !Number.isFinite(m.t) || !str(m.text))))
    )
      throw invalid()
  for (const x of b.marks) if (!Array.isArray(x.grades) || !x.grades.every(str)) throw invalid()
  for (const x of b.patterns)
    if (
      !str(x.name) ||
      !str(x.score) ||
      !str(x.vowel) ||
      ![x.root, x.bpm, x.rounds, x.shift].every(Number.isFinite) ||
      (x.turn != null && (!Number.isInteger(x.turn) || x.turn < 2 || x.turn >= x.rounds)) ||
      (x.rest != null && (!Number.isInteger(x.rest) || x.rest < 0 || x.rest > 60))
    )
      throw invalid()
  if (data.mode === '제출' || data.mode === '과제') {
    const x = b.tasks[0]
    if (
      b.tasks.length !== 1 ||
      b.privateNote ||
      b.comments.length ||
      x.prior?.length ||
      x.reply ||
      x.replies?.length
    )
      throw invalid()
    const expected = data.mode === '제출' ? x.submission : x.demo
    if (data.mode === '제출' && !expected) throw invalid()
    if (data.entries.length !== (expected ? 1 : 0)) throw invalid()
    if (expected) {
      const r = data.entries[0].summary
      if (
        r.id !== expected ||
        r.source !== x.source ||
        r.notes.length ||
        r.profile ||
        r.goal ||
        r.alias ||
        r.folder ||
        (data.mode === '제출' ? !matchingTake(x, r) : !isModel(r))
      )
        throw invalid()
    }
  }
}
export async function unpack(bytes: Uint8Array<ArrayBuffer>) {
  if (bytes.length > limit || bytes.length < 36) throw invalid()
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes.subarray(32)))
  if (!hash.every((n, i) => bytes[i] === n)) throw invalid()
  const start = 36 + new DataView(bytes.buffer, bytes.byteOffset).getUint32(32)
  if (start > bytes.length) throw invalid()
  let pos = start
  const data = JSON.parse(new TextDecoder().decode(bytes.subarray(36, start)), (key, v) => {
    if (['__proto__', 'prototype', 'constructor'].includes(key)) throw invalid()
    if (!v || typeof v !== 'object' || !Object.hasOwn(v, 'binary')) return v
    if (
      v.binary !== pos - start ||
      !Number.isSafeInteger(v.bytes) ||
      v.bytes < 0 ||
      v.bytes > bytes.length - pos
    )
      throw invalid()
    const raw = bytes.slice(pos, pos + v.bytes)
    pos += v.bytes
    if (v.type === 'pcm') return new Float32Array(raw.buffer)
    return new Blob([raw], { type: v.type })
  })
  if (pos !== bytes.length) throw invalid()
  return validate(data)
}
export async function download(
  c: Session,
  sel: Selection,
  mode: Archive['mode'] = '백업',
  taskId?: string,
  collect?: (bytes: Uint8Array<ArrayBuffer>) => Promise<void>,
  split?: { protectedCopy: boolean; build: (data: Archive) => Promise<void> },
) {
  const p = c.profile,
    b = c.book,
    records = c.records
  const task = b.tasks.find((t) => t.id === taskId)
  const ids = new Set(sel.takes)
  if (mode === '백업' && [...ids].some((id) => !records.some((r) => r.id === id)))
    throw Error('선택한 녹음이 변경되었습니다. 다시 선택하세요.')
  let book = blank()
  const shared = mode !== '백업'
  const protectedCopy = split ? split.protectedCopy : !!collect
  if (split && (shared || collect)) throw invalid()
  const notes = !shared && sel.notes !== false
  const file = mode === '피드백' || mode === '제출' ? sel.attachment : undefined
  if (file && (!/^(audio|video)\//.test(file.type) || file.size > 100 * 1024 * 1024))
    throw Error('100MB 이하의 음성 또는 영상만 첨부하세요.')
  const response: Archive['response'] = file
    ? { id: crypto.randomUUID(), type: file.type.startsWith('video/') ? 'video' : 'audio' }
    : undefined
  if (mode === '피드백') {
    if (!task?.submission || !task.reply?.trim()) throw Error('제출본의 답변을 먼저 저장하세요.')
    const receipt = task.receipt ?? task.submission
    const feedback = {
      id: crypto.randomUUID(),
      at: task.answeredAt ?? Date.now(),
      parent: task.parent,
      revision: task.revision,
      receipt,
      task: task.id,
      source: task.source,
      reply: task.reply,
    }
    const bytes = await pack(
      validate({
        version: 1,
        mode,
        book,
        feedback,
        response,
        entries: [],
        assets: file && response ? [[response.id, file]] : [],
      }),
    )
    if (p === c.profile) await saveFile(ui('Stvorhy-피드백.stv'), bytes, 'application/octet-stream')
    return
  }
  if (mode === '교재') {
    ids.clear()
    book.patterns = b.patterns.map(({ score, name, root, bpm, rounds, shift, vowel, rest, turn }) => ({
      turn,
      rest,
      score,
      name,
      root,
      bpm,
      rounds,
      shift,
      vowel,
    }))
    book.templates = b.templates?.map(template)
  } else if (shared) {
    ids.clear()
    if (!task) throw invalid()
    const demo = mode === '과제' ? task.demo : undefined,
      submission = mode === '제출' ? task.submission : undefined
    if (demo) {
      if (!records.some((r) => r.id === demo && r.source === task.source && isModel(r)))
        throw Error('이 과제와 연결된 시범을 확인하세요.')
      ids.add(demo)
    }
    if (mode === '제출') {
      if (!submission || !records.some((r) => r.id === submission && matchingTake(task, r)))
        throw Error('현재 과제에 제출할 녹음을 확인하세요.')
      ids.add(submission!)
    }
    if (mode === '과제' && task.paper)
      book.sheets = b.sheets
        .filter((x) => x.id === task.paper && x.source === task.source)
        .map((x) => ({
          ...x,
          ink: [],
          sharedInk: [...(x.sharedInk ?? []), ...(x.ink ?? [])],
          pins: x.pins?.filter((pin) => pin.action !== '과제' || pin.task === task.id),
        }))
    book.tasks = [
      {
        ...task,
        rubric: task.rubric?.map((v) => ({ ...v, example: v.example === demo ? demo : undefined })),
        paper: book.sheets[0]?.id,
        clip: mode === '과제' ? task.clip : undefined,
        demo,
        submission,
        replies: undefined,
        prior: undefined,
        answeredAt: undefined,
        submittedAt: submission ? task.submittedAt : undefined,
        receipt: submission ? (task.receipt ?? submission) : undefined,
        question: submission ? task.question : undefined,
        reply: undefined,
      },
    ]
  } else {
    const include = (x: { take: string }) => ids.has(x.take)
    const logs = savedTools(b, sel, protectedCopy)
    const setup = sel.privateNotes ? b.inputSetup : undefined
    book = {
      ...b,
      entries: logs,
      inputSetup: setup && {
        ...setup,
        room: logs?.some((e) => e.tool === 'N126' && e.id === setup.room && e.media) ? setup.room : undefined,
      },
      limits: undefined,
      privateNote: sel.privateNotes ? b.privateNote : '',
      teacher: false,
      pedal: '',
      pinned: ids.has(b.pinned) ? b.pinned : '',
      tasks: sel.lessons
        ? b.tasks.map((t) => ({
            ...retainSubmissions(t, (id) => ids.has(id)),
            rubric: t.rubric?.map((v) => ({
              ...v,
              example: v.example && ids.has(v.example) ? v.example : undefined,
            })),
            clip: t.clip && (t.clip.type === 'video' ? sel.video : sel.audio) ? t.clip : undefined,
            demo: t.demo && ids.has(t.demo) ? t.demo : undefined,
            submission: t.submission && ids.has(t.submission) ? t.submission : undefined,
          }))
        : [],
      clock: undefined,
      course: sel.lessons ? b.course : undefined,
      study: sel.lessons ? b.study?.map((x) => ({ ...x, note: sel.privateNotes ? x.note : '' })) : undefined,
      classes: sel.lessons ? b.classes : undefined,
      journal: sel.lessons
        ? b.journal?.map((x) => ({ ...x, take: x.take && ids.has(x.take) ? x.take : undefined }))
        : [],
      comps: sel.lessons ? b.comps?.map((x) => ({ ...x, cuts: x.cuts.filter(include) })) : [],
      readings: sel.audio && sel.lessons ? b.readings : [],
      grids: sel.lessons ? b.grids : [],
      sheets: sel.lessons ? b.sheets : [],
      sets: b.sets.filter(include).map((x) => ({
        ...x,
        stage:
          sel.privateNotes && x.stage
            ? {
                ...x.stage,
                teacher: x.stage.teacher && ids.has(x.stage.teacher) ? x.stage.teacher : undefined,
              }
            : undefined,
      })),
      voices: b.voices
        ?.filter((v) => ids.has(v.take))
        .map((v) => ({ ...v, model: v.model && ids.has(v.model) ? v.model : undefined })),
      marks: notes ? b.marks.filter(include) : [],
      comments: b.comments
        .filter((x) => include(x) && (x.media ? (x.media === 'video' ? sel.video : sel.audio) : notes))
        .map((x) => (notes ? x : { ...x, text: '', marks: undefined, author: '', parent: undefined })),
    }
  }
  const entries: Entry[] = []
  for (const r of records.filter((r) => ids.has(r.id))) {
    const song = await read(r.id)
    if (!song) throw invalid()
    const summary: Summary = {
      ...r,
      profile: '',
      conditions: r.conditions && {
        ...r.conditions,
        device: shared ? '외부 입력' : r.conditions.device,
        input: shared ? undefined : r.conditions.input,
      },
    }
    if (!notes) {
      summary.notes = []
      summary.edits = r.edits?.filter((e) => e.action !== '확인' && e.action !== '보류')
      if (summary.conditions) summary.conditions.instruction = undefined
      summary.goal = ''
    }
    if (shared) {
      summary.alias = undefined
      summary.folder = undefined
      song.catalog = undefined
      if (song.student) {
        delete song.student.preRoll
        delete song.student.effectReturn
      }
      summary.link = undefined
      summary.taskId = taskId
    }
    entries.push({ song, summary })
  }
  const assets: Archive['assets'] = file && response ? [[response.id, file]] : []
  for (const item of [
    ...book.tasks,
    ...book.tasks.flatMap((t) => (t.clip ? [t.clip] : [])),
    ...book.sheets,
    ...(book.readings ?? []),
    ...book.comments.filter((x) => x.media),
  ]) {
    if (assets.some(([id]) => item.id === id)) continue
    // The recipient already owns the original assignment. Version 1
    // readers still require its material ID, but never use that second
    // copy of the backing, guide and raw song when receiving a take.
    if (mode === '제출' && item.id === taskId) {
      const { name, uid, duration, kind } = entries[0].song
      assets.push([item.id, { song: { name, uid, duration, kind } }])
      continue
    }
    const data = await readAsset<Material | Blob>(p, item.id)
    if (!data) throw Error('선택한 자료를 열지 못했습니다.')
    if (shared && !(data instanceof Blob)) data.song.catalog = undefined
    assets.push([item.id, data])
  }
  if (c.profile !== p) return
  const media: [string, unknown][] = []
  if (protectedCopy && mode === '백업')
    for (const e of book.entries ?? []) {
      if (e.media) media.push([e.media, await readAsset(p, e.media)])
    }
  const archive = validate({ version: 1, mode, book, response, entries, assets, media })
  if (split) {
    if (c.profile !== p) throw invalid()
    return split.build(archive)
  }
  const bytes = await pack(archive)
  if (c.profile === p && collect) return collect(bytes)
  if (c.profile === p) await saveFile('Stvorhy-' + term(mode) + '.stv', bytes, 'application/octet-stream')
}
export async function inspectFile(f: Blob) {
  if (f.size > limit) throw invalid()
  return unpack(new Uint8Array(await f.arrayBuffer()))
}
export type PortableSong = { info: SongInfo; song: Song; original?: Original }
function validOriginal(song: Song, original?: Original) {
  return (
    !original ||
    ([original.guide, original.duet, original.wetGuide, original.bgv, original.backing].every(
      (v) => v == null || v instanceof Float32Array,
    ) &&
      !!original.duet === !!song.duet &&
      (!original.duet || original.duet.length === original.guide?.length) &&
      !!original.bgv === !!song.bgv &&
      (!original.bgv || original.bgv.length === original.guide?.length) &&
      !!original.wetGuide === !!song.wetGuide &&
      (!original.wetGuide || original.wetGuide.length === original.guide?.length))
  )
}
export function validLibrary(library: PortableSong[]) {
  if (!Array.isArray(library) || library.length > 50000) return false
  const ids = new Set<string>()
  for (const item of library) {
    if (!item?.info || !item.song) return false
    const { info, song, original } = item
    if (
      !info.id ||
      !str(info.id) ||
      ids.has(info.id) ||
      !validSong(song) ||
      song.student ||
      !(song.guide?.samples.length || song.backing?.length) ||
      !song.uid ||
      !str(song.uid) ||
      (info.uid ?? info.id) !== song.uid ||
      info.name !== song.name ||
      info.kind !== song.kind ||
      info.duration !== song.duration ||
      info.hasGuide !== !!song.guide ||
      !!info.hasReverb !== !!song.wetGuide ||
      !!info.hasDuet !== !!song.duet ||
      !!info.hasBgv !== !!song.bgv ||
      info.hasBacking !== !!song.backing ||
      ![
        info.mix?.guide,
        info.mix?.backing,
        info.mix?.reverb ?? 0,
        info.mix?.duet ?? 0,
        info.mix?.bgv ?? 0,
      ].every((x) => Number.isFinite(x) && x >= 0 && x <= 4) ||
      ![info.tempo, info.key, info.offset, info.updated].every(Number.isFinite) ||
      info.tempo <= 0 ||
      info.tempo > 4 ||
      ![original?.rate, original?.cents, info.backingKey].every((x) => x == null || Number.isFinite(x)) ||
      !validOriginal(song, original)
    )
      return false
    ids.add(info.id)
  }
  return true
}
export function insertSong(
  { info, song, original }: PortableSong,
  id: string,
  profile: string,
  video?: SongBackground,
) {
  const {
    catalog,
    uid,
    name: title,
    kind,
    duration,
    bedName,
    separated,
    lyrics,
    sheet,
    pulse,
    groove,
    follow,
  } = song
  return saveSong(
    {
      catalog,
      uid,
      name: title,
      kind,
      duration,
      bedName,
      separated,
      lyrics,
      sheet,
      pulse,
      groove,
      follow,
      id,
      profile,
      mix: info.mix,
      offset: info.offset,
      tempo: info.tempo,
      key: info.key,
      backingKey: info.backingKey,
      updated: info.updated,
      hasGuide: info.hasGuide,
      hasReverb: info.hasReverb,
      hasDuet: info.hasDuet,
      hasBgv: info.hasBgv,
      hasBacking: info.hasBacking,
    },
    song,
    original,
    { video },
  )
}
export async function restore(c: Session, input: Archive, library: PortableSong[] = []) {
  if ((library.length && input.mode !== '백업') || !validLibrary(library)) throw invalid()
  const data = validate(input),
    s = c.s
  const ids = new Map<string, string>()
  const remap = (x?: string) => (x ? ids.get(x) : undefined)
  const clip = data.response && {
    media: data.response.type,
    id: crypto.randomUUID(),
    file: data.assets.find((x) => x[0] === data.response!.id)![1],
  }
  for (const e of data.entries) ids.set(e.summary.id, crypto.randomUUID())
  let book = data.book
  const p = c.profile
  // Import the binary objects first, then link the lesson in local storage.
  // Undo this import alone if the destination changes or metadata won't fit.
  const commit = async (
    local: Book['tasks'][number],
    next: typeof local,
    entries: Entry[],
    take: string,
    author: string,
    text: string,
  ) => {
    const assets: [string, Material | Blob][] = clip ? [[clip.id, clip.file]] : []
    await restoreEntries(p, entries, assets)
    let linked = false
    try {
      if (c.profile !== p || !c.book.tasks.includes(local))
        throw Error('수강생이나 과제가 변경됐습니다. 연결할 과제를 다시 확인하세요.')
      const comments = clip
        ? [{ take, id: clip.id, range: local.range, media: clip.media, author, text }, ...c.book.comments]
        : c.book.comments
      linked = c.update({ comments, tasks: c.book.tasks.map((t) => (t === local ? next : t)) })
      if (!linked) throw Error('과제 변경을 저장하지 못했습니다. 파일을 보관하고 저장 공간을 확인하세요.')
    } finally {
      if (!linked)
        await undoRestore(
          p,
          entries.map((row) => row.summary.id),
          assets.map(([id]) => id),
        )
    }
  }
  if (data.mode === '피드백') {
    const f = data.feedback!,
      local = c.book.tasks.find((t) => t.id === f.task)
    const take = local && submittedTake(local, f.receipt)
    if (
      !local ||
      !take ||
      local.source !== f.source ||
      !c.records.some((r) => r.id === take && matchingTake(local, r))
    )
      throw Error('현재 수강생의 과제와 제출본에 해당하는 답변이 아닙니다.')
    const next = mergeReply(local, f, !!clip)
    if (next === local) {
      s.notify('이미 받은 답변입니다.')
      return
    }
    const current = receiptOf(local) === f.receipt
    await commit(local, next, [], take, '강사 답변', f.reply)
    s.notify(current ? '이 제출본에 답변을 연결했습니다.' : '이전 제출본의 답변 이력에 추가했습니다.')
    return
  }
  if (data.mode === '제출') {
    const task = book.tasks[0],
      local = c.book.tasks.find((x) => x.id === task.id)
    const result = data.entries[0],
      receipt = receiptOf(task)
    if (!local || !receipt || !result || local.source !== task.source || !matchingTake(local, result.summary))
      throw Error('현재 수강생의 원 과제를 확인하세요.')
    if (submittedTake(local, receipt)) {
      s.notify('이미 연결된 제출본입니다.')
      return
    }
    const submission = remap(task.submission)!
    const next = mergeSubmission(
      local,
      submission,
      receipt,
      task.question ?? '',
      task.submittedAt ?? result.summary.created,
      task.revision,
    )
    await commit(
      local,
      next,
      [{ song: result.song, summary: { ...result.summary, id: submission, taskId: local.id } }],
      submission,
      '학생 질문',
      task.question ?? '',
    )
    await s.sync()
    return
  }
  if (data.mode === '교재') {
    const merge = <T>(items: T[]) => [...new Map(items.map((x) => [JSON.stringify(x), x])).values()]
    c.update({
      patterns: merge([...c.book.patterns, ...book.patterns]),
      templates: merge([...(c.book.templates ?? []), ...(book.templates ?? []).map(template)]),
    })
    return
  }
  const base = data.mode === '과제' ? '받은 과제' : '복원한 연습'
  let name = base,
    i = 1
  while (s.prefs.profiles.includes(name) || localStorage.getItem(storageKey(name))) name = base + ' ' + ++i
  const entries = data.entries.map((e) => ({
    song: e.song,
    summary: { ...e.summary, id: remap(e.summary.id)! },
  }))
  book = {
    ...book,
    teacher: false,
    pedal: '',
    entries: book.entries?.map((v) => {
      let data = v.data
      if (v.tool === 'N113' && data) data = remap(data) ?? ''
      if (v.tool === 'K01' && data) {
        try {
          const original = JSON.parse(data)?.original
          if (typeof original === 'string') data = JSON.stringify({ original: remap(original) })
        } catch {
          /* older entry */
        }
      }
      if (v.tool === 'E06' && data) {
        const batch = JSON.parse(data)
        batch.ids = batch.ids.map((id: string) => remap(id) ?? id)
        data = JSON.stringify(batch)
      }
      return { ...v, data, take: remap(v.take), link: remap(v.link) ?? v.link }
    }),
    journal: book.journal?.map((x) => ({ ...x, take: remap(x.take) })),
    comps: book.comps?.map((x) => ({ ...x, cuts: x.cuts.map((v) => ({ ...v, take: remap(v.take)! })) })),
    pinned: remap(book.pinned) ?? '',
    voices: book.voices?.map((v) => ({ ...v, take: remap(v.take)!, model: remap(v.model) })),
    tasks: book.tasks.map((t) => ({
      ...t,
      rubric: t.rubric?.map((v) => ({ ...v, example: remap(v.example) })),
      demo: remap(t.demo),
      submission: remap(t.submission),
      prior: t.prior?.map((row) => ({ ...row, take: remap(row.take)! })),
    })),
    comments: book.comments.map((x) => ({ ...x, take: remap(x.take)! })),
    sets: book.sets.map((x) => ({
      ...x,
      take: remap(x.take)!,
      stage: x.stage ? { ...x.stage, teacher: remap(x.stage.teacher) } : undefined,
    })),
    marks: book.marks.map((x) => ({ ...x, take: remap(x.take)! })),
  }
  const added: string[] = []
  const mapped = new Map(library.map((x) => [x.info.id, crypto.randomUUID()]))
  const media = (data.media ?? []).map(([id, value]): [string, unknown] => {
    if (!book.entries?.some((e) => e.tool === 'N127' && e.media === id)) return [id, value]
    const v = value as import('./next/recovered.ts').Damaged
    return [id, v.info?.library ? { ...v, info: { ...v.info, library: mapped.get(v.info.library) } } : v]
  })
  localStorage.setItem(storageKey(name), JSON.stringify(book))
  try {
    for (const { info, song, original } of library) {
      const id = mapped.get(info.id)!
      await insertSong({ info, song, original }, id, name)
      added.push(id)
    }
    if (p !== c.profile) throw invalid()
    await restoreEntries(name, entries, [...data.assets, ...media])
  } catch (e) {
    localStorage.removeItem(storageKey(name))
    await Promise.all(added.map((id) => removeSong(id)))
    throw e
  }
  s.set({ profiles: [...s.prefs.profiles, name] })
  await s.sync()
  s.notify(notice('{} 수강생에 추가했습니다. 수강생 관리에서 전환하세요.', name))
  return { name, takes: entries.map((e) => e.summary.id), library: added }
}
