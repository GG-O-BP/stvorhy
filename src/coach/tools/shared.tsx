import { Command } from '../../Command.tsx'
import { newScore } from '../score.ts'
import { attachFile } from '../next/material.ts'
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { SR, seconds, midi, noteName, clamp, type Frame, type Segment, type Track } from '../../audio/core.ts'
import { read, type Summary } from '../../history.ts'
import type { Studio } from '../../studio.ts'
import { ui } from '../../i18n/index.ts'
import { excerpt } from '../listening.ts'
import { selectedFrames, voiced } from '../analysis.ts'
import { single } from '../session.ts'
import { title, tr } from './catalog.ts'
import { amend, log, type Details, type LogItem } from './log.ts'
export const span = ([a, b]: Segment) => seconds(a, true) + ' – ' + seconds(b, true)
export const date = (t: number) => new Date(t).toLocaleDateString()
export const signed = (n?: number, unit = '') =>
  n == null || !Number.isFinite(n) ? '—' : (n > 0 ? '+' : '') + +n.toFixed(1) + unit
export const cut = (r: Segment, pad = 0.15): Segment => [Math.max(0, r[0] - pad), r[1] + pad]
export function usePlayer(s: Studio) {
  const ref = useRef<{ token: number; nodes: AudioBufferSourceNode[]; gains: GainNode[] }>({
    token: 0,
    nodes: [],
    gains: [],
  })
  const [playing, set] = useState('')
  const startTime = useRef(0)
  const excerptRange = useRef<Segment>([0, 0])
  const stop = () => {
    const p = ref.current
    p.token++
    for (const n of p.nodes) {
      n.onended = null
      n.stop()
      n.disconnect()
    }
    p.nodes = []
    p.gains = []
    set('')
  }
  useEffect(() => stop, [s, s.song, s.prefs.profile])
  const switchTo = (i: number) => {
    const p = ref.current
    p.gains.forEach((g, j) => g.gain.setTargetAtTime(Number(i === j), g.context.currentTime, 0.008))
  }
  const play = async (
    name: string,
    tracks: (Track | Summary | Float32Array)[],
    range: Segment,
    solo?: number,
    bed?: Float32Array,
    repeats = 1,
  ) => {
    if (!tracks.length || s.liveOn || s.waiting || s.stage) return
    stop()
    if (playing === name) return
    if (s.mode) s.stop()
    const p = ref.current,
      token = p.token
    const ctx = (s.ctx ??= new AudioContext({ latencyHint: 'interactive' }))
    await ctx.resume()
    const clips = await Promise.all(
      tracks.map(async (t) => {
        if (t instanceof Float32Array) return t
        const track =
          'id' in t
            ? s.coach.records.some((x) => x.id === t.id)
              ? (await read(t.id))?.student
              : undefined
            : t
        return track && excerpt(track, range)
      }),
    )
    if (token !== p.token || s.liveOn) return
    if (clips.some((x) => !x?.length)) return s.notify('이 범위에 들을 수 있는 소리가 없습니다.')
    if (bed?.length) clips.push(bed)
    set(name)
    const nodes = clips.map((clip, i) => {
      const node = ctx.createBufferSource(),
        g = ctx.createGain(),
        buf = ctx.createBuffer(1, clip!.length, SR)
      buf.getChannelData(0).set(clip!)
      node.buffer = buf
      node.connect(g).connect(ctx.destination)
      g.gain.value =
        i === tracks.length ? 0.4 : solo == null ? 1 / Math.max(1, tracks.length) : Number(i === solo)
      if (i < tracks.length) p.gains.push(g)
      return node
    })
    p.nodes = nodes
    const when = ctx.currentTime + 0.025
    startTime.current = when
    excerptRange.current = range
    nodes.reduce((a, b) => (a.buffer!.length > b.buffer!.length ? a : b)).onended = () => {
      if (p.token === token) stop()
    }
    nodes.forEach((n) => {
      if (repeats > 1) {
        n.loop = true
        n.start(when)
        n.stop(when + n.buffer!.duration * repeats)
      } else n.start(when)
    })
  }
  return {
    playing,
    // Read the already scheduled source time without seeking the studio.
    // A two-pass comparison has a silent gap before returning to the start.
    sourceTime: (gap?: number) => {
      if (!ref.current.nodes.length || !s.ctx) return
      const [a, b] = excerptRange.current
      const length = b - a
      let t = s.ctx.currentTime - startTime.current
      if (gap != null && t >= length + gap) t -= length + gap
      return t >= 0 && t < length ? a + t : undefined
    },
    elapsed: () =>
      ref.current.nodes.length ? Math.max(0, (s.ctx?.currentTime ?? 0) - startTime.current) : 0,
    stop,
    switchTo,
    // The tuning exercise supplies two independent generated voices. Retune
    // just one preview node, never a studio track or the shared audio clock.
    tunePreview: (index: number, cents: number) => {
      const node = ref.current.nodes[index]
      if (node && Number.isFinite(cents))
        node.detune.setTargetAtTime(clamp(cents, -100, 100), node.context.currentTime, 0.012)
    },
    play: (
      name: string,
      tracks: (Track | Summary | Float32Array)[],
      range: Segment,
      solo?: number,
      bed?: Float32Array,
      repeats = 1,
    ) => void play(name, tracks, range, solo, bed, repeats).catch(s.error),
  }
}
export type ToolProps = {
  s: Studio
  id: string
  r: Segment
  select: (r: Segment) => void
  player: ReturnType<typeof usePlayer>
}
export function context({ s, id, r, player }: ToolProps) {
  const c = s.coach,
    b = c.book,
    song = s.song,
    take = s.current,
    voice = s.demo ? undefined : song.student,
    guide = song.guide,
    logs = (b.entries ?? []).filter((e) => e.tool === id)
  const here = logs.filter((e) => e.source === song.uid)
  const add = (data: Details) => log(s, id, r, data)
  const listen = (source: Track | Summary | Float32Array | undefined, range = r, name = '▶ ' + span(range)) =>
    source && (
      <button type="button" onClick={() => player.play(name, [source], range)}>
        {player.playing === name ? '■ ' + name.replace(/^▶\s*/, '') : name}
      </button>
    )
  const go = (tool: string) => (
    <button data-related={tool} onClick={() => c.browse(tool)}>
      {title(tool)} →
    </button>
  )
  const retry = (range = r) => {
    player.stop()
    s.setLoop(range, true)
    s.play('record')
  }
  return { c, b, song, take, voice, guide, logs, here, add, listen, go, retry }
}
export function History({
  p,
  rows,
  children,
}: {
  p: ToolProps
  rows?: LogItem[]
  children?: (e: LogItem) => ReactNode
}) {
  const { c, listen, logs } = context(p)
  return (
    <>
      {(rows ?? logs).map((e) => (
        <div className="tool-line" key={e.id}>
          <small>
            {date(e.at)} · {span(e.range)}
          </small>
          <strong>
            {e.tag} {e.text} {e.value}
          </strong>
          {children?.(e)}
          <div className="tools">
            {listen(
              c.records.find((n) => n.id === e.take),
              e.range,
              '▶ ' + new Date(e.at).toLocaleTimeString(),
            )}
            <Command onClick={() => amend(p.s, e)} symbol="delete" label={ui('삭제')} />
          </div>
        </div>
      ))}
    </>
  )
}
export function Trace({
  lines,
  r,
  band,
  marks,
  a4 = 440,
}: {
  lines: (Frame[] | undefined)[]
  r: Segment
  band?: Segment
  marks?: { start: number; end: number; pitch: number }[]
  a4?: number
}) {
  const series = lines.map((data) => selectedFrames(data ?? [], r))
  let lo = Infinity,
    hi = -Infinity
  for (const f of series.flat())
    if (voiced(f)) {
      const m = midi(f.hz, a4)
      lo = Math.min(lo, m)
      hi = Math.max(hi, m)
    }
  for (const n of marks ?? []) {
    lo = Math.min(lo, n.pitch)
    hi = Math.max(hi, n.pitch)
  }
  if (!Number.isFinite(lo) || r[0] >= r[1]) return null
  lo = Math.floor(lo) - 1
  hi = Math.max(lo + 5, Math.ceil(hi) + 1)
  const y = (m: number) => clamp(8 + (85 * (hi - m)) / (hi - lo), 4, 96)
  return (
    <svg
      role="img"
      aria-label={tr('구간 음정선', 'Pitch traces', '区間の音程')}
      className="tool-trace"
      viewBox="0 0 360 104"
    >
      {band && (
        <rect
          x="33"
          width="324"
          y={y(band[1])}
          height={Math.max(0, y(band[0]) - y(band[1]))}
          fill="#c7eadd"
        />
      )}
      {[hi, lo].map((v) => (
        <text key={v} x="1" y={y(v) + 4} fontSize="12">
          {noteName(v)}
        </text>
      ))}
      {marks?.map((n, i) => (
        <rect
          key={i}
          data-note={noteName(n.pitch)}
          x={34 + (320 * (n.start - r[0])) / (r[1] - r[0])}
          y={y(n.pitch) - 2.5}
          width={Math.max(0.5, (320 * (n.end - n.start)) / (r[1] - r[0]) - 1)}
          height="5"
          fill="#84939a"
        />
      ))}
      {series.map((data, j) => {
        let t = -1
        const d = data
          .map((f) => {
            if (!voiced(f)) {
              t = -1
              return ''
            }
            const cmd = f.t - t > 0.045 ? 'M' : 'L'
            t = f.t
            return (
              cmd +
              (34 + (320 * (f.t - r[0])) / (r[1] - r[0])).toFixed(2) +
              ',' +
              y(midi(f.hz, a4)).toFixed(2)
            )
          })
          .join('')
        return (
          <path
            key={j}
            d={d}
            fill="none"
            stroke={['#84939a', '#00674e', '#a43e04', '#6445a2'][j % 4]}
            strokeWidth={j ? 1.7 : 4}
            strokeDasharray={j > 1 ? '3 2' : undefined}
          />
        )
      })}
    </svg>
  )
}
export const ToolContext = createContext<ToolProps | undefined>(undefined)
export function AddScore({ lyrics = false }: { lyrics?: boolean }) {
  const p = useContext(ToolContext)
  const [visible, show] = useState(false),
    [ready, done] = useState(''),
    [busy, set] = useState(false)
  if (!p) return null
  const { s, player } = p
  const load = async (f: File) => {
    player.stop()
    set(true)
    done('')
    try {
      if (await attachFile(s, f, lyrics)) {
        done(f.name)
        show(false)
      }
    } finally {
      set(false)
    }
  }
  const title = lyrics
    ? tr('시간 가사 추가 · LRC', 'Add timed lyrics · LRC', '時刻付き歌詞を追加 · LRC')
    : tr('악보 추가 · MIDI / MusicXML', 'Add score · MIDI / MusicXML', '楽譜を追加 · MIDI / MusicXML')
  return (
    <>
      <button aria-expanded={visible} onClick={() => show(!visible)} disabled={busy}>
        {title}
      </button>
      {visible && (
        <div className="tool-line">
          <small>
            {tr('선택한 소절을 유지합니다.', 'Keeps your selection.', '選択区間を維持。')} {span(p.r)}
          </small>
          {lyrics && (
            <small>
              [00:01.50] {tr('원문 | 가나 | 뜻', 'Lyrics | Kana | Meaning', '原文 | かな | 意味')}
            </small>
          )}
          {(lyrics ? s.song.lyrics?.cues.length : s.song.sheet) ? (
            <strong>
              {tr(
                '파일을 선택하면 기존 자료를 교체합니다.',
                'Selecting a file replaces existing material.',
                '選択すると既存の素材を置き換えます。',
              )}
            </strong>
          ) : null}
          <label>
            {title}
            <input
              autoFocus
              type="file"
              disabled={busy}
              accept={lyrics ? '.lrc' : '.mid,.midi,.mxl,.musicxml,.xml'}
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) void load(f).catch(s.error)
              }}
            />
          </label>
          {!lyrics && (
            <button
              disabled={busy}
              onClick={() => {
                player.stop()
                const c = s.coach
                c.draft ??= s.song.sheet ?? newScore(s.prefs.bpm)
                c.scoreReturn = { id: p.id, song: s.song, range: [...p.r] }
                c.focusDraft = true
                c.show('훈련')
              }}
            >
              {s.coach.draft || s.song.sheet
                ? tr('악보 편집 열기', 'Edit score', '楽譜を編集')
                : ui('빈 악보에서 시작')}
            </button>
          )}
          <Command
            disabled={busy}
            onClick={() => show(false)}
            symbol="cancel"
            label={tr('취소', 'Cancel', 'キャンセル')}
          />
        </div>
      )}
      {ready && <small role="status">✓ {ready}</small>}
    </>
  )
}
function Missing({ record }: { record?: boolean }) {
  const p = useContext(ToolContext)
  if (!p) return null
  const { s, player, r } = p
  return (
    <div className="tools">
      {record ? (
        <>
          <Command
            symbol="record"
            label={'● ' + tr('이어서 녹음', 'Record now', '録音する')}
            onClick={() => {
              player.stop()
              if (!s.free) s.setLoop(r, true)
              s.coach.start({ ...single, log: { tool: p.id, details: {}, returnTo: p.id } })
            }}
          />
          <Command
            symbol="history"
            label={ui('레슨 기록')}
            onClick={() => s.coach.requestMaterial(p.id, r, 'records')}
          />
        </>
      ) : (
        <>
          {(p.id.startsWith('F') || p.id === 'I05' || p.id === 'C04') &&
            s.duration > 0 &&
            (s.song.lyrics?.cues.length ? (
              <button onClick={() => p.select([0, s.duration])}>
                {tr('곡 전체 가사 보기', 'Show lyrics for whole song', '曲全体の歌詞')}
              </button>
            ) : (
              <AddScore lyrics />
            ))}
          <Command
            symbol="library"
            label={ui('곡 보관함')}
            onClick={() => s.coach.requestMaterial(p.id, r, 'library')}
          />
          <Command
            symbol="import"
            label={ui('곡 불러오기')}
            onClick={() => s.coach.requestMaterial(p.id, r, 'import')}
          />
          <Command
            symbol="training"
            label={ui('트레이닝')}
            onClick={() => s.coach.requestMaterial(p.id, r, 'training')}
          />
        </>
      )}
    </div>
  )
}
export const needVoice = () => (
  <>
    <p>
      {tr(
        '먼저 내 목소리를 녹음하거나 레슨 기록에서 테이크를 여세요.',
        'Record a take or open one in History.',
        '録音するか履歴からテイクを開いてください。',
      )}
    </p>
    <Missing record />
  </>
)
export const needGuide = () => (
  <>
    <p>
      {tr(
        '목표 음이나 가사가 있는 곡에서 열어 주세요.',
        'Open a song with a melody or lyrics.',
        '音程や歌詞がある曲を開いてください。',
      )}
    </p>
    <Missing />
  </>
)
export function Choose({
  disabled,
  name,
  value,
  items,
  set,
}: {
  name: string
  disabled?: boolean
  value: string
  items: [string, string][]
  set: (key: string) => void
}) {
  return (
    <label>
      {name}
      <select disabled={disabled} aria-label={name} value={value} onChange={(e) => set(e.target.value)}>
        {items.map(([key, label]) => (
          <option value={key} key={key}>
            {label}
          </option>
        ))}
      </select>
    </label>
  )
}
