import { useMemo, useState } from 'react'
import { type Segment, type Track, noteName, SR, step } from '../../audio/core.ts'
import { Check } from '../fields.tsx'
import { excerpt } from '../listening.ts'
import type { Tone } from '../piano.ts'
import { joinAudio } from '../tools/audio.ts'
import { label, tr } from '../tools/catalog.ts'
import { signed, type ToolProps } from '../tools/shared.tsx'
import {
  describeVoice,
  edgeWindow,
  listenFor,
  retryNote,
  type Features,
  type Sample,
} from './voiceEvidence.ts'
import { issueText } from './VoiceTarget.tsx'
import { Plot } from './UI.tsx'
import { direction, palette } from './voicePalette.ts'
import type { Stage, Target } from './voiceFocus.ts'

function SpeechPlot({ goal, take, side }: { goal: Features; take: Features; side: string }) {
  const lines = [goal.contour, take.contour]
  const limit = Math.ceil(Math.max(2, ...lines.flatMap((line) => line.map(({ y }) => Math.abs(y)))))
  const legend = tr(
    `억양 · 목표 실선, ${side} 점선`,
    `Inflection · solid target, dashed ${side}`,
    `抑揚・実線はお手本、破線は${side}`,
  )
  const end = Math.max(goal.seconds, take.seconds).toFixed(2)
  return (
    <div className="cv-contour">
      <b>{legend}</b>
      <Plot
        lines={lines}
        range={[0, Math.max(goal.seconds, take.seconds)]}
        bounds={[-limit, limit]}
        gap={step * 1.5}
        description={legend}
      />
      <small>
        {tr(
          `첫 유성음부터 ${end}초까지, 각자 중앙 높이에서 몇 반음 움직였는지 보여 줍니다. 단어 위치는 서로 다를 수 있어요.`,
          `Semitones from each median over ${end} s from the first voiced sound. Words may occur at different times.`,
          `最初の有声音から${end}秒間の半音の変化。各録音の高さの中央値を基準にしています。言葉の位置は異なることがあります。`,
        )}
      </small>
    </div>
  )
}

function measurements(v?: Features) {
  return v
    ? [
        Math.round(v.pitch),
        v.span.toFixed(1),
        v.center ? Math.round(v.center) : '—',
        v.level.toFixed(1),
        signed(v.onset),
        signed(v.end),
        v.seconds.toFixed(2),
      ]
    : []
}
function nextCue({ axis, change }: NonNullable<ReturnType<typeof listenFor>>) {
  const higher = change > 0
  switch (axis) {
    case 0:
      return higher
        ? tr(
            '같은 높이로 밝은 모음을 시도해요.',
            'Try a brighter vowel at the same pitch.',
            '同じ高さで母音を明るく。',
          )
        : tr(
            '같은 높이로 모음을 조금 둥글게 해요.',
            'Round the vowel a little at the same pitch.',
            '同じ高さで母音を少し丸く。',
          )
    case 3:
      return higher
        ? tr(
            '강조할 단어에서만 높낮이 폭을 넓혀요.',
            'Widen the pitch span on one key word.',
            '大切な言葉だけ抑揚を広げます。',
          )
        : tr('대사의 높낮이 폭을 조금 줄여요.', 'Try less pitch movement.', '台詞の高低差を少し狭めます。')
    case 4:
      return higher
        ? tr(
            '첫 모음을 평소 크기로 바로 시작해요.',
            'Begin the first vowel at your usual level.',
            '最初の母音から普段の声量で。',
          )
        : tr(
            '첫 모음을 작게 열어 두 번째로 이어요.',
            'Ease in quietly on the first vowel.',
            '最初の母音を小さく開いてつなぎます。',
          )
    case 6:
      return higher
        ? tr(
            '마지막 모음의 크기를 조금 더 유지해요.',
            'Sustain the final vowel more evenly.',
            '最後の母音の強さを保ちます。',
          )
        : tr(
            '마지막 모음의 뒤쪽만 더 작게 해요.',
            'Fade just the end of the last vowel.',
            '最後の母音の後半だけ小さく。',
          )
    default:
      return higher
        ? tr(
            '대사의 모음을 길게 잇고 사이를 들어요.',
            'Stretch the vowels and listen for pauses.',
            '母音をつなぎ、間を聴きます。',
          )
        : tr(
            '모음 길이와 단어 사이의 쉼을 조금 줄여요.',
            'Shorten vowels and pauses a little.',
            '母音と間を少し短くします。',
          )
  }
}

export function VoiceFeedback({
  p,
  target,
  axis,
  stage,
  range,
  reference,
  a,
  b,
  retryB,
  tones,
  isolate,
  focusNote,
}: {
  p: ToolProps
  target: Target
  axis: number
  stage: Stage
  range: Segment
  reference?: Sample
  a?: Track
  b?: Track
  retryB: (cue: string) => void
  tones?: Tone[]
  isolate: (axis: number) => void
  focusNote: (index: number) => void
}) {
  const [same, confirm] = useState(false)
  const left = useMemo(() => a && describeVoice(a.frames, range), [a, range[0], range[1]])
  const right = useMemo(() => b && describeVoice(b.frames, range), [b, range[0], range[1]])
  const goal = reference?.evidence
  const sung = stage !== 'speak' && !(stage === 'isolate' && palette[axis].speech)
  const note = useMemo(
    () =>
      sung && tones && b && right && !right.issue ? retryNote(tones, b.frames, p.s.prefs.a4) : undefined,
    [sung, tones, b, right, p.s.prefs.a4],
  )
  if (!a && !b) return null
  const preferred = right ?? left
  const suggest =
    same && goal && !goal.issue && preferred && !preferred.issue ? listenFor(goal, preferred) : undefined
  const columns = [goal, left, right].map((v) => measurements(v && !v.issue ? v : undefined))
  const names = [
    tr('높이 · Hz', 'Pitch · Hz', '高さ · Hz'),
    tr('높낮이 · 반음', 'Span · st', '高低差 · 半音'),
    tr('스펙트럼 중심 · Hz', 'Centroid · Hz', '重心 · Hz'),
    tr('음량 · dBFS', 'Level · dBFS', '音量 · dBFS'),
    tr('첫소리 · dB', 'Start · dB', '冒頭 · dB'),
    tr('말끝 · dB', 'End · dB', '語尾 · dB'),
    tr('발화 길이 · 초', 'Duration · s', '長さ · 秒'),
  ]
  const focus = [2, -1, 0, 1, 4, 6, 5][axis]
  const feature = direction(target.style, axis)
  const edges: { track: Track; v: Features; range: Segment; name: string }[] = []
  if (reference && goal && !goal.issue)
    edges.push({
      track: { samples: reference.audio, start: 0, frames: [] },
      v: goal,
      range: [0, reference.audio.length / SR],
      name: tr('목표', 'Target', 'お手本'),
    })
  if (a && left && !left.issue) edges.push({ track: a, v: left, range, name: 'A' })
  if (b && right && !right.issue) edges.push({ track: b, v: right, range, name: 'B' })
  function hearEdge(name: string, end: boolean) {
    const parts = edges.map(({ track, v, range }) => excerpt(track, edgeWindow(v, range, end)))
    if (parts.some((c) => !c)) return
    const joined = joinAudio(parts as Float32Array[], 0.32)
    p.player.play(name, [joined], [0, joined.length / SR])
  }
  return (
    <section className="cv-evidence">
      <h4>{tr('한 번 더 들어볼 곳', 'Listen again', 'もう一度聴くところ')}</h4>
      {preferred?.issue ? (
        <p role="status">{issueText(preferred.issue)}</p>
      ) : (
        <>
          <p>
            {note ? (
              <>
                <b>
                  {note.tone.text} · {noteName(note.tone.note)} · {signed(note.delta, ' ct')}
                </b>{' '}
                {tr(
                  '건반과 B의 차이가 커요. 이 음 앞뒤를 한 번 말하고 불러요.',
                  'B differs from the piano here. Speak the surrounding words, then sing.',
                  '鍵盤とBの差が大きい所です。前後を話してから歌いましょう。',
                )}
              </>
            ) : (
              feature.name + ' · ' + (sung ? feature.carry : feature.tryIt)
            )}
          </p>
          <div className="tools">
            {note && tones && (
              <button onClick={() => focusNote(tones.indexOf(note.tone))}>
                {tr('이 음 앞뒤 듣기', 'Hear this note in context', 'この音の前後を聴く')}
              </button>
            )}
            {stage !== 'isolate' && (
              <button onClick={() => isolate(axis)}>
                {feature.title} · {tr('따로 연습', 'Isolate', '個別練習')}
              </button>
            )}
          </div>
        </>
      )}
      {reference && (
        <div className="tools">
          {[a, b].map(
            (take, i) =>
              take && (
                <button
                  key={i}
                  onClick={() => {
                    const clip = excerpt(take, range)
                    if (!clip) return
                    const joined = joinAudio([reference.audio, clip], 0.45)
                    p.player.play(
                      tr('목표', 'Target', 'お手本') + ' → ' + 'AB'[i],
                      [joined],
                      [0, joined.length / SR],
                    )
                  }}
                >
                  ▶ {tr('목표', 'Target', 'お手本')} → {'AB'[i]}
                </button>
              ),
          )}
        </div>
      )}
      {edges.length > 1 && (
        <div className="cv-edges">
          <small>
            {tr('유성음 기준', 'Voiced edges', '有声部分')} · {edges.map((e) => e.name).join(' → ')}
          </small>
          <div className="tools">
            {[
              tr('첫소리 비교', 'Compare starts', '出だしを比較'),
              tr('말끝 비교', 'Compare endings', '語尾を比較'),
            ].map((name, i) => (
              <button key={i} onClick={() => hearEdge(name, i === 1)}>
                ▶ {name}
              </button>
            ))}
          </div>
        </div>
      )}
      {stage === 'speak' && goal && !goal.issue && preferred && !preferred.issue && (
        <>
          <Check
            title={tr(
              '목표도 같은 대사를 말해요',
              'The reference speaks the same line',
              'お手本も同じ台詞です',
            )}
            value={same}
            set={confirm}
          />
          {same && (
            <div className="cv-tip" role="status">
              {suggest == null ? (
                tr(
                  '높낮이 폭과 강약, 길이에서 뚜렷한 차이를 찾지 못했어요. 모음 색을 들어 보세요.',
                  'No clear contrast in span, dynamics or length. Listen for vowel colour.',
                  '高低差・強弱・長さの差が小さいので母音の色を聴きましょう。',
                )
              ) : (
                <>
                  <b>
                    {tr('목표', 'Target', 'お手本')} − {b ? 'B' : 'A'} · {label(palette[suggest.axis].title)}{' '}
                    {signed(
                      suggest.change,
                      suggest.axis === 5
                        ? ' s'
                        : suggest.axis === 3
                          ? tr(' 반음', ' st', ' 半音')
                          : suggest.axis === 0
                            ? ' Hz'
                            : ' dB',
                    )}
                  </b>
                  <p>{nextCue(suggest)}</p>
                  <button onClick={() => retryB(nextCue(suggest))}>
                    ● {tr('이렇게 B 다시 녹음', 'Record B with this cue', 'このヒントでBを再録音')}
                  </button>
                </>
              )}
            </div>
          )}
        </>
      )}
      <details>
        <summary>
          {tr('녹음 전체 · 음향 비교', 'Full takes · acoustic comparison', '録音全体の音響比較')}
        </summary>
        {stage === 'speak' && same && goal && !goal.issue && preferred && !preferred.issue && (
          <SpeechPlot goal={goal} take={preferred} side={b ? 'B' : 'A'} />
        )}
        <table>
          <thead>
            <tr>
              <th>{tr('추정값', 'Estimate', '推定値')}</th>
              {reference && <th>{tr('목표', 'Ref', '手本')}</th>}
              <th>A</th>
              <th>B</th>
            </tr>
          </thead>
          <tbody>
            {names.map((name, i) => (
              <tr key={i} className={i === focus ? 'cv-highlight' : ''}>
                <th scope="row">{name}</th>
                {columns.map((col, j) => (j > 0 || reference) && <td key={j}>{col[i] ?? '—'}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
        {[left, right].map(
          (v, i) =>
            v?.issue && (
              <small key={i}>
                {'AB'[i]} · {issueText(v.issue)}
              </small>
            ),
        )}
        <small>
          {tr(
            '저장된 녹음의 유성 구간 추정입니다. 첫소리와 말끝은 각 녹음의 중앙 음량 대비예요. 모음·음높이·녹음 환경이 다르면 수치도 달라져요.',
            'Estimates from voiced parts of saved takes. Start and end are relative to each median level. Vowels, pitch and recording conditions affect the values.',
            '保存録音の有声部分の推定値です。冒頭と語尾は各録音の音量中央値との差です。母音・高さ・録音環境でも変わります。',
          )}
        </small>
        {sung && (
          <small>
            {tr(
              '말과 노래의 높이를 맞추지 마세요. 음정은 건반이나 곡을 따르세요.',
              'Follow the song or piano for pitch, even if the spoken voice differs.',
              '高さは話し声に合わせず、鍵盤か曲を基準にします。',
            )}
          </small>
        )}
      </details>
    </section>
  )
}
