import { AnonymousTally, type Poll, pollId, voter, forgetPoll } from './next/classPoll.ts'
import { term, format } from '../i18n/index.ts'
import type { Studio } from '../studio.ts'
import { noteStream } from '../audio/noteStream.ts'
import { answers, prompts, Seat, type ClassEvent } from './classLink.ts'
import { prepare, type Turn } from './LiveClass.tsx'
import type { LessonCue } from './keys.ts'

type Plan = Extract<ClassEvent, { type: 'invite' }>
export class Room {
  seats: Seat[] = []
  private serial = 0
  pending?: Seat
  inbound = ''
  outbound = ''
  busy = false
  error = ''
  message: string | (() => string) = ''
  media?: MediaStream
  phase: 0 | 1 | 2 = 0
  private source?: AbortController
  private sending = false
  starting = false
  castBusy = false
  closed = false
  proposal?: Plan
  private compiled?: ReturnType<typeof prepare>
  private playback?: () => void
  turn?: Turn
  private turnId = 0
  working = false
  poll?: Poll
  tally?: AnonymousTally
  summary?: ReturnType<AnonymousTally['summary']>
  openPoll(question: number) {
    if (!this.host || !this.present.length || this.closed || this.pending || this.tally) return
    const id = pollId()
    const available = this.present.filter((seat) => seat.send({ type: 'poll', id, question }))
    if (!available.length) return
    this.poll = { id, question }
    this.summary = undefined
    this.tally = new AnonymousTally(
      id,
      available.map((v) => v.id),
    )
    this.update()
  }
  finishPoll() {
    if (!this.host || !this.poll || !this.tally) return
    this.summary = this.tally.summary()
    const counts = this.tally.finish()
    this.tally = undefined
    this.poll.result = counts
    for (const s of this.present) s.send({ type: 'distribution', id: this.poll.id, counts })
    this.update()
  }
  vote(option: number) {
    const x = this.poll
    if (!x || this.host || this.closed || x.result || x.selected != null) return false
    const token = voter(x.id)
    if (!token || !this.present[0]?.send({ type: 'vote', id: x.id, option, token })) return false
    x.selected = option
    this.update()
    return true
  }
  private forget() {
    if (!this.host && this.poll?.result) forgetPoll(this.poll.id)
    this.poll = this.summary = this.tally = undefined
  }
  get present() {
    return this.seats.filter((x) => x.open)
  }
  get waiting() {
    return this.present.filter((x) => x.selection === '준비')
  }
  constructor(
    readonly host: boolean,
    private studio: Studio,
    readonly update: () => void,
  ) {}
  private lost = (seat: Seat) => {
    if (this.closed) return
    this.seats = this.seats.filter((s) => s !== seat)
    if (this.pending === seat) this.clearCodes()
    if (!this.host) {
      this.forget()
      this.media = undefined
      this.phase = 0
      this.stopRound()
    } else if (!this.present.length) {
      this.forget()
      this.stopRound()
      if (this.phase) this.endSource()
    }
    const id = seat.id
    this.message = this.host ? () => format('{}번이 나갔습니다.', id) : '강사와의 연결이 끝났습니다.'
    this.update()
  }
  private clearCodes() {
    this.pending = undefined
    this.outbound = this.inbound = ''
  }
  cancelPair() {
    const seat = this.pending
    this.clearCodes()
    seat?.close()
    this.busy = false
    this.update()
  }
  async pair() {
    if (
      this.busy ||
      this.closed ||
      this.phase ||
      this.sending ||
      this.castBusy ||
      this.proposal ||
      this.tally
    )
      return
    this.error = ''
    this.busy = true
    this.update()
    let target
    try {
      const seat = (target =
        this.pending ??
        new Seat(
          ++this.serial,
          this.host,
          () => {
            if (seat.open) {
              if (!this.seats.includes(seat)) this.seats.push(seat)
              if (this.pending === seat) this.clearCodes()
            }
            this.update()
          },
          this.receive,
          (stream) => {
            this.media = stream
            this.update()
          },
          this.lost,
        ))
      this.pending = seat
      const text = await seat.pair(this.inbound.trim())
      if (this.pending === seat) {
        this.outbound = text
        this.inbound = ''
      }
    } catch {
      if (!target || this.pending === target) {
        if (!this.host || !this.outbound) this.cancelPair()
        this.error = '코드와 네트워크를 확인하세요. 같은 사람의 초대·응답 한 쌍을 사용하세요.'
      }
    } finally {
      this.busy = false
      this.update()
    }
  }
  async preview(video: boolean) {
    if (!this.host || this.source || this.closed) return
    const abort = (this.source = new AbortController())
    this.starting = true
    this.error = ''
    this.update()
    try {
      const { stream } = await noteStream(video, this.studio.prefs.device, abort.signal, () =>
        this.endSource(),
      )
      if (abort.signal.aborted || this.closed) return
      this.media = stream
    } catch {
      if (!abort.signal.aborted) {
        this.endSource()
        this.error = '마이크 또는 카메라를 열지 못했습니다. 권한을 확인하세요.'
      }
    } finally {
      this.starting = false
      this.update()
    }
  }
  endSource() {
    this.sending = false
    this.phase = 0
    this.source?.abort()
    this.media = undefined
    this.source = undefined
    this.starting = false
    if (this.host) for (const seat of this.present) void seat.publish()
    if (!this.closed) this.update()
  }
  async broadcast(preview: HTMLVideoElement | null) {
    if (!this.host || this.castBusy || this.closed || this.pending || !this.media || !this.present.length)
      return
    const enable = !this.sending
    this.sending = enable
    this.castBusy = true
    this.update()
    await Promise.all(this.present.map((x) => x.publish(enable ? this.media : undefined, preview)))
    this.phase =
      this.sending && this.media && this.present.length ? (this.media.getVideoTracks().length ? 2 : 1) : 0
    this.castBusy = false
    this.update()
  }
  private receive = (seat: Seat, e: ClassEvent) => {
    if (this.closed || !this.seats.includes(seat)) return
    if (e.type === 'poll' || e.type === 'vote' || e.type === 'distribution') {
      if (e.type === 'poll' && !this.host && this.poll?.id !== e.id) {
        if (this.poll) forgetPoll(this.poll.id)
        this.poll = { id: e.id, question: e.question }
      }
      if (e.type === 'vote' && this.host) this.tally?.respond(e.id, seat.id, e.token, e.option)
      if (e.type === 'distribution' && !this.host && this.poll?.id === e.id && !this.poll.result) {
        this.poll.result = e.counts
        forgetPoll(e.id)
      }
      this.update()
      return
    }
    if (e.type === 'answer') seat.response = answers[e.value]
    if (e.type === 'prompt') this.message = () => format('강사 · {}', term(prompts[e.value]))
    if (e.type === 'show') this.phase = e.value
    if (e.type === 'invite' && !this.proposal) {
      this.proposal = e
      this.message = '강사의 연습 제안입니다. 준비한 사람만 재생합니다.'
    }
    if ('id' in e && e.id === this.proposal?.id) {
      if (e.type === 'ready' && !this.playback) seat.selection = '준비'
      if (e.type === 'decline') seat.selection = '관찰'
      if (e.type === 'stop') this.stopRound()
      if (e.type === 'start' && seat.selection === '준비' && !this.playback) {
        const sample = seat.timing
        const delay = sample ? (e.time - sample.offset - performance.now()) / 1000 : 0
        if (delay < 0.04 || delay > 3 || !this.start(delay)) {
          seat.send({ type: 'decline', id: e.id })
          this.stopRound('시작 시각을 맞출 수 없어 이 차례를 건너뛰었습니다.')
        } else seat.selection = '진행'
      }
    }
    this.update()
  }
  signal(value: number) {
    for (const seat of this.present) seat.send({ type: this.host ? 'prompt' : 'answer', value })
    const text = (this.host ? prompts : answers)[value]
    this.message = () => format('{} 전달', term(text))
    this.update()
  }
  async ready(plan?: LessonCue) {
    const seat = this.present[0],
      s = this.studio
    if (!seat || this.working || this.pending || this.closed || this.playback) return
    if (this.host && plan && !this.proposal) {
      this.proposal = { type: 'invite', cue: plan, tuning: s.prefs.a4, id: ++this.turnId }
    }
    const entry = this.proposal
    if (!entry || (!this.host && !seat.timing)) return
    this.error = ''
    this.working = true
    this.update()
    try {
      const ctx = (s.ctx ??= new AudioContext({ latencyHint: 'interactive' }))
      await ctx.resume()
      if (this.closed || this.proposal !== entry) return
      if (!this.available()) throw Error()
      this.compiled = prepare(ctx, entry.cue, entry.tuning)
      if (this.host) {
        let count = 0
        for (const student of this.present) {
          student.selection = '대기'
          student.response = ''
          if (student.send(entry)) count++
        }
        if (!count) throw Error()
        this.message = '준비한 학생을 확인하고 시작하세요.'
      } else {
        if (!seat.send({ type: 'ready', id: entry.id })) throw Error()
        seat.selection = '준비'
        this.message = '준비 완료 · 강사의 시작을 기다립니다.'
      }
    } catch {
      this.stopRound()
      this.error = '재생 중인 작업과 연결 상태를 확인한 뒤 다시 제안하세요.'
    } finally {
      this.working = false
      this.update()
    }
  }
  private available() {
    const s = this.studio
    return (
      !s.liveOn &&
      !s.mode &&
      !s.stage &&
      s.modal === 'coach' &&
      s.ctx?.state === 'running' &&
      !document.hidden
    )
  }
  conduct() {
    const plan = this.proposal
    if (!this.host || !plan || this.playback || !this.waiting.length || !this.available()) return
    const time = Math.round(performance.now() + 950)
    let launched = 0
    for (const seat of this.present) {
      if (seat.selection === '준비' && seat.send({ type: 'start', id: plan.id, time })) {
        seat.selection = '진행'
        launched++
      } else {
        seat.selection = '관찰'
        seat.send({ type: 'stop', id: plan.id })
      }
    }
    if (!launched || !this.start((time - performance.now()) / 1000)) this.cancel()
  }
  private start(delay: number) {
    if (!this.available() || !this.compiled) return false
    const c = this.studio.coach
    c.stopTone?.()
    this.message = ''
    this.playback = this.compiled(
      (turn) => {
        this.turn = turn
        this.update()
      },
      () => {
        if (this.host) this.cancel('시범과 가창 완료')
        else this.stopRound('시범과 가창 완료')
      },
      delay,
    )
    c.stopTone = this.cancel
    return true
  }
  cancel = (message = '교대 연습을 종료했습니다.') => {
    const plan = this.proposal
    if (plan)
      for (const seat of this.present) seat.send({ type: this.host ? 'stop' : 'decline', id: plan.id })
    this.stopRound(message)
  }
  private stopRound(message = '교대 연습을 종료했습니다.') {
    this.playback?.()
    this.playback = this.proposal = this.compiled = this.turn = undefined
    if (this.studio.coach.stopTone === this.cancel) this.studio.coach.stopTone = undefined
    for (const seat of this.seats) seat.selection = '대기'
    this.message = message
    if (!this.closed) this.update()
  }
  hide = () => {
    if (!document.hidden) return
    if (this.host && this.source) this.endSource()
    if (this.proposal) this.cancel('화면을 떠나 연습을 중지했습니다.')
  }
  close = () => {
    if (this.closed) return
    this.closed = true
    this.forget()
    this.cancel()
    if (this.host) this.endSource()
    this.pending?.close()
    this.seats.forEach((s) => s.close())
    this.seats = []
    this.clearCodes()
  }
}
