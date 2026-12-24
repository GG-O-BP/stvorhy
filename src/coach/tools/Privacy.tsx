import { deferred } from '../../deferred.tsx'
import { useState } from 'react'
import { wave } from '../../audio/mix.ts'
import { saveFile } from '../../audio/io.ts'
import { Check, Field } from '../fields.tsx'
import { excerpt } from '../listening.ts'

import { context, Choose, span, needVoice, type ToolProps } from './shared.tsx'
import { useBlob } from './Film.tsx'
import { tr } from './catalog.ts'
const backups = deferred(() => import('../next/Backups.tsx'))
const cutVideo = deferred(() => import('../next/Clips.tsx'))
export function Privacy(p: ToolProps) {
  const { r, id } = p,
    { c, voice, take, b, listen } = context(p)
  const [busy, wait] = useState(false),
    [error, warn] = useState('')
  const [alias, rename] = useState('A'),
    [title, include] = useState(false),
    [notes, check] = useState(false),
    [media, select] = useState(''),
    [attach, send] = useState(true)
  const [excerptOnly, trim] = useState(true),
    [edited, cut] = useState<File>()
  const videos = (b.entries ?? []).filter((e) => e.media && ['I07', 'I08', 'K07'].includes(e.tool))
  const video = useBlob(c.profile, media)
  const act = async (f: () => Promise<void>) => {
    if (busy) return
    wait(true)
    warn('')
    try {
      await f()
    } catch {
      warn(
        tr(
          '파일·비밀번호·저장 공간을 확인하세요.',
          'Check the file, password and space.',
          'ファイル・パスワード・空き容量を確認。',
        ),
      )
    } finally {
      wait(false)
    }
  }
  const state = <p role="status">{busy ? '…' : error}</p>
  if (id === 'K05') {
    if (!take || !voice) return needVoice()
    const included = media && video ? (excerptOnly ? edited : video.blob) : undefined
    const data = {
      alias,
      range: r,
      title: title ? take.title : undefined,
      notes: notes ? take.notes.filter((n) => n.t >= r[0] && n.t < r[1]) : undefined,
      voice: attach,
      video: !!included?.type.startsWith('video/'),
      ...(included ? { attachment: included.type, bytes: included.size } : {}),
    }
    const exportZip = async () => {
      const { zipSync, strToU8, unzipSync } = await import('fflate')
      const manifest = JSON.stringify(data, null, 2)
      const files: Record<string, Uint8Array> = { 'share.json': strToU8(manifest) }
      if (attach) files['voice.wav'] = wave(excerpt(voice, r)!)
      if (media && !included) return
      if (included)
        files[
          'clip.' +
            (included.type.startsWith('audio/') ? 'wav' : included.type.includes('mp4') ? 'mp4' : 'webm')
        ] = new Uint8Array(await included.arrayBuffer())
      const bytes = zipSync(files, { level: 0 })
      const opened = unzipSync(bytes)
      if (
        new TextDecoder().decode(opened['share.json']) !== manifest ||
        Object.keys(opened).length !== Object.keys(files).length
      )
        throw Error('ZIP')
      await saveFile('practice.zip', bytes, 'application/zip')
    }
    return (
      <>
        <p>
          {tr(
            '목소리·얼굴로도 식별할 수 있습니다. 장치명은 제외합니다. 영상은 공유할 범위만 자를 수 있습니다.',
            'Faces and voices may identify you. Device names omitted. You can trim the video.',
            '声や顔からも特定可能。機器名は除外。動画は切り出せます。',
          )}
        </p>
        <Field title={tr('가명', 'Alias', '仮名')} value={alias} set={rename} />
        <Check title={tr('목소리', 'Voice', '音声') + ' · ' + span(r)} value={attach} set={send} />
        {attach && listen(voice)}
        <Check title={tr('곡 제목', 'Title', '曲名')} value={title} set={include} />
        <Check title={tr('구간 메모', 'Notes in range', '区間メモ')} value={notes} set={check} />
        <Choose
          name={tr('영상', 'Video', '映像')}
          value={media}
          set={(v) => {
            select(v)
            cut(undefined)
            trim(true)
          }}
          items={[
            ['', '—'],
            ...videos.map(
              (v) => [v.media!, v.text + ' ' + new Date(v.at).toLocaleString()] as [string, string],
            ),
          ]}
        />
        {media && video && (
          <>
            <Check
              title={tr(
                '범위만 첨부 · 끄면 원본 전체',
                'Attach excerpt · off includes full file',
                '範囲のみ・オフで原本全体',
              )}
              value={excerptOnly}
              set={(v) => {
                cut(undefined)
                trim(v)
              }}
            />
            {excerptOnly ? (
              <cutVideo.Content>
                {({ ClipMaker }) => <ClipMaker file={video.blob} put={cut} />}
              </cutVideo.Content>
            ) : (
              <video controls playsInline src={video.url} />
            )}
          </>
        )}
        <pre style={{ whiteSpace: 'pre-wrap' }}>{JSON.stringify(data, null, 2)}</pre>
        <button
          disabled={busy || !alias.trim() || (!!media && !included)}
          onClick={() => void act(exportZip)}
        >
          ZIP ↓
        </button>
        {state}
      </>
    )
  }
  return <backups.Content>{({ default: Panel }) => <Panel {...p} />}</backups.Content>
}
