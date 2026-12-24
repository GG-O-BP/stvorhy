import { canInstall } from '../../offline.ts'
import { OfflineStorage } from '../../dialogs.tsx'
import { useState, useEffect, useMemo, useRef } from 'react'
import { seconds, type Song } from '../../audio/core.ts'
import { privateOutputs, supportsPrivate, testAudience } from '../../audio/stageSound.ts'
import { read, putAsset, readAsset, type Summary } from '../../history.ts'
import { Field, Num, Check } from '../fields.tsx'
import { isModel, type Setting } from '../book.ts'
import { context, Choose, span, type ToolProps } from '../tools/shared.tsx'
import { item } from '../tools/log.ts'
import { tr, label } from '../tools/catalog.ts'
import { actionName, roles } from './OnStage.tsx'
import {
  checkStage,
  stagePlan,
  validStage,
  stageCopy,
  barGrid,
  barPlan,
  atBar,
  stageLines,
  type StagePlan,
  type SetEntry,
} from './stage.ts'
import { takeLabel } from './UI.tsx'
type Inspection = {
  entry: SetEntry
  take?: Summary
  status: ReturnType<typeof checkStage>
  cached?: ReturnType<typeof checkStage>
}
const reasons: Record<string, string> = {
  missing: '녹음 파일 없음|Take missing|録音なし',
  range: '반주 범위 확인 필요|Check backing range|伴奏範囲を確認',
  silent: '이 범위의 반주가 무음입니다.|Backing silent in this range|この範囲の伴奏は無音です。',
  bed: '이 범위에 반주 없음|No backing in range|範囲に伴奏なし',
}
function useInspection(p: ToolProps) {
  const { c, b } = context(p)
  const [views, list] = useState<Inspection[]>(),
    [key, reload] = useState(0)
  useEffect(() => {
    let live = true
    const profile = c.profile
    list(undefined)
    const run = async () => {
      const results: Inspection[] = []
      for (const x of b.sets) {
        if (!live) return
        const take = c.records.find((t) => t.id === x.take)
        const song = take && (await read(take.id).catch(() => undefined))
        const status = checkStage(song, take, x.range)
        const stored = b.entries?.find(
          (v) => v.tool === 'N109' && v.link === x.id && v.take === x.take && v.media,
        )
        const snapshot =
          stored?.media &&
          (await readAsset<{ song: Song; setting: Setting }>(profile, stored.media).catch(() => undefined))
        const cached =
          snapshot &&
          snapshot.setting.backingKey === (take?.conditions?.backingKey ?? take?.conditions?.key ?? 0) &&
          snapshot.setting.offset === (take?.offset ?? 0)
            ? checkStage(snapshot.song, take, x.range)
            : undefined
        results.push({ entry: x, take, status, cached })
      }
      if (live) list(results)
    }
    void run().catch(p.s.error)
    return () => {
      live = false
    }
  }, [b.sets, b.entries, c.profile, key, p.s.records])
  return { views, recheck: () => reload(key + 1) }
}
function Preflight(p: ToolProps) {
  const { b, c, listen, go } = context(p)
  const { views, recheck } = useInspection(p)
  const [busy, lock] = useState(false),
    [message, say] = useState('')
  const [pressed, seen] = useState('')
  const pedal = b.pedalGestures?.code || b.pedal
  const ready = !!views?.length && views.every((x) => x.status.ok)
  const cached = !!views?.length && views.every((x) => x.cached?.ok)
  const profile = c.profile
  const save = async (clear: boolean) => {
    if (busy || !views) return
    const created: string[] = []
    lock(true)
    say('')
    const old = b.entries ?? []
    try {
      const rows = []
      if (!clear)
        for (const { entry: x, take: t, status } of views) {
          if (!t || !status.ok || profile !== c.profile || b !== c.book)
            throw Error('세트 목록과 원본을 확인하세요.')
          const song = await read(t.id)
          if (!checkStage(song, t, x.range).ok) throw Error('반주와 구간을 확인하세요.')
          const media = crypto.randomUUID(),
            plan = stagePlan(x, t)
          const setting: Setting = {
            title: x.name,
            source: song.uid!,
            range: x.range,
            tempo: t.conditions?.tempo ?? 1,
            key: t.conditions?.key ?? 0,
            backingKey: t.conditions?.backingKey ?? t.conditions?.key ?? 0,
            offset: t.offset ?? 0,
            count: plan.count,
            bpm: plan.bpm,
            mix: { guide: 0, student: 0, backing: 0.8 },
          }
          await putAsset(profile, media, { song: stageCopy(song), setting })
          created.push(media)
          rows.push(
            item(p.s, 'N109', x.range, {
              media,
              link: x.id,
              take: t.id,
              source: song.uid,
              tag: 'set',
              text: x.name,
              tempo: setting.tempo,
              key: setting.key,
            }),
          )
        }
      if (
        c.profile !== profile ||
        b !== c.book ||
        !c.update({ entries: [...rows, ...old.filter((e) => e.tool !== 'N109' || !e.media)] })
      )
        throw Error('묶음을 저장하지 못했습니다.')
      created.length = 0
      for (const e of old) if (e.tool === 'N109' && e.media) await putAsset(profile, e.media, null)
      say(
        clear
          ? tr('기기 사본을 지웠습니다.', 'Removed copies.', '端末コピーを削除。')
          : tr('사본 저장 후 다시 여는 중입니다.', 'Checking saved copies.', '保存したコピーを再確認中。'),
      )
    } finally {
      for (const id of created) await putAsset(profile, id, null).catch(() => {})
      lock(false)
    }
  }
  return (
    <>
      <p>
        {tr(
          '세트의 반주를 이 기기에서 다시 엽니다. 가사 버전과 양 끝을 확인한 뒤 오프라인 사본을 만드세요. 가이드와 내 녹음은 제외됩니다.',
          'Reopen each backing locally. Check lyric versions and both ends before storing offline copies. Excludes guide and student tracks.',
          '伴奏を端末で開き直し、歌詞版と両端を確認。端末コピーにガイドと自分の録音は含みません。',
        )}
      </p>
      {canInstall && <OfflineStorage />}
      {views ? (
        <strong role="status">
          {views.filter((x) => x.status.ok).length}/{views.length} ·{' '}
          {tr('원본 반주', 'Backing loaded', '伴奏確認')}　{views.filter((x) => x.cached?.ok).length}/
          {views.length} · {tr('사본 확인', 'Copies verified', '端末コピー確認')}
        </strong>
      ) : (
        <progress />
      )}
      {views?.map(({ entry: x, status, take, cached: copy }, i) => {
        const plan = stagePlan(x, take)
        return (
          <div key={x.id} className="tool-line">
            <b>
              {i + 1}. {x.name} · {span(x.range)} ·{' '}
              {take?.conditions?.backingKey ?? take?.conditions?.key ?? 0} st
            </b>
            <small>
              ♩ {plan.bpm} · {tr('준비', 'Count', '予備拍')} {plan.count} ·{' '}
              {x.manual === false ? tr('자동', 'Auto', '自動') : tr('직접', 'Manual', '手動')}
            </small>
            {status.ok ? (
              <>
                <p>
                  {tr('가사 버전', 'Lyric version', '歌詞版')}{' '}
                  {status.lyrics || tr('가사 없음', 'No lyrics', '歌詞なし')} ·{' '}
                  {((status.size ?? 0) / 1e6).toFixed(1)} MB
                </p>
                {!!(status.lead || status.tail) && (
                  <small>
                    {tr('반주 앞·뒤 공백', 'Silence before / after backing', '伴奏前後の空白')} ·{' '}
                    {status.lead?.toFixed(2)} / {status.tail?.toFixed(2)} s
                  </small>
                )}
                <div className="tools">
                  {listen(
                    status.first,
                    undefined,
                    '▶ ' + tr('처음 3초', 'First 3 s', '最初の3秒') + ' #' + (i + 1),
                  )}
                  {listen(
                    status.last,
                    undefined,
                    '▶ ' + tr('끝 3초', 'Last 3 s', '最後の3秒') + ' #' + (i + 1),
                  )}
                  <button disabled={busy} onClick={() => void c.concert(i, false, true)}>
                    {tr('무대 열기', 'Stage', '本番画面')} #{i + 1}
                  </button>
                </div>
              </>
            ) : (
              <p role="alert">{label(reasons[status.reason])}</p>
            )}
            {copy?.ok && (
              <small>
                {status.ok && copy.lyrics !== status.lyrics
                  ? tr('사본 가사 버전 다름', 'Different lyrics in copy', 'コピーの歌詞版が異なります')
                  : tr('사본 확인됨', 'Copy verified', 'コピー確認済み')}{' '}
                · {copy.lyrics || '—'}
              </small>
            )}
            {copy?.ok && (!status.ok || copy.lyrics !== status.lyrics) && (
              <div className="tools">
                {listen(
                  copy.first,
                  undefined,
                  '▶ ' + tr('사본 처음', 'Copy start', 'コピー冒頭') + ' #' + (i + 1),
                )}
                {listen(
                  copy.last,
                  undefined,
                  '▶ ' + tr('사본 끝', 'Copy end', 'コピー末尾') + ' #' + (i + 1),
                )}
                <button disabled={busy} onClick={() => void c.concert(i, true, true)}>
                  {tr('이 사본으로 열기', 'Open this copy', 'このコピーを開く')} #{i + 1}
                </button>
              </div>
            )}
            {copy?.ok && plan.word && (
              <small>
                {tr(
                  '사본에서 가이드 첫말은 재생되지 않습니다.',
                  'Guide word is unavailable with the copy.',
                  'コピーではガイドの歌い出しは再生しません。',
                )}
              </small>
            )}
            <div className="tools">
              {['N111', 'N112'].map((id, k) => (
                <button
                  key={id}
                  onClick={() => {
                    c.drafts.set('set-entry', x.id)
                    c.browse(id)
                  }}
                >
                  {k
                    ? tr('가사와 코드', 'Lyrics & chords', '歌詞とコード')
                    : tr('마디와 준비 박', 'Bars & count', '小節と予備拍')}{' '}
                  →
                </button>
              ))}
            </div>
          </div>
        )
      })}
      <div className="tools">
        <button disabled={busy} onClick={recheck}>
          {tr('다시 점검', 'Check again', '再確認')}
        </button>
        <button disabled={!ready || busy} onClick={() => void save(false).catch(p.s.error)}>
          {tr('공연 묶음 기기에 보관', 'Keep set offline', '本番セットを端末に保存')}
        </button>
        <button disabled={!cached || busy} onClick={() => void c.concert(0, true, true)}>
          {tr('사본으로 무대 열기', 'Open offline set', 'コピーで本番画面')}
        </button>
        {b.entries?.some((x) => x.tool === 'N109' && x.media) && (
          <button disabled={busy} onClick={() => void save(true).catch(p.s.error)}>
            {tr('공연 사본만 지우기', 'Remove copies only', 'コピーのみ削除')}
          </button>
        )}
      </div>
      {message && (
        <small>
          {cached
            ? tr('저장한 반주를 모두 다시 열었습니다.', 'All copies reopened.', '全コピー確認済み。')
            : message}
        </small>
      )}
      <small>
        {tr(
          '앱을 오프라인에서 다시 열 수 있는지 확인하고 사본으로 전곡 전환을 리허설하세요.',
          'Reopen the app offline and rehearse every transition using the copies.',
          'オフラインで再起動し、コピーで全曲の移動を確認。',
        )}
      </small>
      <button
        onKeyDown={(e) => {
          if (!e.repeat && e.key !== 'Tab' && e.key !== 'Escape' && !e.metaKey && !e.ctrlKey && !e.altKey) {
            e.preventDefault()
            seen(e.code)
          }
        }}
      >
        {tr('누른 뒤 발판 또는 키 시험', 'Focus here and test pedal or key', 'ここでペダルかキーをテスト')} ·{' '}
        {pedal || '—'} {pressed && (pressed === pedal ? '✓ ' : ' · ') + pressed}
      </button>
      <div className="tools">
        {go('L06')}
        {go('L04')}
        {go('N110')}
        {go('I06')}
      </div>
    </>
  )
}

function Outputs(p: ToolProps) {
  const { s } = p,
    { c, go } = context(p)
  const [devices, update] = useState<MediaDeviceInfo[]>([]),
    [id, pick] = useState(c.privateCues.device),
    [roomId, identifyRoom] = useState(c.privateCues.audience),
    [main, checked] = useState(c.privateCues.active)
  const [test, heard] = useState(c.privateCues.active),
    [error, warn] = useState(false),
    [loading, wait] = useState(false)
  const mounted = useRef(false)
  const generation = useRef(0)
  const has = supportsPrivate()
  const { options, main: audience, identify, selectable } = privateOutputs(devices, roomId)
  const refresh = async () => {
    try {
      if (navigator.mediaDevices?.enumerateDevices) {
        const list = await navigator.mediaDevices.enumerateDevices()
        if (mounted.current) update(list)
      }
    } catch {
      warn(true)
    }
  }
  const drop = () => {
    generation.current++
    if (mounted.current) {
      pick('')
      identifyRoom('')
      heard(false)
      checked(false)
      warn(true)
      void refresh()
    }
    c.cancelTransition()
    if (c.recital) {
      c.recital.dropped = true
      if (s.mode) s.stop()
    }
    s.emit()
  }
  useEffect(() => {
    mounted.current = true
    c.audienceOnly = true
    void refresh()
    const api = navigator.mediaDevices
    api?.addEventListener?.('devicechange', drop)
    return () => {
      mounted.current = false
      api?.removeEventListener?.('devicechange', drop)
      if (!c.privateCues.active) c.privateCues.close()
    }
  }, [])
  const check = async (own: boolean) => {
    if (loading) return
    const ticket = ++generation.current
    wait(true)
    warn(false)
    try {
      if (!own) {
        c.privateCues.close()
        heard(false)
        checked(false)
        if (identify) {
          identifyRoom('')
          pick('')
        }
        const ctx = (s.ctx ??= new AudioContext({ latencyHint: 'interactive' }))
        await ctx.resume()
        if (!mounted.current || ticket !== generation.current) return
        const tone = testAudience(ctx)
        await new Promise<void>((ok) => {
          tone.onended = () => ok()
        })
        if (ticket === generation.current && mounted.current) checked(true)
      } else {
        await c.privateCues.test(id, drop, roomId)
        await new Promise((res) => setTimeout(res, 400))
        if (ticket === generation.current && mounted.current && c.privateCues.device === id) heard(true)
      }
    } catch {
      warn(true)
    } finally {
      wait(false)
    }
  }
  const request = async () => {
    const d = navigator.mediaDevices as MediaDevices & { selectAudioOutput?: () => Promise<MediaDeviceInfo> }
    try {
      await d.selectAudioOutput?.()
      await refresh()
    } catch {
      warn(true)
    }
  }
  return (
    <>
      <strong role="status">
        {c.privateCues.active
          ? tr('개인 큐 사용 중', 'Private cue on', '個人キュー有効')
          : tr('객석 반주만 · 개인 큐 꺼짐', 'Audience backing only · cue off', '客席伴奏のみ・キュー切')}
      </strong>
      <p>
        {tr(
          '객석은 시스템 기본 출력입니다. 두 시험음을 낮은 음량으로 차례로 확인하세요. 장치가 바뀌면 다시 시험해야 합니다.',
          'Audience uses system default. Test the two outputs separately at low level. Retest if devices change.',
          '客席はシステム既定。小音量で出力を順に確認。機器変更時は再テスト。',
        )}
      </p>
      <b>1 · {audience?.label || tr('시스템 기본 출력', 'Default output', '既定の出力')}</b>
      <button disabled={loading} onClick={() => void check(false)}>
        {main ? '✓ ' : ''}
        {tr('객석 출력 시험', 'Test audience', '客席テスト')} · 392 Hz
      </button>
      {has && !!navigator.mediaDevices && 'selectAudioOutput' in navigator.mediaDevices && (
        <button onClick={() => void request()}>
          {tr('다른 출력 선택 허용', 'Authorize another output', '別の出力を許可')}
        </button>
      )}
      {has &&
        identify &&
        (main ? (
          <Choose
            name={tr(
              '392 Hz가 들린 객석 출력',
              'Audience device that played 392 Hz',
              '392 Hz が聞こえた客席の機器',
            )}
            value={roomId}
            items={[['', '—'], ...selectable.map((d): [string, string] => [d.deviceId, d.label])]}
            set={(v) => {
              c.privateCues.close()
              identifyRoom(v)
              pick('')
              heard(false)
            }}
          />
        ) : (
          <small>
            {tr(
              '먼저 객석 출력 시험을 누르세요. 시험음이 들린 장치를 고르면 개인 출력 목록에서 제외합니다.',
              'Test the audience first. Identify the device you heard to exclude it from private outputs.',
              '先に客席をテストし、聞こえた機器を選ぶと、個人出力の候補から外れます。',
            )}
          </small>
        ))}
      {has && identify && main && (
        <small>
          {tr(
            '개인 출력 시험부터 공연 종료까지 이 기기에서 출력 변경을 확인합니다. 확인할 수 없으면 반주만 재생합니다.',
            'This device watches for output changes from the private test through the set. If unavailable, only backing will play.',
            '個人テストから本番終了まで端末内で出力変更を確認します。確認できない場合は伴奏のみです。',
          )}
        </small>
      )}
      {has && options.length ? (
        <>
          <Choose
            name={'2 · ' + tr('개인 이어폰', 'Private earpiece', '個人イヤホン')}
            value={id}
            items={[
              ['', '—'],
              ...options.map((d, i): [string, string] => [d.deviceId, d.label || '#' + (i + 1)]),
            ]}
            set={(v) => {
              c.privateCues.close()
              pick(v)
              heard(false)
            }}
          />
          <button
            disabled={loading || !main || !options.some((d) => d.deviceId === id)}
            onClick={() => void check(true)}
          >
            {test ? '✓ ' : ''}
            {tr('개인 출력 시험', 'Test private output', '個人テスト')} · 784 Hz
          </button>
          {test && (
            <Check
              title={tr(
                '두 번째 소리는 내 이어폰에서만 들렸습니다.',
                'Second tone was only in my earpiece.',
                '2音目はイヤホンだけで聞こえました。',
              )}
              value={c.privateCues.active}
              set={(v) => {
                if (v) {
                  if (!c.privateCues.confirm()) warn(true)
                } else {
                  c.privateCues.close()
                  heard(false)
                }
                s.emit()
              }}
            />
          )}
        </>
      ) : has && identify ? null : (
        <small>
          {tr(
            '분리 가능한 출력 두 개가 확인되지 않았습니다. 클릭과 첫말·교사 큐는 재생하지 않습니다.',
            'Two distinct outputs not available. Click, word and teacher cues stay silent.',
            '別々の出力を確認できないためクリック・歌い出し・先生のキューを停止。',
          )}
        </small>
      )}
      {error && (
        <small role="alert">
          {tr(
            identify
              ? '두 출력을 안전하게 구분할 수 없습니다. 로컬 실행본에서 pactl을 확인하고 다시 시험하세요.'
              : '장치를 다시 연결하고 각 출력을 확인하세요.',
            identify
              ? 'Cannot confirm separate outputs. Check pactl on the local launcher and retest.'
              : 'Reconnect and test both outputs.',
            identify
              ? '出力を区別できません。ローカル版のpactlを確認して再テストしてください。'
              : '再接続し各出力を確認。',
          )}
        </small>
      )}
      <button
        onClick={() => {
          generation.current++
          c.privateCues.close()
          pick('')
          identifyRoom('')
          heard(false)
          checked(false)
          warn(false)
          void refresh()
        }}
      >
        {tr('분리 해제하고 새로 고침', 'Disconnect and refresh', '切断して再読込')}
      </button>
      <div className="tools">
        {go('N111')}
        {go('N109')}
      </div>
    </>
  )
}

function Settings({ p, x, t, i }: { p: ToolProps; x: SetEntry; t: Summary; i: number }) {
  const { c, b } = context(p)
  const [plan, edit] = useState(() => stagePlan(x, t)),
    [song, load] = useState<Song>()
  const [saved, mark] = useState(false)
  const [wrong, fail] = useState(false)
  useEffect(() => {
    let live = true
    void read(t.id)
      .then((v) => {
        if (live) {
          load(v)
          fail(!v)
        }
      })
      .catch(() => fail(true))
    return () => {
      live = false
    }
  }, [t.id])
  const change = (patch: Partial<StagePlan>) => {
    edit((prev) => ({ ...prev, ...patch }))
    mark(false)
  }
  const bars = useMemo(
    () => (song ? barGrid(song, x.range, plan, t.conditions?.tempo) : []),
    [song, plan.beats, plan.bpm, x.range, t],
  )
  const tracks = c.records.filter(
    (v) =>
      isModel(v) &&
      v.source === t.source &&
      v.conditions?.key === t.conditions?.key &&
      v.conditions?.tempo === t.conditions?.tempo,
  )
  const key = t.conditions?.backingKey ?? t.conditions?.key ?? 0
  const lines = useMemo(() => (song ? stageLines(plan, song, x.range, key) : []), [plan, song, x.range, key])
  const h01 = b.entries?.find((v) => v.tool === 'H01' && v.source === t.source && v.values?.length)
  const save = () => {
    const v = { ...x, stage: barPlan(plan, bars) }
    if (validStage(plan) && c.update({ sets: b.sets.map((y) => (y === x ? v : y)) })) {
      mark(true)
      return true
    }
    return false
  }
  const pos = (k: 'chorus' | 'bridge') => {
    const edges = bars.slice(0, -1)
    const nearest = atBar(bars, plan[k])
    return (
      <Choose
        name={actionName(k)}
        value={String(nearest)}
        items={edges.map((v, j) => [String(v), '#' + (j + 1) + ' · ' + seconds(v, true)])}
        set={(v) => change({ [k]: +v })}
      />
    )
  }
  const ped = b.pedalGestures
  const terms: Record<string, string> = {
    record: actionName('bridge'),
    retry: actionName('chorus'),
    next: actionName('wait'),
    stop: tr('즉시 정지', 'Stop now', '即時停止'),
  }
  const ok = useMemo(() => checkStage(song, t, x.range).ok, [song, t, x.range])
  return (
    <>
      <small>
        {span(x.range)} · {tr('반주 키', 'Backing key', '伴奏キー')} {key} st
      </small>
      {wrong && <small role="alert">{label(reasons.missing)}</small>}
      {p.id === 'N111' ? (
        <>
          <p>
            {tr(
              '마디 끝까지 기존 반주가 이어집니다. 예약을 취소하면 원래 순서대로 갑니다. S 키로 즉시 멈춥니다.',
              'The move lands on the next barline. Cancel to stay in order. S stops immediately.',
              '次の小節線で移動。取消で元の順序を維持。Sで即時停止。',
            )}
          </p>
          <div className="fields">
            <Num title="BPM" min={40} max={220} value={plan.bpm} set={(bpm) => change({ bpm })} />
            <Num
              title={tr('준비 박', 'Count-in', '予備拍')}
              min={0}
              max={8}
              value={plan.count}
              set={(count) => change({ count })}
            />
            {!song?.sheet && (
              <Num
                title={tr('한 마디 박 수', 'Beats per bar', '一小節の拍数')}
                min={1}
                max={16}
                value={plan.beats}
                set={(beats) => change({ beats })}
              />
            )}
            {pos('chorus')}
            {pos('bridge')}
          </div>
          <b>{tr('개인 출력 전용', 'Private output only', '個人出力のみ')}</b>
          <Check
            value={plan.click}
            set={(click) => change({ click })}
            title={tr('공연 중 클릭', 'Click during song', '曲中クリック')}
          />
          <Check
            value={plan.word}
            set={(word) => change({ word })}
            disabled={!song?.guide}
            title={tr(
              '가이드 첫말 · 원본으로 열 때',
              'First word from original guide',
              '元のガイドの歌い出し',
            )}
          />
          <Choose
            name={tr('교사 큐 · 최대 3초', 'Teacher cue · up to 3 s', '先生のキュー・最大3秒')}
            items={[['', '—'], ...tracks.map((t): [string, string] => [t.id, takeLabel(t)])]}
            value={plan.teacher ?? ''}
            set={(teacher) => change({ teacher: teacher || undefined })}
          />
          <small>
            {ped ? ped.code + ' · ' + terms[ped.short] + ' / ' + terms[ped.long] : b.pedal || 'C'} · C{' '}
            {actionName('chorus')} · B {actionName('bridge')} · N {actionName('wait')} · ⌫{' '}
            {tr('예약 취소', 'Cancel', '取消')}
          </small>
          <div className="tools">
            {context(p).go('L06')}
            {context(p).go('N110')}
          </div>
        </>
      ) : (
        <>
          <Choose
            name={tr('시작 화면', 'Start view', '開始画面')}
            items={roles()}
            value={plan.role}
            set={(v) => change({ role: v as StagePlan['role'] })}
          />
          <Field
            title={tr('상대 파트와 첫말', 'Partner part and cue', '相手と歌い出し')}
            value={plan.partner}
            set={(partner) => change({ partner })}
          />
          <p>
            {tr(
              '한 줄씩 가사 시각에 붙입니다. 시간은 초로, 코드는 대괄호 안에 쓰세요.',
              'Lines follow lyric onsets. Specify seconds or bracketed chords.',
              '歌詞の開始時刻に各行を対応。時刻は秒、コードは角括弧に。',
            )}{' '}
            <code>{'{time: 0}'} [C/E] [Am]</code>
          </p>
          <Field
            multi
            title="ChordPro"
            value={plan.chords}
            set={(chords) => change({ chords: chords.slice(0, 100000) })}
          />
          <label>
            {tr('코드 파일 열기', 'Open chord file', 'コードファイルを開く')}
            <input
              type="file"
              accept=".cho,.chopro,.crd,.pro,.txt"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (!f) return
                e.target.value = ''
                if (f.size > 380000) return p.s.notify('100000')
                void f
                  .text()
                  .then((s) => {
                    if (s.length > 100000) throw RangeError('100000')
                    change({ chords: s })
                  })
                  .catch(p.s.error)
              }}
            />
          </label>
          <Num
            title={tr(
              '입력한 코드의 이조 (반음)',
              'Transposition of supplied chords (st)',
              '入力コードの移調 (半音)',
            )}
            value={plan.key}
            min={-48}
            max={48}
            set={(key) => change({ key })}
          />
          {h01 && (
            <button
              onClick={() =>
                change({
                  chords: h01.text
                    .split(/\s+/)
                    .map(
                      (v, j) =>
                        '{time: ' +
                        ((h01.values![j] ?? 0) * h01.tempo) / (t.conditions?.tempo ?? 1) +
                        '}\n[' +
                        v +
                        ']',
                    )
                    .join('\n'),
                  key: h01.key,
                })
              }
            >
              {tr('확정한 코드 가져오기', 'Use confirmed chords', '確定したコードを読込')}
            </button>
          )}
          {lines.slice(0, 8).map((x, i) => (
            <small key={i}>
              {seconds(x.time)}　{x.note}　<b>{x.chords.join(' ')}</b>　{x.words}
            </small>
          ))}
        </>
      )}
      <div className="tools">
        <button onClick={save}>
          {saved ? '✓ ' : ''}
          {tr('이 곡 설정 저장', 'Save song setup', 'この曲の設定を保存')}
        </button>
        <button
          disabled={!ok}
          onClick={() => {
            if (save()) void c.concert(i, false, true)
          }}
        >
          {tr('저장하고 무대 열기', 'Save and enter stage', '保存して本番画面へ')}
        </button>
      </div>
      {!ok && song && (
        <small>
          {tr(
            '이 구간에 반주가 있어야 무대를 열 수 있습니다.',
            'Stage requires backing audio in this range.',
            'この範囲に伴奏が必要です。',
          )}
        </small>
      )}
    </>
  )
}
export default function Stage(p: ToolProps) {
  const { c, b, take, go } = context(p)
  const [id, select] = useState(c.drafts.get('set-entry') ?? '')
  const index = Math.max(
    0,
    b.sets.findIndex((x) => x.id === id),
  )
  const x = b.sets[index],
    t = x && c.records.find((t) => t.id === x.take)
  if (p.id === 'N110') return <Outputs {...p} />
  return (
    <>
      {!x && (
        <p>
          {tr(
            '반주가 있는 녹음을 공연 순서에 추가하세요.',
            'Add a take with backing to your set.',
            '伴奏がある録音をセットに追加。',
          )}
        </p>
      )}
      {p.id === 'N109' ? (
        <Preflight {...p} />
      ) : (
        x && (
          <>
            <Choose
              name={tr('공연 순서', 'Setlist', '曲順')}
              items={b.sets.map((v, i) => [v.id, i + 1 + '. ' + v.name])}
              value={x.id}
              set={(v) => {
                select(v)
                c.drafts.set('set-entry', v)
              }}
            />
            {t ? (
              <Settings key={x.id} p={p} x={x} t={t} i={index} />
            ) : (
              <p role="alert">{label(reasons.missing)}</p>
            )}
          </>
        )
      )}
      {(p.id === 'N109' || !x) && take && (
        <button
          onClick={() => {
            const v = {
              id: crypto.randomUUID(),
              name: p.s.song.name,
              cue: '',
              take: take.id,
              range: p.r,
              manual: true,
            }
            if (c.update({ sets: [...b.sets, v] })) {
              select(v.id)
              c.drafts.set('set-entry', v.id)
            }
          }}
        >
          + {tr('현재 녹음을 공연 순서에 추가', 'Add current take to set', '今の録音を曲順に追加')}
        </button>
      )}
      {p.id !== 'N109' && (
        <div className="tools">
          {go('I06')}
          {go('N109')}
          {go(p.id === 'N111' ? 'N112' : 'N111')}
        </div>
      )}
    </>
  )
}
