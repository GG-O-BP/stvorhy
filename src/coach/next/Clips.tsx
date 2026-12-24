import { Command } from '../../Command.tsx'
import { useRef, useEffect, useState } from 'react'
import { seconds } from '../../audio/core.ts'
import { saveFile } from '../../audio/io.ts'
import { Check, Num } from '../fields.tsx'
import { tr } from '../tools/catalog.ts'
import { useBlob } from '../tools/Film.tsx'
import { context, Choose, type ToolProps } from '../tools/shared.tsx'
import { canTrim, fileInfo, trimMedia, type FileInfo } from './mediaCut.ts'

export function useMediaURL(file?: Blob) {
  const [result, save] = useState<{ file: Blob; url: string }>()
  useEffect(() => {
    if (!file) return
    const url = URL.createObjectURL(file)
    save({ file, url })
    return () => URL.revokeObjectURL(url)
  }, [file])
  return result?.file === file ? result?.url : undefined
}
export function useRecordingFile(p: ToolProps) {
  const { c, b } = context(p)
  const media = (b.entries ?? []).filter((x) => ['I07', 'I08', 'K07'].includes(x.tool) && x.media)
  const [id, choose] = useState(c.drafts.get('clipId') ?? ''),
    [selected, pick] = useState<File>()
  const entry = media.find((x) => x.id === id)
  const source = useBlob(c.profile, entry?.media)
  const set = (id: string) => {
    choose(id)
    pick(undefined)
    c.drafts.delete('clipId')
  }
  const menu = (
    <>
      {media.length > 0 && (
        <Choose
          name={tr('기기에 저장한 촬영본', 'Local recording', '端末の映像')}
          value={entry?.id ?? ''}
          set={set}
          items={[
            ['', '—'],
            ...media.map((x): [string, string] => [x.id, x.text + ' · ' + new Date(x.at).toLocaleString()]),
          ]}
        />
      )}
      <label>
        {tr('직접 파일 열기', 'Choose local file', 'ファイルを開く')}
        <input
          type="file"
          accept="video/*,audio/*"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) {
              set('')
              pick(f)
            }
            e.target.value = ''
          }}
        />
      </label>
    </>
  )
  return {
    menu,
    file: selected ?? (entry ? source?.blob : undefined),
    entry,
    name: selected?.name ?? (entry ? 'audition.' + (source?.blob.type.includes('mp4') ? 'mp4' : 'webm') : ''),
  }
}
export function ClipMaker({ file, put }: { file: Blob; put?: (f?: File) => void }) {
  const [source, inspect] = useState<FileInfo>(),
    [error, warn] = useState(''),
    [start, from] = useState(0),
    [end, to] = useState(0)
  const [video, include] = useState(false),
    [track, pick] = useState(0)
  const [out, write] = useState<File>(),
    [progress, show] = useState<number>(),
    [ready, confirm] = useState(false),
    [used, mark] = useState(false)
  const op = useRef<AbortController | null>(null)
  const original = useMediaURL(file),
    url = useMediaURL(out)
  const preview = useRef<HTMLMediaElement | null>(null),
    trimmed = useRef<HTMLMediaElement | null>(null)
  const focus = (output: boolean) => ({
    ref: (el: HTMLMediaElement | null) => {
      ;(output ? trimmed : preview).current = el
    },
    onPlay: () => {
      ;(output ? preview : trimmed).current?.pause()
    },
  })
  const edge = (last: boolean) => {
    const el = trimmed.current
    if (!el) return
    el.currentTime = last ? Math.max(0, (Number.isFinite(el.duration) ? el.duration : end - start) - 2) : 0
    void el
      .play()
      .catch(() =>
        warn(
          tr(
            '자른 파일을 직접 재생해 확인하세요.',
            'Check the clip using its playback controls.',
            '切り出したファイルの再生を確認してください。',
          ),
        ),
      )
  }
  const reset = () => {
    op.current?.abort()
    trimmed.current?.pause()
    op.current = null
    show(undefined)
    write(undefined)
    confirm(false)
    mark(false)
    warn('')
    put?.()
  }
  useEffect(() => {
    let live = true
    reset()
    inspect(undefined)
    void fileInfo(file)
      .then((info) => {
        if (!live) return
        inspect(info)
        from(0)
        to(Math.min(info.duration, 30))
        include(!!info.video?.ok)
        pick(info.audio.findIndex((x) => x.ok))
      })
      .catch(() => {
        if (live)
          warn(
            tr(
              '지원하는 로컬 영상이나 음성을 선택하세요.',
              'Choose supported local video or audio.',
              '対応する映像・音声を選択。',
            ),
          )
      })
    return () => {
      live = false
      op.current?.abort()
    }
  }, [file])
  const create = async () => {
    reset()
    preview.current?.pause()
    const controller = (op.current = new AbortController())
    show(0)
    try {
      const result = await trimMedia(
        file,
        { range: [start, end], video, audio: track },
        controller.signal,
        (value) => {
          if (!controller.signal.aborted) show(value)
        },
      )
      if (!controller.signal.aborted) write(result)
    } catch {
      if (!controller.signal.aborted)
        warn(
          tr(
            '자르지 못했습니다. 원본은 첨부되지 않습니다. 다른 범위나 음성만 선택하세요.',
            'Could not trim. Nothing attached. Try a different range or audio only.',
            '切り出せません。元ファイルは添付されません。範囲か音声のみをお試しください。',
          ),
        )
    } finally {
      if (!controller.signal.aborted) show(undefined)
    }
  }
  const raw = tr('원본', 'Source', '原本')
  const valid = source && canTrim(source, { range: [start, end], video, audio: track })
  return (
    <div className="tool-line">
      {source && (
        <>
          <strong>
            {raw} · {seconds(source.duration, true)}
          </strong>
          {source.video ? (
            <video
              src={original}
              controls
              playsInline
              preload="metadata"
              {...focus(false)}
              aria-label={raw}
              style={{ maxWidth: '100%', maxHeight: '38vh' }}
            />
          ) : (
            <audio
              {...focus(false)}
              controls
              preload="metadata"
              src={original}
              aria-label={raw}
              style={{ maxWidth: '100%' }}
            />
          )}
          <div className="fields">
            <Num
              title={tr('자를 시작 (초)', 'Clip start (s)', '切出開始 (秒)')}
              min={0}
              max={source.duration - 0.05}
              value={start}
              step={0.001}
              set={(v) => {
                reset()
                from(v)
              }}
            />
            <Num
              title={tr('자를 끝 (초)', 'Clip end (s)', '切出終了 (秒)')}
              min={0.05}
              max={source.duration + 0.00001}
              value={end}
              step={0.001}
              set={(v) => {
                reset()
                to(v)
              }}
            />
          </div>
          <div className="tools">
            <button
              onClick={() => {
                reset()
                from(preview.current?.currentTime ?? 0)
              }}
            >
              {tr('지금부터', 'Start here', 'ここから')}
            </button>
            <button
              onClick={() => {
                reset()
                to(preview.current?.currentTime ?? source.duration)
              }}
            >
              {tr('여기까지', 'End here', 'ここまで')}
            </button>
          </div>
          {source.video && (
            <Check
              title={tr('화면 포함 · WebM', 'Include picture · WebM', '映像を含む · WebM')}
              disabled={!source.video.ok}
              value={video}
              set={(v) => {
                reset()
                include(v)
              }}
            />
          )}
          <Choose
            name={tr('포함할 음성', 'Include audio', '含める音声')}
            value={String(track)}
            items={[
              ['-1', tr('없음', 'None', 'なし')],
              ...source.audio.flatMap((t, i): [string, string][] =>
                t.ok ? [[String(i), '#' + (i + 1) + ' · ' + t.codec + ' · ' + t.channels + ' ch']] : [],
              ),
            ]}
            set={(v) => {
              reset()
              pick(+v)
            }}
          />
          <p>
            {video ? 'WebM · VP8' + (track >= 0 ? ' + Opus' : '') : 'WAV · 44.1 kHz · mono'} ·{' '}
            {seconds(end - start, true)} · {tr('최대 15분', 'Up to 15 min', '最長15分')}
          </p>
          {progress == null ? (
            <button disabled={!valid} onClick={() => void create()}>
              {tr('선택 범위만 만들기', 'Create excerpt only', '選択範囲だけ作成')}
            </button>
          ) : (
            <>
              <progress max={1} value={progress} />
              <Command onClick={reset} symbol="cancel" label={tr('취소', 'Cancel', '中止')} />
            </>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {out && url && (
        <>
          <b>
            {tr('공유할 파일', 'File to share', '共有対象')} · {out.name} · {(out.size / 1e6).toFixed(2)} MB
          </b>
          {out.type.startsWith('video/') ? (
            <video
              controls
              playsInline
              preload="metadata"
              src={url}
              {...focus(true)}
              aria-label={tr('공유 파일 미리 듣기', 'Preview file to share', '共有ファイルの確認')}
              style={{ maxWidth: '100%', maxHeight: '38vh' }}
            />
          ) : (
            <audio
              {...focus(true)}
              aria-label={tr('공유 파일 미리 듣기', 'Preview file to share', '共有ファイルの確認')}
              controls
              preload="metadata"
              src={url}
              style={{ maxWidth: '100%' }}
            />
          )}
          <div className="tools">
            <button onClick={() => edge(false)}>{tr('처음부터 확인', 'Check start', '最初から確認')}</button>
            <button onClick={() => edge(true)}>{tr('끝 2초 확인', 'Check last 2 s', '末尾2秒を確認')}</button>
          </div>
          <Check
            title={tr(
              '앞뒤와 포함된 음성을 확인했습니다.',
              'I verified both edges and included sound.',
              '前後の内容と音声を確認しました。',
            )}
            value={ready}
            set={(v) => {
              confirm(v)
              if (!v) {
                put?.()
                mark(false)
              }
            }}
          />
          {put ? (
            <button
              disabled={!ready || out.size > 100 * 1024 * 1024}
              onClick={() => {
                put(out)
                mark(true)
              }}
            >
              {used ? '✓ ' : ''}
              {tr('이 범위만 첨부', 'Attach excerpt only', '切り出しだけ添付')}
            </button>
          ) : (
            <button
              disabled={!ready}
              onClick={() =>
                void saveFile(out.name, out, out.type).catch(() =>
                  warn(tr('저장 실패', 'Save failed', '保存失敗')),
                )
              }
            >
              ↓ {out.name}
            </button>
          )}
          {put && out.size > 100 * 1024 * 1024 && (
            <p role="alert">
              {tr('100 MB 이하로 줄이세요.', 'Reduce to 100 MB or less.', '100 MB以下に短縮。')}
            </p>
          )}
        </>
      )}
    </div>
  )
}
export default function Clips(p: ToolProps) {
  const { menu, file } = useRecordingFile(p),
    { go } = context(p)
  return (
    <>
      <p>
        {tr(
          '필요한 범위만 새 파일로 만듭니다. 화면을 끄면 소리만 남습니다. 과제·답장 첨부란에서도 바로 자를 수 있습니다.',
          'Create a new excerpt. Turn off picture for audio only. Also available on assignments and replies.',
          '必要な範囲を別ファイルに。映像オフで音声のみ。課題や返信の添付欄でも切り出せます。',
        )}
      </p>
      {menu}
      {file && <ClipMaker file={file} />}
      <div className="tools">
        {go('K05')}
        {go('I07')}
      </div>
    </>
  )
}
