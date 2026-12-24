import { Command } from '../Command.tsx'
import { ui, term } from '../i18n/index.ts'
import { ClipPlayer } from '../ClipPlayer.tsx'
import { Reading } from './Sight.tsx'
import { currentCue } from '../phrase.ts'
import { noteStream } from '../audio/noteStream.ts'
import { useCallback, useEffect, useRef, useState } from 'react'
import { readAsset, putAsset } from '../history.ts'
import { seconds, type Segment } from '../audio/core.ts'
import type { Comment } from './book.ts'
import { stamp } from './SongPractice.tsx'
import { Field, Pick, Num, Check, type Props } from './fields.tsx'

export function Clip({ s, note, compact = false }: { note: Comment; compact?: boolean } & Props) {
  const video = useRef<HTMLVideoElement>(null)
  const [url, set] = useState(''),
    [text, write] = useState('마이크 거리')
  const c = s.coach
  const [time, at] = useState(0),
    [duration, measure] = useState(0),
    [speed, rate] = useState(1),
    [repeat, loop] = useState(false)
  const [a, start] = useState(note.loop?.[0] ?? 0),
    [z, end] = useState(note.loop?.[1] ?? 0)
  const sync = note.sync ?? note.range[0],
    pos = time + sync
  const jump = useCallback(
    (t: number) => {
      if (video.current) video.current.currentTime = Math.max(0, t - sync)
    },
    [sync],
  )
  const update = (partial: Partial<Comment>) =>
    c.update({ comments: c.book.comments.map((m) => (m.id === note.id ? { ...m, ...partial } : m)) })
  const cues = s.song.lyrics?.cues ?? [],
    cue = cues[currentCue(cues, pos)]
  useEffect(() => {
    const el = video.current
    if (!el || compact) return
    let frame = 0
    const tick = () => {
      if (repeat && z - a >= 0.1 && el.currentTime >= z - 0.012) el.currentTime = a
      at(el.currentTime)
      if (!el.paused) frame = requestAnimationFrame(tick)
    }
    const begin = () => {
      cancelAnimationFrame(frame)
      tick()
    }
    el.addEventListener('play', begin)
    if (!el.paused) begin()
    return () => {
      cancelAnimationFrame(frame)
      el.removeEventListener('play', begin)
    }
  }, [repeat, a, z, url, compact])
  useEffect(() => {
    let alive = true,
      src = ''
    void readAsset<Blob>(c.profile, note.id)
      .then((blob) => {
        if (alive && blob) {
          src = URL.createObjectURL(blob)
          set(src)
        }
      })
      .catch(s.error)
    return () => {
      alive = false
      if (src) URL.revokeObjectURL(src)
    }
  }, [c.profile, note.id])
  if (compact && url && note.media === 'video')
    return <video src={url} controls playsInline preload="metadata" />
  if (!url) return <small>{ui('첨부 확인 중')}</small>
  if (note.media === 'audio') return <ClipPlayer key={url} url={url} label={ui('첨부 음성')} />
  return (
    <>
      <video
        ref={video}
        src={url}
        controls
        playsInline
        onSeeked={(e) => at(e.currentTarget.currentTime)}
        onEnded={(e) => {
          if (repeat && z > a) {
            e.currentTarget.currentTime = a
            void e.currentTarget.play().catch(s.error)
          }
        }}
        onDurationChange={(e) => {
          const n = e.currentTarget.duration
          if (Number.isFinite(n)) {
            measure(n)
            if (!z) end(n)
          }
        }}
      />
      <div className="tools">
        {[0.5, 0.75, 1].map((v) => (
          <button
            key={v}
            aria-pressed={speed === v}
            onClick={() => {
              if (video.current) {
                video.current.preservesPitch = true
                video.current.playbackRate = v
                rate(v)
              }
            }}
          >
            {ui('영상')} {v}×
          </button>
        ))}
        <button onClick={() => start(time)}>{ui('여기부터')}</button>
        <button onClick={() => end(time)}>{ui('여기까지')}</button>
      </div>
      <small>
        {ui('영상')} {seconds(time, true)} {ui('· 곡')} {seconds(pos, true)}　{cue?.original || cue?.text}
      </small>
      <div className="fields">
        <Num title={ui('영상 반복 시작')} min={0} max={duration || 86400} step={0.01} value={a} set={start} />
        <Num title={ui('영상 반복 끝')} min={0} max={duration || 86400} step={0.01} value={z} set={end} />
      </div>
      <Check
        title={ui('영상 구간 반복')}
        value={repeat}
        set={(v) => {
          if (v && z - a < 0.1) return
          loop(v)
          if (v && video.current) {
            video.current.currentTime = a
            void video.current.play().catch(s.error)
          }
        }}
      />
      <div className="tools">
        <button onClick={() => update({ sync: note.range[0] - time })}>
          {ui('현재 프레임을 구간 시작에 맞추기')}
        </button>
        <Command
          symbol="save"
          label={ui('영상 반복점 저장')}
          disabled={z - a < 0.1}
          onClick={() => update({ loop: [a, z] })}
        />
        <button
          disabled={pos < 0 || pos >= s.duration}
          onClick={() => {
            video.current?.pause()
            s.seek(pos)
            s.open(null)
          }}
        >
          {ui('이 순간의 녹음으로')}
        </button>
      </div>
      {s.song.sheet && <Reading s={s} time={pos} jump={jump} />}

      <Field title={ui('시선·동작·마이크 메모')} value={text} set={write} />
      <button
        onClick={() => {
          const mark = { t: video.current?.currentTime ?? 0, text }
          c.update({
            comments: c.book.comments.map((m) =>
              m === note ? { ...m, marks: [...(m.marks ?? []), mark] } : m,
            ),
          })
        }}
      >
        {ui('영상의 지금 위치에 표시')}
      </button>
      {note.marks?.map((mark, i) => (
        <button
          key={i}
          onClick={() => {
            if (video.current) video.current.currentTime = mark.t
          }}
        >
          {seconds(mark.t, true)} · {mark.text} ·{' '}
          {s.song.lyrics?.cues.filter((x) => x.t <= mark.t + sync).at(-1)?.text}
        </button>
      ))}
    </>
  )
}
export function MediaNotes({ s, range }: Props & { range: Segment }) {
  const c = s.coach,
    p = c.profile,
    r = s.current!
  const buddies = c.book.comments.filter((x) => x.take === r.id)
  const [text, write] = useState(''),
    [author, by] = useState('잘된 점'),
    [parent, pair] = useState(''),
    [record, set] = useState('')
  const ref = useRef<MediaRecorder | null>(null),
    preview = useRef<HTMLVideoElement>(null)
  const guard = useRef(0)
  const pending = useRef<AbortController | null>(null)
  function finish() {
    ++guard.current
    const rec = ref.current
    if (rec && rec.state !== 'inactive') rec.stop()
    pending.current?.abort()
    pending.current = null
    ref.current = null
  }
  useEffect(() => {
    window.addEventListener('pagehide', finish)
    return () => {
      window.removeEventListener('pagehide', finish)
      finish()
    }
  }, [])
  const save = async (media?: Comment['media'], data?: Blob) => {
    const id = crypto.randomUUID()
    if (media) {
      if (!data?.size || !data.type.startsWith(media + '/'))
        throw Error('사용할 수 있는 음성 또는 영상이 없습니다.')
      await putAsset(p, id, data)
    }
    if (c.profile !== p) {
      if (media) await putAsset(p, id, null)
      return
    }
    if (
      c.update({
        comments: [
          { take: r.id, id, range, author, text, media, parent: parent || undefined },
          ...c.book.comments,
        ],
      })
    )
      write('')
    else if (media) await putAsset(p, id, null)
  }
  const start = async (video: boolean) => {
    s.stop()
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined')
      throw Error('이 환경에서는 기기 파일을 첨부하세요.')
    const token = ++guard.current
    set('권한 확인 중')
    const request = (pending.current = new AbortController())
    const { stream, release } = await noteStream(video, s.prefs.device, request.signal, () => {
      if (guard.current === token) {
        finish()
        set('')
      }
    })
    if (guard.current !== token) {
      release()
      return
    }
    try {
      const rec = (ref.current = new MediaRecorder(stream))
      const chunks: Blob[] = []
      rec.ondataavailable = (e) => chunks.push(e.data)
      rec.onstop = () => {
        release()
        if (guard.current === token) set('')
        void save(
          video ? 'video' : 'audio',
          new Blob(chunks, { type: rec.mimeType || chunks[0]?.type }),
        ).catch(s.error)
      }
      rec.onerror = () => {
        finish()
        s.notify('입력 장치를 확인하세요.')
      }
      rec.start(1000)
      if (preview.current) preview.current.srcObject = stream
      set(video ? '영상 녹화 중' : '음성 녹음 중')
    } catch (e) {
      release()
      throw e
    }
  }
  return (
    <>
      <Pick
        title={ui('메모 종류')}
        value={author}
        set={by}
        items={[
          '잘된 점',
          '다음 한 가지',
          '학생 질문',
          '강사 답변',
          '모음·음색 전환',
          '학생이 느낀 전환',
          '교사가 들은 전환',
          '신호에서 본 변화',
          '마이크·시선',
          '분석 조건',
        ]}
      />
      {buddies.length > 0 && (
        <label>
          {ui('이어서 답할 메모')}
          <select aria-label={ui('이어서 답할 메모')} value={parent} onChange={(e) => pair(e.target.value)}>
            <option value="">{ui('새 이야기')}</option>
            {buddies.map((v) => (
              <option value={v.id} key={v.id}>
                {v.author} · {seconds(v.range[0], true)} {v.text.slice(0, 42)}
              </option>
            ))}
          </select>
        </label>
      )}
      <Field title={ui('이 구간에서 들은 차이')} value={text} set={write} multi />
      <video ref={preview} hidden={record !== '영상 녹화 중'} muted playsInline autoPlay />
      {record ? (
        <button
          className="primary"
          onClick={() => {
            finish()
            set('')
          }}
        >
          {term(record)} {ui('· 중지')}
        </button>
      ) : (
        <>
          <div className="tools">
            <Command
              symbol="save"
              label={ui('메모 저장')}
              disabled={!text.trim()}
              onClick={() => void save().catch(s.error)}
            />
            {[false, true].map((video) => (
              <button
                key={String(video)}
                onClick={() =>
                  void start(video).catch((e) => {
                    if (e instanceof DOMException && e.name === 'AbortError') return
                    set('')
                    s.error(e)
                  })
                }
              >
                {video ? ui('공연 영상 녹화') : ui('음성 코멘트 녹음')}
              </button>
            ))}
          </div>
          <small>
            {ui(
              '카메라와 마이크는 선택한 때만 켜집니다. 영상 시작을 구간 시작으로 간주합니다. 첨부는 이 기기에 보관됩니다.',
            )}
          </small>
          <label>
            {ui('녹화·녹음 파일 첨부')}
            <input
              type="file"
              accept="video/*,audio/*"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void save(f.type.startsWith('audio/') ? 'audio' : 'video', f).catch(s.error)
                e.target.value = ''
              }}
            />
          </label>
        </>
      )}
      {c.book.comments
        .filter((m) => m.take === r.id)
        .map((m) => (
          <article key={m.id}>
            <button onClick={() => s.setLoop(m.range, true)}>
              {m.author} · {stamp(m.range)}
            </button>
            {m.parent && buddies.find((v) => v.id === m.parent) && (
              <small>↳ {buddies.find((v) => v.id === m.parent)?.text || ui('첨부에 대한 답변')}</small>
            )}
            <p>{m.text}</p>
            {m.media && <Clip s={s} note={m} />}
            <Command
              symbol="delete"
              label={ui('메모 삭제')}
              onClick={() => {
                if (c.update({ comments: c.book.comments.filter((x) => x.id !== m.id) }) && m.media)
                  void putAsset(p, m.id, null).catch(s.error)
              }}
            />
          </article>
        ))}
    </>
  )
}
