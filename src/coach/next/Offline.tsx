import { useEffect, useRef, useState } from 'react'
import { probeJapaneseStage } from '../../audio/io.ts'
import { read, readAsset } from '../../history.ts'
import { modelVersions } from '../../audio/installed.generated.ts'
import { songList, readSong } from '../../library.ts'
import { isModel, type Material } from '../book.ts'
import { nextAssignment } from '../submissions.ts'
import { tr, title } from '../tools/catalog.ts'
import { Choose, context, type ToolProps } from '../tools/shared.tsx'
import { amend } from '../tools/log.ts'
import {
  coverage,
  canOpen,
  clipProbe,
  renderProbe,
  dspProbe,
  linkHosts,
  paperProbe,
  songProbe,
} from './preflight.ts'

type Row = { key: string; name: string; check: (signal: AbortSignal) => Promise<boolean> | boolean }
type Status = 'waiting' | 'busy' | 'ready' | 'missing'
export default function Offline(p: ToolProps) {
  const { s } = p,
    { c, b, logs, add, go } = context(p),
    profile = c.profile
  const initial =
    c.drafts.get('preflight-task') || c.taskId || nextAssignment(b.tasks, c.records, b.teacher)?.task.id
  const [chosen, choose] = useState(initial ? 't' + initial : '')
  const [model, select] = useState('swift-f0')
  const [library, list] = useState<Awaited<ReturnType<typeof songList>>>([])
  const [states, report] = useState<Record<string, Status>>({}),
    [checking, lock] = useState(false)
  const token = useRef(0)
  const running = useRef<AbortController | undefined>(undefined)
  const [missingFiles, files] = useState<string[]>([])
  useEffect(() => {
    let live = true
    void songList(profile)
      .then((xs) => {
        if (live) list(xs)
      })
      .catch(s.error)
    return () => {
      live = false
      token.current++
      running.current?.abort()
    }
  }, [profile])
  const options: [string, string][] = [
    ...b.tasks.map((t): [string, string] => ['t' + t.id, t.goal + ' · ' + t.title]),
    ...library.map((l): [string, string] => ['l' + l.id, '♪ ' + l.name]),
    ['', tr('앱과 엔진만', 'App and engines only', 'アプリとエンジンのみ')],
  ]
  const id = options.some((x) => x[0] === chosen) ? chosen : options[0][0]
  const task = b.tasks.find((t) => 't' + t.id === id)
  const lib = library.find((v) => 'l' + v.id === id)
  const links = task ? linkHosts([task.origin, task.goal, task.criteria, task.prompt, task.reply]) : []
  const reset = () => {
    token.current++
    running.current?.abort()
    files([])
    lock(false)
    report({})
  }
  let status: Awaited<ReturnType<typeof coverage>>
  const rows: Row[] = [
    {
      key: 'app',
      name: tr('앱과 녹음 화면', 'App and recorder', 'アプリと録音画面'),
      check: async (signal) => {
        status = await coverage()
        if (!signal.aborted && profile === c.profile) files(status?.files ?? [])
        return canOpen(status, 'app')
      },
    },
  ]
  if (task) {
    rows.push({
      key: 'song',
      name: tr('과제 음원', 'Task audio', '課題の音源') + ' · ' + task.title,
      check: async () => {
        const value = await readAsset<Material>(profile, task.id)
        return (
          !!value &&
          (!value.song.uid || value.song.uid === task.source) &&
          (await songProbe(value.song, task.range, task.offset))
        )
      },
    })
    if (task.paper) {
      const paper = b.sheets.find((x) => x.id === task.paper && x.source === task.source)
      rows.push({
        key: 'paper',
        name: 'PDF · ' + (paper ? paper.name + ' p.' + paper.page : '—'),
        check: async () =>
          !!paper &&
          canOpen(status, 'paper') &&
          (await paperProbe(await readAsset<Blob>(profile, paper.id), paper.page)),
      })
    }
    if (task.demo)
      rows.push({
        key: 'demo',
        name: tr('강사 시범', 'Teacher example', '講師の見本'),
        check: async () => {
          const stored = c.records.find((x) => x.id === task.demo && isModel(x) && x.source === task.source)
          if (!stored || profile !== c.profile) return false
          const v = await read(stored.id)
          return !!v?.student && (await renderProbe(v.student, task.range))
        },
      })
    const clip = task.clip
    if (clip)
      rows.push({
        key: 'clip',
        name: tr('강사 자료', 'Teacher clip', '講師の資料') + ' · ' + clip.name,
        check: async () => clipProbe(await readAsset<Blob>(profile, clip.id), clip.type),
      })
  }
  if (lib)
    rows.push({
      key: 'library',
      name: lib.name,
      check: async () => {
        const { song, info } = await readSong(lib.id)
        return info.profile === profile && (await songProbe(song, [0, song.duration], info.offset))
      },
    })
  rows.push({
    key: 'dsp',
    name: tr('실시간 음높이 · 220 Hz', 'Live pitch · 220 Hz', 'リアルタイム音高・220 Hz'),
    check: dspProbe,
  })
  if (model === 'ja' || model === 'romaji') {
    for (const key of ['zipa', 'romaji'] as const) {
      if (model === 'romaji' && key === 'zipa') continue
      rows.push({
        key,
        name:
          key === 'zipa'
            ? tr('ZIPA · 발음 시작점', 'ZIPA · speech onsets', 'ZIPA・発音開始')
            : tr('RomajiASR · 모라', 'RomajiASR · morae', 'RomajiASR・モーラ'),
        check: async (signal) => canOpen(status, 'model', key) && probeJapaneseStage(key, signal),
      })
    }
  } else if (model)
    rows.push({
      key: model,
      name: model + (model === 'swift-f0' ? ' · 220 Hz' : ''),
      check: async () =>
        canOpen(status, 'model', model) && (await import('./checkModel.ts')).checkModel(model),
    })
  const run = async () => {
    const serial = ++token.current
    const job = (running.current = new AbortController())
    files([])
    lock(true)
    report({})
    for (const row of rows) {
      if (serial !== token.current || profile !== c.profile) return
      report((prev) => ({ ...prev, [row.key]: 'busy' }))
      let result: Status = 'missing'
      try {
        if (await row.check(job.signal)) result = 'ready'
      } catch {
        /* Keep the other lesson stages available. */
      }
      if (serial !== token.current || profile !== c.profile) return
      report((prev) => ({ ...prev, [row.key]: result }))
    }
    lock(false)
  }
  const failed = rows.filter((row) => states[row.key] === 'missing').length
  const complete = rows.every((row) => ['ready', 'missing'].includes(states[row.key]))
  const alternatives = ['JP', 'N053', 'N142', 'G01']
  return (
    <>
      <p>
        {tr(
          '수업에 쓸 자료를 기기에서 직접 열어 봅니다. 마이크를 켜거나 링크에 접속하지 않습니다.',
          'Open lesson materials locally without starting the microphone or visiting links.',
          '端末の教材を開いて確認。マイクや外部リンクは使いません。',
        )}
      </p>
      <Choose
        name={tr('다음 수업·보관곡', 'Next lesson or saved song', '次の課題・保存曲')}
        value={id}
        set={(v) => {
          reset()
          choose(v)
          c.drafts.set('preflight-task', v.startsWith('t') ? v.slice(1) : '')
        }}
        items={options}
      />
      <Choose
        name={tr('추가로 열 분석 엔진', 'Also test this engine', '追加で開く解析エンジン')}
        value={model}
        set={(v) => {
          reset()
          select(v)
        }}
        items={['', 'ja', ...Object.keys(modelVersions), 'romaji'].map((x) => [
          x,
          x === 'ja'
            ? tr(
                '일본어 발음 · ZIPA + RomajiASR',
                'Japanese · ZIPA + RomajiASR',
                '日本語発音・ZIPA + RomajiASR',
              )
            : x || tr('실시간만', 'Live only', 'リアルタイムのみ'),
        ])}
      />
      <button className="primary" disabled={checking} onClick={() => void run()}>
        {checking ? '…' : tr('오프라인 자료 열어 보기', 'Check local materials', 'オフライン教材を確認')}
      </button>
      {checking && model === 'ja' && (
        <button onClick={reset}>{tr('점검 중지', 'Stop check', '確認を中止')}</button>
      )}
      {complete && (
        <strong role="status">
          {tr('준비 완료', 'Ready', '準備完了')} {rows.length - failed}/{rows.length} ·{' '}
          {tr('미준비', 'Missing', '未準備')} {failed}
        </strong>
      )}
      {rows.map((row) => {
        const code = states[row.key] ?? 'waiting'
        const alt = logs.find((e) => e.link === id && e.tag === row.key)
        const choice = alt && alternatives.includes(alt.text) ? alt.text : ''
        return (
          <div className="tool-line" key={row.key} data-check={row.key} data-state={code}>
            <b>{row.name}</b>
            <small>
              {code === 'ready'
                ? tr('✓ 열림', '✓ Opened', '✓ 開きました')
                : code === 'missing'
                  ? tr(
                      '미준비 · 파일 또는 설치 확인',
                      'Missing · check file or installation',
                      '未準備・ファイルとインストールを確認',
                    )
                  : code === 'busy'
                    ? tr('확인 중', 'Opening', '確認中')
                    : tr('확인 전', 'Unchecked', '未確認')}
            </small>
            {code === 'missing' &&
              missingFiles
                .filter((f) => f === '/models/' + row.key + '.txt' || f === '/models/' + row.key + '.onnx')
                .map((f) => (
                  <small key={f}>
                    {tr('기기에 없는 파일', 'Missing file', '端末にないファイル')} · {f.slice(8)}
                  </small>
                ))}
            {row.key === 'app' && code === 'missing' && (
              <small>
                {tr(
                  '브라우저에서는 오프라인 설치를 마치고 앱을 다시 여세요.',
                  'Finish offline installation and reopen the app.',
                  'オフラインインストール後に開き直してください。',
                )}
              </small>
            )}
            {(code === 'missing' || choice) && (
              <>
                <Choose
                  name={tr('대체 연습', 'Fallback practice', '代替練習') + ' · ' + row.name}
                  items={['', ...alternatives].map((x) => [x, x ? title(x) : '—'])}
                  value={choice}
                  set={(v) =>
                    alt
                      ? amend(s, alt, v ? { text: v } : undefined)
                      : add({
                          link: id,
                          tag: row.key,
                          text: v,
                          take: undefined,
                          source: task?.source ?? lib?.uid,
                        })
                  }
                />
                {choice && go(choice)}
              </>
            )}
          </div>
        )
      })}
      {links.length > 0 && (
        <small>
          {tr('강사 링크 · 온라인에서만', 'Teacher links · online only', '講師のリンク・オンラインのみ')} ·{' '}
          {links.join(', ')}
        </small>
      )}
      {task && (
        <div className="tools">
          <button onClick={() => c.assignmentDesk(task)}>
            {tr('과제와 연결 자료', 'Task and attachments', '課題と添付資料')} →
          </button>
          {states.song === 'ready' && (
            <button onClick={() => void c.openTask(task).catch(s.error)}>
              {tr('이 과제로 연습', 'Practice this task', '課題で練習')} →
            </button>
          )}
        </div>
      )}
      {!task && !lib && (
        <button onClick={() => c.show('레슨')}>
          {tr('수업 자료 준비', 'Prepare a lesson', '教材の準備')} →
        </button>
      )}
    </>
  )
}
