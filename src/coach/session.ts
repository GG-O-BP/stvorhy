import { notice, ui } from '../i18n/index.ts'
import { Accompanist } from './follow.ts'
import { SR, type Segment, type Song, type Track } from '../audio/core.ts'
import { exercise } from '../audio/exercises.ts'
import { read, readAsset, putAsset, type Summary } from '../history.ts'
import type { Studio } from '../studio.ts'
import {
  readBook,
  storageKey,
  type Book,
  type Pattern,
  type Assignment,
  type Setting,
  type Material,
  isModel,
} from './book.ts'
import { probe, measureDelay, type DelayReport } from './calibration.ts'
import { playNotes, piano, sequence } from './piano.ts'

import { rehearsal, type Round } from './repetition.ts'

type Phase = '다음 회 준비' | '시범 듣기' | '내 차례' | '내 소리 듣기' | '저장 중' | '휴식'
export type RunOptions = {
  aid?: string
  instruction?: string
  speech?: import('./acoustics.ts').Speech
  moveKey?: number
  preRoll?: number
  taskRange?: boolean
  pattern?: Pattern
  alternate?: boolean
  link?: import('./chain.ts').Link
  check?: { prior: number; device: string; changed?: boolean }
  follow?: Accompanist
  rounds: number
  rest: number
  targetTempo?: number
  stepRepeats?: number
  increase: number
  fade: boolean
  echo: boolean
  firstNote?: boolean
  intent?: string
  replay: boolean
  role: NonNullable<Summary['role']>
  model?: Track
  stage?: '가사' | '화면 숨김' | '시창'
}
type Run = RunOptions & {
  plan: Round[]
  restEnd?: number
  phase: Phase
  round: number
  volume: number
  from: number
}
export const single: RunOptions = {
  rounds: 1,
  rest: 1,
  increase: 0,
  fade: false,
  echo: false,
  replay: false,
  role: '수강생',
}
export const pages = ['오늘', '훈련', '곡 연습', '복습', '레슨'] as const
export class Session {
  s: Studio
  direction?: import('./book.ts').Section
  recital?: { index: number; mix: Studio['mix']; cue: string }
  structure?: { song: Song; offset: number; result: import('../audio/structure.ts').Sections; jump: boolean }
  calibration?: DelayReport & { device: string }
  focusCalibration = false
  focusAssignment?: string
  assignmentDesk(task: Assignment) {
    this.focusAssignment = task.id
    this.show('레슨')
  }
  profile: string
  book: Book
  focusDraft = false
  draft?: import('./score.ts').Sheet
  page: (typeof pages)[number] = '오늘'
  run?: Run
  chain?: import('./chain.ts').Chain
  timer?: number
  taskId?: string
  layer?: Track
  layerGain = 0.55
  layerName = ''
  referenceId?: string
  comparisonName = ''
  before?: () => void
  stopTone?: () => void
  private generation = 0
  constructor(studio: Studio) {
    this.s = studio
    this.profile = studio.prefs.profile
    this.book = readBook(this.profile)
    this.page = this.book.teacher ? '레슨' : '오늘'
  }
  switchProfile(profile: string) {
    this.direction = undefined
    this.structure = undefined
    this.chain = undefined
    this.focusDraft = false
    this.draft = undefined
    this.calibration = undefined
    this.before = undefined
    this.profile = profile
    this.book = readBook(profile)
    this.page = this.book.teacher ? '레슨' : '오늘'
  }
  update(partial: Partial<Book>) {
    const next = { ...this.book, ...partial }
    try {
      localStorage.setItem(storageKey(this.profile), JSON.stringify(next))
    } catch {
      this.s.notify('저장 공간을 확인하세요. 변경 내용을 저장하지 못했습니다.')
      return false
    }
    if ('pitchWindow' in partial) this.s.pitchViewport = undefined
    this.book = next
    this.s.emit()
    return true
  }
  show(page: typeof this.page = this.book.teacher ? '레슨' : '오늘') {
    this.page = page
    this.s.open('coach')
  }
  get records() {
    return this.s.records.filter((r) => r.profile === this.profile)
  }
  get related() {
    return this.records.filter(
      (r) =>
        r.source === this.s.song.uid && r.conditions?.tempo === this.tempo && r.conditions.key === this.key,
    )
  }
  overlapping(range: Segment) {
    return this.related.filter(
      (r) => r.conditions && r.conditions.range[0] < range[1] && r.conditions.range[1] > range[0],
    )
  }
  get range(): Segment {
    const s = this.s
    if (s.activeLoop && s.loop) return [...s.loop]
    if (s.current && s.song.student)
      return [s.song.student.start, Math.min(s.duration, s.song.student.start + s.current.seconds)]
    return [0, s.duration]
  }
  get planB() {
    if (this.run?.alternate) return this.run.round % 2 === 0
    if (!this.s.liveOn && this.s.current?.conditions?.plan && !this.run)
      return this.s.current.conditions.plan === 'B'
    return this.book.breathB
  }
  get tempo() {
    return this.s.baseTempo * this.s.tempo
  }
  get naming() {
    const sheet = this.s.song.sheet
    const fifths = sheet
      ? this.key
        ? ((7 * this.key + (sheet.fifths ?? 0) + 126) % 12) - 6
        : (sheet.fifths ?? 0)
      : 0
    return this.book.naming ?? Number(fifths < 0)
  }
  get key() {
    return this.s.baseKey + this.s.key
  }
  get backingKey() {
    return this.s.baseBackingKey + this.s.backingKey
  }
  get setting(): Setting {
    const s = this.s
    return {
      source: s.song.uid!,
      title: s.song.name,
      range: this.range,
      tempo: this.tempo,
      key: this.key,
      backingKey: this.backingKey,
      offset: s.offset,
      mix: { ...s.mix },
      count: s.prefs.count,
      bpm: s.prefs.bpm,
    }
  }
  async loadSetting(item: Setting, lead = 0, tail = 0) {
    const s = this.s
    if (s.song.uid !== item.source) return
    const backingKey = item.backingKey ?? item.key
    if (item.tempo !== this.tempo || item.key !== this.key || backingKey !== this.backingKey)
      await s.change(item.tempo / s.baseTempo, item.key - s.baseKey, {
        backingKey: backingKey - s.baseBackingKey,
      })
    if (Math.abs(this.tempo - item.tempo) > 0.001 || this.key !== item.key || this.backingKey !== backingKey)
      return
    s.mix = { ...item.mix }
    s.offset = item.offset
    s.set({ bpm: item.bpm, count: item.count })
    s.setLoop([Math.max(0, item.range[0] - lead), Math.min(s.duration, item.range[1] + tail)], true)
  }
  practice(song: Song, bpm: number, keepDemo = false) {
    const s = this.s
    s.stop()
    if (keepDemo || (!this.before && !s.demo)) {
      const {
        song,
        raw,
        library,
        time,
        tempo,
        key,
        backingKey,
        baseKey,
        baseBackingKey,
        baseTempo,
        mix,
        current,
        notes,
        goal,
        offset,
        loop,
        activeLoop,
        zoom,
        viewStart,
        comparison,
      } = s
      const { taskId, layer, layerName, referenceId, comparisonName } = this
      const oldBpm = s.prefs.bpm,
        prior = this.before
      this.before = () => {
        s.reset(song)
        Object.assign(s, {
          raw,
          library,
          time,
          tempo,
          key,
          backingKey,
          baseKey,
          baseBackingKey,
          baseTempo,
          mix,
          current,
          notes,
          goal,
          offset,
          loop,
          activeLoop,
          zoom,
          viewStart,
          comparison,
        })
        Object.assign(this, { taskId, layer, layerName, referenceId, comparisonName })
        this.before = prior
        s.set({ bpm: oldBpm })
      }
    }
    s.reset(song)
    s.set({ bpm })
    s.goal = this.book.target
  }
  drill(index: number) {
    const root = this.book.comfort?.[0] ?? 60
    this.practice(exercise(index, root, this.s.prefs.bpm, 1, false, this.s.prefs.a4), this.s.prefs.bpm)
  }
  async tones(notes: number[], chord = false) {
    const s = this.s
    if (s.liveOn) return
    s.stop()
    const ctx = (s.ctx ??= new AudioContext({ latencyHint: 'interactive' }))
    await ctx.resume()
    this.stopTone?.()
    this.stopTone = playNotes(ctx, notes, s.prefs.a4, chord)
  }
  get exhausted() {
    return (
      this.taskId &&
      this.book.tasks.find((t) => t.id === this.taskId)?.attempt === '한 번만 확인' &&
      this.records.some((r) => r.taskId === this.taskId && !isModel(r))
    )
  }
  async duplicate(item: Assignment) {
    const p = this.profile,
      load = await readAsset<Material>(p, item.id)
    if (!load || p !== this.profile) throw Error('과제 자료를 확인하세요.')
    const copy = {
      ...item,
      id: crypto.randomUUID(),
      due: '',
      goal: item.goal + ' ' + ui('· 다시 확인'),
      prior: undefined,
      submittedAt: undefined,
      answeredAt: undefined,
      submission: undefined,
      receipt: undefined,
      replies: undefined,
      reply: undefined,
      question: undefined,
    }
    if (item.clip) {
      const file = await readAsset<Blob>(p, item.clip.id)
      if (file) {
        copy.clip = { ...item.clip, id: crypto.randomUUID() }
        await putAsset(p, copy.clip.id, file)
      } else copy.clip = undefined
    }
    await putAsset(p, copy.id, load)
    if (p !== this.profile || !this.update({ tasks: [copy, ...this.book.tasks] })) {
      await putAsset(p, copy.id, null)
      if (copy.clip) await putAsset(p, copy.clip.id, null)
    }
  }
  async assign(item: Assignment, clip?: File) {
    const s = this.s,
      p = this.profile
    const { student: _, ...song } = s.song
    if (song.kind === '예시') song.kind = '트레이닝'
    if (clip) {
      if (!/^(audio|video)\//.test(clip.type) || clip.size > 100 * 1024 * 1024)
        throw Error('100MB 이하 음성 또는 영상 파일을 선택하세요.')
      item.clip = {
        id: crypto.randomUUID(),
        type: clip.type.startsWith('video/') ? 'video' : 'audio',
        name: clip.name,
      }
      await putAsset(p, item.clip.id, clip)
    }
    try {
      await putAsset(p, item.id, { song, raw: s.raw } satisfies Material)
    } catch (e) {
      if (item.clip) await putAsset(p, item.clip.id, null)
      throw e
    }
    if (p !== this.profile || !this.update({ tasks: [item, ...this.book.tasks] })) {
      await putAsset(p, item.id, null)
      if (item.clip) await putAsset(p, item.clip.id, null)
      return
    }
    s.notify('현재 구간과 반주 설정을 과제로 저장했습니다.')
  }
  async openTask(item: Assignment) {
    const p = this.profile,
      s = this.s
    const material = await readAsset<Material>(p, item.id)
    if (!material) throw Error('과제 음원이 없습니다.')
    if (p !== this.profile) return
    this.before = undefined
    s.reset(material.song)
    s.raw = material.raw
    if (s.raw) {
      s.key = item.key
      s.backingKey = item.backingKey ?? item.key
      s.tempo = item.tempo
    } else {
      s.baseKey = item.key
      s.baseBackingKey = item.backingKey ?? item.key
      s.baseTempo = item.tempo
    }
    s.goal = item.goal
    this.taskId = item.id
    await this.loadSetting(item)
    s.notify(notice('과제 · {} · {}회', item.goal, item.repeats))
  }
  async reference(r: Summary, layer = false) {
    const s = this.s
    const song = await read(r.id)
    if (!this.related.some((x) => x.id === r.id) || !song?.student)
      throw Error('같은 곡과 키, 속도의 녹음을 선택하세요.')
    if (layer) {
      this.layer = song.student
      this.layerName = r.id
    } else {
      s.comparison = song.student
      this.referenceId = r.id
      this.comparisonName = isModel(r) ? r.role! : '이전 녹음'
    }
    s.emit()
    return song.student
  }
  async concert(index: number) {
    const x = this.book.sets[index],
      r = this.records.find((v) => v.id === x?.take)
    if (!x || !r) return this.s.notify('세트의 원래 녹음을 확인하세요.')
    const s = this.s
    await s.recall(r)
    if (s.current?.id !== r.id) return
    const end = Math.min(s.duration, x.range[1])
    if (end - x.range[0] < 0.08) return s.notify('세트 구간이 너무 짧습니다.')
    this.recital = { index, mix: { ...s.mix }, cue: x.cue }
    s.mix = {
      guide: s.song.backing ? 0 : 0.7,
      backing: 0.8,
      student: !s.song.backing && !s.song.guide ? 1 : 0,
    }
    s.setLoop([x.range[0], end], true)
  }
  leaveSet() {
    const s = this.s
    s.stop()
    if (this.recital) s.mix = this.recital.mix
    this.recital = undefined
    this.show('레슨')
  }
  reset() {
    this.direction = undefined
    this.recital = undefined
    this.structure = undefined
    this.chain = undefined
    this.layer = undefined
    this.layerName = ''
    this.referenceId = undefined
    this.taskId = undefined
    this.comparisonName = ''
  }
  cancel() {
    this.generation++
    this.stopTone?.()
    this.stopTone = undefined
    window.clearTimeout(this.timer)
    this.run = undefined
  }
  follow(plan: import('./followMap.ts').FollowPlan = { points: [], limit: 4, silent: false }) {
    const s = this.s
    try {
      const follow = new Accompanist(s.song, this.range, s.offset, plan)
      const mix = { ...s.mix }
      const key = this.key,
        backingKey = this.backingKey,
        tempo = this.tempo
      this.practice(follow.song, s.prefs.bpm, true)
      s.baseKey = key
      s.baseBackingKey = backingKey
      s.baseTempo = tempo
      s.mix = {
        ...mix,
        guide: plan.silent ? 0 : follow.song.backing ? mix.guide : Math.max(0.45, mix.guide),
        backing: !plan.silent && follow.song.backing ? Math.max(0.35, mix.backing) : 0,
      }
      this.start({ ...single, follow })
    } catch (error) {
      s.error(error)
    }
  }
  measure() {
    this.practice(probe(), this.s.prefs.bpm, true)
    this.s.mix.backing = 1
    this.calibration = undefined
    this.s.set({ checked: false })
    const { latency: prior, device } = this.s.prefs
    this.start({ ...single, check: { prior, device } })
  }
  measured(track?: Track) {
    const check = this.run?.check
    const changed =
      check?.changed || check?.device !== this.s.prefs.device || check?.prior !== this.s.prefs.latency
    this.calibration =
      track && check && !changed
        ? { device: check.device, ...measureDelay(track.samples, check.prior) }
        : undefined
    this.focusCalibration = true
    this.cancel()
    this.before?.()
    this.show('오늘')
    if (track && changed) this.s.notify('측정 중 연결이 바뀌었습니다. 새 연결에서 다시 측정하세요.')
    else if (track)
      this.s.notify(
        this.calibration?.delay == null
          ? '세 신호를 안정적으로 확인하지 못했습니다.'
          : '입력 점검에서 측정 결과를 확인하세요.',
      )
  }
  startPattern(pattern: Pattern, rest: number) {
    const first = { ...pattern, rounds: 1 }
    this.practice(
      piano(sequence(first), first.name, this.s.prefs.a4, 'pattern-' + JSON.stringify(first)),
      first.bpm,
      true,
    )
    this.start({ ...single, pattern: first, rounds: pattern.rounds, rest, echo: true })
  }
  async beginTask() {
    const s = this.s
    const task = this.book.tasks.find((t) => t.id === this.taskId)
    if (!task) return
    const demo = this.related.find((t) => t.id === task.demo && isModel(t))
    const model = demo ? await this.reference(demo) : undefined
    if (task.id !== this.taskId) return
    if (this.exhausted)
      return s.notify('확인 녹음을 이미 마쳤습니다. 과제와 별도로 연습하려면 과제에서 나오세요.')
    if (task.aid === '무반주') s.mix = { ...s.mix, guide: 0, backing: 0 }
    const stage = task.aid === '시창' && s.song.sheet ? '시창' : task.aid === '가사만' ? '가사' : undefined
    const echo =
      !stage && task.aid !== '무반주' && (!!model || task.aid === '첫 음만' || task.aid === '시범 전체')
    this.start({
      ...single,
      rounds: task.attempt === '한 번만 확인' ? 1 : task.repeats,
      model,
      echo,
      firstNote: task.aid === '첫 음만',
      stage,
      taskRange: true,
    })
  }
  start(opts: RunOptions) {
    const s = this.s
    if (s.waiting || s.stage || s.liveOn || this.run) return
    if (opts.model) {
      const [a, b] = this.range
      if (opts.model.start >= b || endOf(opts.model) <= a)
        return s.notify('현재 구간과 겹치는 시범을 고르세요.')
    }
    const plan = rehearsal(opts, s.tempo, s.key, s.mix.guide)
    if (plan.issue) return s.notify(plan.issue)
    s.stop()
    if (opts.stage && !opts.taskRange) {
      s.loop = undefined
      s.activeLoop = false
      s.time = 0
    }
    const from = s.activeLoop && s.loop ? s.loop[0] : 0
    const run: Run = {
      ...opts,
      plan: plan.rows,
      phase: opts.echo ? '시범 듣기' : '내 차례',
      round: 1,
      volume: s.mix.guide,
      from: from * s.tempo,
    }
    this.run = run
    s.open(null)
    this.perform(run)
  }
  private perform(run: Run) {
    if (this.run !== run) return
    const s = this.s
    s.time = run.from / s.tempo
    if (run.phase === '시범 듣기') {
      s.audition = 'model'
      void s.begin('play')
    } else if (run.phase === '내 소리 듣기') {
      s.audition = 'student'
      void s.begin('play')
    } else {
      run.phase = '내 차례'
      s.mix.guide = run.plan[run.round - 1].guide
      void s.begin('record')
    }
  }
  skip() {
    const run = this.run
    if (!run || this.s.waiting) return
    if (this.s.countIn) return this.s.skipCount()
    if (run.phase === '휴식') {
      clearTimeout(this.timer)
      void this.next(run)
    } else if (run.phase === '시범 듣기' || run.phase === '내 소리 듣기') this.s.stop(true)
  }
  private async next(run: Run) {
    if (this.run !== run || run.phase !== '휴식') return
    run.phase = '다음 회 준비'
    run.restEnd = undefined
    const s = this.s
    if (run.pattern) {
      const multiplier = run.pattern.turn && run.round === run.pattern.turn ? -1 : 1
      const shift = run.pattern.shift * multiplier
      const p = { ...run.pattern, shift, root: run.pattern.root + shift }
      const bounds = this.book.comfort
      try {
        const tones = sequence(p)
        if (bounds && tones.some((x) => x.note < bounds[0] || x.note > bounds[1]))
          throw Error('다음 음형이 편한 음역을 벗어나 여기서 마쳤습니다.')
        s.song = piano(tones, p.name, s.prefs.a4, 'pattern-' + JSON.stringify(p))
        s.current = undefined
        s.comparison = undefined
        this.referenceId = undefined
        s.mix.guide = run.volume
        run.pattern = p
      } catch (e) {
        this.cancel()
        this.show('복습')
        s.error(e)
        return
      }
    }
    const { tempo, key } = run.plan[run.round]
    if (tempo !== s.tempo || key !== s.key) {
      await s.change(tempo, key, { advance: true })
      if (this.run !== run) return
      if (s.tempo !== tempo || s.key !== key) {
        this.cancel()
        s.emit()
        return
      }
    }
    run.round++
    run.phase = run.echo ? '시범 듣기' : '내 차례'
    this.perform(run)
  }
  async advance(saved?: Promise<boolean>) {
    const s = this.s,
      run = this.run,
      token = this.generation
    if (!run) return
    if (run.phase === '시범 듣기') {
      run.phase = '내 차례'
      this.perform(run)
      return
    }
    if (run.phase === '내 차례') {
      run.phase = '저장 중'
      s.emit()
      const ok = await saved
      if (token !== this.generation || this.run !== run) return
      if (!ok) {
        this.cancel()
        s.emit()
        return
      }
      if (run.replay && !run.stage) {
        run.phase = '내 소리 듣기'
        this.perform(run)
        return
      }
    }
    if (run.round >= run.rounds) {
      this.cancel()
      if (!isModel(s.current)) this.show('복습')
      else s.emit()
      return
    }
    run.phase = '휴식'
    run.restEnd = performance.now() + run.rest * 1000
    s.emit()
    this.timer = window.setTimeout(() => void this.next(run), run.rest * 1000)
  }
}
export const endOf = (t: Track) => t.start + t.samples.length / SR
