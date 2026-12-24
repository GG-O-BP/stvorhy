import { drawSheet } from '../next/scoreImage.ts'
import { useState, useRef } from 'react'
import { SR, noteName, type Song } from '../../audio/core.ts'
import { installed } from '../../audio/installed.generated.ts'
import { mono } from '../../audio/io.ts'
import { putAsset, readAsset } from '../../history.ts'
import { transposeProgression } from './music.ts'
import { chord } from '../groove.ts'
import { combine } from '../ensemble.ts'
import { passages } from '../notes.ts'
import { Check, Num, Field } from '../fields.tsx'
import { ScoreFiles } from '../notation.tsx'
import { ScoreEditor } from '../ScoreEditor.tsx'
import { type Sheet, checkScore } from '../score.ts'
import { context, span, Trace, needVoice, needGuide, type ToolProps } from './shared.tsx'
import { tr, label } from './catalog.ts'
import { chords, realign, draftScore, staffDraft, type Anchor } from './arrange.ts'
import type { Setting } from '../book.ts'
import { amend } from './log.ts'
export function applyMix(
  p: ToolProps,
  backing: Float32Array,
  offset: number,
  lead = p.s.mix.guide,
  uid?: string,
) {
  const { s } = p,
    { song, c } = context(p)
  const saved = {
    key: c.key,
    tempo: c.tempo,
    bed: c.backingKey,
    mix: { ...s.mix, guide: lead, backing: 0.85 },
  }
  c.practice(
    {
      ...song,
      uid: uid ?? song.uid,
      student: undefined,
      backing,
      backingVocals: undefined,
      reference: undefined,
    },
    s.prefs.bpm,
    true,
  )
  s.baseKey = saved.key
  s.baseBackingKey = saved.bed
  s.baseTempo = saved.tempo
  s.mix = saved.mix
  s.offset = offset
  if (s.duration >= p.r[1] && p.r[1] > p.r[0]) s.setLoop(p.r, true)
}
function Mixer(p: ToolProps) {
  const { s, id } = p,
    { c, song, here, add, go } = context(p)
  const [lead, adjust] = useState(s.mix.guide),
    [bed, set] = useState(1),
    [bg, vocals] = useState(1),
    [name, write] = useState('')
  const source = song.backing,
    choir = song.backingVocals,
    profile = c.profile
  const separated = id === 'H02'
  const ready =
    choir &&
    source &&
    source.length === choir.length &&
    s.tempo === 1 &&
    !s.backingKey &&
    !s.raw?.cents &&
    (!s.raw?.rate || s.raw.rate === 1)
  const inputs = here.filter((e) => e.media && e.tempo === c.tempo && e.key === c.backingKey)
  const apply = async () => {
    const channels = await Promise.all(
      inputs.map(async (e) => ({
        samples: await readAsset<Float32Array>(profile, e.media!),
        start: e.values?.[0] ?? 0,
        gain: e.value ?? 1,
      })),
    )
    if (profile !== c.profile || s.song !== song) return
    if (source) channels.push({ samples: source, start: s.offset, gain: bed })
    if (ready) channels.push({ samples: choir, start: s.offset, gain: bg - bed })
    applyMix(p, combine(channels, song.duration), 0, lead)
  }
  const input = async (file: File) => {
    const x = await mono(file, new AbortController().signal)
    if (profile !== c.profile || s.song !== song) return
    const media = crypto.randomUUID()
    await putAsset(profile, media, x)
    if (profile === c.profile && s.song === song)
      add({ media, text: name || file.name, value: 1, values: [0], key: c.backingKey })
  }
  return (
    <>
      <p>
        {separated
          ? ready
            ? 'Duality · KARA 2'
            : installed.has('duality')
              ? tr(
                  '이 버전에 분리된 백보컬이 없습니다. 원키·원속도 또는 파일을 사용하세요.',
                  'No isolated chorus at these settings. Use original speed/key or import.',
                  '分離コーラスなし。原速・原キーかファイルを使用。',
                )
              : tr(
                  'Duality 미설치 · 별도 백보컬 파일을 선택하세요.',
                  'Duality unavailable. Import backing vocals.',
                  'Dualityなし。コーラス音源を選択。',
                )
          : tr(
              '현재 키와 속도의 악기 파일을 선택하세요. 시작 시각은 원곡 기준입니다.',
              'Import stems at this key and speed. Start is relative to song zero.',
              '現在のキーと速度の音源を同じ時間軸に配置。',
            )}
      </p>
      <div className="fields">
        <Num title={tr('리드', 'Lead', 'リード')} min={0} max={1} step={0.05} value={lead} set={adjust} />
        <Num title={tr('반주', 'Backing', '伴奏')} min={0} max={1} step={0.05} value={bed} set={set} />
        {ready && (
          <Num
            title={tr('코러스', 'Chorus', 'コーラス')}
            min={0}
            max={1}
            step={0.05}
            value={bg}
            set={vocals}
          />
        )}
      </div>
      <Field title={tr('파트 이름', 'Part name', 'パート名')} value={name} set={write} />
      <input
        type="file"
        accept="audio/*"
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) void input(file).catch(s.error)
        }}
      />
      {inputs.map((e) => (
        <div key={e.id} className="fields">
          <Num
            title={e.text}
            min={0}
            max={1}
            step={0.05}
            value={e.value ?? 1}
            set={(value) => amend(s, e, { value })}
          />
          <Num
            title="Δ s"
            min={-s.duration}
            max={s.duration}
            step={0.01}
            value={e.values?.[0] ?? 0}
            set={(n) => amend(s, e, { values: [n] })}
          />
          <button onClick={() => amend(s, e, { value: e.value === 0 ? 1 : 0 })}>
            {e.value === 0 ? tr('켜기', 'On', 'オン') : tr('끄기', 'Mute', 'オフ')}
          </button>
        </div>
      ))}
      <button
        disabled={!song.duration || (!source && !inputs.length)}
        onClick={() => void apply().catch(s.error)}
      >
        {tr('이 믹스로 연습', 'Practice with mix', 'このミックスで練習')}
      </button>
      {!!inputs.length && go('L04')}
      {go(separated ? 'N095' : 'N094')}
    </>
  )
}
function Scan(p: ToolProps) {
  const [part, set] = useState<Sheet>(),
    [page, choose] = useState(1),
    [status, show] = useState(''),
    canvas = useRef<HTMLCanvasElement>(null)
  const run = async (file: File) => {
    const el = canvas.current!,
      ctx = el.getContext('2d', { willReadFrequently: true })!
    show('…')
    set(undefined)
    await drawSheet(el, file, page)
    const parts = staffDraft(ctx.getImageData(0, 0, el.width, el.height).data, el.width, el.height)
    for (const notes of parts)
      for (const n of notes) {
        ctx.strokeStyle = '#dc4323'
        ctx.lineWidth = 2
        ctx.strokeRect(n.x - 8, n.y - 7, 16, 14)
      }
    show(
      parts.length
        ? tr('음표 후보 · 빨간 칸을 확인하세요.', 'Review red note candidates.', '赤枠の候補を確認。')
        : tr(
            '오선을 찾지 못했습니다. 아래 PDF 필기나 MusicXML을 사용하세요.',
            'No staff found. Use PDF notes or MusicXML.',
            '五線が見つかりません。PDF注記かMusicXMLを使用。',
          ),
    )
    if (parts.length)
      set(
        checkScore({
          meter: [4, 4],
          tempo: [{ at: 0, bpm: p.s.prefs.bpm }],
          selected: 0,
          title: file.name,
          parts: parts.slice(0, 64).map((v, i) => ({
            name: '#' + (i + 1),
            gain: 0.5,
            notes: v.map((n, j) => ({ note: n.note, start: j, end: j + 1 })),
          })),
        }),
      )
  }
  return (
    <>
      <p>
        {tr(
          '수평인 높은음자리표 한 단씩 탐색합니다. 길이는 임시로 한 박입니다. 음자리·변화표·마디와 성부를 확인하세요. 복잡한 악보는 아래에서 MusicXML 파일로 여세요.',
          'Straight treble staves only. Verify placeholder beats, accidentals and parts. For complex scores, open a MusicXML file below.',
          '水平なト音記号の五線のみ。仮の一拍と臨時記号・声部を確認。複雑な楽譜は下でMusicXMLファイルを開いてください。',
        )}
      </p>
      {context(p).go('N098')}
      <Num title={tr('PDF 쪽', 'PDF page', 'PDFページ')} min={1} max={500} value={page} set={choose} />
      <input
        type="file"
        accept="image/*,.pdf"
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file)
            void run(file).catch((error) => {
              show('—')
              p.s.error(error)
            })
          e.target.value = ''
        }}
      />
      <p>{status}</p>
      <canvas ref={canvas} style={{ width: '100%', height: 'auto' }} height={1} />
      {part && <ScoreEditor initial={part} keep={set} s={p.s} />}
      <ScoreFiles s={p.s} />
    </>
  )
}
function Anchors(p: ToolProps) {
  const { s } = p,
    source = s.song.backing,
    d = s.duration
  const [points, set] = useState<Anchor[]>([
      { bar: 0, audio: 0 },
      { bar: d, audio: source ? source.length / SR : d },
    ]),
    [busy, wait] = useState(false)
  if (!source) return needGuide()
  const patch = (i: number, props: Partial<Anchor>) =>
    set(points.map((a, j) => (i === j ? { ...a, ...props } : a)))
  const apply = async () => {
    wait(true)
    try {
      const data = await realign(source, points, d)
      if (s.modal === 'coach' && s.coach.tool === p.id && s.song.backing === source) applyMix(p, data, 0)
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <p>
        {tr(
          '곡 시각과 반주 시각을 쌍으로 적으세요. 건너뛰면 다음 지점까지 비웁니다. 원곡 복귀로 기존 정렬을 되돌립니다.',
          'Pair song and backing times. Skip leaves a gap to the next point. Return restores the original.',
          '曲と伴奏の時刻を対応。スキップは次の点まで空白。復帰で元の配置に戻ります。',
        )}
      </p>
      <div className="tools">
        {context(p).go('N096')}
        {context(p).go('N097')}
      </div>
      {points.map((a, i) => (
        <div className="fields" key={i}>
          <Num
            title={tr('곡 (초)', 'Song (s)', '曲 (秒)')}
            value={a.bar}
            min={0}
            max={d}
            step={0.01}
            set={(bar) => patch(i, { bar })}
          />
          <Num
            title={tr('반주 (초)', 'Backing (s)', '伴奏 (秒)')}
            value={a.audio}
            min={0}
            max={source.length / SR}
            step={0.01}
            set={(audio) => patch(i, { audio })}
          />
          <Check
            title={tr('건너뛰기', 'Skip', 'スキップ')}
            value={!!a.skip}
            set={(skip) => patch(i, { skip })}
          />
          <button disabled={points.length <= 2} onClick={() => set(points.filter((_, j) => j !== i))}>
            ×
          </button>
        </div>
      ))}
      <div className="tools">
        <button
          onClick={() => {
            const t = p.r[0] || d / 2
            set([...points, { bar: t, audio: Math.max(0, t - s.offset) }].sort((a, b) => a.bar - b.bar))
          }}
        >
          + {tr('대응점', 'Anchor', '対応点')}
        </button>
        <button disabled={busy} onClick={() => void apply().catch(s.error)}>
          {busy ? '…' : tr('연습본 만들기', 'Make practice copy', '練習版を作成')}
        </button>
      </div>
    </>
  )
}
type Version = { song: Song; setting: Setting }
export function Arrange(p: ToolProps) {
  const { s, r, id } = p,
    { song, c, guide, voice, go, here, add } = context(p)
  const [draft, set] = useState<ReturnType<typeof chords>>([]),
    [names, choose] = useState<string[]>([]),
    [name, write] = useState(''),
    [options, edit] = useState([true, true, true, true]),
    [grid, change] = useState(0.25),
    [sheet, update] = useState<Sheet>()
  const bpm = s.prefs.bpm
  if (id === 'H02' || id === 'H03') return <Mixer {...p} />
  if (id === 'H05') return <Scan {...p} />
  if (id === 'H06') return <Anchors {...p} />
  if (id === 'H01') {
    const backing = song.backing
    if (!backing) return needGuide()
    return (
      <>
        <p>
          {tr(
            '장·단 3화음 초안 · 전조와 물음표는 듣고 확정하세요.',
            'Major/minor draft. Check key changes and uncertain beats.',
            '長短三和音の候補。転調と不確実な拍を確認。',
          )}
        </p>
        {context(p).go('N093')}
        {here
          .filter((v) => v.values?.length)
          .map((v) => {
            let text = ''
            try {
              text = transposeProgression(v.text, c.backingKey - v.key)
            } catch {
              return null
            }
            return (
              <div key={v.id} className="tool-line">
                {text}
                <button
                  onClick={() => {
                    c.update({ progression: text })
                    c.browse('G01')
                  }}
                >
                  ♪ {tr('이 코드로 연습', 'Practice these chords', 'このコードで練習')}
                </button>
              </div>
            )
          })}
        <button
          onClick={() => {
            const result = chords(backing, r, bpm, s.offset)
            set(result)
            choose(result.map((x) => (x.uncertain ? '' : x.options[0])))
          }}
        >
          {tr('코드 찾기', 'Detect chords', 'コードを推定')}
        </button>
        {draft.map((v, i) => (
          <div className="tool-line" key={v.t}>
            <b>
              {v.t.toFixed(2)}s · {names[i] || '?'}
            </b>
            <div className="tools">
              {v.options.map((k) => (
                <button
                  key={k}
                  aria-pressed={names[i] === k}
                  onClick={() => {
                    void c.tones(
                      chord(k).map((n) => 60 + n),
                      true,
                    )
                    choose(names.map((n, j) => (j === i ? k : n)))
                  }}
                >
                  {k}
                </button>
              ))}
            </div>
            <Field
              title={tr('수정', 'Edit', '修正')}
              value={names[i] ?? ''}
              set={(k) => choose(names.map((n, j) => (j === i ? k : n)))}
            />
          </div>
        ))}
        <button
          disabled={!names.length || names.some((x) => !x)}
          onClick={() => {
            try {
              names.forEach(chord)
              c.update({ progression: names.join(' ') })
              add({ text: names.join(' '), values: draft.map((x) => x.t), key: c.backingKey })
              c.browse('G01')
            } catch (e) {
              s.error(e)
            }
          }}
        >
          {tr('코드톤 연습', 'Chord tones', 'コードトーン')}
        </button>
      </>
    )
  }
  if (id === 'H04') {
    if (!voice) return needVoice()
    return (
      <>
        <Trace lines={[undefined, voice.frames]} r={r} />
        <Num
          title={tr('최소 박', 'Beat grid', '拍の単位')}
          min={0.125}
          max={1}
          step={0.125}
          value={grid}
          set={change}
        />
        {[
          '쉼|Rests|休符',
          '같은 음 붙이기|Tie repeats|タイ',
          '꾸밈음|Grace notes|装飾音',
          '굴곡 메모|Contour notes|変化メモ',
        ].map((v, i) => (
          <Check
            key={v}
            title={label(v)}
            value={options[i]}
            set={(enabled) => edit(options.map((n, j) => (j === i ? enabled : n)))}
          />
        ))}
        <button
          onClick={() => {
            try {
              update(
                checkScore(draftScore(voice, r, bpm, grid, options[0], options[1], options[2], options[3])),
              )
            } catch (e) {
              s.error(e)
            }
          }}
        >
          {tr('악보 초안', 'Draft score', '楽譜の下書き')}
        </button>
        {sheet && <ScoreEditor initial={sheet} s={s} keep={update} />}
      </>
    )
  }
  if (id === 'H07') {
    if (!guide) return needGuide()
    const beat = 60 / bpm,
      notes = passages(guide.frames, [0, s.duration])
    return (
      <>
        <p>
          {tr(
            '긴 쉼 뒤의 진입만 표시합니다. 실전에서는 직접 넘기지 않는 한 계속 재생합니다.',
            'Long rests only. Performance continues unless explicitly skipped.',
            '長い休みの後だけを表示。本番中は手動で移動。',
          )}
        </p>
        {go('N100')}
        {notes
          .filter((n, i) => !i || n.start - notes[i - 1].end >= 4 * beat)
          .map((v) => (
            <div className="tool-line" key={v.start}>
              <strong>
                {noteName(v.pitch)} · {song.lyrics?.cues.find((x) => x.t >= v.start - 0.1)?.text}{' '}
                {v.start.toFixed(2)}s
              </strong>
              <div className="tools">
                <button onClick={() => c.tones([v.pitch])}>♪</button>
                {[4, 8].map((k) => (
                  <button
                    key={k}
                    onClick={() => {
                      s.setLoop(undefined)
                      s.seek(Math.max(0, v.start - beat * k))
                      s.open(null)
                    }}
                  >
                    −{k} ♩
                  </button>
                ))}
              </div>
            </div>
          ))}
      </>
    )
  }
  const version = async () => {
    const media = crypto.randomUUID(),
      profile = c.profile
    await putAsset(profile, media, {
      song: { ...song, student: undefined },
      setting: { ...c.setting, range: r },
    })
    if (profile === c.profile && song === s.song)
      add({
        media,
        text: name || song.name,
        tag: song.bedName ?? '',
        data: JSON.stringify(song.lyrics?.cues.map((x) => [x.text, x.diction])),
      })
  }
  const load = async (media: string) => {
    const profile = c.profile,
      data = await readAsset<Version>(profile, media)
    if (profile !== c.profile || !data) return
    c.practice(data.song, data.setting.bpm, true)
    s.baseKey = data.setting.key
    s.baseBackingKey = data.setting.backingKey ?? s.baseKey
    s.baseTempo = data.setting.tempo
    await c.loadSetting(data.setting)
  }
  return (
    <>
      <Field title={tr('버전 이름', 'Version', '版の名前')} value={name} set={write} />
      <button disabled={!song.uid} onClick={() => void version().catch(s.error)}>
        + {tr('현재 버전 보관', 'Save version', '現在の版を保存')}
      </button>
      {here.map((e) => (
        <div key={e.id} className="tool-line">
          <strong>
            {e.text} · {e.tag} · {span(e.range)}
          </strong>
          {e.key} · {e.tempo}× ·{' '}
          {e.data === JSON.stringify(song.lyrics?.cues.map((x) => [x.text, x.diction])) ? '=' : '≠'} ♫
          <button onClick={() => void load(e.media!).catch(s.error)}>
            {tr('이 버전으로 연습', 'Practice version', 'この版で練習')}
          </button>
        </div>
      ))}
      {go('N101')}
      {go('N102')}
      {go('K01')}
    </>
  )
}
