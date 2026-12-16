import { ui, term, locale } from '../i18n/index.ts'
import { useState, useEffect, useRef } from 'react'
import { saveFile } from '../audio/io.ts'
import { putAsset, readAsset, lessonFilms } from '../history.ts'
import type { Props } from './fields.tsx'
import { ClipPlayer } from '../ClipPlayer.tsx'

type Film = { blob: Blob; video: boolean }
export function ClassFilms({ s, stream, locked }: { stream?: MediaStream; locked: boolean } & Props) {
  const [list, load] = useState<string[]>([]),
    [recording, record] = useState(false),
    [err, problem] = useState('')
  const [film, watch] = useState<Film>(),
    [url, display] = useState(''),
    [selected, select] = useState(''),
    [ask, confirm] = useState('')
  const [pending, busy] = useState(false)
  const request = useRef(0)
  const recorder = useRef<MediaRecorder | null>(null)
  const profile = s.coach.profile
  const refresh = () => lessonFilms(profile).then(load).catch(s.error)
  useEffect(() => {
    void refresh()
    return () => {
      if (recorder.current && recorder.current.state !== 'inactive') recorder.current.stop()
    }
  }, [profile])
  useEffect(() => {
    if (!film) {
      display('')
      return
    }
    const href = URL.createObjectURL(film.blob)
    display(href)
    return () => URL.revokeObjectURL(href)
  }, [film])
  useEffect(() => {
    if (stream || locked) {
      request.current++
      confirm('')
      watch(undefined)
      select('')
    }
  }, [stream, locked])
  function capture() {
    if (!stream || recorder.current) return
    const video = stream.getVideoTracks().length > 0,
      chunks: Blob[] = []
    const id = 'class-film/' + Date.now() + '-' + crypto.randomUUID()
    try {
      problem('')
      const rec = new MediaRecorder(stream, { videoBitsPerSecond: 950000, audioBitsPerSecond: 96000 })
      let bytes = 0
      rec.ondataavailable = ({ data }) => {
        if (data.size) {
          chunks.push(data)
          bytes += data.size
        }
        if (bytes > 192000000 && rec.state === 'recording') {
          rec.stop()
          s.notify('파일이 192 MB를 넘어 여기까지 보관합니다. 이어서 녹화할 수 있습니다.')
        }
      }
      rec.onerror = () => problem('녹화 중 문제가 생겼습니다. 보관된 영상을 확인하세요.')
      rec.onstop = async () => {
        recorder.current = null
        record(false)
        const blob = new Blob(chunks, { type: rec.mimeType || chunks[0]?.type })
        if (!blob.size) {
          problem('다시보기를 만들지 못했습니다.')
          return
        }
        const value = { blob, video }
        busy(true)
        try {
          await putAsset(profile, id, value)
          await refresh()
        } catch {
          problem('저장 공간을 확인하세요. 이 창을 닫기 전에 파일을 내보내세요.')
          watch(value)
        } finally {
          busy(false)
        }
      }
      rec.start(2000)
      recorder.current = rec
      record(true)
    } catch {
      problem('이 기기에서 수업을 녹화할 수 없습니다.')
    }
  }
  const extension = film?.blob.type.includes('mp4')
    ? film.video
      ? 'mp4'
      : 'm4a'
    : film?.blob.type.includes('ogg')
      ? 'ogg'
      : 'webm'
  return (
    <section className="film-library">
      <h4>{ui('수업 다시보기')}</h4>
      {stream && (
        <>
          <small>
            {ui(
              '강사 카메라와 마이크만 이 기기에 보관합니다. 주변 사람과 음원이 들어가지 않도록 확인하세요. 녹화당 약 192 MB까지 저장합니다.',
            )}
          </small>
          {typeof MediaRecorder === 'undefined' ? (
            <p>{ui('이 기기는 로컬 녹화를 지원하지 않습니다.')}</p>
          ) : (
            <button
              className={recording ? 'stop-cast primary' : ''}
              disabled={pending}
              onClick={() => (recording ? recorder.current?.stop() : capture())}
            >
              {recording ? ui('녹화 마치고 보관') : ui('강사 시범 녹화')}
            </button>
          )}
        </>
      )}
      {err && <p role="alert">{term(err)}</p>}
      {pending && <p>{ui('이 기기에 보관 중')}</p>}
      {list.length > 0 && !stream && !locked && (
        <label>
          {ui('보관한 수업')}
          <select
            aria-label={ui('보관한 수업')}
            value={selected}
            onChange={async (e) => {
              const id = e.target.value,
                token = ++request.current
              select(id)
              confirm('')
              watch(undefined)
              if (id)
                try {
                  const item = await readAsset<Film>(profile, id)
                  if (item && token === request.current) watch(item)
                } catch (e) {
                  s.error(e)
                }
            }}
          >
            <option value="">{ui('다시보기 선택')}</option>
            {list.map((id) => (
              <option key={id} value={id}>
                {new Date(Number(id.split('/')[1].split('-')[0])).toLocaleString(locale)}
              </option>
            ))}
          </select>
        </label>
      )}
      {!stream && !locked && (
        <label className="file">
          {ui('다시보기 파일 열기')}
          <input
            type="file"
            accept="audio/*,video/*"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) {
                request.current++
                select('')
                confirm('')
                watch({ blob: file, video: file.type.startsWith('video/') })
              }
              e.target.value = ''
            }}
          />
        </label>
      )}
      {film && url && (
        <>
          {!locked &&
            !stream &&
            (film.video ? (
              <video key={url} src={url} aria-label={ui('보관한 강사 시범')} controls playsInline />
            ) : (
              <ClipPlayer key={url} label={ui('강사 목소리')} url={url} />
            ))}
          <div className="tools">
            <button
              onClick={async () => {
                try {
                  await saveFile(
                    ui('수업-다시보기.') + extension,
                    new Uint8Array(await film.blob.arrayBuffer()),
                    film.blob.type,
                  )
                } catch (e) {
                  s.error(e)
                }
              }}
            >
              {ui('다시보기 파일 저장')}
            </button>
            {selected && (
              <button
                onClick={async () => {
                  if (ask !== selected) return confirm(selected)
                  try {
                    const token = ++request.current
                    await putAsset(profile, selected, null)
                    if (token !== request.current) return await refresh()
                    watch(undefined)
                    select('')
                    confirm('')
                    await refresh()
                  } catch (e) {
                    s.error(e)
                  }
                }}
              >
                {ask === selected ? ui('이 수업 삭제 확인') : ui('보관함에서 지우기')}
              </button>
            )}
          </div>
        </>
      )}
      {!stream && !locked && (
        <small>
          {ui('녹화는 강사 기기에만 남습니다. 파일로 보관한 수업은 나중에 여기서 다시 열 수 있습니다.')}
        </small>
      )}
    </section>
  )
}
