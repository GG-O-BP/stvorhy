import { Command } from '../../Command.tsx'
import { useState, useEffect, useRef } from 'react'
import { songList, readSong, type SongInfo } from '../../library.ts'
import { read } from '../../history.ts'
import { SR, type Track } from '../../audio/core.ts'
import { saveFile } from '../../audio/io.ts'
import type { Props } from '../fields.tsx'
import { Check } from '../fields.tsx'
import { ui } from '../../i18n/index.ts'
import { tr } from '../tools/catalog.ts'
import { Choose, type ToolProps } from '../tools/shared.tsx'
import { download, unpack, restore, type Selection, type PortableSong } from '../transfer.ts'
import { lockScreen, protect, unprotect, protectedFile } from '../tools/protect.ts'
import { Scope, SelectionPanel } from './BackupScope.tsx'
import {
  type Bundle,
  type Series,
  inspectParts,
  openParts,
  planParts,
  makePart,
  partFilename,
  MiB,
} from './parts.ts'

type Restored = NonNullable<Awaited<ReturnType<typeof restore>>>
const octets = 'application/octet-stream'
function AfterRestore({ p, receipt }: { p: ToolProps; receipt: Restored }) {
  const { s, player } = p,
    c = s.coach
  const profile = c.profile
  const [sample, pick] = useState('')
  const rows: [string, string][] = [
    ...receipt.takes.map((id, i): [string, string] => [id, tr('녹음', 'Recording', '録音') + ' ' + (i + 1)]),
    ...receipt.library.map((id, i): [string, string] => [
      id,
      tr('보관곡', 'Saved song', '保存曲') + ' ' + (i + 1),
    ]),
  ]
  const id = sample || rows[0]?.[0]
  const play = async () => {
    let track: Track | undefined
    if (receipt.library.includes(id)) {
      const { info, song } = await readSong(id)
      if (info.profile === receipt.name)
        track = song.guide ?? (song.backing ? { start: 0, samples: song.backing, frames: [] } : undefined)
    } else if (s.records.some((t) => t.profile === receipt.name && t.id === id))
      track = (await read(id))?.student
    if (!track) throw Error('복원한 음원을 확인하세요.')
    if (c.profile === profile && c.tool === p.id && s.modal === 'coach')
      player.play(
        '▶ ' + receipt.name,
        [track],
        [track.start, track.start + Math.min(8, track.samples.length / SR)],
      )
  }
  return (
    <div className="tool-line">
      <strong>
        {tr('새 프로필에 저장됨', 'Saved in separate profile', '別のプロフィールに保存')} · {receipt.name}
      </strong>
      {id && (
        <>
          <Choose
            name={tr('복원한 표본', 'Restored sample', '復元サンプル')}
            value={id}
            items={rows}
            set={(v) => {
              player.stop()
              pick(v)
            }}
          />
          <button onClick={() => void play().catch(s.error)}>
            ▶ {tr('새 프로필에서 표본 듣기', 'Audition restored sample', '新規プロフィールから試聴')}
          </button>
        </>
      )}
      <button
        onClick={() => {
          player.stop()
          s.set({ profile: receipt.name })
          s.reset()
          c.show('레슨')
        }}
      >
        {tr('복원한 프로필 열기', 'Open restored profile', '復元先を開く')} →
      </button>
    </div>
  )
}

export function BackupPanel({ s, p }: { p?: ToolProps } & Props) {
  const c = s.coach,
    profile = c.profile
  const split = p?.id === 'N130',
    lesson = !p
  const [draft] = useState(() =>
    split && c.drafts.get('split-choice')
      ? (JSON.parse(c.drafts.get('split-choice')!) as { sel: Selection; secure: boolean })
      : undefined,
  )
  const [secure, change] = useState(draft?.secure ?? !lesson)
  const [sel, assign] = useState<Selection>(
    draft?.sel ?? {
      takes: lesson ? [] : c.records.map((t) => t.id),
      notes: true,
      lessons: true,
      privateNotes: !lesson,
      audio: !lesson,
      video: !lesson,
    },
  )
  const [pass, set] = useState(''),
    [twice, confirm] = useState('')
  const [library, list] = useState<SongInfo[]>([]),
    [chosen, pick] = useState<string[]>([])
  const [size, max] = useState(64),
    [series, plan] = useState<Series>()
  const [saved, mark] = useState<number[]>([]),
    [status, warn] = useState('')
  const [file, open] = useState<Bundle>(),
    [receipt, setReceipt] = useState<Restored>()
  const [busy, lock] = useState(false)
  const live = useRef(true)
  const current = () => live.current && profile === c.profile
  useEffect(() => {
    live.current = true
    if (split) {
      c.drafts.delete('split-choice')
      void songList(profile)
        .then((ls) => {
          if (current()) list(ls)
        })
        .catch(s.error)
    }
    return () => {
      live.current = false
    }
  }, [profile, split])
  const reset = () => {
    plan(undefined)
    mark([])
    warn('')
    open(undefined)
  }
  const update = (newSelection: Selection) => {
    reset()
    assign(newSelection)
  }
  const valid = pass.length >= 8 && pass === twice && !!crypto.subtle
  const allowed = !busy && (!secure || valid)
  const selected = library.filter((x) => chosen.includes(x.id))
  const act = async (fn: () => Promise<void>) => {
    if (busy) return
    lock(true)
    warn('')
    try {
      await fn()
    } catch {
      if (current())
        warn(
          tr(
            '파일·비밀번호·연결 자료와 저장 공간을 확인하세요.',
            'Check the file, password, linked materials and storage.',
            'ファイル・パスワード・リンク先の資料と空き容量を確認してください。',
          ),
        )
    } finally {
      if (current()) lock(false)
    }
  }
  const start = async () => {
    if (!allowed) return
    reset()
    if (!split) {
      if (!secure) return download(c, sel)
      return download(c, sel, '백업', undefined, async (bytes) => {
        const data = await protect(bytes, pass)
        if (current()) await saveFile('Stvorhy.stv1', data, octets)
      })
    }
    await download(c, sel, '백업', undefined, undefined, {
      protectedCopy: secure,
      build: async (archive) => {
        const songs: PortableSong[] = []
        for (const item of selected) {
          if (!current()) return
          const value = await readSong(item.id)
          if (value.info.profile !== profile || value.info.updated !== item.updated) throw Error()
          songs.push({ ...value, info: { ...value.info, profile: '' } })
        }
        if (current()) plan(planParts({ archive, library: songs }, secure, size))
      },
    })
  }
  const savePart = async (i: number) => {
    if (!series || !allowed || series.encrypted !== secure) return
    const raw = await makePart(series, i, secure ? pass : undefined)
    if (!current()) return
    await saveFile(partFilename(series, i), raw, octets)
    if (current() && !saved.includes(i)) mark([...saved, i])
  }
  const verify = async (files: File[]) => {
    open(undefined)
    setReceipt(undefined)
    if (split) {
      const info = await inspectParts(files)
      if (info.missing.length) {
        warn(
          tr('빠진 묶음', 'Missing parts', '不足分') + ' · ' + info.missing.join(', ') + ' / ' + info.count,
        )
        return
      }
      if (info.encrypted !== secure) {
        warn(
          info.encrypted
            ? tr(
                '보호 형식을 선택하고 비밀번호를 입력하세요.',
                'Select Protected and enter your password.',
                '保護を選択してパスワードを入力してください。',
              )
            : tr(
                '보호되지 않은 묶음입니다. 일반 형식을 선택해 확인하세요.',
                'Unprotected parts. Select Standard to inspect.',
                '通常のファイルです。通常を選んでください。',
              ),
        )
        return
      }
      const data = await openParts(files, secure ? pass : undefined, (n) => {
        if (!current()) throw Error()
        warn(tr('확인 중', 'Checking', '確認中') + ' ' + n + '/' + info.count)
      })
      if (current()) {
        warn('')
        open(data)
      }
      return
    }
    const f = files[0]
    if (f.size > 512 * MiB + 48) throw Error()
    const bytes = new Uint8Array(await f.arrayBuffer())
    const encrypted = protectedFile(bytes)
    if (!encrypted && /\.stv1$/i.test(f.name)) throw Error()
    const archive = await unpack(encrypted ? await unprotect(bytes, pass) : bytes)
    if (archive.mode !== '백업') throw Error()
    if (current()) {
      open({ archive, library: [] })
      warn(
        encrypted
          ? tr('보호 파일 확인', 'Protected file verified', '保護ファイル確認')
          : tr('일반 파일 · 보호 없음', 'Standard file · no protection', '通常ファイル・保護なし'),
      )
    }
  }
  const accept = async () => {
    if (!file || !current()) return
    const result = await restore(c, file.archive, file.library)
    if (current() && result) {
      reset()
      setReceipt(result)
      set('')
      confirm('')
    }
  }
  return (
    <>
      <fieldset disabled={busy} className="backup-controls">
        <SelectionPanel s={s} sel={sel} set={update} />
        {split && (
          <>
            <details open={library.length > 0 && library.length <= 4}>
              <summary>
                {tr('보관곡 별도 선택', 'Add library songs', '保存曲を別途選択')} · {selected.length}/
                {library.length}
              </summary>
              {library.length === 0 && (
                <small>
                  {tr(
                    '현재 프로필에 보관곡이 없습니다.',
                    'No songs in this profile.',
                    'このプロフィールに保存曲はありません。',
                  )}
                </small>
              )}
              {library.map((v) => (
                <Check
                  key={v.id}
                  title={v.name + ' · ' + v.duration.toFixed(1) + ' s'}
                  value={chosen.includes(v.id)}
                  set={(yes) => {
                    reset()
                    pick(yes ? [...chosen, v.id] : chosen.filter((id) => id !== v.id))
                  }}
                />
              ))}
            </details>
            <Choose
              name={tr('묶음별 최대 용량', 'Maximum per part', '分割サイズ上限')}
              value={String(size)}
              items={[8, 16, 32, 64, 128].map((v) => [String(v), v + ' MiB'])}
              set={(v) => {
                reset()
                max(+v)
              }}
            />
          </>
        )}
        <Scope
          s={s}
          sel={sel}
          library={selected.map((v) => v.name)}
          split={split}
          secure={secure}
          change={(v) => {
            if (secure !== v) {
              reset()
              change(v)
              set('')
              confirm('')
            }
          }}
        />
        {secure && (
          <>
            <div className="fields">
              {[
                tr(
                  '비밀번호 · 새로 만들 때 8자 이상',
                  'Password · 8+ to create',
                  'パスワード・新規8文字以上',
                ),
                tr('새 비밀번호 확인', 'Confirm new password', '新規の確認'),
              ].map((name, i) => (
                <label key={i}>
                  {name}
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={i ? twice : pass}
                    onChange={(e) => {
                      reset()
                      if (i) confirm(e.target.value)
                      else set(e.target.value)
                    }}
                  />
                </label>
              ))}
            </div>
            {twice && pass !== twice && (
              <small>
                {tr('비밀번호가 다릅니다.', 'Passwords do not match.', 'パスワードが一致しません。')}
              </small>
            )}
            {!crypto.subtle && (
              <small>
                {tr(
                  '이 환경에서는 보호 백업을 만들 수 없습니다.',
                  'Protected backups are unavailable here.',
                  'この環境では保護バックアップを作成できません。',
                )}
              </small>
            )}
          </>
        )}
        <div className="tools">
          <button disabled={!allowed} className="primary" onClick={() => void act(start)}>
            {split
              ? tr('묶음 만들기', 'Prepare parts', '分割の準備')
              : secure
                ? tr('보호 백업 저장', 'Save encrypted backup', '暗号化バックアップ')
                : ui('선택 백업 저장')}
          </button>
          {secure && !lesson && !split && (
            <button
              disabled={!valid}
              onClick={() =>
                void act(async () => {
                  await lockScreen(pass)
                  s.stop()
                  s.open(null)
                  s.screenLocked = true
                  s.emit()
                })
              }
            >
              {tr('화면 잠그기', 'Lock screen', '画面をロック')}
            </button>
          )}
        </div>
        {!split && (
          <>
            <small>
              {tr(
                '한 파일은 512 MiB까지 저장할 수 있습니다. 별도 보관곡과 대용량 자료는 나눠 저장하세요.',
                'One file holds up to 512 MiB. Split large backups or include library songs below.',
                '1ファイルは512 MiBまで。保存曲や大容量の資料は分割して保存します。',
              )}
            </small>
            <button
              onClick={() => {
                c.drafts.set('split-choice', JSON.stringify({ sel, secure }))
                c.browse('N130')
              }}
            >
              {tr('이 선택으로 나눠 백업', 'Split this selection', '選択した内容を分割')} →
            </button>
            {lesson && (
              <button onClick={() => c.browse('N129')}>
                {tr(
                  '보호 백업 열기·화면 잠금',
                  'Open protected backup or lock',
                  '保護バックアップを開く・ロック',
                )}{' '}
                →
              </button>
            )}
          </>
        )}
        {series && (
          <div className="tool-line">
            <b>
              {tr('총 묶음', 'Total parts', '合計ファイル')} {series.count} ·{' '}
              {(series.bytes / MiB).toFixed(1)} MiB
            </b>
            <p>
              {tr(
                '각 파일을 저장하세요. 체크는 저장을 요청한 표시입니다. 아래에서 실제 파일을 모두 골라 점검하세요.',
                'Save each file. A tick marks a save request. Select the actual files below to verify the set.',
                '各ファイルを保存。チェックは保存操作の印です。下で全ファイルを選び、確認してください。',
              )}
            </p>
            <div className="tools">
              {Array.from({ length: series.count }, (_, i) => (
                <button key={i} data-part={i + 1} onClick={() => void act(() => savePart(i))}>
                  {saved.includes(i) ? '✓ ' : ''}
                  {i + 1} / {series.count} ↓
                </button>
              ))}
            </div>
            <button onClick={reset}>{tr('묶음 목록 닫기', 'Close part list', '一覧を閉じる')}</button>
          </div>
        )}
        {!lesson && (
          <>
            <label>
              {split
                ? tr('복원 전 묶음 전체 점검', 'Verify all parts before restore', '全ファイルの復元前確認')
                : tr(
                    '기존 또는 보호 백업 확인',
                    'Inspect standard or protected backup',
                    '通常・保護バックアップの確認',
                  )}
              <input
                type="file"
                multiple={split}
                accept={split ? '.stvp,.stvp1' : '.stv,.stv1'}
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? [])
                  e.target.value = ''
                  if (files.length) void act(() => verify(files))
                }}
              />
            </label>
            {file && (
              <>
                <strong>{tr('참조 확인 완료', 'References verified', '参照確認完了')}</strong>
                <small>
                  {tr('녹음', 'Recordings', '録音')} {file.archive.entries.length} ·{' '}
                  {tr('과제', 'Tasks', '課題')} {file.archive.book.tasks.length} ·{' '}
                  {tr('도구 원본', 'Tool files', 'ツール素材')} {file.archive.media?.length ?? 0} ·{' '}
                  {tr('별도 보관곡', 'Library', '保存曲')} {file.library.length}
                </small>
                {file.library.map((v) => (
                  <div key={v.info.id}>{v.info.name}</div>
                ))}
                <button className="primary" onClick={() => void act(accept)}>
                  {tr('새 프로필로 복원', 'Restore as new profile', '新規プロフィールに復元')} ·{' '}
                  {file.archive.entries.length}
                </button>
                <Command
                  symbol="cancel"
                  label={tr('복원 취소', 'Cancel restore', '復元を取り消す')}
                  onClick={() => open(undefined)}
                />
              </>
            )}
          </>
        )}
      </fieldset>
      <p role="status">{status || (busy ? tr('처리 중…', 'Working…', '処理中…') : '')}</p>
      {p && receipt && <AfterRestore p={p} receipt={receipt} />}
    </>
  )
}

export default function Backups(p: ToolProps) {
  return <BackupPanel p={p} s={p.s} key={p.id + p.s.coach.profile} />
}
