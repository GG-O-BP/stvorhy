import { useMemo, useState } from 'react'
import { seconds, noteName, midi } from '../../audio/core.ts'
import { context, Choose, needGuide, type ToolProps } from '../tools/shared.tsx'
import { label, tr } from '../tools/catalog.ts'
import { Num, Check } from '../fields.tsx'
import { entryPoints, rememberWaits, type StopAt } from '../followMap.ts'
import { notePositions } from '../notes.ts'
import { audioClock } from '../score.ts'
export default function Wait(p: ToolProps) {
  const { s, r } = p,
    { c, b, song, guide, listen, add, go, here } = context(p)
  const [limit, set] = useState(6),
    [items, edit] = useState<StopAt[]>([]),
    [kind, pick] = useState('0'),
    [manual, hand] = useState(true),
    [silence, mute] = useState(false)
  const [pos, move] = useState(r[0])
  const code = b.pedalGestures?.code || b.pedal || 'KeyF'
  const choices = [
    '늘임표|Fermata|フェルマータ',
    '숨표|Breath|ブレス',
    '반복 갈림길|Repeat|繰り返し',
    '다시 찾을 곳|Re-entry|再開位置',
  ].map(label)
  const notes = useMemo(() => guide && notePositions(guide.frames, r), [guide, r[0], r[1]])
  const inside = items.filter((x) => x.at >= r[0] && x.at < r[1]).sort((a, b) => a.at - b.at)
  const valid = r[1] - r[0] >= 1 && r[1] - r[0] <= 180
  const addPoint = (t: number, k = +kind, all = items, byHand = manual) => {
    const n = notes?.find((x) => x.end > t + 0.045)
    if (!n) return all
    const at = Math.max(t, n.start)
    const hz = 440 * 2 ** ((n.pitch - 69) / 12)
    return [...all.filter((x) => Math.abs(at - x.at) > 0.05), { at, hz, manual: byHand, label: choices[k] }]
  }
  const scheduled = useMemo(() => {
    const a = b.holds.filter((x) => x.source === song.uid).map((x) => x.t / c.tempo)
    if (song.sheet) {
      const sec = audioClock(song.sheet)
      a.push(
        ...song.sheet.parts[song.sheet.selected].notes.filter((x) => x.hold).map((x) => sec(x.end) / c.tempo),
      )
    }
    const breaths = entryPoints(song, r, [], '첫 음과 쉼 뒤')
      .slice(1)
      .map((x) => x.at)
    const turns: number[] = []
    for (const x of song.lyrics?.cues ?? []) {
      if (x.breath) breaths.push(x.t)
      if (x.repeat) turns.push(x.t)
    }
    return [a, breaths, turns].map((times) => {
      const unique: number[] = []
      let j = 0
      for (const t of times.sort((x, y) => x - y)) {
        if (t < r[0] || t >= r[1]) continue
        while (notes?.[j] && notes[j].end <= t + 0.045) j++
        const n = notes?.[j]
        if (!n) break
        const at = Math.max(t, n.start)
        if (at - (unique.at(-1) ?? -Infinity) > 0.05) unique.push(at)
      }
      return unique
    })
  }, [song, c.tempo, b.holds, r[0], r[1], notes])
  if (!guide) return needGuide()
  const at = Math.min(Math.max(pos, r[0]), r[1])
  const next = addPoint(at, +kind, [])[0]
  const saved = rememberWaits(
    here.find(
      (e) => e.key === c.key && e.tempo === c.tempo && e.data && e.range[1] > r[0] && e.range[0] < r[1],
    )?.data,
    r,
  )
  const restore = () => {
    if (!saved) return
    const restored = saved.points.reduce<StopAt[]>((list, [t, k, m]) => addPoint(t, k, list, m), [])
    if (restored.length) {
      edit(restored)
      set(saved.limit)
      mute(saved.silent)
    }
  }
  const show = (hz: number) => noteName(midi(hz, s.prefs.a4))
  const launch = () => {
    p.player.stop()
    add({
      text: inside.map((x) => x.label + ' ' + seconds(x.at, true)).join(' · '),
      values: inside.map((x) => x.at),
      data: JSON.stringify({
        limit,
        silent: silence,
        points: inside.map((x) => [x.at, choices.indexOf(x.label ?? ''), !!x.manual]),
      }),
      tag: code,
      take: undefined,
    })
    s.setLoop(r, true)
    c.follow({ points: inside, limit, silent: silence, stopOnLimit: true, resumeCode: code })
  }
  return (
    <>
      <p>
        {tr(
          '지정한 음 앞에서 반주가 멈춥니다. 손·페달 전용을 끄면 같은 음을 새로 불러도 재개됩니다.',
          'Wait before each marked note. With manual-only off, a fresh attack at that pitch can resume.',
          '指定した音の前で停止。手動専用を切ると、その音の歌い直しでも再開。',
        )}
      </p>
      {saved && (
        <button onClick={restore}>
          {tr(
            '이 구간의 이전 대기 설정 불러오기',
            'Load previous waits here',
            'この区間の前回の待機設定を開く',
          )}
        </button>
      )}
      <Check
        value={manual}
        set={hand}
        title={tr('손·페달로만 재진입', 'Manual or pedal only', '手・ペダルのみで再開') + ' · ' + code}
      />
      <div className="fields">
        <Num
          title={tr('기다릴 위치 (초)', 'Wait at (s)', '待機位置 (秒)')}
          min={r[0]}
          max={r[1]}
          value={at}
          step={0.01}
          set={move}
        />
        <Choose
          name={tr('기호', 'Cue', '合図')}
          items={choices.map((x, i) => [String(i), x])}
          value={kind}
          set={pick}
        />
      </div>
      <div className="tools">
        <button disabled={!next} onClick={() => edit(addPoint(at))}>
          + {choices[+kind]} {next ? show(next.hz) : ''}
        </button>
        {scheduled.map(
          (v, i) =>
            !!v.length && (
              <button
                key={i}
                onClick={() =>
                  edit(
                    v.reduce<StopAt[]>(
                      (all, t) => (all.some((x) => Math.abs(x.at - t) <= 0.05) ? all : addPoint(t, i, all)),
                      items,
                    ),
                  )
                }
              >
                + {choices[i]} · {v.length}
              </button>
            ),
        )}
      </div>
      {inside.map((x) => (
        <div className="tool-line" key={x.at}>
          <b>
            {x.label} · {seconds(x.at, true)} · {show(x.hz)}
          </b>
          <div className="tools">
            {listen(
              guide,
              [Math.max(r[0], x.at - 0.55), Math.min(r[1], x.at + 0.7)],
              '▶ ' + show(x.hz) + ' ' + seconds(x.at, true),
            )}
            <Check
              title={code + ' ' + tr('전용', 'only', 'のみ')}
              value={!!x.manual}
              set={(v) => edit(items.map((y) => (y === x ? { ...x, manual: v } : y)))}
            />
            <button onClick={() => edit(items.filter((v) => v !== x))}>× {seconds(x.at, true)}</button>
          </div>
        </div>
      ))}
      <Num
        title={tr('최대 대기 (초)', 'Wait limit (s)', '待機上限 (秒)')}
        min={1}
        max={8}
        value={limit}
        set={set}
      />
      <Check
        title={tr('반주·가이드 음소거', 'Mute guide and backing', '伴奏・ガイドを消音')}
        value={silence}
        set={mute}
      />
      <small>
        {tr(
          '이어가기 버튼이나 지정 키로 재개합니다. 시간 초과 또는 총 대기 60초에 녹음을 끝냅니다. 추종 중 시각은 고정 박자 평가에서 제외합니다.',
          'Resume with Continue or the assigned key. Recording stops at the limit or 60 s total wait. No fixed-beat assessment.',
          '再開ボタンか指定キーで続行。時間切れ・待機合計60秒で録音終了。固定拍の採点から除外。',
        )}
      </small>
      {!valid && <p>{tr('1초에서 3분까지 선택하세요.', 'Choose 1–180 seconds.', '1〜180秒を選択。')}</p>}
      {r[1] - r[0] > 180 && (
        <button onClick={() => p.select([r[0], r[0] + 30])}>
          {tr('앞 30초 선택', 'Select first 30 s', '最初の30秒を選択')}
        </button>
      )}
      {inside.length > 1000 && (
        <p role="alert">
          {tr(
            '대기 지점을 1,000개 이내로 줄여 주세요.',
            'Keep at most 1,000 waits.',
            '待機点は1,000件まで。',
          )}
        </p>
      )}
      {!inside.length && <p>{tr('기다릴 곳을 추가하세요.', 'Add a wait point.', '待機位置を追加。')}</p>}
      <button disabled={!valid || !inside.length || inside.length > 1000} onClick={launch}>
        ● {tr('재진입 연습 녹음', 'Record re-entry practice', '再開練習を録音')}
      </button>
      {go('L03')}
    </>
  )
}
