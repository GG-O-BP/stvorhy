import { useEffect, useRef, useState } from 'react'
import { readAsset, putAsset } from '../../history.ts'
import { saveFile, decode } from '../../audio/io.ts'
import { seconds, SR } from '../../audio/core.ts'
import { Check, Num, Field } from '../fields.tsx'
import { context, span, type ToolProps } from './shared.tsx'
import { amend, type LogItem } from './log.ts'
import { cutLimits } from '../next/audition.ts'
import { tr } from './catalog.ts'
export function useBlob(profile: string, id?: string) {
  const [value, set] = useState<{ id: string; profile: string; blob: Blob; url: string }>()
  useEffect(() => {
    set(undefined)
    let live = true,
      url = ''
    if (id)
      void readAsset<Blob>(profile, id)
        .then((blob) => {
          if (live && blob instanceof Blob) {
            url = URL.createObjectURL(blob)
            set({ id, profile, url, blob })
          }
        })
        .catch(() => {})
    return () => {
      live = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [profile, id])
  return value?.id === id && value?.profile === profile ? value : undefined
}
function Layer({ p, e, active }: { p: ToolProps; e: LogItem; active: boolean }) {
  const data = useBlob(p.s.coach.profile, e.media)
  const [points, draw] = useState('')
  useEffect(() => {
    let live = true
    if (data && active && p.id === 'I08')
      void data.blob
        .arrayBuffer()
        .then((bytes) => decode(bytes))
        .then(({ left }) => {
          const offset = Math.round((e.value ?? 0) * SR)
          const dx = Math.max(1, Math.ceil((left.length - offset) / 240))
          const peaks = Array.from({ length: 240 }, (_, i) => {
            const from = offset + i * dx
            let v = 0
            for (let j = from; j < from + dx; j += 4) v = Math.max(v, Math.abs(left[j] ?? 0))
            return 'M' + i + ' ' + (20 - 20 * v) + 'v' + 40 * v
          })
          if (live) draw(peaks.join(' '))
        })
        .catch(() => {})
    return () => {
      live = false
    }
  }, [data, active, e.value])
  return (
    <div className="tool-line">
      <Check
        title={e.text + ' · ' + new Date(e.at).toLocaleTimeString()}
        value={active}
        set={(v) => amend(p.s, e, { done: v })}
      />
      {data && (
        <>
          <video
            controls
            playsInline
            preload="metadata"
            src={data.url}
            data-layer={active ? 'yes' : 'no'}
            data-start={e.value ?? 0}
          />
          {points && (
            <svg className="tool-trace" viewBox="0 0 240 40">
              <path d={points} stroke="#125e56" />
            </svg>
          )}
          <small>
            {tr('소개·준비', 'Intro', '準備')} {seconds(e.value ?? 0, true)} · {tr('가창', 'Song', '歌')}{' '}
            {seconds((e.values?.[0] ?? 0) - (e.value ?? 0), true)}
          </small>
          <div className="tools">
            {['N104', 'N116'].map((id) => (
              <button
                key={id}
                onClick={() => {
                  p.s.coach.drafts.set('clipId', e.id)
                  p.s.coach.browse(id, p.r)
                }}
              >
                {id === 'N104'
                  ? tr('제출 요건 점검', 'Check requirements', '提出条件確認')
                  : tr('공유 범위 자르기', 'Trim for sharing', '共有範囲の切り出し')}{' '}
                →
              </button>
            ))}
          </div>
          {active && p.id === 'I07' && (
            <button
              onClick={async () => {
                try {
                  await saveFile(
                    'audition.' + (data.blob.type.includes('mp4') ? 'mp4' : 'webm'),
                    new Uint8Array(await data.blob.arrayBuffer()),
                    data.blob.type,
                  )
                } catch (err) {
                  p.s.error(err)
                }
              }}
            >
              {tr('이 촬영본만 사본 저장', 'Export only this cut', 'この動画だけ書き出す')}
            </button>
          )}
        </>
      )}
    </div>
  )
}
export function Film(p: ToolProps) {
  const { s, id, r } = p,
    { c, here, add } = context(p),
    split = id === 'I08'
  const rule = cutLimits(c.drafts.get('cut-limit'), s.song.uid)
  const [includeIntro, include] = useState(!split && rule.inc)
  const [mic, audio] = useState(false),
    [cam, camera] = useState(false),
    [name, write] = useState(''),
    [limit, duration] = useState(split ? 60 : rule.limit)
  const [state, set] = useState<'idle' | 'open' | 'intro' | 'sing'>('idle'),
    [time, tick] = useState(0)
  const capture = useRef<MediaRecorder | null>(null),
    preview = useRef<HTMLVideoElement>(null),
    started = useRef(0),
    entrance = useRef(-1),
    root = useRef<HTMLDivElement>(null)
  const active = useRef(true)
  const profile = c.profile
  const stop = () => {
    if (capture.current?.state === 'recording') capture.current.stop()
    capture.current?.stream.getTracks().forEach((t) => t.stop())
  }
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
      stop()
    }
  }, [])
  useEffect(() => {
    if (state !== 'sing' && state !== 'intro') return
    const timer = setInterval(() => {
      const elapsed = (performance.now() - started.current) / 1000
      tick(elapsed)
      if (
        (includeIntro
          ? elapsed >= limit
          : entrance.current >= 0 && elapsed - entrance.current >= (split ? r[1] - r[0] : limit)) ||
        elapsed >= limit + 300
      )
        stop()
    }, 80)
    return () => clearInterval(timer)
  }, [state, limit, includeIntro, r[0], r[1]])
  const begin = async () => {
    if (!cam || !mic || capture.current) return
    set('open')
    let stream: MediaStream | undefined
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true })
      if (!active.current || c.profile !== profile) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      const rec = new MediaRecorder(stream, { videoBitsPerSecond: 1650000, audioBitsPerSecond: 128000 })
      capture.current = rec
      let uninterrupted = true
      rec.onpause = rec.onerror = () => {
        uninterrupted = false
      }
      for (const track of stream.getTracks()) {
        track.onended = () => {
          if (rec.state === 'recording') uninterrupted = false
        }
        track.onmute = () => {
          if (rec.state === 'recording') uninterrupted = false
        }
      }
      const chunks: Blob[] = []
      rec.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data)
      }
      rec.onstop = async () => {
        const t = (performance.now() - started.current) / 1000,
          offset = Math.max(0, entrance.current)
        rec.stream.getTracks().forEach((t) => t.stop())
        capture.current = null
        if (preview.current) preview.current.srcObject = null
        try {
          if (chunks.length && c.profile === profile) {
            const blob = new Blob(chunks, { type: rec.mimeType || chunks[0].type }),
              media = crypto.randomUUID()
            await putAsset(profile, media, blob)
            if (c.profile === profile)
              add({
                source: songId,
                range: r,
                media,
                tag: split ? 'layer' : 'cut',
                data: JSON.stringify({
                  capture: 1,
                  uninterrupted,
                  marked: entrance.current >= 0,
                  limit,
                  includeIntro,
                }),
                text: name || '#' + (here.length + 1),
                values: [t],
                value: offset,
                done: false,
                take: undefined,
              })
          }
        } catch (e) {
          s.error(e)
        } finally {
          if (active.current) set('idle')
        }
      }
      const songId = s.song.uid
      if (preview.current) preview.current.srcObject = stream
      entrance.current = -1
      started.current = performance.now()
      rec.start(500)
      tick(0)
      set('intro')
    } catch (e) {
      stream?.getTracks().forEach((t) => t.stop())
      capture.current = null
      set('idle')
      s.error(e)
    }
  }
  const selected = () =>
    Array.from(root.current?.querySelectorAll<HTMLVideoElement>('video[data-layer=yes]') ?? [])
  const play = (videos: HTMLVideoElement[]) => {
    if (!videos.length) return
    const master = videos[0]
    for (const v of videos) {
      v.currentTime = Number(v.dataset.start)
      v.volume = 1 / videos.length
      void v.play().catch(s.error)
    }
    master.ontimeupdate = () => {
      const t = master.currentTime - Number(master.dataset.start)
      if (t >= r[1] - r[0]) return videos.forEach((v) => v.pause())
      for (const v of videos.slice(1)) {
        const target = t + Number(v.dataset.start)
        if (Math.abs(target - v.currentTime) > 0.08 && !v.seeking) v.currentTime = target
      }
    }
    master.onpause = () => videos.slice(1).forEach((v) => v.pause())
  }
  const rows = here.filter((x) => !split || span(x.range) === span(r))
  return (
    <div ref={root}>
      <p>
        {split
          ? tr(
              '같은 구간의 선택한 영상만 동시 재생합니다. 원본별로 보관하며 혼합 점수는 없습니다.',
              'Play selected layers of this range. Originals remain separate and unscored.',
              '同区間の選択した映像だけ同期。原本別、採点なし。',
            )
          : tr(
              '소개부터 촬영하고 곡 시작을 누르세요. 선택한 촬영본 전체를 저장합니다.',
              'Record your intro then mark song start. Export includes that entire cut.',
              '紹介から撮影し歌の開始を指定。選んだ動画全体を保存します。',
            )}
      </p>
      {state === 'idle' && (
        <>
          <Field title={tr('오디션·파트', 'Audition or part', '審査・パート')} value={name} set={write} />
          {!split && (
            <Check
              title={tr('제한 시간에 소개 포함', 'Include intro in limit', '自己紹介を制限に含む')}
              value={includeIntro}
              set={include}
            />
          )}
          {!split && (
            <Num
              title={
                includeIntro
                  ? tr('전체 제한 (초)', 'Time limit (s)', '制限 (秒)')
                  : tr('가창 제한 (초)', 'Song limit (s)', '制限 (秒)')
              }
              value={limit}
              set={duration}
              min={1}
              max={900}
              step={0.1}
            />
          )}
          <Check
            title={tr(
              '음성 녹음 및 기기 보관 동의',
              'Consent to record and store audio',
              '音声の録音・保存に同意',
            )}
            value={mic}
            set={audio}
          />
          <Check
            title={tr(
              '카메라 촬영 및 기기 보관 동의',
              'Consent to record and store video',
              '映像の録画・保存に同意',
            )}
            value={cam}
            set={camera}
          />
          <button disabled={!mic || !cam || (split && r[1] - r[0] < 0.25)} onClick={begin}>
            ● {tr('촬영 시작', 'Start filming', '撮影開始')}
          </button>
        </>
      )}
      <video hidden={state === 'idle'} autoPlay muted playsInline ref={preview} />
      {state !== 'idle' && (
        <div className="tools">
          {state === 'intro' && (
            <button
              onClick={() => {
                entrance.current = (performance.now() - started.current) / 1000
                set('sing')
              }}
            >
              ♪ {tr('곡 시작', 'Song starts', '曲開始')}
            </button>
          )}
          <button onClick={stop}>
            ■ {seconds(Math.max(0, includeIntro ? time : time - Math.max(0, entrance.current)), true)}
          </button>
        </div>
      )}
      {split && (
        <div className="tools">
          <button onClick={() => play(selected())}>▶ {span(r)}</button>
          <button onClick={() => selected().forEach((v) => v.pause())}>■</button>
        </div>
      )}
      <div className="tool-split">
        {rows.map((e) => (
          <Layer key={e.id} p={p} e={e} active={!!e.done} />
        ))}
      </div>
    </div>
  )
}
