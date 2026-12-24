import { ui, term, profileName, locale } from '../../i18n/index.ts'
import { takeTitle } from '../../i18n/display.ts'
import type { Props } from '../fields.tsx'
import { Check } from '../fields.tsx'
import { tr, title } from '../tools/catalog.ts'
import type { Selection } from '../transfer.ts'
import { inventory } from './backupScope.ts'

export function SelectionPanel({ s, sel, set }: { sel: Selection; set: (v: Selection) => void } & Props) {
  const c = s.coach
  return (
    <>
      <details>
        <summary>
          {ui('녹음 선택 ·')} {sel.takes.length}/{c.records.length}
        </summary>
        <div className="tools">
          <button onClick={() => set({ ...sel, takes: c.records.map((t) => t.id) })}>
            {tr('녹음 모두 선택', 'All recordings', '録音をすべて選択')}
          </button>
          <button onClick={() => set({ ...sel, takes: [] })}>
            {tr('녹음 선택 해제', 'No recordings', '録音選択を解除')}
          </button>
        </div>
        {c.records.map((r) => (
          <Check
            key={r.id}
            title={
              (r.alias || takeTitle(r)) +
              ' · ' +
              r.seconds.toFixed(1) +
              ui('초 ·') +
              ' ' +
              new Date(r.created).toLocaleString(locale)
            }
            value={sel.takes.includes(r.id)}
            set={(yes) =>
              set({ ...sel, takes: yes ? [...sel.takes, r.id] : sel.takes.filter((x) => x !== r.id) })
            }
          />
        ))}
      </details>
      {(
        [
          ['lessons', '과제·악보 포함'],
          ['notes', '선택한 녹음의 레슨 노트·목표·강사 평가 포함'],
          ['privateNotes', sel.lessons ? '강사 개인 메모와 나의 관찰 포함' : '강사 개인 메모 포함'],
          ['audio', '음성 첨부와 낭독 자료 포함'],
          ['video', '영상 첨부 포함'],
        ] as const
      ).map(([key, label]) => (
        <Check
          key={key}
          title={term(label)}
          value={sel[key] ?? true}
          set={(yes) => set({ ...sel, [key]: yes })}
        />
      ))}
    </>
  )
}
export function Scope({
  s,
  sel,
  secure,
  change,
  library,
  split,
}: {
  sel: Selection
  secure: boolean
  change: (v: boolean) => void
  library: string[]
  split: boolean
} & Props) {
  const c = s.coach,
    b = c.book
  const plain = inventory(b, c.records, sel, false),
    encrypted = inventory(b, c.records, sel, true)
  const current = secure ? encrypted : plain
  const oui = tr('포함', 'Yes', '含む'),
    no = tr('제외', 'No', '除外')
  const rows: [string, string | number, (string | number)?][] = [
    [
      tr('파일 보호', 'File protection', 'ファイル保護'),
      tr('없음', 'None', 'なし'),
      tr('비밀번호', 'Password', 'パスワード'),
    ],
    [tr('선택 녹음', 'Recordings', '録音'), current.items.length],
    [tr('과제 / 악보', 'Tasks / PDF', '課題 / 楽譜'), current.lessons.length + ' / ' + current.papers.length],
    [tr('첨부·낭독', 'Clips / speech', '添付・朗読'), current.count],
    [tr('레슨 노트', 'Lesson notes', 'ノート'), sel.notes === false ? no : oui],
    [tr('개인 메모', 'Private notes', '個人メモ'), sel.privateNotes ? oui : no],
    [tr('도구 기록', 'Tool entries', 'ツール記録'), plain.tools.length, encrypted.tools.length],
    [tr('도구 원본', 'Tool files', 'ツール素材'), no, encrypted.files.length],
    [tr('별도 보관곡', 'Library', '保存曲'), split ? library.length : no],
    [tr('임시 조각', 'Recovery queue', '一時録音'), no],
  ]
  const modes = [
    tr('일반', 'Standard', '通常') + ' ' + (split ? '.stvp' : '.stv'),
    tr('보호', 'Protected', '保護') + ' ' + (split ? '.stvp1' : '.stv1'),
  ]
  const files = [
    ...current.items.map((t) => t.alias || takeTitle(t)),
    ...current.lessons.map((t) => t.goal + ' · ' + t.title),
    ...current.papers.map((t) => t.name),
    ...current.clips.map((x) => x.name),
    ...current.comments.map((x) =>
      x.media === 'audio'
        ? tr('음성 코멘트', 'Voice comment', '音声コメント')
        : tr('영상 코멘트', 'Video comment', '動画コメント'),
    ),
    ...current.readings.map((x) => x.name),
    ...current.files.map((x) => title(x.tool) + ' · ' + x.text),
    ...library,
  ]
  return (
    <>
      <div className="tools" role="group" aria-label={tr('백업 형식', 'Backup format', '保存形式')}>
        {modes.map((mode, i) => (
          <button key={mode} aria-pressed={i === +secure} onClick={() => change(!!i)}>
            {mode}
          </button>
        ))}
      </div>
      <table className="scope-table" data-mode={secure ? 'protected' : 'plain'}>
        <caption>
          {tr('현재 프로필만', 'Current profile only', '現在のプロフィールのみ')} ·{' '}
          <b>{profileName(c.profile)}</b>
        </caption>
        <thead>
          <tr>
            <th scope="col">{tr('항목', 'Item', '項目')}</th>
            {modes.map((v, i) => (
              <th key={v} scope="col">
                {i === +secure ? '✓ ' : ''}
                {v}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([name, x, y]) => (
            <tr key={name}>
              <th scope="row">{name}</th>
              <td>{x}</td>
              <td>{y ?? x}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <small>
        {tr(
          '화면 잠금은 앱 화면만 가립니다. 기기 원본과 내보낸 파일에는 적용되지 않습니다.',
          'Screen lock hides this app only. Local files and exports are unaffected.',
          '画面ロックはアプリ画面のみ。端末内の原本と書き出しファイルには適用されません。',
        )}
      </small>
      <details>
        <summary>
          {tr('선택된 자료 확인', 'Inspect selected materials', '選択内容を確認')} · {files.length}
        </summary>
        <small>
          {tr(
            '계획·교재·구간을 함께 저장합니다. 선택한 녹음과 과제에는 가이드·반주와 파일 이름, 녹음 조건이 포함될 수 있습니다.',
            'Plans, exercises and sections included. Selected takes and tasks may include guide, backing, file names and recording settings.',
            '計画・教材・区間を保存。選択した録音と課題にはガイド・伴奏・ファイル名・録音条件を含む場合があります。',
          )}
        </small>
        {b.entries?.some((e) => e.media) && (
          <small>
            {tr(
              '도구 원본은 보호 백업에서 개인 메모와 해당 자료 유형을 함께 선택해야 포함됩니다. 과제·악보 선택은 오디션 악보와 성부 자료에도 적용됩니다.',
              'Include tool files in a protected backup by selecting private notes and the matching file type. The tasks and scores option also covers audition scores and part music.',
              'ツール素材は保護バックアップで個人メモと対応する素材の種類を選択。課題・楽譜の選択はオーディション譜と声部資料にも適用されます。',
            )}
          </small>
        )}
        {sel.lessons && <small>{ui('과제에는 선택한 녹음의 질문과 답변이 함께 저장됩니다.')}</small>}
        {files.map((x, i) => (
          <div key={i}>
            {i + 1}. {x}
          </div>
        ))}
      </details>
      <p role="status" className="backup-scope">
        {modes[+secure]} · {tr('도구 원본', 'Tool files', 'ツール素材')} {current.files.length} ·{' '}
        {tr('별도 보관곡', 'Library', '保存曲')} {library.length}
        {!secure && (
          <>
            <br />
            {tr('파일이 암호화되지 않습니다.', 'This file is unencrypted.', '暗号化されません。')}
          </>
        )}
      </p>
    </>
  )
}
