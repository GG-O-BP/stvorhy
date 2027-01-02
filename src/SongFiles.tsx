import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import { Command } from './Command.tsx'
import { saveFile } from './audio/io.ts'
import { tr } from './coach/tools/catalog.ts'
import { profileName, ui } from './i18n/index.ts'
import { songTitle } from './i18n/display.ts'
import { countBackgrounds, type SongInfo } from './library.ts'
import type { SongFile } from './song-file.ts'
import type { Studio } from './studio.ts'

export type FileChoice = { songs: SongInfo[] } | { file: File }

export function SongFiles({
  s,
  choice,
  close,
}: {
  s: Studio
  choice: FileChoice
  close: (added?: string[]) => void
}) {
  const profile = s.prefs.profile
  const [loaded, inspect] = useState<SongFile>()
  const [lessons, include] = useState(true)
  const [backgrounds, setBackgrounds] = useState(true)
  const [pictures, setPictures] = useState(0)
  const [error, fail] = useState('')
  const [status, report] = useState('')
  const [count, setCount] = useState<number>()
  const controller = useRef<AbortController | null>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const songs = 'songs' in choice ? choice.songs : undefined
  const names = songs?.map((x) => songTitle(x)) ?? loaded?.names ?? []
  const ready = songs ? count != null : !!loaded
  const busy = !!status
  useLayoutEffect(() => {
    title.current?.focus()
    title.current?.scrollIntoView({ block: 'start' })
    return () => controller.current?.abort()
  }, [])
  useEffect(() => {
    let active = true
    async function prepare() {
      if ('file' in choice) {
        const { inspectSongFile } = await import('./song-file.ts')
        const info = await inspectSongFile(choice.file)
        if (active) inspect(info)
      } else {
        const { relatedTakes } = await import('./song-transfer.ts')
        const { list } = await import('./history.ts')
        const [records, total] = await Promise.all([list(), countBackgrounds(choice.songs)])
        if (active) {
          setPictures(total)
          setCount(relatedTakes(choice.songs, records).length)
        }
      }
    }
    void prepare().catch(() => {
      if (active)
        fail(
          songs
            ? ui('곡 보관함을 읽지 못했습니다. 기기의 저장 공간과 권한을 확인하세요.')
            : tr(
                '지원하지 않는 곡 파일입니다.',
                'Choose a valid Stvorhy song file (.stvs).',
                'ストボリの曲ファイル（.stvs）を確認してください。',
              ),
        )
    })
    return () => {
      active = false
    }
  }, [choice])
  const run = async () => {
    if (controller.current || !ready || s.liveOn || s.prefs.profile !== profile) return
    const task = (controller.current = new AbortController())
    const progress = (n: number, total: number) =>
      report(
        (songs
          ? tr('파일 준비 중', 'Preparing file', 'ファイルを準備中')
          : tr('보관함에 추가 중', 'Adding to library', '追加中')) +
          ' · ' +
          n +
          '/' +
          total,
      )
    fail('')
    report(ui('저장 중…'))
    try {
      const { exportSongs, importSongs } = await import('./song-transfer.ts')
      if (songs) {
        const blob = await exportSongs(
          s.coach,
          songs,
          { lessons, backgrounds: backgrounds && pictures > 0 },
          task.signal,
          progress,
        )
        const name = songs.length === 1 ? Array.from(names[0]).slice(0, 48).join('') : 'Stvorhy-Library'
        report(ui('저장 중…') + ' · ' + (blob.size / 1048576).toFixed(1) + ' MiB')
        await saveFile(name + '.stvs', blob, blob.type, task.signal)
        if (!task.signal.aborted) {
          s.notify(
            isTauri()
              ? tr('곡 파일을 저장했습니다.', 'Song file saved.', '曲ファイルを保存しました。')
              : tr(
                  '곡 파일 다운로드를 시작했습니다.',
                  'Song file download started.',
                  '曲ファイルのダウンロードを開始しました。',
                ),
          )
          close()
        }
      } else if (loaded) {
        const ids = await importSongs(s.coach, loaded, task.signal, progress)
        if (!task.signal.aborted) close(ids)
      }
    } catch (e) {
      if (task.signal.aborted) close()
      else if (!(e instanceof DOMException && e.name === 'AbortError'))
        fail(
          songs
            ? tr(
                '곡 파일을 저장하지 못했습니다.',
                'Could not save the file. Check storage and saved material.',
                '保存できませんでした。空き容量と保存された資料を確認してください。',
              )
            : tr(
                '곡 파일을 불러오지 못했습니다.',
                'Could not add songs. Check file integrity and free space.',
                '追加できませんでした。ファイルと空き容量を確認してください。',
              ),
        )
    } finally {
      controller.current = null
      report('')
    }
  }
  return (
    <section className="song-transfer" aria-labelledby="song-file-title">
      <h3 tabIndex={-1} ref={title} id="song-file-title">
        {songs
          ? tr('곡 파일 저장', 'Save song file', '曲ファイルを保存')
          : tr('곡 파일 불러오기', 'Import song file', '曲ファイルを読み込む')}
      </h3>
      {ready && (
        <>
          <div>
            <strong>
              {names.length === 1 ? names[0] : tr('보관곡', 'Songs', '保存曲') + ' · ' + names.length}
            </strong>
            {names.length > 1 && (
              <p>
                {names.slice(0, 3).join(' · ')}
                {names.length > 3 && ' …'}
              </p>
            )}
            <small>
              {profileName(profile)} ·{' '}
              {songs
                ? '.stvs · ' + tr('암호화 없음', 'Unencrypted', '暗号化なし')
                : ui('레슨 기록') + ' ' + loaded?.takes}
            </small>
          </div>
          {songs && (
            <label className="check">
              <input
                type="checkbox"
                checked={lessons}
                disabled={busy}
                onChange={(e) => include(e.target.checked)}
              />
              {tr('레슨 기록 포함', 'Include lesson history', 'レッスン履歴を含める')} · {count}
            </label>
          )}
          {songs && pictures > 0 && (
            <label className="check">
              <input
                type="checkbox"
                checked={backgrounds}
                disabled={busy}
                onChange={(e) => setBackgrounds(e.target.checked)}
              />
              {tr('배경 영상·이미지 포함', 'Include background videos and images', '背景動画・画像を含める')}{' '}
              · {pictures}
            </label>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {(busy || (!ready && !error)) && (
        <p role="status">{status || tr('파일 확인 중…', 'Checking file…', 'ファイルを確認中…')}</p>
      )}
      <div className="row song-file-confirm">
        <Command
          className="plain"
          symbol="cancel"
          label={ui('취소')}
          onClick={() => (controller.current ? controller.current.abort() : close())}
        />
        {ready && (
          <Command
            className="primary"
            disabled={busy || s.liveOn}
            onClick={run}
            symbol={songs ? (songs.length > 1 ? 'saveLibrary' : 'saveSong') : 'addToLibrary'}
            label={
              songs
                ? tr('파일로 저장', 'Save file', 'ファイルに保存')
                : tr('보관함에 추가', 'Add to library', '曲一覧に追加')
            }
          />
        )}
      </div>
    </section>
  )
}
