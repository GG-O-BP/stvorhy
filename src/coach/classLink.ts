import { validPollID } from './next/classPoll.ts'
import { connect, type Direct } from './direct.ts'
import type { LessonCue } from './keys.ts'

export const answers = ['한 번 더', '조금 느리게', '질문 있어요', '여기까지 완료'] as const
export const prompts = ['시범 듣기', '함께 부르기', '숨 고르기', '개별 연습'] as const
export type ClassEvent =
  | { type: 'poll'; id: number; question: number }
  | { type: 'vote'; id: number; token: number; option: number }
  | { type: 'distribution'; id: number; counts: number[] }
  | { type: 'invite'; id: number; cue: LessonCue; tuning: number }
  | { type: 'start'; id: number; time: number }
  | { type: 'stop' | 'ready' | 'decline'; id: number }
  | { type: 'show'; value: 0 | 1 | 2 }
  | { type: 'answer' | 'prompt'; value: number }

// Array fields have a fixed direction and length. Never send a profile, title, score,
// recording, or free text. The student's endpoint has no outbound media sender.
type Wire = ClassEvent | { type: 'ping'; at: number } | { type: 'pong'; at: number; clock: number }
export function decodeClass(data: unknown, host: boolean): Wire | undefined {
  if (typeof data !== 'string' || data.length > 160) return
  let fields
  try {
    fields = JSON.parse(data)
  } catch {
    return
  }
  if (!Array.isArray(fields) || !fields.every((x) => Number.isSafeInteger(x) && x >= 0 && x < 1e12)) return
  const [tag, id, drill, root, bpm, tuning] = fields
  const n = fields.length
  if (host) {
    if (tag === 12 && n === 4 && validPollID(id) && validPollID(drill) && root < 4)
      return { type: 'vote', id, token: drill, option: root }
    if (n !== 2) return
    if (tag === 1) return { type: 'ping', at: id }
    if (tag === 2 && id > 0) return { type: 'ready', id }
    if (tag === 3 && id > 0) return { type: 'decline', id }
    if (tag === 4 && id < answers.length) return { type: 'answer', value: id }
    return
  }
  if (tag === 11 && n === 3 && validPollID(id) && drill < 2) return { type: 'poll', id, question: drill }
  if (
    tag === 13 &&
    n === 6 &&
    validPollID(id) &&
    fields.slice(2).every((v: number) => v === 0 || (v >= 3 && v < 100000))
  )
    return { type: 'distribution', id, counts: fields.slice(2) }
  if (tag === 5 && n === 3) return { type: 'pong', at: id, clock: drill }
  if (
    tag === 6 &&
    n === 6 &&
    id > 0 &&
    drill < 8 &&
    root >= 36 &&
    root <= 84 &&
    bpm >= 40 &&
    bpm <= 220 &&
    tuning >= 4000 &&
    tuning <= 4800
  )
    return { type: 'invite', id, cue: { drill, root, bpm }, tuning: tuning / 10 }
  if (tag === 7 && n === 3 && id > 0) return { type: 'start', id, time: drill }
  if (tag === 8 && n === 2 && id > 0) return { type: 'stop', id }
  if (tag === 9 && n === 2 && id < 3) return { type: 'show', value: id }
  if (tag === 10 && n === 2 && id < prompts.length) return { type: 'prompt', value: id }
}

function encode(event: Wire) {
  switch (event.type) {
    case 'poll':
      return [11, event.id, event.question]
    case 'vote':
      return [12, event.id, event.token, event.option]
    case 'distribution':
      return [13, event.id, ...event.counts]
    case 'ping':
      return [1, event.at]
    case 'ready':
      return [2, event.id]
    case 'decline':
      return [3, event.id]
    case 'answer':
      return [4, event.value]
    case 'pong':
      return [5, event.at, event.clock]
    case 'invite':
      return [6, event.id, event.cue.drill, event.cue.root, event.cue.bpm, Math.round(event.tuning * 10)]
    case 'start':
      return [7, event.id, event.time]
    case 'stop':
      return [8, event.id]
    case 'show':
      return [9, event.value]
    case 'prompt':
      return [10, event.value]
  }
}

export class ClassClock {
  // Use only the quickest recent exchange, so queueing delays have less weight.
  private samples: { stamp: number; travel: number; offset: number }[] = []
  sample(sent: number, remote: number, now: number) {
    const travel = now - sent
    if (travel < 0 || travel > 1500) return
    this.samples = [...this.samples.slice(-9), { stamp: now, travel, offset: remote - (sent + now) / 2 }]
  }
  best(now: number) {
    return this.samples
      .filter((x) => now >= x.stamp && now - x.stamp <= 14000)
      .sort((a, b) => a.travel - b.travel)[0]
  }
}

const prefix = '합창1-'
export function classDescription(text: string, host: boolean) {
  if (!text.startsWith(prefix) || text.length > 48000) throw Error('수업 코드를 확인하세요.')
  const { sdp, type } = JSON.parse(atob(text.slice(prefix.length)))
  if (type !== (host ? 'answer' : 'offer') || typeof sdp !== 'string' || sdp.length > 35000)
    throw Error('상대편 코드를 확인하세요.')
  const parts = sdp.replace(/\r/g, '').split('\nm=').slice(1)
  const expected = host ? 'recvonly' : 'sendonly'
  if (
    parts.length !== 3 ||
    !parts[0].startsWith('audio ') ||
    !parts[1].startsWith('video ') ||
    !parts[2].startsWith('application ') ||
    !parts.slice(0, 2).every(
      (m: string) =>
        m
          .split('\n')
          .filter((line) => /^a=(sendonly|recvonly|sendrecv|inactive)$/.test(line))
          .join() ===
        'a=' + expected,
    )
  )
    throw Error('강사에게서만 영상과 음성을 받을 수 있습니다.')
  return { type, sdp } as RTCSessionDescriptionInit
}
export class Seat {
  private peer: Direct
  private timer?: number
  private ping?: number
  private closed = false
  private queue: Promise<void> = Promise.resolve()
  private offset = new ClassClock()
  response = ''
  selection: '대기' | '준비' | '관찰' | '진행' = '대기'
  state: '초대 중' | '연결 중' | '입장' | '종료' = '초대 중'
  get open() {
    return this.state === '입장' && this.peer.open
  }
  get timing() {
    return this.offset.best(performance.now())
  }
  readonly id: number
  readonly host: boolean
  private update: () => void
  private receive: (seat: Seat, event: ClassEvent) => void
  private lost: (seat: Seat) => void
  constructor(
    id: number,
    host: boolean,
    update: Seat['update'],
    receive: Seat['receive'],
    media: (stream: MediaStream) => void,
    lost: Seat['lost'],
  ) {
    this.id = id
    this.host = host
    this.update = update
    this.receive = receive
    this.lost = lost
    this.peer = connect({
      media,
      lost: () => this.close(),
      open: () => {
        if (this.closed) return
        this.state = '입장'
        this.update()
        if (!this.host) {
          let count = 0
          const sync = () => {
            if (this.closed) return
            this.ping = Math.round(performance.now())
            this.send({ type: 'ping', at: this.ping })
            this.timer = window.setTimeout(sync, ++count < 5 ? 160 : 3500)
          }
          sync()
        }
      },
      data: (data) => {
        const event = decodeClass(data, this.host)
        if (!this.open || !event) return
        if (event.type === 'ping')
          this.send({ type: 'pong', at: event.at, clock: Math.round(performance.now()) })
        else if (event.type === 'pong') {
          if (this.ping !== event.at) return
          this.ping = undefined
          this.offset.sample(event.at, event.clock, performance.now())
          this.update()
        } else this.receive(this, event)
      },
    })
  }
  send(event: Wire) {
    if (!this.open) return false
    const payload = JSON.stringify(encode(event))
    return !!decodeClass(payload, !this.host) && this.peer.send(payload)
  }
  // Serialise rapid start/stop requests so an older replaceTrack cannot leave media on.
  publish(stream?: MediaStream, preview?: HTMLVideoElement | null) {
    const job = async () => {
      if (!this.open || !this.host) return
      try {
        const tracks = [stream?.getAudioTracks()[0], stream?.getVideoTracks()[0]]
        await this.peer.publish(stream, preview)
        if (!this.send({ type: 'show', value: tracks[1] ? 2 : tracks[0] ? 1 : 0 })) this.close()
      } catch {
        this.close()
      }
    }
    return (this.queue = this.queue.then(job, job))
  }
  async pair(code = '') {
    const description = code ? classDescription(code.trim(), this.host) : undefined
    if (!this.host && !description) throw Error('강사의 초대 코드가 필요합니다.')
    const local = await this.peer.exchange(description)
    if (code && !this.open && !this.closed) this.state = '연결 중'
    return local ? prefix + btoa(JSON.stringify(local)) : ''
  }
  close() {
    if (this.closed) return
    this.closed = true
    this.state = '종료'
    window.clearTimeout(this.timer)
    this.peer.close()
    this.lost(this)
  }
}
