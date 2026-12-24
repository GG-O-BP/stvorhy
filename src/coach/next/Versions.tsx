import { Command } from '../../Command.tsx'
import { useState, useMemo, useEffect, useRef } from 'react'
import { SR, seconds, type Song } from '../../audio/core.ts'
import { saveFile, mono } from '../../audio/io.ts'
import { readAsset, putAsset } from '../../history.ts'
import { songList, readSong, type SongInfo } from '../../library.ts'
import { Num, Field, Check } from '../fields.tsx'
import { tr } from '../tools/catalog.ts'
import { context, Choose, span, needGuide, type ToolProps } from '../tools/shared.tsx'
import { item } from '../tools/log.ts'
import {
  layout,
  stageVersion,
  stageScore,
  stageFiles,
  parsePieces,
  versionSlots,
  transfers,
  seams,
  migrated,
  timeIn,
  noteSettings,
  type Slot,
  type Version,
  type Piece,
} from './versions.ts'

function Order(p: ToolProps) {
  const { s, r } = p,
    { song, guide, c, add, here, listen, go } = context(p)
  const [list, edit] = useState<Piece[]>([])
  const [label, write] = useState(''),
    [part, pick] = useState('g'),
    [bed, withBed] = useState(false),
    [busy, working] = useState(false)
  const [version, store] = useState<Song>()
  const sheet = song.sheet
  const profile = c.profile
  const order = useMemo(() => {
    if (!list.length) return
    try {
      return layout(list, s.duration)
    } catch {
      return
    }
  }, [list, s.duration])
  const change = (xs: Piece[]) => {
    p.player.stop()
    store(undefined)
    edit(xs)
  }
  const addTo = (piece: Piece) => {
    if (list.length < 128) change([...list, piece])
  }
  const move = (i: number, j: number) => {
    const a = [...list]
    a.splice(j, 0, ...a.splice(i, 1))
    change(a)
  }
  const material = async (target: string, download: boolean) => {
    if (!order) return
    working(true)
    try {
      const { zipSync } = await import('fflate')
      if (c.profile !== profile || s.song !== song || c.tool !== p.id) return
      const v =
        target !== 'g' && sheet
          ? stageScore(song, order, s.offset, +target, c.tempo, c.key, s.prefs.a4, bed)
          : stageVersion(song, order, s.offset)
      if (download) {
        const files = stageFiles(
          v,
          order,
          s.prefs.a4,
          song.backing ? { samples: song.backing, offset: s.offset } : undefined,
        )
        await saveFile(v.name + '.zip', zipSync(files, { level: 0 }), 'application/zip')
      }
      if (s.song === song && profile === c.profile) store(v)
    } finally {
      working(false)
    }
  }
  const keep = () => {
    if (order)
      add({
        tag: part,
        values: [Number(bed)],
        text: list.map((x) => x.label).join(' → '),
        take: undefined,
        value: order.at(-1)!.end,
        link: version?.uid,
        data: JSON.stringify(list),
      })
  }
  const apply = () => {
    if (!version) return
    const tempo = c.tempo,
      key = c.key,
      bed = c.backingKey
    keep()
    c.practice(version, s.prefs.bpm, true)
    s.baseTempo = tempo
    s.baseKey = key
    s.baseBackingKey = bed
    s.emit()
  }
  const parts: [string, string][] = [
    ['g', guide ? tr('현재 가이드', 'Current guide', '現在のガイド') : tr('반주', 'Backing', '伴奏')],
  ]
  if (sheet) sheet.parts.forEach((x, i) => parts.push([String(i), x.name]))
  if (!s.duration || (!guide && !song.backing)) return needGuide()
  return (
    <>
      <p>
        {tr(
          '위 구간을 순서에 넣고 복제하거나 옮기세요. 모든 파일은 같은 순서와 길이를 씁니다.',
          'Add the selected range. Copy or rearrange it. Every file shares this order and duration.',
          '選択範囲を追加・複製・移動。全ファイルが同じ順番と長さになります。',
        )}
      </p>
      <div className="fields">
        <Field title={tr('구간 이름', 'Section', '区間名')} value={label} set={write} />
        <button
          disabled={busy || list.length >= 128}
          onClick={() => addTo({ label: label.trim() || span(r), range: [...r] })}
        >
          + {tr('순서에 넣기', 'Add to order', '順番に追加')}
        </button>
      </div>
      {c.book.sections
        .filter((x) => x.source === song.uid)
        .map((x) => (
          <button
            key={x.id}
            onClick={() =>
              addTo({
                label: x.label,
                range: [
                  (x.range[0] * x.tempo) / c.tempo,
                  Math.min(s.duration, (x.range[1] * x.tempo) / c.tempo),
                ],
              })
            }
          >
            + {x.label}
          </button>
        ))}
      {list.map((x, i) => (
        <div key={i} className="tool-line">
          <b>
            {i + 1}. {x.label} · {span(x.range)} {order ? ' → ' + seconds(order[i].at, true) : ''}
          </b>
          <div className="tools">
            {listen(
              guide ?? (song.backing ? { samples: song.backing, start: s.offset, frames: [] } : undefined),
              x.range,
              '▶ ' + (i + 1),
            )}
            <button disabled={busy || list.length >= 128} onClick={() => addTo({ ...x })}>
              {tr('복제', 'Repeat', '複製')} {i + 1}
            </button>
            <button disabled={busy || !i} onClick={() => move(i, i - 1)}>
              ↑ {i + 1}
            </button>
            <button disabled={busy || i === list.length - 1} onClick={() => move(i, i + 1)}>
              ↓ {i + 1}
            </button>
            <button disabled={busy} onClick={() => change(list.filter((_, j) => j !== i))}>
              × {i + 1}
            </button>
          </div>
        </div>
      ))}
      {!!list.length && !order && (
        <p role="alert">
          {tr(
            '각 구간과 총 길이 60분 이내인지 확인하세요.',
            'Check each range and the 60 min limit.',
            '各範囲と合計60分以内を確認。',
          )}
        </p>
      )}
      {order && (
        <>
          <b>Σ {seconds(order.at(-1)!.end, true)}</b>
          <Choose
            name={tr('강조할 성부', 'Focus part', '強調する声部')}
            value={part}
            items={parts}
            disabled={busy}
            set={(v) => {
              p.player.stop()
              pick(v)
              store(undefined)
            }}
          />
          {part !== 'g' && song.backing && (
            <>
              <Check
                disabled={busy}
                value={bed}
                set={(v) => {
                  p.player.stop()
                  withBed(v)
                  store(undefined)
                }}
                title={tr(
                  '성부 믹스에 원래 반주도 포함',
                  'Include original backing in part mix',
                  '声部ミックスに元の伴奏を含める',
                )}
              />
              <small>
                {tr(
                  '원래 반주에 이 성부가 들린다면 꺼 두세요. 반주만 담은 파일은 따로 받습니다.',
                  'Leave off if the original already contains this voice. The backing is exported separately.',
                  '元の伴奏にこの声部が含まれる場合はオフ。伴奏は別ファイルにも保存します。',
                )}
              </small>
            </>
          )}
          <small>
            {tr(
              '성부 강조·진입음·성부 제외·반주·LRC·구간표 중 있는 자료를 묶습니다. 악보 성부는 건반 합성음입니다.',
              'Includes available focus, entries, minus, bed, LRC and cue sheet. Score voices use synthesized piano.',
              '強調、合図音、除外、伴奏、LRC、区間表のうち利用可能なものを出力。譜面声部は合成ピアノ。',
            )}
          </small>
          <div className="tools">
            <Command
              symbol="save"
              label={tr('순서 저장', 'Save order', '順序保存')}
              disabled={busy}
              onClick={keep}
            />
            <button disabled={busy} onClick={() => void material(part, false).catch(s.error)}>
              {tr('편곡 미리 듣기 준비', 'Prepare preview', 'プレビューを準備')}
            </button>
            <button disabled={busy} onClick={() => void material(part, true).catch(s.error)}>
              ↓ ZIP
            </button>
          </div>
          {version && (
            <div className="tools">
              {version.guide &&
                listen(version.guide, [0, version.duration], '▶ ' + tr('성부', 'Part', '声部'))}
              {version.backing &&
                listen(version.backing, [0, version.duration], '▶ ' + tr('성부 제외', 'Minus', '声部なし'))}
              <button onClick={apply}>{tr('이 순서로 연습', 'Practice this order', 'この順で練習')}</button>
            </div>
          )}
        </>
      )}
      {here
        .filter((x) => x.tempo === c.tempo && x.key === c.key)
        .map((x) => {
          const saved = parsePieces(x.data, s.duration)
          return (
            saved && (
              <button
                key={x.id}
                onClick={() => {
                  change(saved)
                  withBed(x.values?.[0] === 1)
                  pick(parts.some((y) => y[0] === x.tag) ? x.tag : 'g')
                }}
              >
                ↩ {x.text} · {seconds(x.value ?? 0)}
              </button>
            )
          )
        })}
      {go('I04')}
    </>
  )
}
function Migrate(p: ToolProps) {
  const { s } = p,
    { song, guide, c, b, go, listen, logs } = context(p)
  const profile = c.profile
  const a: Version = { song: { ...song, student: undefined }, setting: c.setting }
  const revisions = (b.entries ?? []).filter((v) => v.tool === 'H08' && v.media)
  const [library, populate] = useState<SongInfo[]>([]),
    [source, pick] = useState(''),
    [target, set] = useState<Version>()
  const [slots, patch] = useState<Slot[]>([]),
    [shift, move] = useState(0),
    [speed, tune] = useState(1)
  const [selected, select] = useState<number[]>([]),
    [notes, mark] = useState<string[]>([])
  const [busy, wait] = useState(false),
    [checking, check] = useState(false),
    [error, warn] = useState('')
  const job = useRef<Worker | null>(null),
    version = useRef(0)
  const [ignored, omit] = useState<number[]>([])
  useEffect(() => {
    let done = false
    void songList(profile)
      .then((xs) => {
        if (!done) populate(xs.filter((x) => x.hasBacking || x.hasGuide))
      })
      .catch(s.error)
    return () => {
      done = true
      version.current++
      job.current?.terminate()
    }
  }, [profile, song])
  const choices: [string, string][] = [
    ['', '—'],
    ...revisions.map((x): [string, string] => ['h' + x.id, x.text + ' · ' + new Date(x.at).toLocaleString()]),
    ...library.map((x): [string, string] => ['l' + x.id, x.name]),
  ]
  const clear = () => {
    p.player.stop()
    job.current?.terminate()
    job.current = null
    check(false)
    warn('')
    patch([])
    mark([])
    select([])
  }
  const start = (a1: Version, b1: Version) => {
    clear()
    check(true)
    const worker = new Worker(new URL('./versions.worker.ts', import.meta.url), { type: 'module' })
    job.current = worker
    const close = () => {
      check(false)
      worker.terminate()
      job.current = null
    }
    worker.onmessage = ({ data }) => {
      if (worker !== job.current) return
      close()
      if (data.error) {
        warn(data.error)
        return
      }
      const result = data.slots as Slot[]
      patch(result)
      const proposals = transfers(a1, b1, result)
      select(proposals.filter((x) => x.moved && !x.conflict).map((x) => x.i))
      const first = result.find((x) => x.dest)
      if (first) move(first.dest![0] - first.source[0])
    }
    worker.onerror = () => {
      if (worker !== job.current) return
      close()
      warn(tr('직접 시각을 맞춰 주세요.', 'Set timing manually.', '時刻を手動で調整。'))
    }
    worker.postMessage({ a: a1, b: b1 })
  }
  const load = async (id: string, file?: File) => {
    const token = ++version.current
    pick(id)
    move(0)
    tune(1)
    omit([])
    set(undefined)
    clear()
    wait(true)
    try {
      let v: Version | undefined
      if (file) {
        const x = await mono(file, new AbortController().signal),
          uid = crypto.randomUUID()
        const name = file.name,
          duration = x.length / SR
        v = {
          song: { name, kind: '반주', uid, backing: x, bedName: name, duration },
          setting: {
            ...c.setting,
            title: name,
            offset: 0,
            source: uid,
            range: [0, duration],
            mix: { guide: 0.5, backing: 0.75, student: 0 },
          },
        }
      } else if (id.startsWith('h')) {
        const e = revisions.find((e) => e.id === id.slice(1))
        if (e) v = await readAsset<Version>(profile, e.media!)
      } else if (id.startsWith('l') && library.some((x) => x.id === id.slice(1))) {
        const { song: next, info } = await readSong(id.slice(1))
        if (info.profile === profile)
          v = {
            song: next,
            setting: {
              ...c.setting,
              source: next.uid!,
              title: next.name,
              range: [0, next.duration],
              key: info.key,
              backingKey: info.backingKey,
              tempo: info.tempo,
              offset: info.offset,
              mix: { ...info.mix, student: 0 },
            },
          }
      }
      if (!v || s.song !== song || profile !== c.profile || token !== version.current) return
      set(v)
      start(a, v)
    } finally {
      if (version.current === token) wait(false)
    }
  }
  const rows = useMemo(() => (target ? transfers(a, target, slots) : []), [song, target, slots])
  const marks = useMemo(
    () => (target ? noteSettings([...b.sections, ...b.tasks], a, slots, target.setting) : []),
    [b.sections, b.tasks, song, target, slots, c.tempo],
  )
  const holds = b.holds
    .filter((x) => x.source === song.uid)
    .map((x) => ({ at: x.t, to: timeIn(slots, x.t / a.setting.tempo) }))
  const enabled = holds.filter((x) => x.to != null && !ignored.includes(x.at))
  const selectedCount = rows.filter((x) => x.moved && selected.includes(x.i)).length
  const ready = target && slots.some((x) => x.dest) && seams(slots, target.song.duration)
  const adjust = (xs: Slot[]) => {
    p.player.stop()
    patch(xs)
    select([])
    mark([])
  }
  const apply = async () => {
    if (!ready || !target) return
    p.player.stop()
    const next = migrated(a, target, slots, new Set(selected))
    const setting = {
      ...target.setting,
      source: next.uid!,
      range: [0, next.duration] as [number, number],
      title: next.name,
    }
    const draft = { song: next, setting }
    const media = crypto.randomUUID()
    let linked = false
    wait(true)
    try {
      await putAsset(profile, media, draft)
      if (profile !== c.profile || s.song !== song || c.tool !== p.id) return
      const imported = marks.flatMap((x) =>
        notes.includes(x.source) && x.copy ? [{ ...x.copy, source: next.uid! }] : [],
      )
      const copied = enabled.map((x) => ({ source: next.uid!, t: x.to! * setting.tempo }))
      const entry = item(s, p.id, p.r, {
        tag: '↦',
        text: next.name,
        take: undefined,
        link: next.uid,
        media,
        data: JSON.stringify(slots),
        values: [selectedCount, imported.length, copied.length],
      })
      linked = c.update({
        sections: [...c.book.sections, ...imported],
        holds: [...c.book.holds, ...copied],
        entries: [entry, ...(c.book.entries ?? [])],
      })
      if (linked) await launch(draft)
    } finally {
      if (!linked) await putAsset(profile, media, null)
      wait(false)
    }
  }
  const launch = async (v: Version) => {
    const t = v.setting
    c.practice(v.song, t.bpm, true)
    s.baseKey = t.key
    s.baseBackingKey = t.backingKey ?? t.key
    s.baseTempo = t.tempo
    await c.loadSetting(t)
  }
  const replay = async (id: string) => {
    const saved = await readAsset<Version>(profile, id)
    if (saved && s.song === song && c.profile === profile && c.tool === p.id) await launch(saved)
  }
  const skip = tr('이전 버전에 남김', 'Keep on old version', '旧版に残す')
  const hasSource = guide || song.backing
  const table = logs.filter((x) => x.media)
  return (
    <>
      {table.length > 0 && (
        <details>
          <summary>
            {tr('이전한 버전 열기', 'Open migrated versions', '移行した版を開く')} · {table.length}
          </summary>
          {table.map((x) => (
            <button key={x.id} onClick={() => void replay(x.media!).catch(s.error)}>
              ↩ {x.text} · {new Date(x.at).toLocaleString()}
            </button>
          ))}
        </details>
      )}
      {!hasSource ? (
        needGuide()
      ) : (
        <>
          <p>
            {tr(
              '현재 곡에서 옮길 표시를 고릅니다. 새 연습본에 복사하며 제출·점수·원본은 유지합니다.',
              'Choose what to copy from this song. Submissions, scores and original versions stay intact.',
              '現在の曲からコピーする項目を選択。提出・点数・原曲は維持。',
            )}
          </p>
          <Choose
            name={tr('새 버전', 'Destination', '新しい版')}
            value={source}
            disabled={busy}
            set={(id) => void load(id).catch(s.error)}
            items={choices}
          />
          <label>
            {tr('새 반주 파일', 'New backing file', '新伴奏ファイル')}
            <input
              type="file"
              accept="audio/*"
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void load('', f).catch(s.error)
                e.target.value = ''
              }}
            />
          </label>
          {busy && <p role="status">…</p>}
          {target && (
            <>
              <b>
                {song.name} → {target.song.name}
              </b>
              {checking && (
                <button onClick={clear}>{tr('대조 중 · 중단', 'Comparing · Stop', '照合中・中止')}</button>
              )}
              {error && <p role="alert">{error}</p>}
              <div className="fields">
                <Num
                  title={tr('새 전주 차이 (초)', 'Intro difference (s)', '前奏の差 (秒)')}
                  min={-s.duration}
                  max={target.song.duration}
                  step={0.01}
                  value={shift}
                  set={move}
                />
                <Num
                  title={tr('길이 비율', 'Duration ratio', '長さの比率')}
                  min={0.35}
                  max={2.5}
                  value={speed}
                  step={0.01}
                  set={tune}
                />
              </div>
              <div className="tools">
                <button
                  disabled={checking || busy}
                  onClick={() => adjust(versionSlots(a, target, { shift, speed }))}
                >
                  {tr('직접 맞추기', 'Map manually', '手動で合わせる')}
                </button>
                <button disabled={checking || busy} onClick={() => start(a, target)}>
                  {tr('다시 대조', 'Compare again', '再照合')}
                </button>
              </div>
              {!!slots.length && (
                <details open={!ready}>
                  <summary>
                    {tr('공통 마디 후보', 'Matching bars', '共通小節の候補')} ·{' '}
                    {slots.filter((x) => x.dest).length}/{slots.length}
                  </summary>
                  {slots.map((x, i) => {
                    const change = (dest?: [number, number]) =>
                      adjust(
                        slots.map((v, j) => (i === j ? { ...x, dest, kind: dest ? 'manual' : 'gap' } : v)),
                      )
                    const before = song.backing
                      ? { samples: song.backing, start: s.offset, frames: [] }
                      : song.guide
                    const after = target.song.backing
                      ? { samples: target.song.backing, start: target.setting.offset, frames: [] }
                      : target.song.guide
                    return (
                      <div key={i} className="tool-line">
                        <b>
                          #{i + 1} · {span(x.source)} → {x.dest ? span(x.dest) : skip}
                        </b>
                        <div className="tools">
                          {listen(before, x.source, '▶ A ' + (i + 1))}
                          {x.dest && listen(after, x.dest, '▶ B ' + (i + 1))}
                        </div>
                        <Check
                          title={tr('대응 마디 있음', 'Mapped', '対応あり')}
                          value={!!x.dest}
                          set={(v) =>
                            change(
                              v
                                ? [
                                    Math.min(
                                      target.song.duration - 0.05,
                                      Math.max(0, x.source[0] * speed + shift),
                                    ),
                                    Math.min(
                                      target.song.duration,
                                      Math.max(0.05, x.source[1] * speed + shift),
                                    ),
                                  ]
                                : undefined,
                            )
                          }
                        />
                        {x.dest && (
                          <div className="fields">
                            {x.dest.map((t, k) => (
                              <Num
                                key={k}
                                title={(k ? 'B₂' : 'B₁') + ' s'}
                                value={t}
                                min={0}
                                max={target.song.duration}
                                step={0.01}
                                set={(v) => change(k ? [x.dest![0], v] : [v, x.dest![1]])}
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </details>
              )}
              {ready ? (
                <>
                  <p>
                    {tr(
                      '기존 가사와 겹치면 체크한 항목만 새 복사본에서 교체합니다.',
                      'Checking a conflicting line replaces it in the new copy only.',
                      '重なる歌詞は選択した場合のみ新しいコピーで置換。',
                    )}
                  </p>
                  <div className="tools">
                    <button
                      onClick={() => select(rows.filter((x) => x.moved && !x.conflict).map((x) => x.i))}
                    >
                      {tr('겹치지 않는 가사', 'Non-conflicting lyrics', '重複なしの歌詞')}
                    </button>
                    <button onClick={() => select([])}>{tr('전체 해제', 'Clear', '選択解除')}</button>
                  </div>
                  {rows.map((x) => (
                    <Check
                      key={x.i}
                      value={selected.includes(x.i)}
                      disabled={!x.moved}
                      title={
                        (x.conflict ? '⚠ ' + x.conflict.text + ' ↤ ' : '') +
                        (x.old.locked ? '🔒 ' : '') +
                        x.old.text +
                        ' · ' +
                        seconds(x.old.t, true) +
                        ' → ' +
                        (x.moved ? seconds(x.moved.t, true) : skip)
                      }
                      set={(v) => select(v ? [...selected, x.i] : selected.filter((i) => i !== x.i))}
                    />
                  ))}
                  {marks.length > 0 && (
                    <small>
                      {tr(
                        '과제 지시와 난구간을 새 연습 구간으로 복사합니다.',
                        'Copy instructions and tricky passages as new practice ranges.',
                        '課題の指示と難所を新規練習範囲としてコピー。',
                      )}
                    </small>
                  )}
                  {marks.map((x) => (
                    <Check
                      key={x.source}
                      value={notes.includes(x.source)}
                      disabled={!x.copy}
                      title={x.label + ' → ' + (x.range ? span(x.range) : skip)}
                      set={(v) => mark(v ? [...notes, x.source] : notes.filter((i) => i !== x.source))}
                    />
                  ))}
                  {holds.map((x, i) => (
                    <Check
                      key={i}
                      title={
                        tr('대기 신호', 'Wait cue', '待機合図') +
                        ' · ' +
                        seconds(x.at / a.setting.tempo, true) +
                        ' → ' +
                        (x.to == null ? skip : seconds(x.to, true))
                      }
                      disabled={x.to == null}
                      value={x.to != null && !ignored.includes(x.at)}
                      set={(include) =>
                        omit(include ? ignored.filter((n) => n !== x.at) : [...ignored, x.at])
                      }
                    />
                  ))}
                  <small role="status">
                    {tr('복사할 가사', 'Lyrics to copy', '歌詞コピー')} {selectedCount}/{rows.length} ·{' '}
                    {tr('구간', 'Sections', '区間')} {notes.length}/{marks.length} ·{' '}
                    {tr('대기 신호', 'Wait cues', '待機合図')} {enabled.length}/{holds.length}
                  </small>
                  <button disabled={busy} onClick={() => void apply().catch(s.error)}>
                    {tr('새 버전 저장하고 열기', 'Save and open new version', '新しい版を保存して開く')}
                  </button>
                </>
              ) : (
                !checking && (
                  <p>
                    {tr(
                      '대응이 없거나 순서가 겹칩니다. 공통 마디를 확인하세요.',
                      'No match or overlap. Check the bar map.',
                      '未対応または重複。小節対応を確認。',
                    )}
                  </p>
                )
              )}
            </>
          )}
          {go('H08')}
        </>
      )}
    </>
  )
}
export default function Versions(p: ToolProps) {
  return p.id === 'N101' ? <Order {...p} /> : <Migrate {...p} />
}
