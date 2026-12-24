import { useState, useEffect, useRef } from 'react'
import { seconds, clamp } from '../../audio/core.ts'
import { saveFile } from '../../audio/io.ts'
import { putAsset, readAsset } from '../../history.ts'
import type { LogItem } from '../tools/log.ts'
import { checkScore, barPositions, exportXml, renderScore, type Sheet } from '../score.ts'
import { Field, Num, Check } from '../fields.tsx'
import { context, Choose, span, type ToolProps } from '../tools/shared.tsx'
import { tr, label } from '../tools/catalog.ts'
import { SheetInput } from './Align.tsx'
import { useMediaURL, useRecordingFile } from './Clips.tsx'
import { bookends } from './mediaCut.ts'
import { auditionTime, barRange, scoreCut, cutLimits, continuity, checkFile, type Rules } from './audition.ts'
import { csv } from './instruments.ts'

function Cut(p: ToolProps) {
  const { s, r } = p,
    { c, song, guide, logs, add, listen, go } = context(p)
  const here = logs.filter((e) => e.source === song.uid || (!s.hasAudio && !e.source && e.media))
  const [sheet, open] = useState(song.sheet ?? c.draft)
  const [index, start] = useState(0),
    [count, select] = useState(16),
    [pickup, include] = useState(true)
  const [limit, cap] = useState(60),
    [intro, set] = useState(5),
    [inc, yes] = useState(true)
  const [prelude, lead] = useState(0),
    [last, end] = useState(0),
    [key, shift] = useState(c.key)
  const [timeMode, byTime] = useState(!sheet)
  const total = sheet ? barPositions(sheet).length - 1 : 0
  const plan = !timeMode && sheet ? barRange(sheet, index, count, c.tempo, pickup) : undefined
  const region = plan?.range ?? r
  const x = auditionTime(region, intro, inc, prelude, last, limit)
  const valid = region[1] > region[0] && (timeMode ? s.hasAudio : !!plan && plan.count > 0)
  const available = s.hasAudio && x.cut[1] <= s.duration + 0.001 && valid
  const title = plan ? '#' + plan.first + ' – ' + plan.last : span(x.cut)
  const bind = (fresh: Sheet) => {
    open(fresh)
    byTime(false)
    start(0)
  }
  const [busy, wait] = useState(false)
  const profile = c.profile
  const current = () => c.profile === profile && song === s.song && c.tool === p.id
  useEffect(() => p.player.stop(), [sheet, x.cut[0], x.cut[1], key])
  const save = async (film = false) => {
    if (!valid || busy) return
    const media = plan && sheet ? crypto.randomUUID() : undefined
    let linked = false
    wait(true)
    try {
      if (media) await putAsset(profile, media, sheet)
      if (!current()) return
      linked = !!add({
        tag: limit + ' s',
        range: x.cut,
        source: s.hasAudio ? song.uid : undefined,
        text: (plan && sheet ? sheet.title + ' · ' : '') + title + ' · ' + (key > 0 ? '+' : '') + key + ' st',
        take: undefined,
        value: x.total,
        media,
        values: [limit, intro, +inc, x.lead, last, key, index, count, +pickup, +timeMode],
      })
      if (linked) {
        c.drafts.set('cut-limit', JSON.stringify([song.uid, limit, intro, inc]))
        if (film) c.browse('I07', x.cut)
      }
    } finally {
      wait(false)
      if (!linked && media) await putAsset(profile, media, null)
    }
  }
  const restore = async (entry: LogItem) => {
    const v = entry.values
    if (busy || !v || v.length !== 10 || entry.tempo !== c.tempo) return
    wait(true)
    try {
      const stored = entry.media ? await readAsset<Sheet>(profile, entry.media) : undefined
      if (!current()) return
      if (entry.media) {
        if (!stored)
          throw Error(
            tr(
              '저장한 악보를 찾을 수 없습니다.',
              'The saved score is missing.',
              '保存した楽譜が見つかりません。',
            ),
          )
        open(checkScore(stored))
      }
      cap(v[0])
      set(v[1])
      yes(!!v[2])
      lead(v[3])
      end(v[4])
      shift(v[5])
      start(v[6])
      select(v[7])
      include(!!v[8])
      const timed = !!v[9] || (!stored && !sheet)
      byTime(timed)
      if (timed) p.select([entry.range[0] + v[3], entry.range[1]])
      c.drafts.set('cut-limit', JSON.stringify([song.uid, v[0], v[1], !!v[2]]))
    } finally {
      wait(false)
    }
  }
  const practice = () => {
    if (!valid || !plan || !sheet) return
    try {
      const part = scoreCut(sheet, plan.beats, key, c.tempo)
      const render = renderScore(part, s.prefs.a4)
      c.practice(render, clamp(Math.round(part.tempo[0].bpm), 40, 220), true)
    } catch (e) {
      s.error(e)
    }
  }
  const exportPart = async () => {
    if (!plan || !sheet) return
    const { zipSync } = await import('fflate')
    const out = scoreCut(sheet, plan.beats, key, c.tempo)
    const file = (x: string) => new TextEncoder().encode(x)
    const settings = csv([
      [
        'first_bar',
        'last_bar',
        'bars',
        'pickup',
        'pickup_counted',
        'rate',
        'prelude_s',
        'hold_s',
        'intro_s',
        'include_intro',
        'transpose',
        'duration_s',
        'limit_s',
        'original_start_s',
        'original_end_s',
      ],
      [
        plan.first,
        plan.last,
        plan.count,
        plan.pickup,
        plan.pickup && pickup,
        c.tempo,
        x.lead,
        last,
        intro,
        inc,
        key,
        x.total,
        limit,
        ...x.cut,
      ],
    ])
    await saveFile(
      'audition-' + limit + '.zip',
      zipSync({ 'accompanist.musicxml': file(exportXml(out)), 'instructions.csv': file(settings) }),
      'application/zip',
    )
  }
  return (
    <>
      <p>
        {tr(
          '마디선으로 본곡을 고르거나 위에서 시간 구간을 지정하세요. 제한에 맞지 않아도 임의로 자르지 않습니다.',
          'Choose barlines or use the time selection above. Overruns are flagged without truncating.',
          '小節線または時間範囲で指定。制限超過でも自動で切りません。',
        )}
      </p>
      {sheet ? (
        <>
          <b>
            {sheet.title} · {total} {tr('마디', 'bars', '小節')}
          </b>
          <details>
            <summary>{tr('악보 바꾸기', 'Change score', '楽譜を変更')}</summary>
            <SheetInput p={p} choose={bind} />
          </details>
          <Check
            title={tr('마디 대신 시간 구간 사용', 'Use time selection', '時刻範囲を使用')}
            value={timeMode}
            set={byTime}
          />
          {!timeMode && (
            <>
              <div className="fields">
                <Num
                  title={tr('시작 마디', 'First bar', '開始小節')}
                  value={index + 1}
                  min={1}
                  max={total}
                  set={(v) => start(v - 1)}
                />
                <Num
                  title={tr('마디 수', 'Bar count', '小節数')}
                  value={count}
                  min={1}
                  max={Math.max(total, 32)}
                  set={select}
                />
              </div>
              <div className="tools">
                {[16, 32].map((v) => (
                  <button key={v} aria-pressed={v === count} onClick={() => select(v)}>
                    {v} {tr('마디', 'bars', '小節')}
                  </button>
                ))}
              </div>
              {plan?.pickup && (
                <Check
                  title={tr('못갖춘마디도 한 마디로 계산', 'Count pickup as a bar', '弱起を一小節と数える')}
                  value={pickup}
                  set={include}
                />
              )}
              {plan && (
                <>
                  <b>
                    #{plan.first} → #{plan.last} · {plan.count}/{count}
                  </b>
                  {plan.count < count && (
                    <small>
                      {tr('남은 마디만 포함됩니다.', 'Only available bars included.', '残りの小節のみ。')}
                    </small>
                  )}
                </>
              )}
            </>
          )}
        </>
      ) : (
        <details>
          <summary>{tr('악보로 마디 선택', 'Select by score', '楽譜で指定')}</summary>
          <SheetInput p={p} choose={bind} />
        </details>
      )}
      <div className="fields">
        <Num
          title={tr('전주 (초)', 'Lead-in (s)', '前奏 (秒)')}
          min={0}
          max={region[0]}
          value={Math.min(prelude, region[0])}
          step={0.1}
          set={lead}
        />
        <Num
          title={tr('마지막 정지 (초)', 'Final hold (s)', '最後の停止 (秒)')}
          min={0}
          max={60}
          value={last}
          step={0.1}
          set={end}
        />
        <Num
          title={tr('악보 이조 (반음)', 'Score transpose (st)', '楽譜移調 (半音)')}
          value={key}
          min={-24}
          max={24}
          set={shift}
        />
        <Num
          title={tr('소개 (초)', 'Intro (s)', '自己紹介 (秒)')}
          min={0}
          max={300}
          step={0.1}
          value={intro}
          set={set}
        />
        <Num
          title={tr('전체 제한 (초)', 'Time limit (s)', '制限 (秒)')}
          min={1}
          max={900}
          step={0.1}
          value={limit}
          set={cap}
        />
      </div>
      <Check
        title={tr('제한 시간에 소개 포함', 'Include intro in limit', '自己紹介を制限に含む')}
        value={inc}
        set={yes}
      />
      <div className="tools">
        {[60, 90].map((v) => (
          <button key={v} aria-pressed={limit === v} onClick={() => cap(v)}>
            {v} s
          </button>
        ))}
      </div>
      {valid ? (
        <>
          <p>
            {span(x.cut)} · {tr('반주', 'Backing', '伴奏')} {c.backingKey} st
          </p>
          <strong role="status">
            Σ {seconds(x.total, true)} / {seconds(limit, true)} ·{' '}
            {x.over ? tr('초과', 'Over', '超過') : tr('여유', 'Left', '残り')}{' '}
            {Math.abs(x.remaining).toFixed(2)} s
          </strong>
          <div className="tools">
            {available &&
              listen(
                guide ?? (song.backing ? { samples: song.backing, start: s.offset, frames: [] } : undefined),
                x.cut,
                '▶ ' + title,
              )}
            <button disabled={busy} onClick={() => void save().catch(s.error)}>
              {tr('판본 저장', 'Save cut', '版を保存')}
            </button>
            {plan && (
              <button onClick={() => void exportPart().catch(s.error)}>
                {tr('반주자용 악보와 지시', 'Score and notes', '伴奏者用の楽譜と指示')} ↓ ZIP
              </button>
            )}
            {plan && (
              <button onClick={practice}>
                {tr('악보 발췌 연습', 'Practice from cut score', '抜粋楽譜で練習')}
              </button>
            )}
            {available && (
              <button onClick={() => s.setLoop(x.cut, true)}>
                {tr('발췌 연습', 'Practice cut', '抜粋練習')}
              </button>
            )}
            {available && (
              <button disabled={busy} onClick={() => void save(true).catch(s.error)}>
                {tr('이 제한으로 촬영 준비', 'Prepare to film', '撮影の準備')}
              </button>
            )}
          </div>
        </>
      ) : (
        <small>{tr('곡이나 악보를 여세요.', 'Open song or score.', '曲または楽譜を開いてください。')}</small>
      )}
      {here.map((x) => (
        <button
          key={x.id}
          onClick={() => void restore(x).catch(s.error)}
          disabled={busy || x.tempo !== c.tempo}
        >
          ↩ {x.tag} · {x.text} · {seconds(x.value ?? 0, true)} {x.tempo !== c.tempo && ' · ' + x.tempo + '×'}
        </button>
      ))}
      {go('N104')}
    </>
  )
}

const warnings: Record<string, string> = {
  time: '시간 초과|Over time|時間超過',
  video: '영상 없음|No video|映像なし',
  audio: '음성 없음|No audio|音声なし',
  unsupported:
    '지원하지 않는 코덱 · 원본 그대로 유지|Unsupported codec · file left unchanged|未対応コーデック・原本を保持',
  'intro?': '본곡 시작 확인 필요|Check the intro duration|自己紹介の長さを確認',
  intro: '소개가 본곡에 포함됨|Intro present|自己紹介が含まれています',
  layout: '화면 방향 다름|Orientation mismatch|画面の向きが違います',
  format: '형식 다름|Different container|形式が違います',
  codec: '영상 코덱 다름|Video codec mismatch|映像コーデックが違います',
  name: '파일명 다름|Check filename|ファイル名が違います',
  continuous: '연속 촬영 확인 불가|Continuity unconfirmed|連続撮影を確認できません',
}
const options = (data: string[][]): [string, string][] => [
  ['', tr('지정 없음', 'Any', '指定なし')],
  ...data.map(([k, s]): [string, string] => [k, s ? label(s) : k]),
]
function CheckFile(p: ToolProps) {
  const { go, song, c } = context(p)
  const { menu, file, entry, name } = useRecordingFile(p)
  const picked = continuity(entry?.data)
  const cut = cutLimits(c.drafts.get('cut-limit'), song.uid)
  const [rule, write] = useState<Rules>({
    limit: picked?.limit ?? cut.limit,
    layout: '',
    format: '',
    intro: (picked?.includeIntro ?? cut.inc) ? 'all' : picked || cut.intro > 0 ? 'omit' : 'all',
    name: '',
    continuous: true,
    codec: '',
  })
  const [start, from] = useState<number | undefined>()
  const [scan, result] = useState<Awaited<ReturnType<typeof bookends>>>()
  const [error, fail] = useState(false),
    [listen, play] = useState(false)
  const video = useRef<HTMLVideoElement>(null),
    url = useMediaURL(file)
  useEffect(() => {
    if (picked)
      write((rule) => ({
        ...rule,
        limit: picked.limit ?? rule.limit,
        intro: picked.includeIntro == null ? rule.intro : picked.includeIntro ? 'all' : 'omit',
      }))
  }, [entry?.id])
  const set = (patch: Partial<Rules>) => write((v) => ({ ...v, ...patch }))
  useEffect(() => {
    const abort = new AbortController()
    result(undefined)
    fail(false)
    play(false)
    from(picked?.marked ? entry?.value : undefined)
    if (file)
      void bookends(file, abort.signal)
        .then((x) => {
          if (!abort.signal.aborted) result(x)
        })
        .catch(() => {
          if (!abort.signal.aborted) fail(true)
        })
    return () => abort.abort()
  }, [file, entry?.id])
  const info = scan?.info
  const test = info && checkFile(info, name, rule, start, picked?.continuous)
  const first = tr('첫 화면', 'Opening frame', '最初の画面'),
    last = tr('끝 화면', 'Final frame', '最後の画面')
  return (
    <>
      <p>
        {tr(
          '공고의 조건을 선택하고 실제 제출할 파일을 여세요. 변환이나 전송은 하지 않습니다.',
          'Set the stated requirements and open the actual file. No conversion or upload.',
          '応募条件を設定し、提出するファイルを開きます。変換や送信はしません。',
        )}
      </p>
      {menu}
      <div className="fields">
        <Num
          title={tr('제한 시간 (초)', 'Limit (s)', '制限 (秒)')}
          min={1}
          max={900}
          step={0.1}
          set={(v) => set({ limit: v })}
          value={rule.limit}
        />
        <Choose
          name={tr('소개 처리', 'Intro rule', '自己紹介')}
          value={rule.intro}
          items={[
            ['all', tr('전체 시간', 'Full file', '合計')],
            ['omit', tr('소개 시간 제외', 'Exclude intro', '紹介を除く')],
            ['separate', tr('별도 파일', 'Separate file', '別ファイル')],
          ]}
          set={(v) => set({ intro: v as Rules['intro'] })}
        />
        <Choose
          name={tr('화면 방향', 'Orientation', '画面の向き')}
          value={rule.layout}
          items={options([
            ['wide', '가로|Landscape|横'],
            ['tall', '세로|Portrait|縦'],
            ['square', '정사각형|Square|正方形'],
          ])}
          set={(v) => set({ layout: v })}
        />
        <Choose
          name={tr('형식', 'Container', '形式')}
          value={rule.format}
          set={(v) => set({ format: v })}
          items={options([['webm'], ['mp4'], ['quicktime']])}
        />
        <Choose
          name={tr('영상 코덱', 'Video codec', '映像コーデック')}
          value={rule.codec}
          items={options([['avc', 'H.264|H.264|H.264'], ['hevc'], ['vp8'], ['vp9'], ['av1']])}
          set={(v) => set({ codec: v })}
        />
        <Field
          title={tr(
            '요구 파일명 · 확장자 포함',
            'Expected name with extension',
            '指定ファイル名・拡張子含む',
          )}
          value={rule.name}
          set={(v) => set({ name: v })}
        />
      </div>
      <Check
        title={tr('연속 촬영 필수', 'Continuous take required', '連続撮影が必要')}
        value={rule.continuous}
        set={(v) => set({ continuous: v })}
      />
      {file && !info && (
        <p role={error ? 'alert' : 'status'}>
          {error
            ? tr(
                '파일을 확인할 수 없습니다. 원본은 유지됩니다.',
                'Unable to inspect file. Original retained.',
                '確認できません。原本を保持します。',
              )
            : tr('파일 확인 중…', 'Reading file…', '確認中…')}
        </p>
      )}
      {info && test && (
        <>
          <b>
            {name} · {info.format}{' '}
            {info.video && (
              <>
                · {info.video.width}×{info.video.height} · {info.video.codec}
              </>
            )}{' '}
            {info.audio.map((a, i) => (
              <small key={i}>
                ♪ {a.codec} · {a.channels} ch
              </small>
            ))}
          </b>
          <p>
            {tr('촬영 기록', 'Capture log', '撮影記録')} ·{' '}
            {picked
              ? picked.continuous
                ? tr(
                    '앱에서 중단이 기록되지 않음',
                    'No interruption logged in this app',
                    'アプリに中断記録なし',
                  )
                : tr('중단 또는 무음 이벤트', 'Interruption or mute event', '中断・ミュートあり')
              : tr('기록 없음 · 확인 불가', 'No capture log · unknown', '記録なし・不明')}
          </p>
          {rule.intro !== 'all' && (
            <>
              <Check
                title={tr(
                  '본곡 시작 확인 · 소개가 없으면 0초',
                  'Song start checked · 0 if no intro',
                  '曲開始を確認・紹介なしは0秒',
                )}
                value={start != null}
                set={(v) => from(v ? 0 : undefined)}
              />
              {start != null && (
                <Num
                  title={tr('본곡 시작 (초)', 'Song start (s)', '曲開始 (秒)')}
                  value={start}
                  min={0}
                  max={info.duration}
                  step={0.001}
                  set={from}
                />
              )}
            </>
          )}
          <div role="status" className="tool-line">
            <b>
              {tr('파일', 'File', 'ファイル')} {info.duration.toFixed(2)} s ·{' '}
              {tr('검사 시간', 'Counted', '対象')} {test.duration.toFixed(2)} / {rule.limit} s
            </b>
            {test.issues.length ? (
              test.issues.map((key) => <span key={key}>⚠ {label(warnings[key])}</span>)
            ) : (
              <strong>
                ✓ {tr('입력한 조건에 맞습니다.', 'Matches entered requirements.', '入力条件に合っています。')}
              </strong>
            )}
          </div>
          <div className="fields">
            {scan?.images.map((src, i) => (
              <div key={i}>
                {i ? last : first}
                <img alt={i ? last : first} src={src} style={{ width: '100%', display: 'block' }} />
              </div>
            ))}
          </div>
          {info.video && scan?.images.length !== 2 && (
            <small>
              {tr(
                '첫 장면과 마지막 장면을 직접 확인하세요.',
                'Check first and last frame manually.',
                '冒頭と末尾を手動で確認。',
              )}
            </small>
          )}
          <video
            src={url}
            playsInline
            preload="metadata"
            controls
            ref={video}
            style={{ maxWidth: '100%', maxHeight: '38vh' }}
            onTimeUpdate={(e) => {
              if (listen && e.currentTarget.currentTime >= 3) e.currentTarget.pause()
            }}
            onPause={() => play(false)}
          />
          <div className="tools">
            <button
              disabled={!info.audio.some((a) => a.ok)}
              onClick={() => {
                const v = video.current
                if (!v) return
                v.currentTime = 0
                v.muted = false
                play(true)
                void v.play().catch((e) => {
                  play(false)
                  p.s.error(e)
                })
              }}
            >
              {tr('시작 소리 3초 듣기', 'Listen to first 3 seconds', '冒頭の3秒を聞く')}
            </button>
            {rule.intro !== 'all' && (
              <button onClick={() => from(video.current?.currentTime ?? 0)}>
                {tr('지금이 본곡 시작', 'Song starts here', 'ここから曲')}
              </button>
            )}
            {entry && (
              <button
                onClick={() => {
                  c.drafts.set('clipId', entry.id)
                  c.browse('N116', p.r)
                }}
              >
                {tr('공유 범위 자르기', 'Trim for sharing', '共有範囲の切り出し')} →
              </button>
            )}
          </div>
        </>
      )}
      <div className="tools">
        {go('N103')}
        {go('I07')}
      </div>
    </>
  )
}
export default function Auditions(p: ToolProps) {
  return p.id === 'N103' ? <Cut {...p} /> : <CheckFile {...p} />
}
