import { Command } from '../Command.tsx'
import { ui, term } from '../i18n/index.ts'
import { useEffect, useRef, useState } from 'react'
import { SR, clamp, seconds, type Track } from '../audio/core.ts'
import { Num, type Props } from './fields.tsx'
import type { Stem } from './ensemble.ts'

export function Double({ s, stems, target }: Props & { stems: Stem[]; target: Stem }) {
  const [pick, select] = useState('')
  const other = stems.find((x) => x.part.id === pick && x !== target) ?? stems.find((x) => x !== target)
  const [a, z] = s.coach.range,
    [at, seek] = useState(a)
  const cues = s.song.lyrics?.cues ?? []
  const [cue, edit] = useState(-1)
  const t = cue >= 0 && cues[cue] ? cues[cue].t : at
  const left = clamp(t - 0.35, 0, s.duration),
    right = Math.min(s.duration, t + 0.85)
  const playing = useRef<AudioBufferSourceNode | undefined>(undefined)
  const request = useRef(0)
  function stop() {
    request.current++
    playing.current?.stop()
    playing.current = undefined
  }
  useEffect(() => stop, [other?.part.id, target.part.id, t, a, z])
  if (!other) return null
  const tracks = [target.track, other.track]
  const marks = tracks.map((tr) => tr.diction?.[cue])
  const time = (x: number) => ((x - left) / (right - left)) * 480
  const idx = (tr: Track, t: number) => Math.round((t - tr.start) * SR)
  const points = 600
  const path = (tr: Track) => {
    const from = idx(tr, left),
      step = (idx(tr, right) - from) / points
    const out = []
    for (let n = 0; n < points; n++) {
      let hi = 0,
        lo = 0
      for (
        let k = Math.max(0, Math.floor(from + n * step));
        k < Math.min(tr.samples.length, from + (n + 1) * step);
        k++
      ) {
        hi = Math.max(hi, tr.samples[k])
        lo = Math.min(lo, tr.samples[k])
      }
      out.push(
        'M' +
          ((480 * n) / points).toFixed(1) +
          ' ' +
          (32 - hi * 31).toFixed(1) +
          'V' +
          (32 - lo * 31).toFixed(1),
      )
    }
    return out.join('')
  }
  async function play(index: number) {
    if (s.waiting || s.liveOn || s.coach.run) return
    s.stop()
    s.coach.stopTone?.()
    stop()
    const token = request.current
    const ctx = (s.ctx ??= new AudioContext({ latencyHint: 'interactive' }))
    await ctx.resume()
    if (token !== request.current || s.modal !== 'coach' || s.liveOn || s.mode) return
    const src = ctx.createBufferSource(),
      buffer = ctx.createBuffer(2, Math.max(1, Math.round((right - left) * SR)), SR)
    for (let i = 0; i < 2; i++) {
      const tr = tracks[index === 2 ? i : index]
      const d = buffer.getChannelData(i),
        from = idx(tr, left)
      for (let k = 0; k < d.length; k++)
        d[k] = (tr.samples[k + from] ?? 0) * Math.min(1, k / 180, (d.length - k) / 180)
    }
    src.buffer = buffer
    src.connect(ctx.destination)
    src.start()
    playing.current = src
    s.coach.stopTone = stop
    src.onended = () => {
      if (playing.current === src) playing.current = undefined
      if (s.coach.stopTone === stop && token === request.current) s.coach.stopTone = undefined
      src.disconnect()
    }
  }
  return (
    <details
      className="double-review"
      onToggle={(e) => {
        if (!e.currentTarget.open) stop()
      }}
    >
      <summary>{ui('더블링 원래 시차 듣기')}</summary>
      <p>
        {ui('기준은')} {target.part.name}
        {ui('입니다. 믹스 보정을 빼고 두 원음을 같은 축에 표시합니다.')}
      </p>
      <label>
        {ui('맞출 녹음')}
        <select value={other.part.id} onChange={(e) => select(e.target.value)}>
          {stems
            .filter((x) => x !== target)
            .map((x) => (
              <option key={x.part.id} value={x.part.id}>
                {x.part.name}
              </option>
            ))}
        </select>
      </label>
      {cues.length > 0 && (
        <label>
          {ui('비교할 음절')}
          <select value={cue} onChange={(e) => edit(+e.target.value)}>
            <option value="-1">{ui('시간 직접 선택')}</option>
            {cues.map(
              (v, i) =>
                v.t >= a &&
                v.t < z && (
                  <option key={i} value={i}>
                    {v.text}　{seconds(v.t, true)}
                  </option>
                ),
            )}
          </select>
        </label>
      )}
      {cue < 0 && <Num title={ui('두 녹음 비교 시각')} min={a} max={z} step={0.01} value={at} set={seek} />}
      <div className="tools">
        {[0, 1, 2].map((v, i) => (
          <button key={v} onClick={() => void play(i).catch(s.error)}>
            {term(['기준만', '더블만', '좌우로 듣기'][i])}
          </button>
        ))}
        <Command symbol="stop" label={ui('듣기 중지')} onClick={stop} />
      </div>
      <small>
        {seconds(left, true)} ~ {seconds(right, true)}
        {'　'}
        {ui('·　위 기준 / 아래 더블')}
      </small>
      {tracks.map((tr, i) => (
        <svg
          key={i}
          className="double-wave"
          preserveAspectRatio="none"
          viewBox="0 0 480 64"
          aria-label={i ? ui('더블 원음') : ui('기준 원음')}
        >
          <path d={path(tr)} stroke={i ? '#f5c68d' : '#b3e88a'} strokeWidth={1} />
          <path d={'M' + time(t) + ' 0V64'} stroke="#e9eaee" strokeDasharray="3 2" />
          {(['consonant', 'vowel', 'coda'] as const).map((k, j) => {
            const n = marks[i]?.[k]
            return (
              n != null && (
                <path
                  key={k}
                  d={'M' + time(n) + ' 0V64'}
                  stroke={['#6dc6ff', '#f5ed6c', '#f28b86'][j]}
                  strokeWidth="2"
                />
              )
            )
          })}
        </svg>
      ))}
      {cue >= 0 && (
        <p>
          {ui(
            '두 녹음의 복습에서 각각 발음을 정렬하면 첫 자음·모음·끝 자음 추정 위치가 표시됩니다. 마지막 소리는 원음으로 확인하세요.',
          )}
        </p>
      )}
      {(['consonant', 'vowel', 'coda'] as const).map((k, j) => {
        const first = marks[0]?.[k],
          second = marks[1]?.[k]
        return (
          first != null &&
          second != null && (
            <p key={k}>
              {term(['첫 자음', '모음', '끝 자음'][j])}　{seconds(first, true)} → {seconds(second, true)}
              {'　'}
              {ui('·　녹음 위치 차')} {Math.round((second - first) * 1000)}ms
            </p>
          )
        )
      })}
    </details>
  )
}
