import { useMemo, useState, useEffect } from 'react'
import { voiced } from '../analysis.ts'
import { frameReader, SR, type Segment, type Track } from '../../audio/core.ts'
import { stretch, wave } from '../../audio/mix.ts'
import { saveFile } from '../../audio/io.ts'
import { read } from '../../history.ts'
import { takeTitle } from '../../i18n/display.ts'
import { Check, Num, Field } from '../fields.tsx'
import { assemble, replaceCut } from '../comp.ts'
import { excerpt } from '../listening.ts'
import { Conditions } from './Assessment.tsx'
import { record } from './Next.tsx'
import { span, date, cut, signed, context, Choose, needVoice, needGuide, type ToolProps } from './shared.tsx'
import { tr } from './catalog.ts'
import { matchedLevel, equalize, joinAudio, repeated, shiftTime, speechRegions } from './audio.ts'
export function Compare(p: ToolProps) {
  const { s, id, r, player } = p,
    { c, voice, take, guide, listen, retry, song, add, here } = context(p)
  const choices = c.overlapping(r).filter((v) => v.id !== take?.id)
  const [selected, pick] = useState(''),
    [track, load] = useState<Track>()
  const [match, toggle] = useState(false),
    [choice, vote] = useState(''),
    [reason, write] = useState(''),
    [shown, reveal] = useState(false)
  const [swap, flip] = useState(() => Math.random() < 0.5)
  const [adjust, set] = useState(0),
    [result, save] = useState<Float32Array>()
  const old = choices.find((v) => v.id === selected) ?? choices[0]
  useEffect(() => {
    let active = true
    load(undefined)
    reveal(false)
    vote('')
    write('')
    flip(Math.random() < 0.5)
    save(undefined)
    if (old && ['C01', 'C02', 'C05'].includes(id))
      void read(old.id)
        .then((data) => {
          if (active) load(data.student)
        })
        .catch(s.error)
    return () => {
      active = false
      player.stop()
    }
  }, [old?.id, r[0], r[1]])
  const now = useMemo(() => voice && excerpt(voice, r), [voice, r[0], r[1]])
  if (id === 'C03') return <Conditions {...p} />
  if (!voice || !take) return needVoice()
  if (!now) return needVoice()
  if (id === 'C06') {
    const spans = speechRegions(voice, r, s.prefs.gate)
    if (!s.free && take.role !== '낭독' && song.guide)
      return (
        <p>
          {tr('자유 녹음이나 낭독에서만 건너뜁니다.', 'Free takes or readings only.', '自由録音と朗読のみ。')}
        </p>
      )
    return (
      <>
        <button
          disabled={!spans.length}
          onClick={() =>
            player.play('▶', [joinAudio(spans.map((z) => excerpt(voice, z)!).filter(Boolean), 0.08)], r)
          }
        >
          ▶ {tr('공백만 건너뛰기', 'Skip silence', '無音をスキップ')}
        </button>
        {spans.map((z) => (
          <div key={z[0]}>{listen(voice, cut(z, 0.35), span(z))}</div>
        ))}
        {take.notes.map((n, i) => (
          <div key={i}>{listen(voice, cut([n.t, n.t], 1.5), n.text + ' · ' + n.t.toFixed(2))}</div>
        ))}
      </>
    )
  }
  if (id === 'C04') {
    if (!song.lyrics?.cues.length || !guide) return needGuide()
    const rows = repeated(song, r)
    return (
      <>
        <p>
          {tr(
            '반복되는 가사 한 줄만 선택하세요. 같은 선율과 박자만 비교합니다.',
            'Select a repeated line. Only like melodies and timing are compared.',
            '繰り返す歌詞の一行を選択。同じ旋律と拍を比較します。',
          )}
        </p>
        {rows.length < 2 && (
          <p>
            {tr(
              '같은 가사로 다시 나오는 대목이 없습니다. 구간을 한 줄로 좁혀 보세요.',
              'No repeated match. Select a shorter line.',
              '一致する繰り返しがありません。1行に絞ってください。',
            )}
          </p>
        )}
        {rows.map((row) => (
          <div className="tool-line" key={row.range[0]}>
            {row.text}
            {row.changed ? (
              <b>
                {tr('전조 또는 편곡 확인', 'Check arrangement or key', '転調・編曲を確認')}{' '}
                {signed(row.shift)}
              </b>
            ) : (
              <strong>
                ↘ {signed(row.drift, ' ct')} ·{' '}
                {signed(take.conditions?.checked ? row.onset : undefined, ' ms')} ·{' '}
                {signed(row.level, ' dBFS')}
              </strong>
            )}
            {listen(voice, row.range)}
          </div>
        ))}
      </>
    )
  }
  if (id === 'C07') {
    const linked = here.find((e) => e.take === take.id)?.link,
      prior = c.related.find((t) => t.id === linked)
    const make = async () => {
      if (!prior || !prior.conditions || !take.conditions || !take.source) return
      const cuts = replaceCut(
        [{ take: prior.id, range: prior.conditions.range }],
        take.conditions.range,
        take.id,
      )
      const joined = await assemble(cuts, async (key) => (await read(key)).student!, 8)
      if (s.current !== take) return
      save(joined.samples)
      const comps = c.book.comps ?? []
      c.update({
        comps: [
          { source: take.source, key: c.key, tempo: c.tempo, cuts },
          ...comps.filter((v) => v.source !== take.source || v.key !== c.key || v.tempo !== c.tempo),
        ],
      })
    }
    return (
      <>
        <p>
          {tr(
            '진입 전 두 박은 이전 소리를 듣습니다. 조합본은 복습의 조합 목록에 저장되며 평가에서 빠집니다.',
            'Hear two beats of the previous take. The comp is stored in Review without a score.',
            '直前2拍を聴いて録音。編集版は復習に保存し採点しません。',
          )}
        </p>
        <div className="tools">
          {listen(voice, r)}
          <button
            disabled={s.free || r[0] < voice.start || r[1] > voice.start + voice.samples.length / SR + 0.01}
            onClick={() => record(p, { link: take.id }, { punch: voice, preRoll: 2 }, r)}
          >
            ● {span(r)}
          </button>
          {prior && (
            <button onClick={() => void make().catch(s.error)}>
              {tr('이전 테이크와 조합', 'Assemble with previous', '前のテイクと結合')}
            </button>
          )}
          {result && listen(result, r, tr('조합본', 'Comp', '編集版'))}
        </div>
      </>
    )
  }
  if (id === 'C08') {
    const method = match ? 'ms' : 'ct'
    return (
      <>
        <p>
          {tr(
            '가상 청취본 · 원본과 별도이며 평가와 제출에 쓰지 않습니다.',
            'Simulated preview, excluded from assessment and submission.',
            '仮想試聴用。評価と提出の対象外です。',
          )}
        </p>
        <Check
          title={tr('진입만 변경', 'Timing only', '入りのみ変更')}
          value={match}
          set={(v) => {
            toggle(v)
            save(undefined)
          }}
        />
        <Num
          title={method}
          min={-300}
          max={300}
          value={adjust}
          set={(v) => {
            set(v)
            save(undefined)
          }}
        />
        <div className="tools">
          {listen(voice)}
          <button
            onClick={() => {
              if (match) save(shiftTime(now, adjust))
              else
                void stretch(now, 1, adjust / 100)
                  .then(save)
                  .catch(s.error)
            }}
          >
            {tr('가상본 만들기', 'Simulate', '仮想音声を作る')}
          </button>
          {listen(result, r, tr('가상본', 'Simulation', '仮想音声'))}
          <button onClick={() => retry()}>{tr('따라 녹음', 'Sing it', '歌って録音')}</button>
        </div>
      </>
    )
  }
  const before = track && excerpt(track, r)
  if (!old || !track || !before)
    return (
      <>
        <p>
          {tr(
            '같은 구절을 같은 키와 속도로 두 번 녹음하세요.',
            'Record this phrase twice at the same key and tempo.',
            '同じキーと速度で2回録音してください。',
          )}
        </p>
        <button disabled={s.free} onClick={() => record(p, {}, {}, r)}>
          ● {tr('같은 구간 한 번 더', 'Record the same section', '同じ区間をもう一度')}
        </button>
      </>
    )
  const picker = (
    <Choose
      name={tr('비교할 녹음', 'Compare with', '比較する録音')}
      items={choices.map((t) => [
        t.id,
        date(t.created) + ' ' + takeTitle(t) + ' ' + new Date(t.created).toLocaleTimeString(),
      ])}
      value={old.id}
      set={pick}
    />
  )
  const overlap: Segment = [
    Math.max(voice.start, track.start),
    Math.min(voice.start + voice.samples.length / SR, track.start + track.samples.length / SR),
  ]
  const x = frameReader(voice.frames),
    y = frameReader(track.frames)
  const levels =
    match && (id === 'C01' || id === 'C02')
      ? matchedLevel([now, before], (t) => voiced(x(t + r[0])) && voiced(y(t + r[0])))
      : undefined
  const volumeControls = (
    <>
      {' '}
      <Check
        title={tr('청취 음량만 맞추기', 'Match playback levels', '試聴音量を合わせる')}
        value={match}
        set={(v) => {
          player.stop()
          toggle(v)
        }}
      />
      {match && (
        <small>
          {levels
            ? tr('공통 발성 구간', 'Common voiced part', '共通の有声部') +
              ' ' +
              levels.seconds.toFixed(2) +
              's · A ' +
              signed(levels.db[id === 'C01' ? +swap : 0]) +
              ' / B ' +
              signed(levels.db[id === 'C01' ? +!swap : 1]) +
              ' dB'
            : tr(
                '겹치는 유성 구간이 짧아 원래 크기를 유지합니다.',
                'Too little shared voice. Original levels.',
                '共通部分が短いため元の音量です。',
              )}
        </small>
      )}
    </>
  )
  if (id === 'C01') {
    const [a, b] = levels ? equalize(now, before, levels) : [now, before]
    const names = [take, old].map((t) => takeTitle(t) + ' ' + new Date(t.created).toLocaleString())
    const unsure = tr('차이 모르겠음', 'Unsure', 'わからない')
    return (
      <>
        <p>
          {tr(
            '현재 녹음과 이전 녹음의 순서를 섞었습니다.',
            'Current and previous takes in random order.',
            '今回と前回をランダムに再生。',
          )}
        </p>
        {volumeControls}
        <div className="tools">
          {listen(swap ? b : a, r, '▶ A')}
          {listen(swap ? a : b, r, '▶ B')}
        </div>
        <div className="tools">
          {['A', 'B', unsure].map((v) => (
            <button disabled={shown} key={v} aria-pressed={choice === v} onClick={() => vote(v)}>
              {v}
            </button>
          ))}
        </div>
        <Field title={tr('이유', 'Reason', '理由')} value={reason} set={write} />
        <button
          disabled={!choice || !reason.trim() || shown}
          onClick={() => {
            if (add({ tag: choice, text: reason, link: old.id, values: [+swap, +match] })) reveal(true)
          }}
        >
          {tr('선택 저장 후 공개', 'Save and reveal', '選択を保存して公開')}
        </button>
        {shown && (
          <>
            <p>A · {names[+swap]}</p>
            <p>B · {names[+!swap]}</p>
            {picker}
          </>
        )}
      </>
    )
  }
  if (id === 'C02') {
    const range = cut(r, 0.35),
      bed = song.backing && excerpt({ start: s.offset, samples: song.backing, frames: [] }, range)
    const tracks = guide ? [voice, track, guide] : [voice, track]
    const audition = (i: number) => {
      if (player.playing) return player.switchTo(i)
      const clips = tracks.map((t, j) => {
        if (!levels || j >= 2) return t
        const clip = excerpt(t, range)
        if (!clip) return t
        for (let k = 0; k < clip.length; k++) clip[k] *= levels.gain[j]
        return clip
      })
      player.play('A ⇄ B', clips, range, i, bed)
    }
    return (
      <>
        {picker}
        <p>
          {tr('두 녹음이 겹치는 범위', 'Shared range', '重なる範囲')} · {span(overlap)}
        </p>
        {volumeControls}
        <div className="tools">
          {tracks.map((_, i) => (
            <button key={i} onClick={() => audition(i)}>
              {
                [tr('현재', 'Now', '今回'), tr('이전', 'Previous', '前回'), tr('가이드', 'Guide', 'ガイド')][
                  i
                ]
              }
            </button>
          ))}
        </div>
      </>
    )
  }
  const exportPair = async () => {
    const { zipSync, strToU8 } = await import('fflate')
    await saveFile(
      'before-after.zip',
      zipSync({ '01.wav': wave(before), '02.wav': wave(now), 'question.txt': strToU8(reason) }),
      'application/zip',
    )
  }
  return (
    <>
      {picker}
      <Field title={tr('질문', 'Question', '質問')} value={reason} set={write} />
      <div className="tools">
        {listen(joinAudio([before, now], 0.7), r, '▶ 1 → 2')}
        <button
          disabled={!reason.trim() || r[1] - r[0] > 60}
          onClick={() => void exportPair().catch(s.error)}
        >
          {tr('구간만 저장 · 최대 60초', 'Export up to 60 s', '区間のみ保存・最大60秒')} ZIP
        </button>
      </div>
    </>
  )
}
