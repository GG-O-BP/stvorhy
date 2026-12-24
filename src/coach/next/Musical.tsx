import { useMemo, useState, useEffect, useRef } from 'react'
import { type Segment, type Song, SR, noteName, clamp, midi } from '../../audio/core.ts'
import { tr, label } from '../tools/catalog.ts'
import { context, cut, span, signed, Choose, History, needVoice, type ToolProps } from '../tools/shared.tsx'
import { amend } from '../tools/log.ts'
import { record, useTakes } from '../tools/Next.tsx'
import { Check, Num, Field } from '../fields.tsx'
import { piano, type Tone } from '../piano.ts'
import { intervalName } from '../ear.ts'
import { renderScore, type Sheet } from '../score.ts'
import { Paper } from '../ScoreEditor.tsx'
import { passages } from '../notes.ts'
import { harmony, attacks, beatOffsets } from '../tools/music.ts'
import { joinAudio } from '../tools/audio.ts'
import { percentile, selectedFrames, voiced } from '../analysis.ts'
import { meterDefault } from '../meter.ts'
import { chord } from '../groove.ts'
import { Plot } from './UI.tsx'
import {
  missedPairs,
  resumePair,
  pairTones,
  sungInterval,
  dictate,
  dictateTones,
  checkDictation,
  scales,
  tapsOnGrid,
  dictationRhythm,
  freshSight,
  melodyKey,
  defaults,
  sight,
  notationLayers,
  offsetModel,
  accents,
  ticks,
  timeErrors,
  meterFromSheet,
  tapPattern,
  vowelTimes,
  intervals,
  tuningCents,
  chordRole,
  harmonyExercise,
  HummingRound,
  type Dictation,
  type Difficulty,
  type Pair,
} from './musical.ts'
const seed = () => crypto.getRandomValues(new Uint32Array(1))[0] % 100000000
const toneSong = (notes: Tone[], p: ToolProps) => piano(notes, '♪ ' + p.id, p.s.prefs.a4)
// Preserve the original clock even when the drill uses a different duration.
const selections = new WeakMap<() => void, Segment>()
function Original({ p, r }: { p: ToolProps; r?: Segment }) {
  const { c } = context(p)
  const restore = c.before
  if (!restore) return null
  return (
    <button
      onClick={() => {
        p.player.stop()
        restore()
        c.browse(p.id, r ?? selections.get(restore) ?? c.range)
      }}
    >
      ↶ {tr('원래 소절로', 'Original phrase', '元の一節へ')}
    </button>
  )
}
function make(
  p: ToolProps,
  song: Song,
  details: Parameters<typeof record>[1],
  opts: Parameters<typeof record>[2] = {},
  bpm = p.s.prefs.bpm,
) {
  p.player.stop()
  const { c } = context(p)
  const continuing = c.before && p.s.song.name.startsWith('♪ ' + p.id) ? c.before : undefined
  const range = (continuing && selections.get(continuing)) ?? p.r
  continuing?.()
  c.practice(song, bpm, true)
  if (c.before && range[1] > range[0]) selections.set(c.before, [...range])
  record({ ...p, r: [0, song.duration] }, details, opts, [0, song.duration])
}
function EarTrial({ p, pair }: { p: ToolProps; pair: Pair }) {
  const { s } = p,
    { add, logs, voice, listen } = context(p)
  const [n, m] = pair.notes,
    d = Math.abs(m - n)
  const text = pair.words.join(' '),
    v = pair.r
  const prev = logs.find(
    (x) =>
      x.author === 'answer' &&
      x.source === s.song.uid &&
      x.value === d &&
      x.range[0] === v[0] &&
      x.range[1] === v[1] &&
      x.tempo === s.coach.tempo &&
      x.key === s.coach.key &&
      (x.values?.length === 1 ||
        (x.values?.[1] === n && x.values?.[2] === m && Math.sign(x.values?.[3]) === Math.sign(pair.delta))),
  )
  const heard = prev?.values?.[0] ?? -1
  const other = logs.filter((x) => prev && x.link === prev.id)
  const [listened, played] = useState(false),
    [shift, transpose] = useState(() =>
      clamp(Math.round(other.find((e) => e.author === 'transfer')?.value ?? 2), -12, 12),
    )
  const sample = useMemo(() => toneSong(pairTones([n, m]), p), [n, m, s.prefs.a4, p.id])
  const shiftedPreview = useMemo(
    () => (shift ? toneSong(pairTones([n, m], shift), p).guide!.samples : undefined),
    [n, m, shift, s.prefs.a4, p.id],
  )
  const listenName = '▶ ' + tr('간격 듣기', 'Hear interval', '音程を聴く') + ' ' + span(v)
  useEffect(() => {
    if (p.player.playing === listenName) played(true)
  }, [p.player.playing, listenName])
  const quiz = (i: number) => {
    p.player.stop()
    add({
      range: v,
      tag: i === d ? '✓' : '↺',
      values: [i, n, m, pair.delta, pair.count],
      value: d,
      text,
      author: 'answer',
      take: undefined,
    })
  }
  return (
    <div className="tool-line">
      <b>
        {tr('반복된 두 음', 'Repeated pair', '同じ2音')} · ×{pair.count}
      </b>
      {listen(sample.guide!.samples, v, listenName)}
      {heard < 0 ? (
        <div className="tools">
          {Array.from({ length: 12 }, (_, i) => (
            <button key={i} disabled={!listened} onClick={() => quiz(i + 1)}>
              {intervalName(i + 1)}
            </button>
          ))}
        </div>
      ) : (
        <>
          <b>
            {tr('듣기', 'By ear', '聴音')} {heard === d ? '✓' : '↺'}{' '}
            {heard !== d && <>{intervalName(heard)} → </>}
            {intervalName(d)} · {noteName(n)} → {noteName(m)}
          </b>
          <small>
            {tr('녹음의 간격 차이', 'Sung difference', '歌唱の差')} {signed(pair.delta, ' ct')} · {text}
          </small>
          <div className="tools">
            {listen(voice, cut(v))}
            <button
              onClick={() =>
                make(p, sample, { tag: 'ん', link: prev?.id, values: [n, m, ...p.r], text, author: 'hum' })
              }
            >
              ● 1 {tr('허밍', 'Hum', 'ハミング')}
            </button>
            <button
              onClick={() =>
                record(p, { tag: '♪', link: prev?.id, text, author: 'lyrics', values: [n, m, ...p.r] }, {}, v)
              }
            >
              ● 2{' '}
              {text.trim()
                ? tr('원래 가사', 'Original words', '元の歌詞')
                : tr('원래 두 음', 'Original two notes', '元の2音')}
            </button>
          </div>
          <div className="fields">
            <Num
              title={tr('다른 키', 'New key', '別のキー')}
              value={shift}
              set={transpose}
              min={-12}
              max={12}
            />
            {shift !== 0 &&
              listen(shiftedPreview, p.r, '▶ ' + noteName(n + shift) + ' → ' + noteName(m + shift))}
            <button
              disabled={!shift}
              onClick={() =>
                make(
                  p,
                  toneSong(pairTones(pair.notes, shift, pair.words), p),
                  {
                    tag: '↑',
                    link: prev?.id,
                    text,
                    author: 'transfer',
                    value: shift,
                    values: [n + shift, m + shift, ...p.r],
                  },
                  { silentGuide: true },
                )
              }
            >
              ● 3 {tr('다른 키에 적용', 'Sing in new key', '別のキーで歌う')}
            </button>
          </div>
          <History p={p} rows={other}>
            {(e) => (
              <small>
                {e.author === 'transfer'
                  ? tr('다른 키', 'New key', '別のキー')
                  : e.author === 'hum'
                    ? tr('허밍', 'Hum', 'ハミング')
                    : tr('원래 소절', 'Original phrase', '元のフレーズ')}{' '}
                · {signed(e.values?.[4], ' ct')}
              </small>
            )}
          </History>
        </>
      )}
    </div>
  )
}
function Ear(p: ToolProps) {
  const { take, logs, voice, go, listen, song } = context(p)
  const data = useTakes(p)
  const misses = useMemo(() => (take ? missedPairs(take, data, p.r) : []), [take, data, ...p.r])
  const previous =
    take &&
    logs.find(
      (x) =>
        x.take === take.id &&
        (x.values?.length === 4 || x.values?.length === 5) &&
        ['hum', 'lyrics', 'transfer'].includes(x.author ?? ''),
    )
  const question = previous && logs.find((x) => x.id === previous.link && x.author === 'answer')
  const savedPair =
    previous?.author === 'lyrics' && question?.source === song.uid ? resumePair(question, p.r) : undefined
  const pairs = savedPair
    ? [savedPair, ...misses.filter((x) => x.r[0] !== savedPair.r[0] || x.r[1] !== savedPair.r[1])]
    : misses
  const practice = previous?.author === 'transfer' || previous?.author === 'hum'
  const [n, m, a, b] = previous?.values ?? []
  const goals = previous && passages(song.guide?.frames ?? [], previous.range).slice(0, 2)
  const tones =
    goals?.length === 2 ? goals.map((x) => ({ start: x.start, end: x.end, note: x.pitch })) : undefined
  const delta = tones && voice && sungInterval(voice, tones, take?.conditions?.a4 ?? p.s.prefs.a4)
  useEffect(() => {
    if (previous?.values?.length === 4 && delta != null)
      amend(p.s, previous, { values: [...previous.values, delta] })
  }, [previous?.id, delta])
  if (!take || !voice) return needVoice()
  return (
    <>
      {previous && (
        <div className="next-match">
          <b>
            {question && (
              <>
                {tr('듣기', 'By ear', '聴音')} {question.tag} ·{' '}
              </>
            )}
            {tr('부르기', 'Sung', '歌唱')} {previous.tag} · {noteName(n)} → {noteName(m)} ·{' '}
            {signed(delta, ' ct')}
          </b>
          {listen(voice, previous.range)}
          {practice && <Original p={p} r={[a, b]} />}
        </div>
      )}
      {!practice && (
        <>
          <p>
            {tr(
              '같은 두 음에서 음정 차이가 반복된 경우만 골랐습니다. 진입만 늦은 음은 제외합니다.',
              'Repeated interval misses only. Late entries alone are omitted.',
              '同じ2音で音程差が繰り返されたもの。入りの遅れのみは除外。',
            )}
          </p>
          {!pairs.length && (
            <div className="tools">
              {tr(
                '비교 가능한 두 번 이상의 음정 차이가 필요합니다.',
                'At least two comparable misses needed.',
                '比較可能なずれが2回以上必要。',
              )}
              {go('B01')}
              {go('G02')}
            </div>
          )}
          {pairs.map((x) => (
            <EarTrial p={p} pair={x} key={x.notes.join(',') + x.delta + '/' + x.r.join(',')} />
          ))}
        </>
      )}
    </>
  )
}
function useTaps(p: ToolProps) {
  const { b } = context(p),
    [xs, change] = useState<number[]>([]),
    [armed, toggle] = useState(false)
  const add = () => {
    const now = performance.now() / 1000
    change((row) => (row.length >= 256 || now - (row.at(-1) ?? -1) < 0.055 ? row : [...row, now]))
  }
  const pad = useRef<HTMLButtonElement>(null)
  const code = b.pedalGestures?.code || b.pedal
  useEffect(() => {
    if (!armed) return
    pad.current?.focus({ preventScroll: true })
    const key = (e: KeyboardEvent) => {
      if (
        e.altKey ||
        e.metaKey ||
        e.ctrlKey ||
        e.isComposing ||
        (e.target instanceof HTMLElement && e.target.closest('input,select,textarea'))
      )
        return
      if (e.code === 'Space' || (code && e.code === code)) {
        e.preventDefault()
        e.stopPropagation()
        if (!e.repeat) add()
      }
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [armed, code])
  const reset = () => {
    change([])
    toggle(false)
  }
  return {
    xs,
    reset,
    pad: (
      <div className="next-match">
        <Check
          title={'Space · ' + (code || tr('페달 미지정', 'No pedal', 'ペダル未設定'))}
          value={armed}
          set={toggle}
        />
        <div className="tools">
          <button
            className="primary"
            ref={pad}
            style={{ touchAction: 'manipulation', minWidth: '48%', minHeight: 56 }}
            onPointerDown={(e) => {
              if (e.button === 0) add()
            }}
            onClick={(e) => {
              if (e.detail === 0) add()
            }}
          >
            {tr('두드리기', 'Tap', 'タップ')} · {xs.length}
          </button>
          <button onClick={reset}>↶ {tr('다시', 'Reset', 'やり直す')}</button>
        </div>
      </div>
    ),
  }
}
function Dictate(p: ToolProps) {
  const { s } = p,
    { add, logs } = context(p)
  const [d, set] = useState<Dictation>({ bars: 2, scale: 0, root: 60, rest: true, tie: true, pickup: false })
  const [id, roll] = useState(seed),
    [limit, allow] = useState(3),
    [played, times] = useState(0),
    [answers, write] = useState<string[]>([]),
    [checked, review] = useState(false)
  const taps = useTaps(p)
  const bpm = s.prefs.bpm
  useEffect(() => review(false), [taps.xs])
  const slots = useMemo(() => dictate(d, id), [d, id])
  const notes = useMemo(() => dictateTones(slots, bpm), [slots, bpm])
  const q = useMemo(() => toneSong(notes, p), [notes, s.prefs.a4])
  const wrong = checkDictation(slots, answers)
  const choices: [string, string][] = [
    ['', '—'],
    ...(d.rest ? [['rest', tr('쉼', 'Rest', '休符')] as [string, string]] : []),
    ...(d.tie ? [['tie', '⌒ ' + tr('붙임', 'Tie', 'タイ')] as [string, string]] : []),
    ...scales[d.scale].map((n): [string, string] => [String(d.root + n), noteName(d.root + n)]),
  ]
  const next = (v: Partial<Dictation>) => {
    p.player.stop()
    set({ ...d, ...v })
    roll(seed())
    times(0)
    write([])
    review(false)
    taps.reset()
  }
  const bars = [...new Set(slots.map((x) => x.bar))]
  const mapped = tapsOnGrid(taps.xs, 60 / bpm, slots.length)
  const tapsResult = dictationRhythm(slots, mapped)
  const tapTotal = tapsResult?.filter((x) => x.matched).length
  return (
    <>
      <div className="fields">
        <Num
          title={tr('마디', 'Bars', '小節')}
          min={2}
          max={8}
          value={d.bars}
          set={(bars) => next({ bars })}
        />
        <Choose
          name={tr('음계', 'Scale', '音階')}
          value={String(d.scale)}
          set={(v) => next({ scale: +v })}
          items={['장조|Major|長調', '단조|Minor|短調', '오음|Pentatonic|五音'].map((v, i) => [
            String(i),
            label(v),
          ])}
        />
        <Num
          title={tr('재생 한도', 'Plays', '再生上限')}
          value={limit}
          set={(n) => {
            allow(n)
            next({})
          }}
          min={1}
          max={20}
        />
        <Check title={tr('쉼표', 'Rests', '休符')} value={d.rest} set={(rest) => next({ rest })} />
        <Check title={tr('붙임줄', 'Ties', 'タイ')} value={d.tie} set={(tie) => next({ tie })} />
        <Check
          title={tr('못갖춘마디', 'Pickup', '弱起')}
          value={d.pickup}
          set={(pickup) => next({ pickup })}
        />
      </div>
      <div className="tools">
        <button
          disabled={played >= limit || !!p.player.playing}
          onClick={() => {
            p.player.play('♪', [q.guide!.samples], p.r)
            times(played + 1)
          }}
        >
          ▶ {bpm} BPM · {played}/{limit}
        </button>
        <button onClick={() => next({})}>{tr('새 문제', 'New question', '新しい問題')}</button>
      </div>
      <p>
        {tr(
          '첫 박부터 새로 난 음만 탭하세요. 유지한 음은 붙임, 소리가 없으면 쉼을 고르세요.',
          'Tap each new attack starting with the first. Mark held notes as ties, silence as rests.',
          '最初の音から発音だけをタップ。持続はタイ、無音は休符。',
        )}
      </p>
      {taps.pad}
      <small>
        {tr('탭한 칸', 'Tapped slots', 'タップした位置')} · {mapped.map((i) => i + 1).join(' · ') || '—'}
      </small>
      {checked && tapsResult && (
        <div className="next-match" role="status">
          <b>
            {tr('리듬', 'Rhythm', 'リズム')} {tapTotal} / {slots.length}
          </b>
          <small>
            {tr(
              '각 칸에서 새로 난 음과 탭을 대조했습니다.',
              'Compares tap and note attacks in each slot.',
              '各拍の発音とタップを比較しました。',
            )}
          </small>
        </div>
      )}
      {bars.map((bar) => (
        <div className="tool-line" key={bar}>
          <b>{bar < 0 ? tr('못갖춘마디', 'Pickup', '弱起') : '#' + (bar + 1)}</b>
          <div className="fields">
            {slots.map((x, i) => {
              if (x.bar !== bar) return null
              const miss = wrong.find((v) => v.i === i)
              const window = 60 / bpm
              return (
                <div key={i}>
                  <Choose
                    name={String(x.beat + 1) + (mapped.includes(i) ? ' ●' : '')}
                    items={choices}
                    value={answers[i] ?? ''}
                    set={(v) => {
                      const next = [...answers]
                      next[i] = v
                      write(next)
                      review(false)
                    }}
                  />
                  {checked && tapsResult && (
                    <small>
                      {tr('탭', 'Tap', 'タップ')} {tapsResult[i].matched ? '✓' : '↺'}
                    </small>
                  )}
                  {checked &&
                    (miss ? (
                      <button
                        onClick={() => {
                          const start = 0.2 + window * i,
                            end = start + window
                          const begin = miss.kind !== 'note' ? Math.max(0, start - 0.5 * window) : start
                          const clip = new Float32Array(
                            Math.round((end - begin + (miss.kind === 'rest' ? 0.28 * window : 0)) * SR),
                          )
                          clip.set(
                            q.guide!.samples.subarray(
                              Math.round(begin * SR),
                              Math.round(begin * SR) + clip.length,
                            ),
                          )
                          p.player.play(String(i), [clip], p.r)
                        }}
                      >
                        ▶ {choices.find((v) => v[0] === miss.actual)?.[1]}
                      </button>
                    ) : (
                      <b>✓</b>
                    ))}
                </div>
              )
            })}
          </div>
        </div>
      ))}
      <button
        disabled={!played || checked || !!p.player.playing}
        onClick={() => {
          review(true)
          add({
            tag: '♩',
            text:
              slots.length -
              wrong.length +
              ' / ' +
              slots.length +
              (tapTotal == null
                ? ''
                : ' · ' + tr('탭', 'Tap', 'タップ') + ' ' + tapTotal + ' / ' + slots.length),
            value: played,
            values: mapped,
            take: undefined,
          })
        }}
      >
        {tr('마디별 확인', 'Check by bar', '小節別に確認')}
      </button>
      <History p={p} rows={logs.slice(0, 5)} />
    </>
  )
}

function SightTest(p: ToolProps) {
  const { s } = p,
    { b, c, add, logs, go } = context(p)
  const initial = logs.find((x) => x.tag === 'config' && x.values?.length === 7)?.values ?? []
  const valid =
    initial.length === 7 &&
    initial.every(Number.isInteger) &&
    initial[0] >= 24 &&
    initial[1] <= 96 &&
    initial[2] >= 1 &&
    initial[2] <= 12 &&
    initial[3] >= 0 &&
    initial[3] <= 10 &&
    initial[0] < initial[1] &&
    initial[4] >= 0 &&
    initial[4] <= 4 &&
    [3, 4, 6].includes(initial[5])
  const [d, set] = useState<Difficulty>(() =>
    valid
      ? {
          low: initial[0],
          high: initial[1],
          leap: initial[2],
          accidentals: initial[3],
          rests: initial[4],
          meter: initial[5],
        }
      : defaults,
  )
  const [bpm, speed] = useState(valid && initial[6] >= 40 && initial[6] <= 220 ? initial[6] : s.prefs.bpm)
  const seen = useRef(new Set<string>())
  const nextId = (rules: Difficulty, tempo: number) => {
    const known = new Set(seen.current)
    for (const x of logs)
      if (x.data && ['play', 'read', 'test', 'approval'].includes(x.tag)) known.add(melodyKey(x.data))
    return freshSight(rules, seed(), tempo, known)
  }
  const [id, choose] = useState(() => nextId(d, bpm)),
    [cursor, point] = useState(0)
  const score = useMemo(() => (id == null ? undefined : sight(d, id, bpm)), [id, d, bpm])
  const fresh = (v: Partial<Difficulty> = {}, tempo = bpm) => {
    p.player.stop()
    point(0)
    if (score) seen.current.add(score.parts[0].notes.map((n) => n.note).join('/'))
    const rules = { ...d, ...v }
    set(rules)
    choose(nextId(rules, tempo))
  }
  const fingerprint = score?.parts[0].notes.map((n) => [n.note, n.start, n.end].join(',')).join('/')
  const heard = logs.some((x) => x.data === fingerprint && ['play', 'read', 'test'].includes(x.tag))
  const ok = logs.find((e) => e.tag === 'approval' && e.data === fingerprint && e.value === bpm)
  const config = [d.low, d.high, d.leap, d.accidentals, d.rests, d.meter, bpm]
  const start = () => {
    if (!score) return
    const test = !heard && (!b.teacher || ok)
    if (!add({ tag: 'config', take: undefined, values: config })) return
    const song = renderScore(score, s.prefs.a4)
    song.name = '♪ N075 · ' + id
    c.draft = score
    make(
      p,
      song,
      { tag: test ? 'test' : 'read', values: config, data: fingerprint, text: score.title, link: ok?.id },
      {
        silentGuide: true,
        stage: '시창',
        role: test ? '실전' : '수강생',
        aid: test ? '시창 · 새 악보' : '시창 · 악보 미리 보기',
      },
      bpm,
    )
  }
  return (
    <>
      <p>
        {tr(
          '네 마디의 음역·최대 도약·쉼과 리듬 분포를 맞춥니다. 재생한 악보는 연습으로만 저장합니다.',
          'Four bars matched for range, largest leap, rests and rhythm distribution. Heard scores count as practice.',
          '4小節の音域・最大跳躍・休符とリズム分布を統一。再生した譜面は練習扱い。',
        )}
      </p>
      <div className="fields">
        <Num
          title={'↓ ' + noteName(d.low)}
          min={24}
          max={d.high - 1}
          value={d.low}
          set={(low) => fresh({ low })}
        />
        <Num
          title={'↑ ' + noteName(d.high)}
          min={d.low + 1}
          max={96}
          value={d.high}
          set={(high) => fresh({ high })}
        />
        <Num
          title={tr('최대 도약 (반음)', 'Largest leap (st)', '最大跳躍 (半音)')}
          min={1}
          max={12}
          value={d.leap}
          set={(leap) => fresh({ leap })}
        />
        <Num
          title={tr('임시표 음 수', 'Altered notes', '臨時記号の音数')}
          min={0}
          max={10}
          value={d.accidentals}
          set={(accidentals) => fresh({ accidentals })}
        />
        <Num
          title={tr('쉼표 수', 'Rests', '休符数')}
          min={0}
          max={4}
          value={d.rests}
          set={(rests) => fresh({ rests })}
        />
        <Choose
          name={tr('박자', 'Meter', '拍子')}
          items={[
            ['3', '3/4'],
            ['4', '4/4'],
            ['6', '6/8'],
          ]}
          value={String(d.meter)}
          set={(m) => fresh({ meter: +m })}
        />
        <Num
          title="BPM"
          min={40}
          max={220}
          value={bpm}
          set={(v) => {
            speed(v)
            fresh({}, v)
          }}
        />
      </div>
      {!score ? (
        <p>
          {tr(
            '이 조건에서 새로운 선율을 찾지 못했습니다. 임시표나 도약을 조정하세요.',
            'No new melody found within these limits. Change the leap or accidental count.',
            '条件に合う新しい旋律がありません。跳躍や臨時記号を調整。',
          )}
        </p>
      ) : (
        <>
          <Paper sheet={score} cursor={cursor} select={point} />
          <div className="tools">
            <button
              onClick={() => {
                if (add({ tag: 'play', data: fingerprint, text: score.title, take: undefined }))
                  p.player.play('♩', [renderScore(score, s.prefs.a4).guide!.samples], p.r)
              }}
            >
              ▶ {tr('미리 듣기 · 연습으로 전환', 'Preview · mark practice', '試聴・練習に切替')}
            </button>
            {b.teacher && (
              <button
                disabled={!!ok || heard}
                onClick={() =>
                  add({
                    tag: 'approval',
                    value: bpm,
                    values: config,
                    text: score.title,
                    data: fingerprint,
                    take: undefined,
                  })
                }
              >
                {ok ? '✓ ' : ''}
                {tr('강사 승인', 'Teacher approval', '講師承認')}
              </button>
            )}
            <button disabled={!heard && b.teacher && !ok} onClick={start}>
              ●{' '}
              {heard
                ? tr('연습 녹음', 'Practice recording', '練習録音')
                : tr('초견 녹음', 'Sight reading', '初見録音')}
            </button>
            {ok && !heard && (
              <button
                onClick={() => {
                  c.draft = score
                  c.practice(renderScore(score, s.prefs.a4), bpm, true)
                  c.browse('K01')
                }}
              >
                {tr('승인 악보로 과제 만들기', 'Assign approved sheet', '承認した楽譜で課題を作成')}
              </button>
            )}
          </div>
        </>
      )}
      <div className="tools">
        <button onClick={() => fresh()}>
          {tr('같은 난도 새 선율', 'New equivalent melody', '同難度の新しい旋律')}
        </button>
        <Original p={p} />
        {go('K01')}
      </div>
      <History p={p} rows={logs.filter((e) => ['test', 'read', 'approval'].includes(e.tag))} />
    </>
  )
}
function Layers(p: ToolProps) {
  const { s, r } = p,
    { guide, song, listen, logs, take, voice } = context(p)
  const prior =
    take &&
    logs.find(
      (e) =>
        e.take === take.id &&
        e.values?.length === 8 &&
        e.values.every(
          (v, i) =>
            Number.isInteger(v) &&
            v >= [36, -12, 0, 36, 0, 0, 0, 0][i] &&
            v <= [84, 12, 32, 90, 1, 1, 1, 1][i],
        ),
    )
  const saved = prior?.values
  const [idx, point] = useState(0),
    [shown, show] = useState(saved ? saved.slice(4).map(Boolean) : [true, true, true, true])
  const [root, tonic] = useState(
    saved ? saved[0] : 60 + (((song.sheet?.fifths ?? 0) * 7 + (song.sheet?.minor ? 9 : 0) + 12 * 6) % 12),
  )
  const [shift, move] = useState(saved?.[1] ?? 0),
    [change, split] = useState(saved?.[2] ?? 0),
    [newKey, second] = useState(saved?.[3] ?? root + 2)
  const bpm = s.prefs.bpm
  const notes = useMemo(() => passages(guide?.frames ?? [], r).slice(0, 32), [guide, r[0], r[1]])
  const tones = useMemo(() => {
    if (!notes.length)
      return [0, 2, 4, 7, 12, 7, 4, 0].map((n, i) => ({ note: root + n + shift, start: i, end: i + 1 }))
    let t = 0
    return notes.map((n, i) => {
      if (i) t += Math.max(0, Math.round(((n.start - notes[i - 1].end) * bpm) / 15) / 4)
      const duration = Math.max(0.25, Math.round(((n.end - n.start) * bpm) / 15) / 4)
      const start = t
      t += duration
      return { start, end: t, note: Math.round(n.pitch) + shift - (saved?.[1] ?? 0) }
    })
  }, [notes, root, bpm, shift, saved])
  useEffect(() => {
    point(0)
    if (change > tones.length) split(0)
  }, [r[0], r[1], guide])
  const sheet = useMemo<Sheet>(
    () => ({
      title: '♪ N076',
      meter: [4, 4],
      selected: 0,
      tempo: [{ at: 0, bpm }],
      parts: [
        {
          name: '♩',
          notes: tones.map((x, i) => {
            const n = notationLayers(
              x.note,
              (change && i >= change - 1 ? newKey : root) + shift,
              x.end - x.start,
            )
            return {
              ...x,
              text: [
                shown[0] && n.numeric + n.length,
                shown[1] && n.movable,
                shown[2] && n.fixed + ' ' + noteName(x.note),
              ]
                .filter(Boolean)
                .join(' · '),
            }
          }),
          gain: 1,
        },
      ],
    }),
    [tones, bpm, change, newKey, root, shift, shown],
  )
  const playable = tones.every((t) => t.note >= 12 && t.note <= 117) && (tones.at(-1)!.end * 60) / bpm < 899
  const row = tones[clamp(idx, 0, tones.length - 1)]
  const degree = notationLayers(
    row.note,
    (change && idx >= change - 1 ? newKey : root) + shift,
    row.end - row.start,
  )
  const layers = [
    '숫자보|Numbers|数字譜',
    '이동도|Movable do|移動ド',
    '고정도|Fixed do|固定ド',
    '오선보|Staff|五線譜',
  ].map(label)
  return (
    <>
      {prior && (
        <div className="next-match">
          <b>
            {tr('가린 표기', 'Hidden', '隠した表記')} ·{' '}
            {layers.filter((_, i) => !saved![4 + i]).join(' · ') || '—'}
          </b>
          {listen(voice, prior.range)}
          <Original p={p} />
        </div>
      )}
      <small>
        {notes.length > 0
          ? tr(
              '선택한 윤곽을 ¼박 단위로 옮긴 연습보',
              'Practice contour rounded to ¼ beat',
              '選択輪郭を¼拍に丸めた練習譜',
            )
          : tr('합성 음계', 'Synthetic scale', '合成音階')}
      </small>
      <div className="fields">
        <Num
          title={tr('으뜸음', 'Tonic', '主音') + ' ' + noteName(root + shift)}
          min={36}
          max={84}
          value={root}
          set={tonic}
        />
        <Num title={tr('전체 이조', 'Transpose', '移調')} min={-12} max={12} value={shift} set={move} />
        <Num
          title={tr('전조할 음 번호 · 0 끔', 'Change at note · 0 off', '転調位置・0でオフ')}
          min={0}
          max={tones.length}
          value={change}
          set={split}
        />
        {!!change && (
          <Num
            title={tr('새 으뜸음', 'New tonic', '新主音') + ' ' + noteName(newKey + shift)}
            min={36}
            max={90}
            value={newKey}
            set={second}
          />
        )}
      </div>
      <div className="tools">
        {layers.map((v, i) => (
          <Check
            key={v}
            title={v}
            value={shown[i]}
            set={(visible) => show(shown.map((q, j) => (i === j ? visible : q)))}
          />
        ))}
      </div>
      {!playable && (
        <p role="status">
          {tr(
            '더 짧은 구간이나 작은 이조 폭을 선택하세요.',
            'Select a shorter span or a smaller key change.',
            '区間を短くするか移調幅を小さくしてください。',
          )}
        </p>
      )}
      {shown[3] && playable && <Paper sheet={sheet} cursor={idx} select={point} />}
      <div className="tools">
        {tones.map((x, i) => {
          const n = notationLayers(
            x.note,
            (change && i >= change - 1 ? newKey : root) + shift,
            x.end - x.start,
          )
          return (
            <button key={i} aria-pressed={i === idx} onClick={() => point(i)}>
              {i + 1}
              {shown.slice(0, 3).some(Boolean) && ' · '}
              {shown[0] && n.numeric + n.length} {shown[1] && n.movable}{' '}
              {shown[2] && n.fixed + ' ' + noteName(x.note)}
            </button>
          )
        })}
      </div>
      <small>
        #{idx + 1} · {degree.beats} ♩ {shown[0] && ' · ' + signed(degree.octave) + ' oct'}
      </small>
      {playable && (
        <div className="tools">
          {listen(harmony([row.note], 0.8, s.prefs.a4), r, '▶ #' + (idx + 1))}
          <button onClick={() => p.player.play('♬', [renderScore(sheet, s.prefs.a4).guide!.samples], r)}>
            ▶ ♬
          </button>
          <button
            onClick={() =>
              make(
                p,
                renderScore(sheet, s.prefs.a4),
                { tag: '♩', values: [root, shift, change, newKey, ...shown.map(Number)] },
                {
                  silentGuide: true,
                  stage: shown[3] ? '시창' : shown.slice(0, 3).some(Boolean) ? '가사' : '화면 숨김',
                },
              )
            }
          >
            ● {tr('가리고 부르기', 'Sing with layers hidden', '隠して歌う')}
          </button>
        </div>
      )}
    </>
  )
}

function Drift(p: ToolProps) {
  const { s, r } = p,
    { song, take, voice, listen, go } = context(p)
  const [bpm, speed] = useState(take?.conditions?.bpm ?? s.prefs.bpm)
  const [origin, start] = useState(r[0])
  useEffect(() => start(r[0]), [r[0], r[1]])
  const events = useMemo(
    () => (voice ? attacks(voice, take?.conditions?.gate ?? s.prefs.gate) : []),
    [voice, take],
  )
  if (!voice || !take) return needVoice()
  const begin = clamp(origin, r[0], r[1]),
    beat = 60 / bpm
  const targets = Array.from(
    { length: Math.min(64, Math.ceil((r[1] - begin) / beat)) },
    (_, i) => begin + beat * i,
  )
  const errors = beatOffsets(
    events.filter((t) => t >= r[0] && t < r[1]),
    targets,
    beat,
  )
  const known = !!take.conditions?.checked
  const model = offsetModel(errors, known)
  const inside = [Math.max(0, voice.start), Math.min(s.duration, voice.start + voice.samples.length / SR)]
  const startAt = Math.max(inside[0], Math.min(r[0] - 2 * beat, inside[1] - 8 * beat))
  const until = Math.min(inside[1], Math.max(startAt + 8 * beat, r[1]))
  const wider = startAt <= r[0] && until >= r[1] && until - startAt > r[1] - r[0] + 0.04
  const clicks = (steady: boolean) =>
    ticks(
      targets.slice(0, 16).flatMap((_, i) => {
        const t = 0.45 + beat * i
        const delta = (steady ? (model?.offset ?? 0) : (model?.slope ?? 0) * i) / 1000
        return [
          { t, kind: 'strong' as const, bar: 0, muted: false },
          { t: t + delta, kind: 'inner' as const, bar: 0, muted: false },
        ]
      }),
      1.3 + Math.min(16, targets.length) * beat,
    )
  return (
    <>
      <p>
        {tr(
          '한 박에 한 번씩 소리 낸 녹음으로 보세요. 강한 소리는 기준, 낮은 소리는 오차를 따로 합성한 예시입니다.',
          'Use one attack per beat. High clicks mark the grid. Low clicks illustrate the modeled errors.',
          '一拍一音の録音で確認。高い音が基準、低い音はずれの合成例。',
        )}
      </p>
      <div className="fields">
        <Num title="BPM" min={40} max={220} value={bpm} set={speed} />
        <Num
          title={tr('첫 박 (초)', 'First beat (s)', '先頭拍 (秒)')}
          min={r[0]}
          max={r[1]}
          step={0.001}
          value={begin}
          set={start}
        />
      </div>
      {!known && (
        <p>
          {tr(
            '기기 지연 미확인 · 상대 변화만 표시합니다.',
            'Unknown device latency. Relative drift only.',
            '機器遅延未確認・相対変化のみ。',
          )}
        </p>
      )}
      {!model || take.conditions?.mixed || selectedFrames(voice.frames, r).some((x) => x.leak) ? (
        <div className="tools">
          {tr('누음 없이 세 박 이상 필요합니다.', 'Need three clean beats.', '漏れのない3拍以上が必要です。')}
          {listen(voice, r, tr('▶ 이 구간의 원음', '▶ Original recording', '▶ この区間の原音'))}
          {wider && (
            <button onClick={() => p.select([startAt, until])}>
              {tr('앞뒤 박자까지 넓히기', 'Include surrounding beats', '前後の拍まで広げる')}
            </button>
          )}
          {go('G04')}
          {go('L01')}
        </div>
      ) : (
        <>
          <small>
            {model.values.length} / {targets.length} · {tr('잔차', 'Residual', '残差')}{' '}
            {model.error.toFixed(1)} ms
          </small>
          <Plot
            lines={[
              model.values,
              targets.map((_, i) => ({
                t: i,
                y:
                  i < model.values[0].t || i > model.values.at(-1)!.t
                    ? NaN
                    : (model.offset ?? 0) + i * model.slope,
              })),
            ]}
            gap={1.1}
            unit="ms"
            range={[0, targets.length - 1]}
            description={tr('박별 오차와 추세', 'Beat errors and trend', '拍ごとのずれと傾向')}
          />
          <div className="tools">
            {model.offset != null &&
              listen(
                clicks(true),
                r,
                '▶ ' + tr('첫 박', 'Initial offset', '初期ずれ') + ' ' + signed(model.offset, ' ms'),
              )}
            {listen(
              clicks(false),
              r,
              '▶ ' + tr('박당 변화', 'Per beat', '一拍ごと') + ' ' + signed(model.slope, ' ms'),
            )}
            {listen(voice, r, '▶ ' + song.name)}
          </div>
        </>
      )}
    </>
  )
}
function Swing(p: ToolProps) {
  const { s } = p,
    { song, logs, take, voice, listen, go } = context(p)
  const last = logs.find((e) => e.take && e.take === take?.id && e.values?.length === 4)
  const [group, set] = useState(last?.text ?? '2+2+3'),
    [bpm, speed] = useState(last?.values?.[0] ?? s.prefs.bpm),
    [unit, den] = useState(last?.values?.[1] ?? 8),
    [bars, length] = useState(last?.values?.[2] ?? 4),
    [swing, delay] = useState(last?.values?.[3] ?? 50),
    [mode, hide] = useState(last?.tag ?? 'none')
  const [notice, explain] = useState('')
  const map = useMemo(() => {
    try {
      return accents({ ...meterDefault, group, bpm, unit, bars }, swing / 100, mode)
    } catch {
      return undefined
    }
  }, [group, bpm, unit, bars, swing, mode])
  const beatTrack = useMemo(() => (map ? ticks(map.rows, map.time) : undefined), [map])
  const source = song.pulse ?? song.sheet
  const load = () => {
    p.player.stop()
    explain('')
    if (song.pulse) {
      const m = song.pulse
      den(m.unit)
      set(m.group)
      speed(m.bpm)
      length(Math.min(m.bars, 16))
      return
    }
    if (!song.sheet) return
    const settings = meterFromSheet(song.sheet, p.r, s.coach.tempo)
    if (!settings) {
      explain(
        tr(
          '이 구간은 박 단위로 옮길 수 없습니다. 박 묶음을 입력하세요.',
          'Cannot convert this span. Set groups manually.',
          'この区間は拍に変換できません。手動で指定してください。',
        ),
      )
      return
    }
    den(settings.unit)
    set(settings.group)
    speed(settings.bpm)
    length(settings.bars)
    explain(
      tr(
        '선택 구간에 걸친 최대 16마디와 시작 템포를 가져왔습니다. 강세 묶음은 고칠 수 있습니다.',
        'Up to 16 bars and their initial tempo. Edit accent groups as needed.',
        '選択範囲から最大16小節と開始テンポを取得。強拍の区切りは調整できます。',
      ),
    )
  }
  const errors = useMemo(() => {
    if (
      !map ||
      !last ||
      !voice ||
      last.text !== group ||
      last.tag !== mode ||
      [bpm, unit, bars, swing].some((n, i) => n !== last.values?.[i])
    )
      return
    const targets = map.rows.map((x) => x.t)
    const gap = Math.min(...targets.slice(1).map((x, i) => x - targets[i]))
    return timeErrors(attacks(voice, take?.conditions?.gate ?? -55, Math.min(0.1, 0.6 * gap)), targets)
  }, [map, voice, last, take])
  useEffect(() => {
    if (p.player.playing) p.player.stop()
  }, [map])
  const choices = [
    '모두|All|全部',
    '강박 지우기|Hide accents|強拍なし',
    '약박 지우기|Hide weak beats|弱拍なし',
    '안쪽 박 지우기|Hide subdivisions|裏拍なし',
    '마디마다 교대|Rotate by bar|小節交代',
  ]
  return (
    <>
      <p>
        {tr(
          '한 마디는 +로 묶고 변박은 공백으로 나눕니다. 뒷박을 50%에서 올리면 늦춰집니다.',
          'Use + within bars and spaces between meters. Above 50% delays offbeats.',
          '拍のまとまりは+、変拍子は空白。50%より大きいと裏拍が遅くなります。',
        )}
      </p>
      <div className="tools">
        {[
          ['3+3', 8],
          ['3', 4],
          ['2+2+3', 8],
          ['3+2+2', 8],
          ['4 3+3', 8],
        ].map(([pattern, n]) => (
          <button
            key={pattern}
            onClick={() => {
              den(+n)
              set(String(pattern))
            }}
          >
            {pattern}/{n}
          </button>
        ))}
        {source && <button onClick={load}>{tr('악보에서 가져오기', 'From score', '譜面から取得')}</button>}
      </div>
      {notice && <small>{notice}</small>}
      <div className="fields">
        <Field title={tr('박 묶음', 'Group', '拍のまとまり')} value={group} set={set} />
        <Choose
          name={tr('박 단위', 'Beat unit', '拍の単位')}
          value={String(unit)}
          set={(n) => den(+n)}
          items={[2, 4, 8, 16].map((n) => [String(n), '1/' + n])}
        />
        <Num title="♩ BPM" value={bpm} set={speed} min={40} max={220} />
        <Num title={tr('마디', 'Bars', '小節')} value={bars} min={1} max={16} set={length} />
        <Num title={tr('뒷박 (%)', 'Offbeat (%)', '裏拍 (%)')} min={50} max={80} value={swing} set={delay} />
        <Choose
          name={tr('숨길 박', 'Mute', '消す拍')}
          value={mode}
          set={hide}
          items={['none', 'strong', 'weak', 'inner', 'cycle'].map((k, i) => [k, label(choices[i])])}
        />
      </div>
      <small>
        {tr(
          '◆ 강박　• 약박　· 안쪽 박　‐ 숨긴 박',
          '◆ accent　• weak　· subdivision　‐ hidden',
          '◆ 強拍　• 弱拍　· 裏拍　‐ 非表示',
        )}
      </small>
      {!map || !beatTrack ? (
        <p>{tr('박자와 길이를 확인하세요.', 'Check meter and length.', '拍子と長さを確認。')}</p>
      ) : (
        <>
          <div className="next-scroll">
            {Array.from({ length: bars }, (_, i) => (
              <div key={i}>
                #{i + 1}　
                {map.rows
                  .filter((x) => x.bar === i)
                  .map((x, j) => (
                    <span key={j}>
                      {x.muted ? '‐' : x.kind === 'strong' ? '◆' : x.kind === 'weak' ? '•' : '·'}{' '}
                    </span>
                  ))}
              </div>
            ))}
          </div>
          <div className="tools">
            {listen(beatTrack, p.r, '▶ ' + group + ' / ' + unit)}
            <button
              onClick={() =>
                make(
                  p,
                  { name: '♪ N078', kind: '리듬', backing: beatTrack, duration: map.time },
                  { tag: mode, text: group, values: [bpm, unit, bars, swing] },
                  { intent: '리듬만' },
                  bpm,
                )
              }
            >
              ● {tr('안쪽 박까지 녹음', 'Record all subdivisions', '裏拍も録音')}
            </button>
            <Original p={p} />
          </div>
          {errors && (
            <>
              <small>
                {tr('스윙 반영 · 대응 박', 'Swing applied · matched', 'スイング適用・対応拍')}{' '}
                {errors.filter((v) => v != null).length}/{errors.length}
              </small>
              {take?.conditions?.mixed || voice?.frames.some((x) => x.leak) ? (
                <small>
                  {tr(
                    '누음·혼합 신호의 시차는 보류합니다.',
                    'Timing held for bleed or mixed audio.',
                    '漏れ・混合音の時差は保留します。',
                  )}
                </small>
              ) : take?.conditions?.checked ? (
                <Plot
                  lines={[errors.map((v, i) => ({ t: i, y: v ?? NaN }))]}
                  range={[0, errors.length]}
                  gap={1.1}
                  unit="ms"
                  description="ms"
                />
              ) : (
                <div className="tools">
                  {tr(
                    '기기 지연 미확인 · 시차 보류',
                    'Latency unknown · timing held',
                    '遅延未確認・時差を保留',
                  )}
                  {go('L01')}
                </div>
              )}
              {listen(voice)}
            </>
          )}
        </>
      )}
    </>
  )
}
function Tapping(p: ToolProps) {
  const { song, take, voice, listen, add, here, go } = context(p)
  const taps = useTaps(p)
  const rows = vowelTimes(song, p.r, voice)
  useEffect(() => taps.reset(), [song.uid, p.r[0], p.r[1]])
  const ready = rows.length >= 2 && rows.length <= 256
  const signature = rows.map((x) => Math.round(x.t * 1000)).join(',')
  const plan = rows.map((x) => x.t),
    latest = here.find(
      (x) =>
        x.tag === 'tap' &&
        x.values?.length === rows.length &&
        x.range[0] === p.r[0] &&
        x.range[1] === p.r[1] &&
        x.tempo === p.s.coach.tempo &&
        x.key === p.s.coach.key &&
        (!x.data || x.data === signature) &&
        x.text === rows.map((x) => x.text).join(' '),
    )
  const trial = taps.xs.length ? taps.xs : (latest?.values ?? [])
  const errors = tapPattern(plan, trial)
  return (
    <>
      <p>
        {tr(
          '마이크 없이 가사의 모음마다 두드리세요. 첫 입력을 기준으로 간격만 비교합니다.',
          'Tap each vowel without a mic. Compare intervals from the first tap.',
          'マイクなしで母音をタップ。最初の入力からの間隔のみ比較。',
        )}
      </p>
      {rows.length > 256 && (
        <button onClick={() => p.select([p.r[0], rows[32].t])}>
          {tr('첫 32개 모음으로 줄이기', 'Select the first 32 vowels', '最初の32母音に絞る')}
        </button>
      )}
      {rows.length < 2 && (
        <div className="tools">
          {go('JP')}
          {go('N033')}
        </div>
      )}
      <div className="tools">
        {rows.slice(0, 256).map((x, i) => (
          <b key={i} aria-current={i === trial.length ? 'step' : undefined}>
            {x.text}
            {x.origin === 'draft' ? '?' : ''}
            {i < trial.length ? '✓' : ''}
          </b>
        ))}
      </div>
      {taps.pad}
      {ready && (
        <div className="tools">
          <button
            disabled={taps.xs.length !== rows.length}
            onClick={() => {
              if (
                add({
                  text: rows.map((x) => x.text).join(' '),
                  tag: 'tap',
                  data: signature,
                  values: taps.xs.map((t) => t - taps.xs[0]),
                  take: undefined,
                })
              )
                taps.reset()
            }}
          >
            {tr('간격 저장', 'Save intervals', '間隔保存')} · {taps.xs.length}/{rows.length}
          </button>
          <button
            disabled={!latest || !!taps.xs.length}
            onClick={() => record(p, { tag: '♪', link: latest?.id }, {}, p.r)}
          >
            ● {tr('같은 리듬으로 부르기', 'Sing this rhythm', '同じリズムで歌う')}
          </button>
        </div>
      )}
      {ready && !taps.xs.length && latest && (
        <small role="status">
          {tr('저장한 간격', 'Saved intervals', '保存済みの間隔')} · {rows.length - 1}
        </small>
      )}
      {ready && !!trial.length && (
        <div className="tool-line">
          <small>
            {tr(
              '모음 간격 · 두드리기−계획 / 녹음−두드리기',
              'Intervals · tap−plan / voice−tap',
              '母音間隔・タップ−計画 / 録音−タップ',
            )}
          </small>
          {errors.map((err, i) => {
            const a = rows[i].actual,
              b = rows[i + 1].actual
            return (
              <span key={i}>
                {rows[i].text} → {rows[i + 1].text}　{signed(err, ' ms')} /{' '}
                {signed(
                  a != null && b != null && err != null
                    ? (b - a - trial[i + 1] + trial[i]) * 1000
                    : undefined,
                  ' ms',
                )}
              </span>
            )
          })}
          {take && listen(voice)} {go('F01')}
        </div>
      )}
      <History p={p} rows={here.filter((e) => e.tag === 'tap').slice(0, 5)} />
    </>
  )
}

function Tuning(p: ToolProps) {
  const { s } = p,
    { add, logs, take, listen, voice } = context(p)
  const prior = logs.find(
    (e) =>
      e.take &&
      e.take === take?.id &&
      e.tag === '♪' &&
      e.values?.length === 6 &&
      e.values.every(Number.isFinite),
  )
  const saved = prior?.values
  const [root, note] = useState(clamp(Math.round(saved?.[0] ?? 55), 32, 76)),
    [idx, pick] = useState(clamp(Math.round(saved?.[1] ?? 1), 0, intervals.length - 1)),
    [pure, tune] = useState(!!(saved?.[2] ?? 1)),
    [offset, move] = useState(clamp(Math.round(saved?.[3] ?? 0), -70, 70)),
    [revealed, reveal] = useState(false)
  const target = tuningCents(idx, pure),
    shift = intervals[idx][0] + offset / 100
  const a4 = s.prefs.a4
  const tuningName = tr('윗성부 조율', 'Tune upper voice', '上声を調整')
  useEffect(() => {
    if (p.player.playing === tuningName) p.player.tunePreview(1, offset)
  }, [p.player.playing, offset, tuningName])
  const reference = useMemo(() => harmony([root, root + target / 100], 2, a4), [root, target, a4])
  const interval = target / 100
  const reset = () => {
    reveal(false)
    move(0)
    p.player.stop()
  }
  const values = [root, idx, +pure, offset, target, a4]
  const measure =
    voice &&
    prior?.values &&
    percentile(
      selectedFrames(voice.frames, [1.95, 3.15])
        .filter((x) => voiced(x) && !x.leak && x.peak < -0.2)
        .map((x) => 100 * (midi(x.hz, prior.values![5]) - prior.values![0]) - prior.values![4]),
    )
  return (
    <>
      <p>
        {tr(
          '별도 지속음 위에서 원하는 화음으로 맞춘 뒤 기준을 확인하세요. 원곡 반주와 조율은 바뀌지 않습니다.',
          'Tune over a separate drone, then check. Song tuning and backing stay unchanged.',
          '独立した持続音で和音を合わせて基準を確認。曲の伴奏と調律は維持。',
        )}
      </p>
      {prior && (
        <div className="next-match">
          {prior.text} · {signed(measure, ' ct')}
          {listen(voice, prior.range)}
          <Original p={p} />
        </div>
      )}
      <div className="fields">
        <Num
          title={tr('지속음', 'Drone', '持続音') + ' ' + noteName(root)}
          value={root}
          set={(n) => {
            reset()
            note(n)
          }}
          min={32}
          max={76}
        />
        <Choose
          name={tr('간격', 'Interval', '音程')}
          value={String(idx)}
          set={(i) => {
            reset()
            pick(+i)
          }}
          items={intervals.map(([k], i) => [String(i), intervalName(k)])}
        />
        <Check
          title={tr('순정률 · 끄면 평균율', 'Just · off for equal', '純正律・オフで平均律')}
          value={pure}
          set={(v) => {
            reset()
            tune(v)
          }}
        />
      </div>
      <label>
        {tr('윗성부', 'Upper voice', '上声')} {signed(offset, ' ct')}
        <input
          type="range"
          min={-70}
          max={70}
          step={1}
          value={offset}
          onChange={(e) => {
            move(+e.target.value)
            reveal(false)
          }}
        />
      </label>
      <div className="tools">
        <button
          onClick={() =>
            p.player.play(
              tuningName,
              [harmony([root], 7.4, a4), harmony([root + intervals[idx][0]], 7, a4)],
              p.r,
            )
          }
        >
          {p.player.playing === tuningName ? '■' : '▶'}{' '}
          {tr('들으며 맞추기', 'Adjust while listening', '聴きながら調整')}
        </button>
        <button
          disabled={revealed}
          onClick={() => {
            reveal(true)
            add({
              tag: '↕',
              text:
                noteName(root) +
                ' · ' +
                intervalName(intervals[idx][0]) +
                ' · ' +
                (pure ? intervals[idx][1] + '/' + intervals[idx][2] : '12-TET') +
                ' · A4 ' +
                a4 +
                ' Hz · Δ ct',
              values,
              take: undefined,
              value: +(shift * 100 - target).toFixed(1),
            })
          }}
        >
          {tr('기준 공개', 'Reveal', '基準を表示')}
        </button>
      </div>
      {revealed && (
        <>
          <b>
            {pure ? intervals[idx][1] + '/' + intervals[idx][2] : '12-TET'} · {target.toFixed(2)} ct　Δ{' '}
            {signed(100 * shift - target, ' ct')}
          </b>
          <div className="tools">
            {listen(reference, p.r, '▶ ' + tr('기준', 'Reference', '基準'))}
            <button
              onClick={() => {
                const demo = harmonyExercise(root, root + interval, a4, harmony([root], 3.55, a4))
                demo.name = '♪ N080'
                make(
                  p,
                  demo,
                  {
                    tag: '♪',
                    text: noteName(root) + ' · ' + target.toFixed(2) + ' ct · A4 ' + a4 + ' Hz',
                    values,
                  },
                  { silentGuide: true },
                )
              }}
            >
              ● {tr('지속음에 맞춰 부르기', 'Sing over the drone', '持続音に合わせて歌う')}
            </button>
          </div>
        </>
      )}
      <History p={p} rows={logs.slice(0, 10)} />
    </>
  )
}
function Roles(p: ToolProps) {
  const { s } = p,
    { logs, add, take, voice, listen } = context(p)
  const harmonyKeys = ['C', 'Dm', 'Em', 'F', 'G7', 'Am', 'Bdim', 'D7', 'Fmaj7', 'A7', 'Bb', 'Dbmaj7']
  const roles = ['구성음|Chord tone|構成音', '긴장음|Tension|緊張音', '해결 후보|Resolution|解決候補'].map(
    label,
  )
  const prior = take && logs.find((e) => e.take === take.id && e.values?.length === 3)
  const settings = prior?.data?.split(' ')
  const [n, pitch] = useState(clamp(Math.round(prior?.values?.[0] ?? 60), 42, 80)),
    [first, one] = useState(settings && harmonyKeys.includes(settings[0]) ? settings[0] : 'C'),
    [second, two] = useState(settings && harmonyKeys.includes(settings[1]) ? settings[1] : 'G7'),
    [free, improv] = useState(!!prior?.values?.[2])
  const [choices, answer] = useState<string[]>(() =>
    prior ? [first, second].map((v) => (v === prior.tag ? prior.text : '')) : [],
  )
  const [heard, mark] = useState<string[]>([])
  useEffect(() => {
    const playing = p.player.playing
    if (playing === 'A → B') mark([first, second])
    else if (playing === first || playing === second)
      mark((prev) => (prev.includes(playing) ? prev : [...prev, playing]))
  }, [p.player.playing])
  const reset = () => {
    p.player.stop()
    answer([])
    mark([])
  }
  const audio = (symbol: string) =>
    harmony(
      chord(symbol).map((x) => x + 48),
      2,
      s.prefs.a4,
    )
  const blend = (symbol: string) => {
    const bed = audio(symbol),
      voice = harmony([n], 2, s.prefs.a4)
    return bed.map((v, i) => v * 0.65 + voice[i] * 0.55)
  }
  const choicesFor = harmonyKeys.map((k) => [k, k] as [string, string])
  return (
    <>
      {prior && (
        <div className="next-match">
          <b>
            {prior.tag} · {prior.text} · {noteName(prior.values![0])} → {noteName(prior.values![1])}
          </b>
          {listen(voice, prior.range)}
          <Original p={p} />
        </div>
      )}
      <p>
        {free
          ? tr(
              '해결음을 골라 자유롭게 이어 부르세요. 음정 점수는 매기지 않습니다.',
              'Choose any resolution and improvise without a pitch score.',
              '解決音は自由です。音程採点なしで歌えます。',
            )
          : tr(
              '유지음은 그대로 두고 두 코드를 듣습니다. A와 B에서 각각 어떤 역할로 들리는지 고르세요.',
              'Listen to a held note over both chords, then name its role in A and B.',
              '同じ音を2つのコードで聴き、AとBでの役割を選んでください。',
            )}
      </p>
      <div className="fields">
        <Num
          title={tr('유지음', 'Held pitch', '保持音') + ' ' + noteName(n)}
          value={n}
          set={(v) => {
            pitch(v)
            reset()
          }}
          min={42}
          max={80}
        />
        <Choose
          name="A"
          items={choicesFor}
          value={first}
          set={(v) => {
            one(v)
            reset()
          }}
        />
        <Choose
          name="B"
          items={choicesFor}
          value={second}
          set={(v) => {
            two(v)
            reset()
          }}
        />
        <Check
          title={tr('자유 즉흥', 'Free improvisation', '自由即興')}
          value={free}
          set={(v) => {
            improv(v)
            answer([])
          }}
        />
      </div>
      <button
        disabled={first === second}
        onClick={() => {
          const bed = joinAudio([audio(first), audio(second)])
          const drone = harmony([n], 4, s.prefs.a4)
          p.player.play('A → B', [bed.map((v, i) => v * 0.7 + drone[i] * 0.6)], p.r)
        }}
      >
        ▶ A → B · {noteName(n)}
      </button>
      {[first, second].map((symbol, i) => {
        const role = chordRole(n, symbol)
        return (
          <div className="tool-line" key={i}>
            <b>
              {i ? 'B' : 'A'} · {symbol}
            </b>
            <div className="tools">
              <button onClick={() => p.player.play(symbol, [blend(symbol)], p.r)}>▶ {symbol}</button>
              {roles.map((text, k) => (
                <button
                  key={k}
                  aria-pressed={choices[i] === text}
                  disabled={!heard.includes(symbol) || first === second}
                  onClick={() => {
                    const chosen = [...choices]
                    chosen[i] = text
                    answer(chosen)
                    add({
                      tag: symbol,
                      text,
                      values: [n, i, k, role.position, +free],
                      data: first + ' ' + second,
                      value: n,
                      take: undefined,
                    })
                  }}
                >
                  {text}
                </button>
              ))}
            </div>
            {choices[i] && (
              <>
                {!free && (
                  <small>
                    {role.core
                      ? tr('구성음', 'Chord tone', '構成音') +
                        ' · ' +
                        label(
                          ['근음|Root|根音', '3음|Third|第3音', '5음|Fifth|第5音', '7음|Seventh|第7音'][
                            role.position
                          ],
                        )
                      : tr(
                          '기본 코드 밖 · 해결 방향을 들어 보세요.',
                          'Outside core chord. Explore resolutions.',
                          '基本和音の外・解決を確認。',
                        )}
                  </small>
                )}
                <div className="tools">
                  {role.targets.slice(0, 4).map((x) => (
                    <button
                      key={x}
                      onClick={() => {
                        const bed = harmony(
                          chord(symbol).map((k) => k + 48),
                          3.5,
                          s.prefs.a4,
                        )
                        const song = harmonyExercise(n, x, s.prefs.a4, bed)
                        song.name = '♪ N081'
                        if (free) {
                          delete song.guide
                          delete song.lyrics
                        }
                        make(
                          p,
                          song,
                          {
                            tag: symbol,
                            text: choices[i],
                            values: [n, x, +free],
                            value: n,
                            data: first + ' ' + second,
                            link: logs.find(
                              (e) =>
                                e.values?.length === 5 &&
                                e.values[0] === n &&
                                e.values[4] === +free &&
                                e.tag === symbol &&
                                e.text === choices[i] &&
                                e.data === first + ' ' + second,
                            )?.id,
                          },
                          free ? { silentGuide: true, intent: '가창 표현' } : {},
                        )
                      }}
                    >
                      ● {noteName(n)} → {noteName(x)}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )
      })}
      <History p={p} rows={logs.slice(0, 10)} />
    </>
  )
}
function Hum(p: ToolProps) {
  const { s } = p,
    { c, b, logs, go, add } = context(p)
  const max = b.limits?.day === new Date().setHours(0, 0, 0, 0) ? Math.min(96, b.limits.top) : 96
  const latest = logs.find((x) => x.values?.length === 5 && x.values.every(Number.isFinite))?.values
  const [lo, lower] = useState(clamp(Math.round(latest?.[2] ?? b.comfort?.[0] ?? 55), 24, max)),
    [hi, upper] = useState(clamp(Math.round(latest?.[3] ?? b.comfort?.[1] ?? 64), lo, max))
  const [count, length] = useState(clamp(Math.round(latest?.[4] ?? 5), 1, 20)),
    [reduced, set] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const begin = () => {
    if (hi > max || lo > hi || s.waiting) return
    const song = s.song,
      profile = c.profile
    const round = new HummingRound([lo, hi], count, seed())
    p.player.stop()
    c.practice({ kind: '자유 연습', name: '♪ N082', duration: 0 }, s.prefs.bpm, true)
    c.humming = {
      round,
      reduced,
      finish: (observed) => {
        c.before?.()
        if (profile !== c.profile || s.song !== song) return
        if (observed)
          add({
            tag: noteName(lo) + ' – ' + noteName(hi),
            text: round.total.toFixed(1) + ' s · ' + tr('쉼', 'Pauses', '休み') + ' ' + round.rests,
            values: [round.total, round.rests, lo, hi, count],
            take: undefined,
          })
        queueMicrotask(() => {
          if (profile === c.profile && s.song === song && !s.mode && !s.modal) c.browse('N082', p.r)
        })
      },
    }
    s.play('listen')
  }
  return (
    <>
      <p>
        {tr(
          '마이크를 켜고 목표음에 0.45초간 허밍하세요. 조용할 때는 기다립니다. 시간과 쉼 횟수만 기록합니다.',
          'Enable your mic and hum near the target for 0.45 s. Silence pauses the game. Only time and rest counts are kept.',
          'マイクで目標音を0.45秒ハミング。無音で一時停止し、時間と休みだけを記録。',
        )}
      </p>
      <div className="fields">
        <Num
          title={tr('편한 최저음', 'Comfortable low', '楽な最低音') + ' ' + noteName(lo)}
          min={24}
          max={hi}
          value={lo}
          set={lower}
        />
        <Num
          title={tr('편한 최고음', 'Comfortable high', '楽な最高音') + ' ' + noteName(hi)}
          min={lo}
          max={max}
          value={hi}
          set={upper}
        />
        <Num title={tr('목표 수', 'Targets', '目標数')} min={1} max={20} value={count} set={length} />
        <Check title={tr('동작 줄이기', 'Reduce motion', '動きを減らす')} value={reduced} set={set} />
      </div>
      <div className="tools">
        <button
          onClick={() =>
            p.player.play(
              '♪',
              [joinAudio([harmony([lo], 0.6, s.prefs.a4), harmony([hi], 0.6, s.prefs.a4)], 0.15)],
              p.r,
            )
          }
        >
          ▶ {noteName(lo)} – {noteName(hi)}
        </button>
        <button className="primary" onClick={begin}>
          {tr('마이크로 시작', 'Start with microphone', 'マイクで開始')}
        </button>
        {go('J06')}
      </div>
      <History p={p} rows={logs.slice(0, 10)} />
    </>
  )
}
export default function Musical(p: ToolProps) {
  const Panel = (
    {
      N073: Ear,
      N074: Dictate,
      N075: SightTest,
      N076: Layers,
      N077: Drift,
      N078: Swing,
      N079: Tapping,
      N080: Tuning,
      N081: Roles,
      N082: Hum,
    } as Record<string, (p: ToolProps) => React.ReactNode>
  )[p.id]
  return <Panel {...p} />
}
