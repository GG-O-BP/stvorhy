import { read } from '../../history.ts'
import { useEffect, useState } from 'react'
import { SR, noteName, type Song, type Frame } from '../../audio/core.ts'
import { piano } from '../piano.ts'
import { meterDefault, pulseSong } from '../meter.ts'
import { leakage } from '../acoustics.ts'
import { groove } from '../groove.ts'
import { Check, Num, Field } from '../fields.tsx'
import { passages } from '../notes.ts'
import { context, Trace, History, Choose, signed, needVoice, type ToolProps } from './shared.tsx'
import { tr, label } from './catalog.ts'
import { record } from './Next.tsx'
import { joinAudio } from './audio.ts'
import { degreeName, degrees, leading, harmony, attacks, beatOffsets } from './music.ts'
function Rhythm(p: ToolProps) {
  const { s, id } = p,
    { c, voice, take, song, logs, listen } = context(p)
  const [gap, length] = useState(3),
    [start, from] = useState(4),
    [bpm, speed] = useState(s.prefs.bpm)
  const quiet = id === 'G05'
  const [taps, tap] = useState<number[]>([])
  const parts = ['박수|Clap|手拍子', '말|Speak|話す', '가창|Sing|歌']
  const [summary, display] = useState<{ tag: string; values: (number | undefined)[] }[]>([])
  useEffect(() => {
    let live = true
    async function compare() {
      if (quiet) return
      const rows: typeof summary = []
      for (const part of parts) {
        const sample = logs.find((e) => part.split('|').includes(e.tag) && e.values?.[0] === bpm && e.take)
        const row = c.records.find((v) => v.id === sample?.take)
        if (!row?.conditions) continue
        const data = await read(row.id)
        if (!live) return
        const t = data?.student,
          beat = 60 / bpm
        if (t && data.backing) {
          rows.push({
            tag: label(part),
            values:
              row.conditions.checked && !leakage(t, data.backing, row.offset ?? 0)
                ? beatOffsets(
                    attacks(t, row.conditions.gate),
                    Array.from({ length: 8 }, (_, j) => j * beat),
                    beat,
                  )
                : [],
          })
        }
      }
      if (live) display(rows)
    }
    void compare().catch(s.error)
    return () => {
      live = false
    }
  }, [bpm, c.book.entries, s.records])
  const begin = (tag: string) => {
    const pulse = { ...meterDefault, bpm, group: '4', bars: quiet ? 4 : 2, divide: 1 }
    const drill = pulseSong(pulse),
      beat = 60 / bpm
    if (quiet) {
      drill.backing!.fill(0, Math.round(start * beat * SR), Math.round((start + gap) * beat * SR))
      drill.uid += '-' + start + '-' + gap
    }
    c.practice(drill, bpm)
    record(p, { tag, values: [bpm, quiet ? start : 0, quiet ? gap : 0] }, { intent: '리듬만' })
  }
  const latest = logs.find((e) => e.take === take?.id)
  const [rate, offset, len] = latest?.values ?? [bpm, start, gap],
    period = 60 / rate
  const targets = Array.from({ length: quiet ? 16 : 8 }, (_, i) => i * period)
  const beats =
    voice && latest ? beatOffsets(attacks(voice, take?.conditions?.gate ?? -55), targets, period) : []
  const supported =
    !!take?.conditions?.checked && voice && song.backing && !leakage(voice, song.backing, s.offset)
  return (
    <>
      <div className="fields">
        <Num title="BPM" value={bpm} set={speed} min={40} max={220} />
        {quiet && (
          <>
            <Num
              title={tr('무음 전 박', 'Beats before gap', '休止前の拍')}
              value={start}
              min={1}
              max={13 - gap}
              set={from}
            />
            <Num
              title={tr('무음 길이', 'Silent beats', '無音の拍')}
              min={1}
              max={13 - start}
              value={gap}
              set={length}
            />
          </>
        )}
      </div>
      <div className="tools">
        {(quiet ? ['재진입|Return|再開'] : parts).map((v) => (
          <button key={v} onClick={() => begin(label(v))}>
            ● {label(v)}
          </button>
        ))}
      </div>
      {!quiet && (
        <div className="tools">
          <button
            onPointerDown={() => tap([...taps, performance.now() / 1000])}
            onKeyDown={(e) => {
              if (e.code === 'Space' && !e.repeat) tap([...taps, performance.now() / 1000])
            }}
          >
            TAP {taps.length}/8
          </button>
          <button onClick={() => tap([])}>↶</button>
          {taps.slice(1, 8).map((t, i) => (
            <small key={i}>{signed(1000 * (t - taps[i] - 60 / bpm), ' ms')}</small>
          ))}
        </div>
      )}
      {!quiet && summary.length > 0 && (
        <>
          <h4>
            {tr('같은 빠르기에서 최근 시작 시각', 'Latest onsets at this tempo', '同じ速度の直近の入り')} · ms
          </h4>
          {summary.map((row) => (
            <div key={row.tag} className="tool-line">
              <strong>{row.tag}</strong>
              {row.values.length
                ? row.values.map((v) => signed(v)).join('　')
                : tr('지연 또는 누음 확인 필요', 'Check latency or bleed', '遅延・音漏れを確認')}
            </div>
          ))}
        </>
      )}
      {latest && (
        <>
          <p>
            {supported
              ? quiet
                ? tr('복귀 첫 박 · 이후', 'First return · following', '復帰の一拍・以降')
                : 'Δ ms'
              : tr(
                  '지연 미확인 또는 클릭 누음 · 시간 판정 보류',
                  'Unverified delay or click bleed · timing held',
                  '遅延未確認またはクリック混入・保留',
                )}
          </p>
          {supported &&
            beats.slice(quiet ? offset + len : 0).map((v, i) => <span key={i}>{signed(v, ' ms')}　</span>)}
          {listen(voice)}
        </>
      )}
      <History p={p}>
        {(e) => {
          const t = c.records.find((k) => k.id === e.take)
          return (
            <button
              disabled={!t}
              onClick={async () => {
                if (t) {
                  await s.recall(t)
                  c.browse(id)
                }
              }}
            >
              {tr('시작 분포 보기', 'Show onsets', '入りを見る')}
            </button>
          )
        }}
      </History>
    </>
  )
}
export function Music(p: ToolProps) {
  const { s, r, id, player } = p,
    { c, b, guide, voice, add, logs, listen } = context(p)
  const [root, set] = useState(b.tonic ?? 60),
    [pick, select] = useState(0),
    [degree, next] = useState(() => Math.floor(Math.random() * 7)),
    [answer, choose] = useState(-1)
  const [page, turnPage] = useState(0)
  const [reference, setReference] = useState<{ frames: Frame[]; name: string }>()
  const [text, write] = useState(id === 'G08' ? '' : (b.progression ?? 'C Am F G')),
    [duration, change] = useState(0.5),
    [notes, append] = useState<number[][]>([]),
    [free, allow] = useState(true)
  const [question] = useState(() =>
    Array.from({ length: 4 }, () => [degrees[Math.floor(Math.random() * 7)], Math.random() < 0.5 ? 0.5 : 1]),
  )
  const bpm = s.prefs.bpm,
    beat = 60 / bpm,
    a = s.prefs.a4
  const rootField = (
    <Num
      title={tr('으뜸음', 'Tonic', '主音') + ' · ' + noteName(root)}
      value={root}
      set={(v) => {
        set(v)
        c.update({ tonic: v })
      }}
      min={36}
      max={84}
    />
  )
  function score(seq: number[][], name: string) {
    let at = 0.25
    const tones = seq.map(([n, len]) => {
      const start = at
      at += len * beat
      return { start, end: at, note: n + root }
    })
    return piano(tones, name, a)
  }
  const start = (drill: Song, tag: string, improv = false) => {
    c.practice(drill, bpm)
    record(
      p,
      id === 'G08'
        ? { tag: '♪', text, values: [root, duration], author: b.teacher ? 'teacher' : 'self' }
        : { tag, values: [root] },
      { intent: improv ? '기준음과 프레이즈' : '따라 부르기' },
    )
  }
  if (id === 'G04' || id === 'G05') return <Rhythm {...p} />
  if (id === 'G01') {
    let path: ReturnType<typeof leading> = []
    const all = text.trim().split(/\s+/)
    const names = all.slice(page * 16, page * 16 + 16)
    try {
      if (names.length <= 16) path = leading(names, root, pick)
    } catch {}
    return (
      <>
        {rootField}
        <Field
          title={tr('코드 진행', 'Chords', 'コード進行')}
          value={text}
          set={(v) => {
            write(v)
            turnPage(0)
          }}
        />
        {all.length > 16 && (
          <div className="tools">
            {Array.from({ length: Math.ceil(all.length / 16) }, (_, i) => (
              <button key={i} aria-pressed={page === i} onClick={() => turnPage(i)}>
                {i * 16 + 1}–{Math.min(i * 16 + 16, all.length)}
              </button>
            ))}
          </div>
        )}
        <div className="tools">
          {[1, 3, 5].map((k, i) => (
            <button key={i} aria-pressed={pick === i} onClick={() => select(i)}>
              {k}
            </button>
          ))}
        </div>
        {path.map((v, i) => (
          <button key={i} onClick={() => void c.tones([v.n])}>
            {v.symbol} · {noteName(v.n)} ({1 + v.index * 2})
          </button>
        ))}
        <Check
          title={tr('즉흥 · 음정 감점 끄기', 'Improvisation · no pitch score', '即興・採点なし')}
          value={free}
          set={allow}
        />
        <button
          disabled={!path.length}
          onClick={() => {
            const band = groove(
              { text: names.join(' '), bpm, pattern: [1, 0, 1, 0, 1, 0, 1, 0], swing: 50, late: 0, root },
              a,
            )
            const song = piano(
              path.map((v, i) => ({
                note: v.n,
                start: 0.3 + 4 * i * beat,
                end: 0.3 + 4 * (i + 1) * beat,
                text: v.symbol + ' ' + (v.index * 2 + 1),
              })),
              text,
              a,
            )
            song.backing = band.backing
            start(song, text, free)
          }}
        >
          ● {tr('가까운 음으로 연결', 'Nearest tone', '近い音へ')}
        </button>
      </>
    )
  }
  if (id === 'G02') {
    const cadence = [[0, 4, 7], [5, 9, 12], [7, 11, 14], [0, 4, 7], [degrees[degree]]]
    return (
      <>
        {rootField}
        <button
          onClick={() =>
            player.play(
              '♪',
              [
                joinAudio(
                  cadence.map((ns) =>
                    harmony(
                      ns.map((n) => n + root),
                      0.55,
                      a,
                    ),
                  ),
                  0.08,
                ),
              ],
              r,
            )
          }
        >
          ▶ I · IV · V · I · ?
        </button>
        <div className="tools">
          {degrees.map((_, i) => (
            <button
              key={i}
              disabled={answer >= 0}
              onClick={() => {
                choose(i)
                add({ tag: '♪', text: i + 1 + ' → ' + (degree + 1), values: [root, i, degree] })
              }}
            >
              {i + 1}
            </button>
          ))}
        </div>
        {answer >= 0 && (
          <>
            <strong>
              {answer + 1} → {degree + 1}
            </strong>
            <button
              onClick={() =>
                start(
                  score(
                    [
                      [degrees[degree], 2],
                      [0, 2],
                    ],
                    '♪ → 1',
                  ),
                  '● ' + (degree + 1),
                )
              }
            >
              ● {degree + 1} → 1
            </button>
          </>
        )}
        <button
          onClick={() => {
            next(Math.floor(Math.random() * 7))
            choose(-1)
          }}
        >
          ↻
        </button>
        <History p={p} />
      </>
    )
  }
  if (id === 'G03') {
    const notes = passages(guide?.frames ?? [], r)
    return (
      <>
        {rootField}
        <Choose
          name={tr('표시', 'Show', '表示')}
          value={String(b.solfege ?? 0)}
          set={(v) => c.update({ solfege: +v })}
          items={[
            ['0', 'C D E'],
            ['1', 'Do Re Mi'],
            ['2', '1 2 3'],
          ]}
        />
        <div className="tools">
          {Array.from({ length: 12 }, (_, i) => (
            <button key={i} onClick={() => void c.tones([root + i])}>
              {degreeName(root + i, root, 1)} · {degreeName(root + i, root, 2)}
            </button>
          ))}
        </div>
        {notes.map((n) => (
          <button key={n.start} onClick={() => void c.tones([n.pitch])}>
            {noteName(n.pitch)} · {degreeName(n.pitch, root, 1)} · {degreeName(n.pitch, root, 2)}
          </button>
        ))}
      </>
    )
  }
  if (id === 'G06') {
    const song = score(question, '?')
    return (
      <>
        {rootField}
        <button onClick={() => player.play('♪ ?', [song.guide!.samples], r)}>▶ ?</button>
        <div className="tools">
          {[0.25, 0.5, 1, 1.5].map((v) => (
            <button key={v} aria-pressed={duration === v} onClick={() => change(v)}>
              ♩ × {v}
            </button>
          ))}
        </div>
        <div className="tools">
          {degrees.map((n) => (
            <button
              key={n}
              disabled={notes.length >= 4}
              onClick={() => {
                append([...notes, [n, duration]])
                void c.tones([n + root])
              }}
            >
              {noteName(n + root)}
            </button>
          ))}
          <button onClick={() => append(notes.slice(0, -1))}>↶</button>
        </div>
        <p>{notes.map(([n, d]) => noteName(root + n) + ' ×' + d).join(' · ')}</p>
        {notes.length === 4 && (
          <>
            <p>{question.map(([n, d]) => noteName(root + n) + ' ×' + d).join(' · ')}</p>
            <button
              onClick={() => {
                add({
                  tag: '✎',
                  values: [root, ...question.flat(), ...notes.flat()],
                  text: JSON.stringify(notes),
                })
                start(score([...notes, ...question], 'A → B'), '● A → B')
              }}
            >
              ● A → B
            </button>
          </>
        )}
        <History p={p} />
      </>
    )
  }
  if (id === 'G07') {
    const duos = [4, 7],
      shift = 12 * Math.log2([5 / 4, 3 / 2][pick])
    return (
      <>
        {rootField}
        <p>
          {tr(
            '고정 피아노는 평균율입니다. 두 성부의 합성 예시를 비교하세요.',
            'Piano uses equal temperament. Compare synthetic dyads.',
            '固定ピアノは平均律。合成した二声を比較。',
          )}
        </p>
        <div className="tools">
          {[3, 5].map((v, i) => (
            <button key={i} aria-pressed={i === pick} onClick={() => select(i)}>
              {v}
            </button>
          ))}
        </div>
        {[duos[pick], shift].map((n, i) => (
          <button key={i} onClick={() => player.play(String(i + 1), [harmony([root, root + n], 3, a)], r)}>
            {i ? tr('순정률', 'Just', '純正律') : tr('평균율', 'Equal', '平均律')} ·{' '}
            {signed(100 * (n - duos[pick]), ' ct')}
          </button>
        ))}
      </>
    )
  }
  return (
    <>
      {rootField}
      <Field
        title={tr('허용 음과 장식음', 'Allowed tones and ornaments', '許容音と装飾音')}
        value={text}
        set={write}
      />
      <Num
        title={tr('주기 (박)', 'Cycle beats', '周期 (拍)')}
        value={duration}
        min={0.5}
        max={16}
        step={0.5}
        set={change}
      />
      {reference && <button onClick={() => setReference(undefined)}>A · {reference.name} ×</button>}
      {voice ? (
        <Trace
          r={r}
          lines={[
            reference?.frames.map((f) => ({ ...f, t: f.t + r[0] })) ?? s.comparison?.frames ?? guide?.frames,
            voice.frames,
          ]}
        />
      ) : (
        needVoice()
      )}
      <button
        disabled={!s.current}
        onClick={() =>
          add({ text, values: [root, duration], tag: '♪', author: b.teacher ? 'teacher' : 'self' })
        }
      >
        + {tr('현재 구간 저장', 'Save segment', '区間を保存')}
      </button>
      <button
        onClick={() => {
          const seconds = duration * beat * 4
          start(
            { kind: '탄푸라', name: text, duration: seconds, backing: harmony([root], seconds, a) },
            text,
            true,
          )
        }}
      >
        ● {noteName(root)}
      </button>
      {logs.map((e) => {
        const t = c.records.find((v) => v.id === e.take)
        return (
          <div className="tool-line" key={e.id}>
            {e.author === 'teacher' && tr('강사 시범 · ', 'Teacher · ', '講師 ・ ')}
            {e.values?.length ? noteName(e.values[0]) + ' · ' : ''}
            {e.text || e.tag} · {new Date(e.at).toLocaleString()}
            {listen(t, e.range)}
            {t && (
              <button
                onClick={() =>
                  void read(t.id)
                    .then((song) => {
                      const frames = song?.student?.frames
                        .filter((f) => f.t >= e.range[0] && f.t <= e.range[1])
                        .map((f) => ({ ...f, t: f.t - e.range[0] }))
                      if (!frames?.some((f) => f.hz > 0))
                        return s.notify(
                          tr(
                            '피치가 있는 구간을 선택하세요.',
                            'Choose a segment with pitch.',
                            '音程のある区間を選択してください。',
                          ),
                        )
                      setReference({ frames, name: e.text || new Date(e.at).toLocaleString() })
                      if (e.values?.length === 2) {
                        set(e.values[0])
                        change(e.values[1])
                        write(e.text)
                      }
                    })
                    .catch(s.error)
                }
              >
                {tr('시범선으로 겹치기', 'Overlay reference', '見本に重ねる')}
              </button>
            )}
          </div>
        )
      })}
    </>
  )
}
