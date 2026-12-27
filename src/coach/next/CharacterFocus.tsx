import { useMemo, useRef, useState } from 'react'
import { Pencil, Plus, Music2, FileMusic, FolderOpen } from 'lucide-react'
import { SR, clamp, noteName, type Segment } from '../../audio/core.ts'
import { Check, Num } from '../fields.tsx'
import { label, tr } from '../tools/catalog.ts'
import { context, span, type ToolProps } from '../tools/shared.tsx'
import { CoursePitch, TakePair, pause, handoff } from './VoicePair.tsx'
import { useMoraCursor } from './PhraseText.tsx'
import { HearSample, VoiceTarget, useSample } from './VoiceTarget.tsx'
import { CueSketch, LessonSteps } from './VoiceGuide.tsx'
import { VoiceFeedback } from './VoiceFeedback.tsx'
import type { Sample } from './voiceEvidence.ts'
import { direction, palette } from './voicePalette.ts'
import {
  assignments,
  cvSong,
  exerciseId,
  focusScore,
  passageId,
  stages,
  targets,
  type Stage,
  type Target,
} from './voiceFocus.ts'

function MySong({ p, range, ready }: { p: ToolProps; range: Segment; ready: boolean }) {
  const { s, player } = p
  const { c, song, guide } = context(p)
  const back = cvSong(song) && c.before
  const bed = song.backing && { samples: song.backing, start: s.offset, frames: [] }
  const preview = guide ?? bed
  const lyrics = song.lyrics?.cues
    .filter((cue) => cue.t >= range[0] && cue.t < range[1])
    .map((v) => v.original ?? v.text)
    .join(' ')
  return (
    <div className="cv-source">
      {ready ? (
        <>
          <b>
            {s.demo ? tr('연습 예시', 'Example', '練習例') + ' · ' : ''}
            {song.name}
          </b>
          {lyrics && <p>{lyrics}</p>}
          <div className="fields">
            <Num
              title={tr('시작 (초)', 'Start (s)', '開始 (秒)')}
              min={0}
              max={s.duration - 0.5}
              step={0.01}
              value={range[0]}
              set={(v) => p.select([v, Math.min(s.duration, v + range[1] - range[0])])}
            />
            <Num
              title={tr('끝 (초)', 'End (s)', '終了 (秒)')}
              min={range[0] + 0.5}
              max={Math.min(s.duration, range[0] + 30)}
              step={0.01}
              value={range[1]}
              set={(v) => p.select([range[0], v])}
            />
          </div>
          <div className="tools">
            {preview && (
              <button onClick={() => player.play(song.name, [preview], range)}>▶ {span(range)}</button>
            )}
            <button
              disabled={range[1] >= s.duration - 0.5}
              onClick={() => p.select([range[1], Math.min(s.duration, 2 * range[1] - range[0])])}
            >
              {tr('다음 구간', 'Next section', '次の区間')} →
            </button>
          </div>
          <small>
            {tr(
              '최대 30초 · 녹음은 현재 믹서를 따릅니다. 미리 듣기는 가이드가 있으면 가이드만 재생해요.',
              'Up to 30 s. Record with the current mix. Preview plays the guide alone if available.',
              '最大30秒。録音は現在のミックス、試聴はガイドがあればガイドのみです。',
            )}
          </small>
        </>
      ) : (
        <p>
          {tr(
            '곡을 열고 한 소절만 골라 평소와 배역으로 번갈아 불러요.',
            'Open a song and sing one passage in both voices.',
            '曲を開き、一節を普段の声と役の声で歌います。',
          )}
        </p>
      )}
      <div className="tools">
        {back && (
          <button
            className="primary"
            onClick={() => {
              player.stop()
              const r = back()
              c.browse(p.id, r ?? c.range)
            }}
          >
            {tr('연습 전 곡으로', 'Return to previous song', '元の曲へ')}
          </button>
        )}
        <button
          onClick={() => {
            player.stop()
            c.requestMaterial(p.id, p.r, 'import')
          }}
        >
          <FileMusic size={16} aria-hidden />
          {tr('곡 불러오기', 'Import song', '曲を読込')}
        </button>
        <button
          onClick={() => {
            player.stop()
            c.requestMaterial(p.id, p.r, 'library')
          }}
        >
          <FolderOpen size={16} aria-hidden />
          {tr('곡 보관함', 'Song library', '曲ライブラリ')}
        </button>
      </div>
    </div>
  )
}

function Lesson({ p, id, x, sample }: { p: ToolProps; id: string; x: Target; sample?: Sample }) {
  const { c, logs, song } = context(p)
  const { player, s } = p
  const related = logs.filter((e) => e.link === id)
  const recent = related.find((e) => e.data?.startsWith('focus/'))
  const prefix = 'CV-focus-' + id + '-'
  const [stage, move] = useState<Stage>(
    () =>
      stages.find(([k]) => k === (c.drafts.get(prefix + 'stage') ?? recent?.data?.split('/')[1]))?.[0] ??
      'speak',
  )
  const [axis, setAxis] = useState(() => {
    const value = Number(
      c.drafts.get(prefix + 'axis') ??
        (logs.find((e) => e.id === id)!.at > (recent?.at ?? 0) ? x.axis : recent?.values?.[2]),
    )
    return palette[value] ? value : x.axis
  })
  const initial = (name: string, i: number, min: number, max: number, fallback: number) => {
    const n = Number(c.drafts.get(prefix + name) ?? recent?.values?.[i])
    return Number.isInteger(n) && n >= min && n <= max ? n : fallback
  }
  const comfort = c.book.comfort
  const [root, tune] = useState(() =>
    initial('root', 0, 36, 80, comfort ? clamp(Math.round((comfort[0] + comfort[1] - 4) / 2), 36, 80) : 60),
  )
  const [bpm, rate] = useState(() => initial('bpm', 1, 48, 144, 84))
  const [echo, setEcho] = useState(c.drafts.has(prefix + 'echo'))
  const [mark, highlight] = useState(() => Number(c.drafts.get(prefix + 'note') ?? -1))
  const menu = useRef<HTMLSelectElement>(null)
  const stageAt = stages.findIndex(([key]) => key === stage)
  const data = exerciseId(stage, axis)
  const task = assignments(stage, x, axis)
  const review = (key: Stage, f = axis) =>
    related.find((e) => e.tag === 'review' && e.data === exerciseId(key, f))
  const done = (key: Stage) =>
    key === 'isolate' ? palette.some((_, i) => review(key, i)?.done) : review(key)?.done
  const total = stages.filter(([key]) => done(key)).length
  const command = direction(x.style, axis)
  const seconds = stage === 'speak' && sample ? sample.audio.length / SR : 0
  const score = useMemo(
    () => (stage !== 'song' ? focusScore(id, x, stage, axis, root, bpm, s.prefs.a4, seconds) : undefined),
    [id, x, stage, axis, root, bpm, s.prefs.a4, seconds],
  )
  const canSing =
    !!song.uid && !cvSong(song) && !!(song.guide || song.backing) && !s.free && s.duration >= 0.5
  const start = clamp(p.r[0], 0, Math.max(0, s.duration - 0.5))
  const range: Segment = score?.range ?? [
    start,
    Math.min(s.duration, Math.max(start + 0.5, Math.min(p.r[1], start + 30))),
  ]
  const uid = score?.uid ?? song.uid!
  const passage = score ? undefined : passageId(id, x, axis, range, s.prefs.a4, c.backingKey)
  const active = score?.tones[mark]
  const around = (i: number): Segment =>
    score && score.tones[i]
      ? [score.tones[Math.max(0, i - 1)].start, score.tones[Math.min(i + 1, score.tones.length - 1)].end]
      : range
  const listen = around(mark)
  const required: Segment = score && !active ? [score.tones[0].start, score.tones.at(-1)!.end] : listen
  const anchor = related.find(
    (e) =>
      e.data === 'focus/speak' &&
      e.tag === 'B' &&
      e.take &&
      c.records.some((t) => t.id === e.take && t.voicedSeconds !== 0),
  )
  const spoken = tr('내 배역 대사', 'My spoken role', '自分の台詞')
  const slots = useMemo(
    () => score?.tones.map((t) => ({ origin: 'plan' as const, range: [t.start, t.end] as Segment })) ?? [],
    [score],
  )
  const cursor = useMoraCursor(
    player,
    ['A', 'B', 'A → B', handoff(), tr('순서 가려 듣기', 'Hide order', '順番を隠して聴く')].includes(
      player.playing,
    ) ||
      player.playing.startsWith('♩ ') ||
      player.playing.startsWith('♪ ')
      ? slots
      : [],
    pause,
  )
  const focusList = useRef<HTMLDivElement>(null)
  function clear() {
    player.stop()
    c.drafts.delete(prefix + 'note')
    highlight(-1)
  }
  function change(next: Stage, f = axis) {
    clear()
    setAxis(f)
    c.drafts.set(prefix + 'axis', String(f))
    c.drafts.set(prefix + 'stage', next)
    move(next)
    requestAnimationFrame(() => {
      menu.current?.focus({ preventScroll: true })
      menu.current?.scrollIntoView({ block: 'nearest' })
    })
  }
  function focusNote(i: number) {
    if (!score) return
    highlight(i)
    c.drafts.set(prefix + 'note', String(i))
    player.play('♩ ' + (i + 1) + ' · ' + score.tones[i].text, [score.song.guide!], around(i))
    focusList.current?.scrollIntoView({ block: 'nearest' })
  }
  const selector = (
    <select
      id="cv-stage"
      ref={menu}
      aria-label={tr('집중훈련 단계', 'Focus stage', '役別の課題')}
      value={stage}
      onChange={(e) => change(e.target.value as Stage)}
    >
      {stages.map(([key, text], i) => (
        <option value={key} key={key}>
          {done(key) ? '✓ ' : ''}
          {i + 1}. {label(text)}
        </option>
      ))}
    </select>
  )
  const earlier = related.find((e) => e.tag === 'review' && e.text.trim() && e.data !== data)
  return (
    <>
      <LessonSteps
        names={stages.map(([, name]) => label(name))}
        current={stageAt}
        reviewed={(i) => done(stages[i][0])}
        change={(i) => change(stages[i][0])}
      />
      {score ? (
        <CoursePitch
          lesson={stage}
          p={p}
          root={root}
          bpm={bpm}
          max={Math.max(...score.tones.map((t) => t.note))}
          tune={(v) => {
            c.drafts.set(prefix + 'root', String(v))
            tune(v)
          }}
          rate={(v) => {
            c.drafts.set(prefix + 'bpm', String(v))
            rate(v)
          }}
        >
          {selector}
        </CoursePitch>
      ) : (
        selector
      )}
      <div className="cv-card" ref={focusList}>
        {x.scene && <small>{x.scene}</small>}
        {score ? (
          <>
            <strong>{score.text.replaceAll('/', ' ')}</strong>
            {task.attempts[1].mode !== 'speak' && (
              <div className="cv-notes" ref={cursor}>
                {score.tones.map((tone, i) => (
                  <button
                    key={i}
                    aria-pressed={mark === i}
                    onClick={() => focusNote(i)}
                    aria-label={
                      tone.text +
                      ' · ' +
                      noteName(tone.note) +
                      ' · ' +
                      (i + 1) +
                      ' · ' +
                      tr('앞뒤 듣기', 'Hear in context', '前後を聴く')
                    }
                  >
                    <i
                      aria-hidden
                      style={{
                        top: 17 - 2 * (tone.note - root),
                        width: Math.min(86, (tone.end - tone.start) * bpm) + '%',
                      }}
                    />
                    {tone.text}
                  </button>
                ))}
              </div>
            )}
          </>
        ) : (
          <MySong p={p} range={range} ready={canSing} />
        )}
        <div className="tools cv-listen">
          {sample && <HearSample p={p} sample={sample} />}
          {stage !== 'speak' && anchor && (
            <button
              onClick={() =>
                player.play(spoken, [c.records.find((r) => r.id === anchor.take)!], anchor.range)
              }
            >
              ▶ {spoken}
            </button>
          )}
          {score && task.attempts[1].mode !== 'speak' && (
            <button onClick={() => player.play('♪ ' + x.name, [score.song.guide!], listen)}>
              <Music2 size={15} aria-hidden />
              {active ? tr('앞뒤 듣기', 'In context', '前後を聴く') : tr('건반 듣기', 'Piano', '鍵盤を聴く')}
            </button>
          )}
          {active && <button onClick={clear}>{tr('전체로', 'Whole phrase', '全体に戻る')}</button>}
        </div>
        {stage === 'speak' && !sample && (
          <small>
            {tr(
              '건반 없이 말해요. 편집에서 목표 음성을 넣을 수 있어요.',
              'Speak without piano. Add a clip in Edit.',
              '鍵盤なしで話します。編集でお手本を追加できます。',
            )}
          </small>
        )}
      </div>
      <label className="cv-axis">
        <CueSketch axis={axis} choice={x.style[axis]} />
        <select
          aria-label={tr('집중 단서', 'Focus cue', '注目する特徴')}
          value={axis}
          onChange={(e) => change(stage, +e.target.value)}
        >
          {palette.map((a, i) => (
            <option value={i} key={a.title}>
              {stage === 'isolate' && review('isolate', i)?.done ? '✓ ' : ''}
              {label(a.title)} · {direction(x.style, i).name}
            </option>
          ))}
        </select>
      </label>
      {sample && stage !== 'recall' && (score || canSing) && (
        <Check
          title={tr('B 녹음 직전에 목표 듣기', 'Play target before recording B', 'B録音の直前にお手本を聴く')}
          value={echo}
          set={(v) => {
            setEcho(v)
            if (v) c.drafts.set(prefix + 'echo', '1')
            else c.drafts.delete(prefix + 'echo')
          }}
        />
      )}
      {['songVoice', 'leap', 'recall', 'song'].includes(stage) && (score || canSing) && (
        <div className="cv-layers">
          {[4, 0, 6].map((i) => (
            <button
              key={i}
              aria-pressed={i === axis}
              onClick={() => change(stage, i)}
              aria-label={label(palette[i].title) + ' · ' + direction(x.style, i).name}
            >
              <CueSketch axis={i} choice={x.style[i]} />
              <b>{direction(x.style, i).name}</b>
            </button>
          ))}
        </div>
      )}
      {stage === 'isolate' && (
        <small>
          {tr('단서별 복습', 'Cues reviewed', '特徴の復習')}{' '}
          {palette.filter((_, i) => review('isolate', i)?.done).length} / {palette.length} ·{' '}
          {label(palette[axis].check)}
        </small>
      )}
      {(score || canSing) && (
        <>
          <TakePair
            key={passage ?? uid}
            p={p}
            uid={uid}
            data={data}
            link={id}
            axis={axis}
            passage={passage}
            prompt={echo && stage !== 'recall' ? sample?.audio : undefined}
            song={score?.song}
            range={range}
            root={root}
            bpm={bpm}
            attempts={task.attempts}
            required={required}
            listen={listen}
            part={active?.text}
            review={{
              total,
              count: stages.length,
              saved: review(stage),
              lesson: { id: data, check: task.check, retry: task.retry },
              advance: stageAt + 1 < stages.length ? () => change(stages[stageAt + 1][0]) : undefined,
            }}
            feedback={(a, b, retryB) => (
              <VoiceFeedback
                p={p}
                target={x}
                axis={axis}
                stage={stage}
                range={range}
                tones={score?.tones}
                a={a}
                b={b}
                retryB={retryB}
                reference={sample}
                isolate={(i) => change('isolate', i)}
                focusNote={focusNote}
              />
            )}
          />
          {stage !== 'isolate' && (
            <details className="cv-cue">
              <summary>
                {tr('목소리 만드는 법', 'How to shape the voice', '声の作り方')} · {command.name}
              </summary>
              <p>{command.tryIt}</p>
              <p>{command.carry}</p>
              <button onClick={() => change('isolate')}>
                {tr('이 단서 따로 연습', 'Isolate this cue', 'この特徴を個別練習')} →
              </button>
            </details>
          )}
          {earlier && (
            <details className="cv-cue">
              <summary>{tr('지난 단서', 'Previous cue', '前回のヒント')}</summary>
              <p>{earlier.text}</p>
            </details>
          )}
        </>
      )}
      <div className="tools cv-navigation">
        <button disabled={stageAt === 0} onClick={() => change(stages[stageAt - 1][0])}>
          ← {tr('이전 단계', 'Previous', '前へ')}
        </button>
        <button onClick={() => change(stages[(stageAt + 1) % stages.length][0])}>
          {stage === 'song'
            ? tr('대사로 돌아가기', 'Back to speech', '台詞に戻る')
            : tr('다음 단계', 'Next lesson', '次へ')}{' '}
          →
        </button>
      </div>
    </>
  )
}

export function CharacterFocus(p: ToolProps & { exit: () => void }) {
  const { c, b, logs } = context(p)
  const all = useMemo(() => targets(b.entries ?? []), [b.entries])
  const [chosen, choose] = useState(
    () => c.drafts.get('CV-target') ?? (logs[0]?.tag === 'target' ? logs[0].id : logs[0]?.link),
  )
  const current = all.find((row) => row.entry.id === chosen) ?? all[0]
  const [editor, edit] = useState<'add' | 'edit'>()
  const reference = logs.find((e) => e.tag === 'reference' && e.link === current?.entry.id)
  const { sample, missing, pending } = useSample(c.profile, reference?.media)
  const holder = useRef<HTMLDivElement>(null)
  function change(id?: string) {
    p.player.stop()
    if (id !== undefined) {
      c.drafts.set('CV-target', id)
      choose(id)
    }
    edit(undefined)
    requestAnimationFrame(() => {
      const control = holder.current?.querySelector('select,input')
      if (control instanceof HTMLElement) control.focus({ preventScroll: true })
      holder.current?.scrollIntoView({ block: 'start' })
    })
  }
  return (
    <div className="cv-course cv-focus jp-studio" ref={holder}>
      {!current || editor ? (
        <VoiceTarget
          key={editor ?? 'new'}
          p={p}
          {...(editor === 'edit' ? { ...current, reference, clip: sample } : {})}
          close={(id) => {
            if (id && editor === 'edit') {
              c.drafts.delete('CV-focus-' + id + '-axis')
              c.drafts.delete('CV-focus-' + id + '-note')
            }
            if (id === undefined && !current) {
              p.exit()
              return
            }
            change(id)
          }}
        />
      ) : (
        <>
          <div className="cv-target">
            <select
              aria-label={tr('훈련할 캐릭터', 'Training character', '練習する役')}
              value={current.entry.id}
              onChange={(e) => change(e.target.value)}
            >
              {all.map(({ entry, target }) => (
                <option key={entry.id} value={entry.id}>
                  {target.name}
                </option>
              ))}
            </select>
            <button
              disabled={pending}
              onClick={() => {
                p.player.stop()
                edit('edit')
              }}
            >
              <Pencil size={14} aria-hidden />
              {tr('편집', 'Edit', '編集')}
            </button>
            <button
              onClick={() => {
                p.player.stop()
                edit('add')
              }}
            >
              <Plus size={16} aria-hidden />
              {tr('추가', 'Add', '追加')}
            </button>
          </div>
          {missing && (
            <small role="alert">
              {tr(
                '목표 음성을 열 수 없어요. 편집에서 다시 선택하세요.',
                'Missing clip. Choose it again in Edit.',
                'お手本がありません。編集で選び直してください。',
              )}
            </small>
          )}
          {pending ? (
            <p role="status">{tr('목표 음성 준비 중…', 'Preparing reference…', 'お手本を準備中…')}</p>
          ) : (
            <Lesson key={current.entry.id} p={p} id={current.entry.id} x={current.target} sample={sample} />
          )}
        </>
      )}
    </div>
  )
}
