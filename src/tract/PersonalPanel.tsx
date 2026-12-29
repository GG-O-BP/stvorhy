import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  BookmarkPlus,
  Check,
  CircleSlash,
  Ear,
  Fingerprint,
  Mic,
  RotateCcw,
  Trash2,
  X,
  Layers2,
  AudioLines,
  MoveUpRight,
  Volume1,
  Volume2,
  Speech,
  Wind,
  Music2,
  Repeat2,
} from 'lucide-react'
import { tr } from '../coach/tools/catalog.ts'
import { profileName } from '../i18n/index.ts'
import { read, readAsset, putAsset } from '../history.ts'
import type { Studio } from '../studio.ts'
import {
  blank,
  calibrate,
  frameAt,
  fromTrack,
  key,
  personalize,
  prompts,
  remember,
  snapshot,
  type Observation,
  type Personal,
  type Prompt,
  type Trace,
} from './personal.ts'
import type { Display } from './live.ts'

const timeLabel = (date: number) =>
  new Date(date).toLocaleString(undefined, {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
const title = () => tr('개인 발성 기준', 'Voice baseline', '発声の基準')
const unavailable = () => tr('선명한 발성이 부족해요', 'Not enough clear voice', '音声が不足しています')
const cue = (id: Prompt) =>
  ({
    a: tr('아', 'ah', 'あ'),
    e: tr('에', 'eh', 'え'),
    i: tr('이', 'ee', 'い'),
    o: tr('오', 'oh', 'お'),
    u: tr('우', 'oo', 'う'),
    m: tr('음', 'mm', 'ん (m)'),
    ng: tr('응', 'ng', 'ん (ng)'),
    slide: tr('낮게 ↗ 높게', 'Low ↗ high', '低く ↗ 高く'),
    airy: tr('숨 섞인 아', 'Airy ah', '息混じりのあ'),
    clear: tr('또렷한 아', 'Clear ah', '明るいあ'),
    soft: tr('작은 아', 'Soft ah', '小さなあ'),
    strong: tr('큰 아', 'Louder ah', '大きなあ'),
    speech: tr('평소 말소리', 'Speak naturally', '普段の話し声'),
    sing: tr('노래 한 소절', 'Sing a phrase', '歌声で一節'),
  })[id]

const seconds = (id: Prompt) => (id === 'slide' || id === 'sing' || id === 'speech' ? 4 : 1.8)

export function usePersonal(s: Studio, frame: Display) {
  const profile = s.prefs.profile
  const [data, setData] = useState(blank)
  const [loaded, setLoaded] = useState(false)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [enrolling, setEnrolling] = useState(false)
  const ring = useRef<Trace['frames']>([])
  const origin = useRef<number | undefined>(undefined)
  const last = useRef(0)
  const writing = useRef(false)
  const [elapsed, setElapsed] = useState(0)
  useLayoutEffect(() => {
    let active = true
    readAsset<Personal>(profile, key)
      .then((saved) => {
        if (!active) return
        if (saved?.version === 1) setData(saved)
        setLoaded(true)
      })
      .catch(() => {
        if (active) setError(tr('기기 저장소를 열 수 없어요', 'Storage unavailable', '保存先を開けません'))
      })
    return () => {
      active = false
    }
  }, [profile])
  useLayoutEffect(() => {
    if (s.liveOn) ring.current = []
    origin.current = undefined
    last.current = 0
  }, [s.live, s.anchor, enrolling])
  useLayoutEffect(() => {
    origin.current = undefined
    setElapsed(0)
  }, [data.selected, data.compare, open])
  const valid = s.liveOn && frame.engine !== 'reference' && !enrolling
  useLayoutEffect(() => {
    if (!valid) return
    if (frame.at < last.current || frame.at - last.current > 0.48) origin.current = undefined
    origin.current ??= frame.at
    last.current = frame.at
    if (data.selected && data.compare) setElapsed(frame.at - origin.current)
    remember(ring.current, frame)
  }, [frame, valid, data.selected, data.compare])
  async function save(next: Personal) {
    if (writing.current || !loaded || profile !== s.prefs.profile) return false
    writing.current = true
    setBusy(true)
    setError('')
    try {
      await putAsset(profile, key, next.baseline || next.traces.length ? next : null)
      if (profile !== s.prefs.profile) return false
      setData(next)
      return true
    } catch {
      setError(
        tr('저장 공간을 확인하고 다시 시도하세요', 'Check storage and retry', '保存容量を確認してください'),
      )
      return false
    } finally {
      writing.current = false
      setBusy(false)
    }
  }
  const baseline = data.enabled ? data.baseline : undefined
  const fit = valid && baseline ? personalize(frame, baseline) : undefined
  const selected = data.traces.find((t) => t.created === data.selected)
  const past = selected && valid ? frameAt(selected, elapsed) : undefined
  const prior =
    !valid || !data.compare
      ? undefined
      : selected
        ? past && baseline
          ? personalize(past, baseline).live
          : past
        : fit?.reference
  const canCompare = !!(selected || baseline)
  const label = title() + ' · ' + profileName(profile)
  const compareLabel = tr('이전 윤곽 겹쳐 보기', 'Overlay past contours', '以前の輪郭を重ねる')
  const controls = (
    <>
      <button
        aria-label={label}
        title={label}
        className="tract-personal"
        data-ready={!!baseline}
        disabled={s.waiting || s.mode === 'record' || s.mode === 'play' || !!s.coach.run}
        onClick={() => setOpen(true)}
      >
        <Fingerprint />
      </button>
      {canCompare && (
        <button
          className="tract-compare"
          aria-label={compareLabel}
          title={compareLabel}
          aria-pressed={data.compare}
          disabled={busy}
          onClick={() => void save({ ...data, compare: !data.compare })}
        >
          <Layers2 />
        </button>
      )}
    </>
  )
  const panel = open && (
    <PersonalPanel
      s={s}
      frame={frame}
      data={data}
      save={save}
      busy={busy || !loaded}
      error={error}
      recent={ring.current}
      onEnroll={setEnrolling}
      close={() => {
        setOpen(false)
        setEnrolling(false)
      }}
    />
  )
  return {
    controls,
    panel,
    live: fit?.live ?? frame,
    prior,
    calibrated: !!fit,
    comparing: canCompare && data.compare,
  }
}

function PersonalPanel({
  s,
  frame,
  data,
  save,
  busy,
  error,
  recent,
  onEnroll,
  close,
}: {
  s: Studio
  frame: Display
  data: Personal
  save: (d: Personal) => Promise<boolean>
  busy: boolean
  error: string
  recent: Trace['frames']
  onEnroll: (v: boolean) => void
  close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const owned = useRef(false)
  const steps = useRef<Observation[][]>([])
  const rows = useRef<Observation[]>([])
  const [index, setIndex] = useState(-1)
  const [listening, setListening] = useState(false)
  const [progress, setProgress] = useState(0)
  const [message, setMessage] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [take, setTake] = useState('')
  const [offset, setOffset] = useState(0)
  const [reading, setReading] = useState(false)
  const [preview] = useState(() => snapshot(recent))
  const [captured, setCaptured] = useState(false)
  const [warning, setWarning] = useState(false)
  const id = prompts[index]
  const finished = index === prompts.length
  const records =
    index >= 0
      ? []
      : s.records.filter(
          (r) =>
            r.profile === s.prefs.profile &&
            r.role !== '강사 시범' &&
            r.kind !== '예시' &&
            !r.conditions?.mixed,
        )
  const record = records.find((r) => r.id === take)
  const baseline = data.baseline
  const current = data.traces.find((t) => t.created === data.selected)
  function release() {
    if (!owned.current) return
    owned.current = false
    if (s.mode === 'listen' || s.waiting) s.stop()
  }
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    const hide = () => {
      if (document.hidden && owned.current) {
        release()
        setListening(false)
      }
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      release()
      el.close()
    }
  }, [s])
  function dismiss() {
    if (reading) return
    release()
    close()
  }
  useEffect(() => {
    if (!listening || !id || !owned.current) return
    if (!s.liveOn && !s.waiting) {
      setListening(false)
      owned.current = false
      setMessage(
        s.microphoneDenied
          ? tr('마이크 권한을 허용해 주세요', 'Allow microphone access', 'マイクを許可してください')
          : tr('마이크를 다시 켜세요', 'Restart the mic', 'マイクを再開'),
      )
      return
    }
    if (frame.engine === 'reference' || s.mode !== 'listen') return
    const samples = rows.current
    const previous = samples.at(-1)
    if (previous && frame.at - previous.at < 0.06) return
    samples.push(frame)
    const duration = samples.reduce(
      (n, row, i) => (i ? n + Math.min(0.12, row.at - samples[i - 1].at) : 0),
      0,
    )
    setProgress(Math.min(1, duration / seconds(id)))
    if (duration < seconds(id)) return
    steps.current[index] = samples
    setListening(false)
    setMessage('')
    const hz = samples.map((r) => r.motion.pitch)
    setWarning(id === 'slide' && Math.max(...hz) < 1.12 * Math.min(...hz))
    release()
  }, [frame, listening, id, s, index, s.mode, s.waiting])
  function start() {
    setMessage('')
    setWarning(false)
    rows.current = []
    setProgress(0)
    setListening(true)
    if (!s.mode && !s.waiting) {
      owned.current = true
      void s.begin('listen', undefined, true)
    }
  }
  const ready = progress >= 1 && !listening
  const Icon =
    (
      {
        airy: Wind,
        clear: AudioLines,
        soft: Volume1,
        strong: Volume2,
        slide: MoveUpRight,
        speech: Speech,
        sing: Music2,
      } as Partial<Record<Prompt, typeof Mic>>
    )[id] ?? Mic
  function enroll() {
    setIndex(0)
    setMessage('')
    setConfirm(false)
    onEnroll(true)
    steps.current = []
    setProgress(0)
  }
  function next() {
    setIndex(index + 1)
    setProgress(0)
    setWarning(false)
    setMessage('')
  }
  async function add(trace?: Trace) {
    if (!trace) {
      setMessage(unavailable())
      return false
    }
    setMessage('')
    setConfirm(false)
    return save({ ...data, traces: [trace, ...data.traces], selected: trace.created, compare: true })
  }
  async function loadTake() {
    if (!record || reading || busy || s.mode) return
    setReading(true)
    try {
      const song = await read(record.id)
      if (s.prefs.profile !== record.profile) return
      if (!song?.student) {
        setMessage(unavailable())
        return
      }
      if (await add(fromTrack(song.student, offset, record.conditions?.gate ?? s.prefs.gate))) setTake('')
    } catch {
      setMessage(unavailable())
    } finally {
      setReading(false)
    }
  }
  const remove = async () => {
    const traces = data.traces.filter((t) => t.created !== data.selected)
    if (
      await save({
        ...data,
        baseline: current ? baseline : undefined,
        traces,
        selected: traces[0]?.created ?? 0,
      })
    ) {
      setConfirm(false)
      setMessage('')
    }
  }
  const accept = async () => {
    const baseline = calibrate(steps.current)
    if (await save({ ...data, baseline, selected: 0, enabled: true, compare: true })) {
      onEnroll(false)
      close()
    }
  }
  const available = !!baseline || data.traces.length > 0
  const readyText = tr('다음', 'Next', '次へ')
  const locked = busy || reading
  const empty = tr('마이크에 편하게 소리 내세요', 'Use a comfortable voice', '楽に声を出してください')
  return (
    <dialog
      className="voice-setup"
      ref={dialog}
      aria-labelledby="voice-title"
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault()
        dismiss()
      }}
      onClick={(e) => {
        if (e.target === dialog.current && index < 0) dismiss()
      }}
    >
      <div className="voice-box">
        <div className="voice-heading">
          <Fingerprint />
          <div>
            <small>{profileName(s.prefs.profile)}</small>
            <h2 id="voice-title">{title()}</h2>
          </div>
          <button aria-label={tr('닫기', 'Close', '閉じる')} onClick={dismiss}>
            <X />
          </button>
        </div>
        {index < 0 ? (
          <div className="voice-options">
            {baseline && (
              <button
                aria-pressed={data.enabled}
                disabled={locked}
                onClick={() => void save({ ...data, enabled: !data.enabled })}
              >
                <Fingerprint />
                <span>
                  {tr('개인 보정', 'Personal calibration', '個人補正')}
                  <small>
                    {Math.round(baseline.low)} – {Math.round(baseline.high)} Hz ·{' '}
                    {timeLabel(baseline.created)}
                  </small>
                </span>
                {data.enabled ? <Check /> : <CircleSlash />}
              </button>
            )}
            {!baseline && (
              <div className="voice-intro">
                <div>
                  <span>{tr('아', 'ah', 'あ')}</span>
                  <ArrowRight />
                  <AudioLines />
                  <ArrowRight />
                  <Fingerprint />
                </div>
                <strong>{tr('14단계 · 약 2~3분', '14 steps · 2–3 min', '14段階 · 約2～3分')}</strong>
                <small>
                  {tr(
                    '원음 없이 발성 특징과 윤곽만 이 기기에 저장해요',
                    'Only features and contours are saved locally',
                    '音声の特徴と輪郭のみ端末に保存します',
                  )}
                </small>
              </div>
            )}
            <button
              className={baseline ? '' : 'voice-primary'}
              disabled={locked || !!s.mode || s.waiting}
              onClick={enroll}
            >
              {baseline ? <RotateCcw /> : <Mic />}
              {baseline
                ? tr('다시 등록', 'Recalibrate', '再登録')
                : tr('발성 등록', 'Calibrate voice', '発声を登録')}
              <ArrowRight />
            </button>
            {s.mode === 'listen' && (
              <small>
                {tr(
                  '등록하려면 모니터를 먼저 꺼 주세요',
                  'Stop monitoring to calibrate',
                  '登録前にモニターを停止してください',
                )}
              </small>
            )}
            <div className="voice-divider">
              <Layers2 />
              {tr('이전 윤곽', 'Past contours', '以前の輪郭')}
            </div>
            {available && (
              <div className="voice-pick">
                <select
                  value={data.selected}
                  aria-label={tr('비교할 윤곽', 'Comparison source', '比較する輪郭')}
                  disabled={locked}
                  onChange={(e) => {
                    setConfirm(false)
                    void save({ ...data, selected: +e.target.value, compare: true })
                  }}
                >
                  {baseline && (
                    <option value="0">
                      {tr('등록 모음 · 자동 선택', 'Match baseline vowels', '登録母音を自動選択')}
                    </option>
                  )}
                  {data.traces.map((t, i) => (
                    <option key={t.created} value={t.created}>
                      {timeLabel(t.created)} · {t.frames.at(-1)!.at.toFixed(1)}s · {data.traces.length - i}
                    </option>
                  ))}
                </select>
                <button
                  disabled={locked}
                  aria-label={tr('선택 삭제', 'Remove selected', '選択を削除')}
                  onClick={() => setConfirm(!confirm)}
                >
                  <Trash2 />
                </button>
              </div>
            )}
            {confirm && available && (
              <button className="voice-delete" onClick={remove} disabled={locked}>
                <Trash2 />
                {current
                  ? tr('이 윤곽 삭제', 'Delete this contour', 'この輪郭を削除')
                  : tr('개인 기준 삭제', 'Delete baseline', '個人基準を削除')}
              </button>
            )}
            {preview && (
              <button
                disabled={locked || captured}
                onClick={async () => {
                  if (await add(preview)) setCaptured(true)
                }}
              >
                {captured ? <Check /> : <BookmarkPlus />}
                {captured
                  ? tr('윤곽 저장됨', 'Contour saved', '輪郭を保存しました')
                  : tr('방금 발성 저장', 'Save recent contours', '直前の輪郭を保存')}{' '}
                · {preview.frames.at(-1)!.at.toFixed(1)}s
              </button>
            )}
            {records.length > 0 && !s.mode && (
              <>
                <select
                  aria-label={tr('레슨 녹음', 'Lesson take', 'レッスン録音')}
                  value={take}
                  disabled={locked}
                  onChange={(e) => {
                    setTake(e.target.value)
                    setOffset(0)
                    setMessage('')
                  }}
                >
                  <option value="">
                    {tr('레슨 녹음에서 가져오기', 'Use a lesson take', 'レッスン録音から追加')}
                  </option>
                  {records.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.alias || r.title} · {timeLabel(r.created)}
                    </option>
                  ))}
                </select>
                {record && (
                  <>
                    <label>
                      {tr('시작', 'Start', '開始')} {offset.toFixed(1)}s
                      <input
                        type="range"
                        step=".1"
                        min="0"
                        max={Math.max(0, record.seconds - 0.5)}
                        value={offset}
                        onChange={(e) => setOffset(+e.target.value)}
                      />
                    </label>
                    <button disabled={locked} onClick={loadTake}>
                      <BookmarkPlus />
                      {tr('윤곽 가져오기 · 최대 6초', 'Add contours · up to 6s', '輪郭を追加 · 最大6秒')}
                    </button>
                  </>
                )}
              </>
            )}
            {!preview && !records.length && !available && (
              <small>
                {tr(
                  '마이크로 발성한 뒤 여기서 윤곽을 저장하세요',
                  'Sing into the mic, then save the contours here',
                  '発声後にここで輪郭を保存できます',
                )}
              </small>
            )}
          </div>
        ) : finished ? (
          <div className="voice-options">
            <div className="voice-intro">
              <Check />
              <strong>{tr('발성 등록 준비 완료', 'Ready to save', '保存できます')}</strong>
              <small>
                {tr(
                  '개인의 변화량을 보여 주는 추정 모형',
                  'Estimates relative changes in your voice',
                  '個人の変化を示す推定モデル',
                )}
              </small>
            </div>
            <button className="voice-primary" onClick={accept} disabled={locked}>
              <Check />
              {tr('이 기기에 저장', 'Save on this device', 'この端末に保存')}
            </button>
          </div>
        ) : (
          <div className="voice-options">
            <div className="voice-steps">
              {prompts.map((p, i) => (
                <i key={p} data-filled={i < index || (i === index && ready)} data-current={i === index} />
              ))}
            </div>
            <div className="voice-stage" aria-live="polite">
              <small>
                {index + 1} / {prompts.length}
              </small>
              <div className="voice-ring">
                <svg
                  viewBox="0 0 120 120"
                  role="progressbar"
                  aria-label={cue(id)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(progress * 100)}
                >
                  <circle cx="60" cy="60" r="54" />
                  <circle cx="60" cy="60" r="54" pathLength="100" strokeDasharray={progress * 100 + ' 100'} />
                </svg>
                {ready ? <Check /> : cue(id).length <= 2 ? <b>{cue(id)}</b> : <Icon />}
              </div>
              <strong>
                {!ready && cue(id).length <= 2
                  ? index < 5
                    ? tr('모음', 'Vowel', '母音')
                    : tr('콧소리', 'Hum', '鼻音')
                  : cue(id)}
              </strong>
              {(listening || ready) && rows.current.length > 1 && (
                <svg className="voice-trail" viewBox="0 0 168 32" aria-hidden="true">
                  {rows.current.map((row, i) => {
                    const y = Math.max(3, Math.min(29, 28 - Math.log2(row.motion.pitch / 90) * 11))
                    const size = Math.min(5, Math.max(1, (row.level + 55) * 0.12))
                    return (
                      <path
                        key={i}
                        d={
                          'M' +
                          (3 + (i / (rows.current.length - 1)) * 162) +
                          ' ' +
                          (y - size) +
                          'v' +
                          size * 2
                        }
                      />
                    )
                  })}
                </svg>
              )}
              <small>
                {warning
                  ? tr(
                      '음높이 변화가 작아요. 한 번 더 해보세요',
                      'Small pitch change. Try again',
                      '音程の変化が小さめです',
                    )
                  : ready
                    ? tr('완료', 'Done', '完了')
                    : listening
                      ? s.waiting
                        ? tr('마이크 연결 중', 'Starting mic', 'マイク接続中')
                        : frame.engine === 'reference'
                          ? empty
                          : tr('듣는 중', 'Listening', '入力中')
                      : tr('편한 범위에서', 'Stay comfortable', '無理のない範囲で') +
                        ' · ' +
                        seconds(id) +
                        's'}
              </small>
            </div>
            <div className="voice-actions">
              {ready && (
                <button onClick={start} aria-label={tr('다시 시도', 'Retry', 'もう一度')}>
                  <RotateCcw />
                </button>
              )}
              <button
                className="voice-primary"
                disabled={s.waiting}
                onClick={
                  ready
                    ? next
                    : listening
                      ? () => {
                          release()
                          setListening(false)
                        }
                      : start
                }
              >
                {ready ? <ArrowRight /> : listening ? <Ear /> : progress ? <Repeat2 /> : <Mic />}
                {ready ? readyText : listening ? tr('중지', 'Stop', '停止') : tr('시작', 'Start', '開始')}
              </button>
            </div>
          </div>
        )}
        {(error || message) && <p role="alert">{error || message}</p>}
      </div>
    </dialog>
  )
}
