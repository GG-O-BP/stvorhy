import { useState } from 'react'
import { clamp, noteName, type Segment } from '../../audio/core.ts'
import { term } from '../../i18n/index.ts'
import {
  drone,
  modes,
  motions,
  paths,
  previousSwara,
  swaraDegrees,
  validSwara,
  type Drone,
} from '../drone.ts'
import { Num, Field } from '../fields.tsx'
import { context, Choose, span, type ToolProps } from '../tools/shared.tsx'
import { record } from '../tools/Next.tsx'
import { tr } from '../tools/catalog.ts'
import { percentile, selectedFrames, voiced } from '../analysis.ts'

const motionNames = () => {
  return [
    tr('유지', 'Hold', '伸ばす'),
    tr('미끄러지기', 'Glide', '滑らせる'),
    tr('흔들기', 'Oscillate', '揺らす'),
    tr('자유롭게', 'Free', '自由'),
  ]
}
function defaults(mode: number): NonNullable<Drone['swara']> {
  return { names: [...modes[mode].notes], display: 'both', movements: modes[mode].notes.map(() => 'free') }
}
export default function Swara(p: ToolProps) {
  const { s, player } = p,
    { c, song, voice, take, listen } = context(p)
  const saved = previousSwara(song.uid)
  const [o, set] = useState<Drone>(
    () =>
      saved ?? {
        mode: 0,
        root: clamp(Math.round(c.book.comfort?.[0] ?? 55), 36, 77),
        fine: 0,
        bpm: 84,
        cycles: 1,
        fifth: true,
        path: 1,
        pulse: true,
        amount: 0.5,
        droneGain: 0.6,
        pulseGain: 0.65,
        swara: defaults(0),
      },
  )
  const [index, pick] = useState(0),
    [guide, volume] = useState(60)
  const change = (data: Partial<Drone>) => {
    player.stop()
    set({ ...o, ...data })
  }
  const names = o.swara!,
    mode = modes[o.mode]
  const valid = validSwara(o)
  const levels = swaraDegrees(o, s.prefs.a4)
  const motion = motionNames()
  const update = (key: 'names' | 'movements', value: string) =>
    change({ swara: { ...names, [key]: names[key].map((x, i) => (i === index ? value : x)) } })
  const listenAt = (hz: number) => {
    player.stop()
    void c.tones([69 + 12 * Math.log2(hz / s.prefs.a4)]).catch(s.error)
  }
  const start = (save: boolean) => {
    if (!valid) return
    player.stop()
    try {
      const x = drone(o, s.prefs.a4)
      if (!save) {
        const array = [
          x.backing!,
          ...(guide > 0 && x.guide ? [x.guide.samples.map((v) => (v * guide) / 100)] : []),
        ]
        player.play(tr('연습 합성음', 'Synthesized practice', '練習用合成音'), array, [0, x.duration])
        return
      }
      if (song.uid !== x.uid || s.tempo !== 1 || s.key !== 0) c.practice(x, o.bpm, true)
      s.mix.guide = guide / 100
      s.mix.backing = 0.8
      record({ ...p, r: [0, x.duration] }, { tag: 'swara' }, { intent: '기준음과 프레이즈' }, [0, x.duration])
    } catch (e) {
      s.error(e)
    }
  }
  const original = saved && swaraDegrees(saved, take?.conditions?.a4 ?? s.prefs.a4)
  const cues = song.lyrics?.cues ?? []
  return (
    <>
      {saved && original && voice && take && (
        <section className="tool-callout">
          <strong>Sa · {original[0].hz.toFixed(2)} Hz</strong>
          <p>
            {tr(
              '실제 음의 움직임을 듣습니다. 반음 일치율은 매기지 않습니다.',
              'Listen to actual movement. No equal-tempered score.',
              '動きを聴きます。平均律での採点はしません。',
            )}
          </p>
          {listen(voice, take.conditions?.range, '▶ ' + tr('내 소리', 'My recording', '録音'))}
          <details>
            <summary>{tr('도수별 움직임과 청취', 'Movement by degree', '音ごとの動き')}</summary>
            {cues.map((q, k) => {
              const r: Segment = [q.t, cues[k + 1]?.t ?? s.duration]
              const data = selectedFrames(voice.frames, r)
                .filter(voiced)
                .map((f) => f.hz)
              const m = motions.indexOf(q.allowed ?? 'free')
              return (
                <div className="tool-line" key={k}>
                  <b>
                    {q.text} · {motion[m]}{' '}
                  </b>
                  <small>
                    {data.length >= 5
                      ? percentile(data, 0.1).toFixed(1) +
                        ' – ' +
                        percentile(data, 0.9).toFixed(1) +
                        ' Hz (10–90%)'
                      : '—'}
                  </small>
                  {listen(voice, r, '▶ ' + span(r))}
                </div>
              )
            })}
          </details>
        </section>
      )}
      <Choose
        name={tr('음계', 'Scale', '音階')}
        items={modes.map((v, i) => [String(i), term(v.name)])}
        value={String(o.mode)}
        set={(x) => {
          pick(0)
          change({ mode: +x, swara: defaults(+x) })
        }}
      />
      <div className="fields">
        <Num
          title={'Sa · ' + noteName(o.root)}
          min={36}
          max={77}
          value={o.root}
          set={(root) => change({ root })}
        />
        <Num
          title={tr('기준 미세 조정 (ct)', 'Fine tuning (ct)', '微調整 (ct)')}
          min={-50}
          max={50}
          value={o.fine}
          set={(fine) => change({ fine })}
        />
      </div>
      <Choose
        name={tr('가창 중 표기', 'Label while singing', '歌唱中の表示')}
        value={names.display}
        set={(x) => change({ swara: { ...names, display: x as typeof names.display } })}
        items={[
          ['both', tr('이름과 도수', 'Name and degree', '名前と度数')],
          ['name', tr('이름', 'Name', '名前')],
          ['degree', tr('도수', 'Degree', '度数')],
        ]}
      />
      <div className="tools">
        {levels.map((q, i) => (
          <button data-degree={q.degree} key={i} aria-pressed={index === i} onClick={() => pick(i)}>
            {q.name} · {q.degree}　{q.hz.toFixed(1)} Hz
          </button>
        ))}
      </div>
      <div className="fields">
        <Field
          title={tr('선택한 음 이름', 'Selected note name', '選択音の名前')}
          value={names.names[index]}
          set={(v) => update('names', v.slice(0, 12))}
        />
        <Choose
          name={tr('허용할 움직임', 'Allowed movement', '許容する動き')}
          items={motions.map((v, i) => [v, motion[i]])}
          value={names.movements[index]}
          set={(v) => update('movements', v)}
        />
      </div>
      <div className="tools">
        <button onClick={() => listenAt(levels[0].hz)}>▶ Sa</button>
        <button onClick={() => listenAt(levels[index].hz)}>
          ▶ {levels[index].text} · {levels[index].hz.toFixed(2)} Hz
        </button>
      </div>
      <small>
        {tr(
          '도수는 Sa 기준입니다. 강사가 정한 움직임을 표시하며 이 연습용 주파수 비율은 고정됩니다.',
          'Degrees are relative to Sa. This exercise uses fixed ratios and shows the teacher’s movement cues.',
          'Sa 基準の度数です。この練習では固定周波数比と先生の動きの指示を使います。',
        )}
      </small>
      <Choose
        name={tr('음형', 'Pattern', '音型')}
        items={[1, 2, 3].map((k) => [String(k), term(paths[k])])}
        value={String(o.path)}
        set={(k) => change({ path: +k })}
      />
      <div className="fields">
        <Num
          title={tr('지속음 (%)', 'Drone (%)', '持続音 (%)')}
          min={0}
          max={100}
          value={Math.round(o.droneGain! * 100)}
          set={(v) => change({ droneGain: v / 100 })}
        />
        <Num
          title={tr('리듬 반주 (%)', 'Rhythm (%)', 'リズム (%)')}
          min={0}
          max={100}
          value={Math.round(o.pulseGain! * 100)}
          set={(v) => change({ pulseGain: v / 100 })}
        />
        <Num
          title={tr('합성 선율 (%)', 'Melody (%)', '合成旋律 (%)')}
          min={0}
          max={100}
          value={guide}
          set={(v) => {
            player.stop()
            volume(v)
          }}
        />
        <Num
          title={term(mode.cycle) + ' (BPM)'}
          min={48}
          max={180}
          value={o.bpm}
          set={(bpm) => change({ bpm })}
        />
        <Num
          title={tr('주기 수', 'Cycles', '周期数')}
          min={1}
          max={10}
          value={o.cycles}
          set={(cycles) => change({ cycles })}
        />
      </div>
      <div className="tools">
        <button disabled={!valid || !(guide || o.droneGain || o.pulseGain)} onClick={() => start(false)}>
          ▶ {tr('연습 합성음', 'Synthesized practice', '練習用合成音')}
        </button>
        <button className="primary" disabled={!valid} onClick={() => start(true)}>
          ● {tr('도수로 녹음', 'Record degrees', '度数で録音')}
        </button>
      </div>
    </>
  )
}
