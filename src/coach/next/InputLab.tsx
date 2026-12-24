import { Command } from '../../Command.tsx'
import { useRef, useState, useEffect, useMemo } from 'react'
import { SR, rms, type Segment } from '../../audio/core.ts'
import { decode } from '../../audio/io.ts'
import { androidApp } from '../../audio/android.ts'
import { sampleInput } from '../../audio/checkInput.ts'
import { readAsset, putAsset } from '../../history.ts'
import { term } from '../../i18n/index.ts'
import { Check, Field } from '../fields.tsx'
import { label, tr } from '../tools/catalog.ts'
import { context, Choose, date, type ToolProps } from '../tools/shared.tsx'
import { record } from '../tools/Next.tsx'
import { dryChannel, type Effects } from '../criteria.ts'
import { excerpt } from '../listening.ts'
import { remaining, narrowAudition, referenceMonitor, roomDifference, type RoomSample } from './roomSound.ts'
import { analyzePcm } from './detection.ts'
import { Plot } from './UI.tsx'

function useSample(p: ToolProps, clear: () => void) {
  const [state, set] = useState<{ id: string; percent: number }>()
  const abort = useRef<AbortController | undefined>(undefined)
  useEffect(() => {
    const end = () => abort.current?.abort()
    const change = () => {
      end()
      p.player.stop()
      clear()
    }
    const hide = () => {
      if (document.hidden) end()
    }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', end)
    window.addEventListener('studio-audiochange', change)
    return () => {
      end()
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pagehide', end)
      window.removeEventListener('studio-audiochange', change)
    }
  }, [p.id, p.s.coach.profile])
  const start = async (id: string, receive: (samples: Float32Array) => void) => {
    if (abort.current) return
    p.player.stop()
    const job = (abort.current = new AbortController())
    set({ id, percent: 0 })
    try {
      const x = await sampleInput(p.s, 2.5, job.signal, (v) => set({ id, percent: Math.round(v * 100) }))
      if (!job.signal.aborted) receive(x)
    } catch (err) {
      if (!job.signal.aborted) p.s.error(err)
    } finally {
      set(undefined)
      abort.current = undefined
    }
  }
  const button = (id: string, receive: (samples: Float32Array) => void) => (
    <button
      disabled={!!state && state.id !== id}
      onClick={() => (state ? abort.current?.abort() : void start(id, receive))}
    >
      {state?.id === id ? '■ ' + state.percent + '%' : '● 2.5 s'} · {id}
    </button>
  )
  return { button, state }
}
function Path(p: ToolProps) {
  const { s } = p,
    { b, c, logs, add, listen, voice, go } = context(p)
  const setup = b.inputSetup ?? {}
  const [path, choose] = useState(setup.path ?? 'unknown'),
    [output, write] = useState(setup.output ?? ''),
    [direct, toggle] = useState(!!setup.direct)
  const [answer, select] = useState(''),
    [test, check] = useState<Float32Array>()
  const levels = useSample(p, () => {
    check(undefined)
    select('')
  })
  const routes = [
    ['unknown', '확인 전|Unknown|未確認'],
    ['internal', '내장 마이크|Built-in|内蔵'],
    ['usb', 'USB 인터페이스|USB interface|USBインターフェース'],
    ['headset', '헤드셋|Headset|ヘッドセット'],
    ['external', '외장 입력|External|外部入力'],
  ]
  const reasons = [
    '겹침 없음|Single sound|重なりなし',
    '듣는 동안만 두 번|Doubled in headphones only|モニターだけ二重',
    '저장된 원음에도 두 번|Doubled in recording|録音も二重',
    '판단 보류|Unsure|保留',
  ]
  const name = label(routes.find((r) => r[0] === path)?.[1] ?? routes[0][1])
  const changed =
    path !== (setup.path ?? 'unknown') || output.trim() !== (setup.output ?? '') || direct !== !!setup.direct
  const save = () => {
    if (
      castChanged() &&
      add({
        tag: name,
        text: output.trim(),
        value: s.prefs.latency,
        done: direct,
        take: undefined,
        source: undefined,
      })
    )
      check(undefined)
  }
  const castChanged = () => s.configureInput({ ...setup, path, output: output.trim(), direct })
  return (
    <>
      <strong>
        {s.prefs.checked
          ? '✓ ' + tr('지연 확인', 'Timing checked', '遅延確認済み')
          : tr('지연 재점검 필요', 'Check timing', '遅延の確認が必要')}{' '}
        · {s.prefs.latency} ms
      </strong>
      {s.timingHint && <p>{term(s.timingHint)}</p>}
      {setup.previousLatency != null && (
        <small>
          {tr('이전 경로 · 참고만', 'Previous route · reference', '以前の経路・参考')} {setup.previousLatency}{' '}
          ms {setup.previousCheck ? date(setup.previousCheck) : ''}
        </small>
      )}
      <Choose
        name={tr('현재 입력 경로', 'Input path', '入力経路')}
        value={path}
        items={routes.map(([k, n]) => [k, label(n)])}
        set={choose}
      />
      <Field
        title={tr('듣는 장치·이어폰 이름', 'Listening device or headphones', '出力・イヤホン名')}
        value={output}
        set={write}
      />
      <Check
        title={tr('장비에서 직접 모니터 중', 'Hardware direct monitoring', '機器の直接モニター')}
        value={direct}
        set={toggle}
      />
      <button disabled={!changed || !!levels.state} onClick={save}>
        {tr('경로 변경 기록·지연 재점검', 'Save route and reset timing', '経路を保存し遅延を再確認')}
      </button>
      <div className="tools">
        <Command
          symbol="settings"
          label={tr('마이크 설정', 'Microphone settings', 'マイク設定')}
          disabled={!!levels.state}
          onClick={() => {
            p.player.stop()
            s.open('settings')
          }}
        />
        <button
          disabled={changed || !!levels.state}
          onClick={() => {
            p.player.stop()
            c.measure()
          }}
        >
          {tr('지연 다시 측정', 'Measure delay again', '遅延を再測定')}
        </button>
      </div>
      <div className="tool-line">
        <b>
          1.{' '}
          {tr(
            '앱 재생을 끄고 직접 소리만 확인',
            'Stop playback and check direct sound',
            'アプリ再生を止めて直通音を確認',
          )}
        </b>
        <button
          onClick={() => {
            p.player.stop()
            s.stop()
            c.stopTone?.()
          }}
        >
          ■ {tr('앱 소리 멈추기', 'Stop app playback', 'アプリ音を停止')}
        </button>
        <small>
          {tr(
            '이 앱의 일반 모니터는 마이크 원음을 이어폰으로 되돌리지 않습니다. 장비의 직접 모니터와 다른 앱의 반환음을 하나씩 끄고 확인하세요.',
            'Standard monitoring has no mic return. Disable hardware monitoring and other software returns one at a time.',
            '通常モニターはマイク音を返しません。機器の直接音と他アプリの返しを1つずつ止めて確認。',
          )}
        </small>
        <b>
          2.{' '}
          {tr(
            '짧게 말한 뒤 재생해 겹침 확인',
            'Speak briefly, then listen for doubling',
            '短く話し、再生で重なりを確認',
          )}
        </b>
        {levels.button(tr('말소리 확인', 'Voice check', '声を確認'), check)}
        {!levels.state &&
          test &&
          listen(test, undefined, '▶ ' + tr('방금 확인한 소리', 'Test clip', '確認音'))}
        {!levels.state && voice && listen(voice, p.r, '▶ ' + tr('현재 보컬만', 'Voice only', '歌声のみ'))}
        <small>
          {tr(
            '점검 소리는 이 창을 벗어나면 사라집니다.',
            'The test clip clears when you leave.',
            '確認音はこの画面を離れると消えます。',
          )}
        </small>
        <Choose
          name={tr('겹쳐 들리는 곳', 'Where it doubles', '二重に聞こえる場所')}
          value={answer}
          items={[['', '—'], ...reasons.map((v, i): [string, string] => [String(i), label(v)])]}
          set={select}
        />
        {answer === '1' && (
          <small>
            {tr(
              '장비와 다른 앱 중 한 곳의 반환 경로만 쓰세요.',
              'Keep just one monitoring return.',
              'モニターの返しを一系統に。',
            )}
          </small>
        )}
        {answer === '2' && (
          <small>
            {tr(
              '입력 믹서에서 루프백·효과음을 끄고 원음 채널로 다시 확인하세요.',
              'Check a dry input with loopback and effects disabled.',
              'ループバックや効果を切って原音を確認。',
            )}
          </small>
        )}
        <button
          disabled={!answer || changed || !!levels.state}
          onClick={() =>
            add({
              tag: name,
              text: label(reasons[+answer]),
              done: direct,
              value: s.prefs.latency,
              take: undefined,
            })
          }
        >
          {tr('관찰만 기록', 'Keep observation only', '観察だけ記録')}
        </button>
      </div>
      {logs.slice(0, 5).map((v) => (
        <small key={v.id}>
          {date(v.at)} · {v.tag} · {v.text} · {v.value} ms {v.done ? '· Direct' : ''}
        </small>
      ))}
      <div className="tools">
        {go('N141')}
        {go('N126')}
      </div>
    </>
  )
}

function Processor(p: ToolProps) {
  const { s } = p,
    { b, voice, take, listen, go, add } = context(p)
  const fx = b.inputSetup?.effects
  const [name, write] = useState(fx?.name ?? ''),
    [on, enable] = useState(!!fx?.enabled),
    [mode, set] = useState<Effects['mode']>(fx?.mode ?? 'mix')
  const [pair, load] = useState<[Float32Array, Float32Array]>()
  const [busy, wait] = useState(false)
  const abort = useRef<AbortController | undefined>(undefined)
  useEffect(() => () => abort.current?.abort(), [])
  const value: Effects = { name: name.trim(), enabled: on, mode }
  const changed = name.trim() !== (fx?.name ?? '') || on !== !!fx?.enabled || mode !== (fx?.mode ?? 'mix')
  const pick = dryChannel({ effects: value })
  const old = take?.conditions?.input?.effects
  const inspect = async (file: File) => {
    p.player.stop()
    load(undefined)
    abort.current?.abort()
    const job = (abort.current = new AbortController())
    wait(true)
    try {
      const channels = await decode(file, job.signal)
      job.signal.throwIfAborted()
      if (!channels.right)
        throw Error(
          tr('분리된 두 채널이 필요합니다.', 'Two distinct channels required.', '2チャンネルが必要です。'),
        )
      load([channels.left.slice(0, SR * 8), channels.right.slice(0, SR * 8)])
    } finally {
      wait(false)
    }
  }
  const data = useMemo(
    () =>
      pair && pick != null
        ? analyzePcm(pair[pick], s.prefs.gate)
            .filter((f) => f.hz > 0)
            .map((x) => ({ t: x.t, y: x.hz }))
        : [],
    [pair, pick, s.prefs.gate],
  )
  const modes: [string, string][] = [
    ['mix', tr('한 채널·처리음 혼합', 'Single channel or mixed', '単一・処理済みミックス')],
    ['left', tr('왼쪽 원음·오른쪽 처리음', 'Left dry · right effect', '左が原音・右が処理音')],
    ['right', tr('오른쪽 원음·왼쪽 처리음', 'Right dry · left effect', '右が原音・左が処理音')],
  ]
  const save = () => {
    if (s.configureInput({ ...b.inputSetup, effects: value }))
      add({ tag: mode, text: value.name, done: on, take: undefined })
  }
  return (
    <>
      <Field
        title={tr('외장 이펙트 이름', 'External processor name', '外部エフェクト名')}
        value={name}
        set={write}
      />
      <Check
        title={tr('화음·더블러 켜짐', 'Harmony or doubler on', 'ハーモニー・ダブラー使用')}
        value={on}
        set={enable}
      />
      {on && (
        <>
          <Choose
            name={tr('원음이 들어오는 쪽', 'Dry channel', '原音の入力')}
            value={mode}
            items={modes}
            set={(v) => {
              p.player.stop()
              set(v as Effects['mode'])
            }}
          />
          <p>
            {pick == null
              ? tr(
                  '한 채널에 섞이면 개인 음정 평가는 보류하고 참고용으로 남깁니다.',
                  'Mixed input is kept for listening only.',
                  'ミックス入力は参考用。個人評価は保留。',
                )
              : tr(
                  '선택한 원음만 분석합니다. 녹음 시 반대 채널도 기기에 청취용으로 함께 저장하며 제출 파일에서는 제외합니다.',
                  'Only the dry channel is analyzed. The second channel is saved locally with recordings for listening and omitted from submissions.',
                  '原音だけ解析。処理音も試聴用に端末保存し、提出から除外。',
                )}
          </p>
          {androidApp && pick != null && (
            <small>
              {tr(
                'Android 앱의 실시간 입력은 한 채널입니다. 파일로 확인하세요.',
                'The Android app captures mono. Inspect a file below.',
                'Androidアプリの入力はモノラルです。下でファイルを確認。',
              )}
            </small>
          )}
          {pick != null && (
            <>
              <label>
                {tr(
                  '스테레오 파일로 확인 · 앞 8초',
                  'Check stereo file · first 8 s',
                  'ステレオファイルを確認・先頭8秒',
                )}
                <input
                  type="file"
                  accept="audio/*"
                  disabled={busy}
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) void inspect(f).catch(s.error)
                    e.target.value = ''
                  }}
                />
              </label>
              {pair && (
                <>
                  <div className="tools">
                    {listen(
                      pair[pick],
                      undefined,
                      '▶ ' + tr('파일 원음', 'File dry', '原音') + ' · ' + (pick ? 'R' : 'L'),
                    )}
                    {listen(
                      pair[1 - pick],
                      undefined,
                      '▶ ' + tr('파일 처리음', 'File effect', '処理音') + ' · ' + (pick ? 'L' : 'R'),
                    )}
                  </div>
                  {data.length ? (
                    <>
                      <b>
                        {tr('원음 추정 중앙값', 'Dry median estimate', '原音の推定中央値')} ·{' '}
                        {data
                          .map((x) => x.y)
                          .sort((a, b) => a - b)
                          [Math.floor(data.length / 2)].toFixed(1)}{' '}
                        Hz
                      </b>
                      <Plot
                        lines={[data]}
                        range={[0, pair[pick].length / SR]}
                        description={tr('원음 추정 피치', 'Dry pitch estimate', '原音の推定音程')}
                        unit="Hz"
                      />
                    </>
                  ) : (
                    <small>{tr('확실한 음높이 없음', 'No clear pitch', '明確な音程なし')}</small>
                  )}
                </>
              )}
            </>
          )}
        </>
      )}
      <button disabled={!changed || (on && (!name.trim() || (androidApp && pick != null)))} onClick={save}>
        {tr('다음 녹음에 적용', 'Apply for future takes', '次から適用')}
      </button>
      <small>
        {tr(
          '경로와 처리 상태가 바뀌면 지연을 다시 확인하세요.',
          'Recheck latency after routing or effect changes.',
          '入力経路・処理変更後は遅延を再確認。',
        )}
      </small>
      {voice && take && (
        <div className="tool-line">
          <b>
            {tr('이 녹음의 조건', 'Conditions of this take', 'この録音の条件')} ·{' '}
            {old?.enabled ? old.name : old ? 'OFF' : '—'}
          </b>
          {old?.enabled && <small>{modes.find((v) => v[0] === old.mode)?.[1]}</small>}
          {listen(voice, p.r, '▶ ' + tr('분석 입력', 'Analysis input', '解析用入力'))}
          {voice.effectReturn &&
            listen(
              { ...voice, samples: voice.effectReturn },
              p.r,
              '▶ ' + tr('처리음만 듣기', 'Effect return', '処理音を聴く'),
            )}
          {take.conditions?.mixed && (
            <strong>
              {tr(
                '참고 청취 · 개인 평가 보류',
                'Reference only · no individual rating',
                '参考用・個人評価なし',
              )}
            </strong>
          )}
        </div>
      )}
      <div className="tools">
        <button disabled={changed} onClick={() => record(p, { tag: mode, text: name, done: on })}>
          ● {tr('이 입력으로 녹음', 'Record with this input', 'この入力で録音')}
        </button>
        {go('N125')}
      </div>
    </>
  )
}
function Peaks({ p, sample }: { p: ToolProps; sample: RoomSample }) {
  const peaks = useMemo(() => remaining(sample.quiet, sample.tone), [sample])
  const curve = useMemo(
    () =>
      analyzePcm(sample.tone, p.s.prefs.gate)
        .filter((f) => f.hz > 0)
        .map((f) => ({ t: f.t, y: f.hz })),
    [sample, p.s.prefs.gate],
  )
  const { listen } = context(p)
  return (
    <>
      <b>
        {tr(
          '무음과 발성에 함께 남는 좁은 대역',
          'Steady peaks shared by quiet and sung samples',
          '環境音と発声の両方で残る帯域',
        )}{' '}
        · {peaks.length}
      </b>
      <small>
        {tr(
          '두 표본의 각 분석창 중 70% 이상에서 ±약 5 Hz 이내에 남은 후보입니다. 소음의 원인이나 하울링으로 단정할 수 없습니다.',
          'Candidates present in ≥70% of windows in both samples within about 5 Hz. The cause is unknown.',
          '両方で分析窓の70%以上、約5 Hz以内に残る候補。原因は特定できません。',
        )}
      </small>
      {peaks.map((x) => (
        <div key={x.hz} className="tool-line">
          <b>
            {x.hz.toFixed(1)} Hz · {x.db.toFixed(1)} / {x.sung.toFixed(1)} dB
          </b>
          <div className="tools">
            {[sample.quiet, sample.tone].map((v, i) => (
              <button
                key={i}
                onClick={() =>
                  p.player.play(x.hz.toFixed(1) + ' Hz · ' + (i ? 'B' : 'A'), [narrowAudition(v, x.hz)], p.r)
                }
              >
                ▶ {i ? 'B' : 'A'} · {x.hz.toFixed(1)} Hz
              </button>
            ))}
          </div>
        </div>
      ))}
      {!!curve.length && (
        <>
          <b>{tr('발성 중 변하는 피치 추정', 'Pitch trajectory during singing', '発声時の音程の動き')}</b>
          <Plot
            description={tr('피치 변화', 'Pitch changes', '音程変化')}
            range={[0, sample.tone.length / SR]}
            lines={[curve]}
            unit="Hz"
          />
          {listen(sample.tone, undefined, '▶ ' + tr('발성 전체', 'Full voice sample', '声の全体'))}
        </>
      )}
    </>
  )
}

function Booth(p: ToolProps) {
  const { c, b, voice, listen, logs, add } = context(p),
    { s } = p
  const peak = p.id === 'N136'
  const [tone, sing] = useState<Float32Array>(),
    [quiet, rest] = useState<Float32Array>()
  const [name, edit] = useState(''),
    [memo, write] = useState(''),
    [cue, mark] = useState('あ')
  const [pick, select] = useState(b.inputSetup?.room ?? '')
  const [ref, load] = useState<{ id: string; data?: RoomSample }>()
  const [writing, saving] = useState(false)
  const rooms = logs.filter((v) => v.media)
  const row = rooms.find((v) => v.id === pick) ?? rooms[0]
  const input = useSample(p, () => {
    sing(undefined)
    rest(undefined)
  })
  const sample = useMemo(() => (tone && quiet ? { tone, quiet } : undefined), [tone, quiet])
  const before = row && ref?.id === row.id ? ref.data : undefined
  const profile = c.profile
  useEffect(() => {
    let active = true
    if (row?.media)
      void readAsset<RoomSample>(profile, row.media)
        .then((data) => {
          if (active) load({ id: row.id, data })
        })
        .catch((e) => {
          if (active) {
            load({ id: row.id })
            s.error(e)
          }
        })
    return () => {
      active = false
    }
  }, [profile, row?.id])
  const diff = useMemo(
    () => (before && sample && row?.data === cue.trim() ? roomDifference(before, sample) : undefined),
    [before, sample, cue, row?.data],
  )
  const save = async () => {
    if (!sample || !name.trim() || !cue.trim() || peak || writing || input.state) return
    saving(true)
    try {
      const media = crypto.randomUUID()
      await putAsset(profile, media, sample)
      const entry =
        profile === c.profile &&
        add({
          tag: 'room',
          text: name.trim(),
          author: memo,
          data: cue.trim(),
          media,
          take: undefined,
          source: undefined,
          range: [0, tone!.length / SR],
        })
      if (!entry) return putAsset(profile, media, null)
      select(entry.id)
      edit('')
      write('')
    } finally {
      saving(false)
    }
  }
  const remove = async () => {
    if (!row) return
    p.player.stop()
    if (
      c.update({
        entries: c.book.entries?.filter((e) => e.id !== row.id),
        inputSetup: b.inputSetup?.room === row.id ? { ...b.inputSetup, room: undefined } : b.inputSetup,
      })
    ) {
      await putAsset(profile, row.media!, null)
      load(undefined)
    }
  }
  const selectAudio = (n: number) => {
    const r: Segment = [p.r[0], Math.min(p.r[1], p.r[0] + 5)]
    const x = voice && excerpt(voice, r)
    if (!x || x.length < SR * 0.5)
      return s.notify(
        tr('0.5초 이상의 녹음 구간을 고르세요.', 'Select at least 0.5 s.', '録音を0.5秒以上選択。'),
      )
    if (n) sing(x)
    else rest(x)
  }
  const nameOf = (i: number) =>
    i
      ? peak
        ? tr('B 발성', 'B Voice', 'B 発声')
        : tr('B 기준 소리', 'B Reference', 'B 基準音')
      : tr('A 무음·배경', 'A Room tone', 'A 環境音')
  return (
    <>
      <p>
        {peak
          ? tr(
              '반주를 끄고 잠시 조용히 있다가 A를 누르세요. B에서는 높이를 조금 바꿔 소리 내세요. 두 표본은 이 창에만 남습니다.',
              'Turn off the backing. Sample room tone with A, then vary pitch in B. Samples stay in this panel only.',
              '伴奏を止め、Aで環境音、Bで高さを変えて発声。試料はこの画面のみ。',
            )
          : tr(
              '같은 마이크·거리·게인으로 무음과 같은 높이의 기준음을 비교하세요. 입력의 상대 차이만 봅니다.',
              'Use the same mic, placement, gain and reference pitch. Compare relative changes only.',
              '同じマイク・位置・ゲイン・基準音で相対差だけを比較。',
            )}
      </p>
      {!peak && !!rooms.length && (
        <>
          <Choose
            name={tr('비교 기준 장소', 'Room reference', '比較基準の場所')}
            value={row.id}
            items={rooms.map((v) => [v.id, v.text + ' · ' + v.data + ' · ' + date(v.at)])}
            set={(v) => {
              p.player.stop()
              select(v)
            }}
          />
          <small>{row.author}</small>
          {ref?.id === row.id && !before && (
            <small role="status">
              {tr(
                '저장한 표본을 찾을 수 없습니다. A와 B를 다시 저장하세요.',
                'Saved samples unavailable. Save A and B again.',
                '保存した試料がありません。AとBを保存し直してください。',
              )}
            </small>
          )}
          {before && !input.state && (
            <div className="tools">
              {listen(before.quiet, undefined, '▶ ' + row.text + ' A')}
              {listen(before.tone, undefined, '▶ ' + row.text + ' B')}
            </div>
          )}
          {(before || b.inputSetup?.room === row.id) && (
            <Check
              title={tr(
                '다음 녹음 조건에 이 장소 표시',
                'Tag future takes with this room',
                '次回の録音条件にこの場所を記録',
              )}
              value={b.inputSetup?.room === row.id}
              set={(v) => c.update({ inputSetup: { ...b.inputSetup, room: v ? row.id : undefined } })}
            />
          )}
          <details>
            <summary>{tr('장소 관리', 'Manage reference', '基準の管理')}</summary>
            <button onClick={() => void remove().catch(s.error)}>
              {tr('이 기준 표본 삭제', 'Delete this reference', 'この基準を削除')}
            </button>
          </details>
        </>
      )}
      {!peak && (
        <Field
          title={tr('같은 기준 소리·음높이', 'Reference sound and pitch', '同じ基準音・音高')}
          value={cue}
          set={(v) => {
            mark(v)
            sing(undefined)
          }}
        />
      )}
      {[quiet, tone].map((v, i) => (
        <div className="tool-line" key={i}>
          <div className="tools">
            {input.button(nameOf(i), i ? sing : rest)}
            {v && !input.state && listen(v, undefined, '▶ ' + nameOf(i))}
          </div>
          {voice && (
            <button disabled={!!input.state} onClick={() => selectAudio(i)}>
              {i ? 'B' : 'A'} ·{' '}
              {tr(
                '현재 녹음 구간 사용 · 최대 5초',
                'Use current take · up to 5 s',
                '録音の選択範囲・最大5秒',
              )}
            </button>
          )}
          {v && (
            <small>
              {(v.length / SR).toFixed(2)} s · {rms(v).level.toFixed(1)} dBFS
            </small>
          )}
        </div>
      ))}
      {(tone || quiet) && (
        <button
          disabled={!!input.state}
          onClick={() => {
            p.player.stop()
            sing(undefined)
            rest(undefined)
          }}
        >
          {tr('현재 표본 버리기', 'Discard current samples', '今の試料を破棄')}
        </button>
      )}
      {sample && !input.state && peak && <Peaks p={p} sample={sample} />}
      {!peak && (
        <>
          {before && sample && !diff && (
            <small>
              {tr(
                '같은 종류의 기준 소리인지 확인하세요.',
                'Match the reference sound first.',
                '同じ基準音を確認。',
              )}{' '}
              · {row.data}
            </small>
          )}
          {diff && sample && !input.state && (
            <>
              <strong>
                {tr('입력 상대 차이', 'Relative input change', '入力の相対差')} · {diff.level.toFixed(1)} dB
              </strong>
              {diff.bands
                .filter((v) => v.audible || v.noiseChange)
                .map((v) => (
                  <div key={v.hz} className="tool-line">
                    <b>{v.hz} Hz</b>
                    {v.audible && <span>B · {v.delta.toFixed(1)} dB</span>}
                    {v.noiseChange && <span>A · {v.noise.toFixed(1)} dB</span>}
                  </div>
                ))}
              {diff.bands.some((v) => v.audible) ? (
                <div className="tools">
                  {listen(tone, undefined, '▶ ' + tr('원본', 'Original', '原音'))}
                  <button onClick={() => p.player.play('EQ', [referenceMonitor(sample.tone, diff)], p.r)}>
                    ▶ {tr('청취용 보정', 'Monitor correction', '試聴用補正')} ±6 dB
                  </button>
                </div>
              ) : !diff.bands.some((v) => v.clear) ? (
                <small role="status">
                  {tr(
                    '배경과 구분되는 기준음 대역이 없습니다. A는 조용히, B는 같은 높이로 다시 녹음하세요.',
                    'No tone band clears both noise floors. Repeat A quietly and B at the same pitch.',
                    '環境音と区別できる基準音の帯域がありません。Aは静かに、Bは同じ音高で録り直してください。',
                  )}
                </small>
              ) : (
                <small>
                  {tr(
                    '비교 가능한 기준음 대역에서 4 dB 이상 차이가 없습니다.',
                    'No comparable reference band differs by ≥4 dB.',
                    '比較可能な基準音帯域に4 dB以上の差なし。',
                  )}
                </small>
              )}
            </>
          )}
          <small>
            {tr(
              '각 대역의 시간별 중앙값을 씁니다. B는 전체 크기를 맞춘 뒤 배경보다 6 dB 이상 큰 대역만 비교합니다. 4 dB 이상 차이만 표시합니다. 원본 분석과 절대 음압·공간 측정에는 보정을 적용하지 않습니다.',
              'We use the median over time per band. Level-matched B bands must exceed the noise floor by 6 dB. Changes ≥4 dB only. Audition EQ leaves analysis untouched. No absolute SPL or room calibration.',
              '各帯域の時間中央値を使います。Bは音量を揃え、環境音を6 dB以上超える帯域で差が4 dB以上のみ表示。補正は試聴専用。絶対音圧・部屋特性の測定対象外。',
            )}
          </small>
          <Field title={tr('새 기준 장소', 'New reference location', '新しい場所')} value={name} set={edit} />
          <Field
            title={tr('위치·거리 메모', 'Location and distance note', '位置・距離メモ')}
            value={memo}
            set={write}
          />
          <button
            disabled={writing || !sample || !name.trim() || !cue.trim() || !!input.state}
            onClick={() => void save().catch(s.error)}
          >
            {tr('이 기기에 두 표본 저장', 'Store both on device', 'この端末に2試料を保存')}
          </button>
        </>
      )}
    </>
  )
}
export default function InputLab(p: ToolProps) {
  if (p.id === 'N125') return <Path {...p} />
  if (p.id === 'N141') return <Processor {...p} />
  return <Booth {...p} />
}
