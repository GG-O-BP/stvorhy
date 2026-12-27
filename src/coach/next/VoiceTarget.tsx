import { useEffect, useRef, useState } from 'react'
import { FileAudio, Play, Square } from 'lucide-react'
import { CueSketch, VoiceWave } from './VoiceGuide.tsx'
import { SR, type Track } from '../../audio/core.ts'
import { mono } from '../../audio/io.ts'
import { putAsset, readAsset } from '../../history.ts'
import { Num } from '../fields.tsx'
import { excerpt } from '../listening.ts'
import { label, tr } from '../tools/catalog.ts'
import { item, type LogItem } from '../tools/log.ts'
import { context, type ToolProps } from '../tools/shared.tsx'
import { analyzeSample, type Evidence, type Sample } from './voiceEvidence.ts'
import { palette, presets, direction } from './voicePalette.ts'
import { newTarget, units, validSample, validTarget, type Target } from './voiceFocus.ts'

export function useSample(profile: string, media?: string) {
  const [loaded, set] = useState<{ media: string; profile: string; sample?: Sample }>()
  useEffect(() => {
    let active = true
    if (media)
      void readAsset<unknown>(profile, media)
        .then((audio) => {
          if (active) set({ media, profile, sample: validSample(audio) ? analyzeSample(audio) : undefined })
        })
        .catch(() => {
          if (active) set({ media, profile })
        })
    return () => {
      active = false
    }
  }, [media, profile])
  if (!media) return {}
  if (loaded?.media !== media || loaded.profile !== profile) return { pending: true }
  return { sample: loaded.sample, missing: !loaded.sample }
}

export function issueText(issue: Evidence['issue']) {
  return issue === 'clip'
    ? tr(
        '소리가 포화됐어요. 입력 크기를 낮추세요.',
        'Clipping detected. Lower the input level.',
        '音割れがあります。入力レベルを下げてください。',
      )
    : tr(
        '뚜렷한 유성음이 짧아요. 혼자 말하는 구간을 더 길게 담아 보세요.',
        'Too little clear voicing. Try a longer solo line.',
        '声のある部分が短すぎます。一人の台詞を長めに録ってください。',
      )
}

export function HearSample({ p, sample }: { p: ToolProps; sample: Sample }) {
  const name = tr('목표 듣기', 'Hear target', 'お手本')
  const duration = sample.audio.length / SR
  return (
    <button
      className="cv-sample"
      aria-pressed={p.player.playing === name}
      onClick={() => p.player.play(name, [sample.audio], [0, duration])}
    >
      {p.player.playing === name ? (
        <Square size={14} fill="currentColor" aria-hidden />
      ) : (
        <Play size={14} aria-hidden />
      )}
      {name}
      <VoiceWave player={p.player} audio={sample.audio} compact active={p.player.playing === name} />
    </button>
  )
}

function ReferenceInput({
  p,
  existing,
  change,
  busy,
}: {
  p: ToolProps
  existing?: Sample
  change: (s: Sample | null | undefined) => void
  busy: (v: boolean) => void
}) {
  const { s, player } = p
  const { voice, guide } = context(p)
  const input = useRef<HTMLInputElement>(null)
  const task = useRef<AbortController>(undefined)
  useEffect(() => () => task.current?.abort(), [])
  const [crop, setCrop] = useState<{ audio: Float32Array; start: number; end: number }>()
  const [error, warn] = useState('')
  const [working, wait] = useState(false)
  function choose(audio?: Float32Array) {
    player.stop()
    warn('')
    if (!audio || audio.length < SR / 2) {
      warn(
        tr('0.5초 이상의 소리를 선택하세요.', 'Select at least 0.5 s of audio.', '0.5秒以上選んでください。'),
      )
      return
    }
    setCrop({ audio, start: 0, end: Math.min(12, audio.length / SR) })
    busy(true)
  }
  async function load(file: File) {
    player.stop()
    task.current?.abort()
    const job = (task.current = new AbortController())
    wait(true)
    busy(true)
    warn('')
    try {
      if (file.size > 24 * 1024 * 1024)
        throw Error(
          tr(
            '24 MB 이하의 짧은 파일을 고르세요.',
            'Choose a short file up to 24 MB.',
            '24 MB以下の短いファイルを選んでください。',
          ),
        )
      const audio = await mono(file, job.signal)
      if (!job.signal.aborted) {
        busy(false)
        choose(audio)
      }
    } catch (e) {
      if (!job.signal.aborted) {
        busy(false)
        warn(e instanceof Error ? e.message : String(e))
      }
    } finally {
      if (!job.signal.aborted) wait(false)
    }
  }
  const fromTrack = (track: Track) => choose(excerpt(track, [p.r[0], Math.min(p.r[1], p.r[0] + 12)]))
  const value = crop?.audio.subarray(Math.round(crop.start * SR), Math.round(crop.end * SR))
  function finish(sample?: Sample) {
    player.stop()
    setCrop(undefined)
    busy(false)
    if (sample) change(sample)
    warn('')
  }
  return (
    <section className="cv-reference">
      {!crop && (
        <div className="tools">
          {existing && (
            <>
              <HearSample p={p} sample={existing} />
              <button
                disabled={working}
                onClick={() => {
                  player.stop()
                  change(null)
                }}
              >
                {tr('연결 해제', 'Detach', '解除')}
              </button>
            </>
          )}
          <input
            hidden
            type="file"
            ref={input}
            accept="audio/*,.wav,.mp3,.m4a,.ogg,.flac"
            aria-label={tr('목표 음성 파일', 'Reference file', '音声ファイル')}
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) void load(f)
            }}
          />
          <button disabled={working} onClick={() => input.current?.click()}>
            <FileAudio size={17} aria-hidden />
            {working
              ? tr('읽는 중…', 'Reading…', '読み込み中…')
              : existing
                ? tr('파일 바꾸기', 'Replace file', 'ファイル変更')
                : tr('목표 음성 추가 · 선택', 'Add reference · optional', 'お手本を追加・任意')}
          </button>
          {!s.demo && guide && !['건반 음형', '낭독'].includes(s.song.kind) && (
            <button disabled={working} onClick={() => fromTrack(guide)}>
              {tr('가이드 구간', 'Guide excerpt', 'ガイド区間')}
            </button>
          )}
          {voice && (
            <button disabled={working} onClick={() => fromTrack(voice)}>
              {tr('내 녹음 구간', 'My take excerpt', '自分の録音区間')}
            </button>
          )}
        </div>
      )}
      {crop && value && (
        <>
          <VoiceWave
            player={player}
            audio={value}
            active={player.playing === tr('미리 듣기', 'Preview', '試聴')}
          />
          <div className="fields">
            <Num
              title={tr('시작 (초)', 'Start (s)', '開始 (秒)')}
              value={crop.start}
              min={0}
              max={crop.audio.length / SR - 0.5}
              step={0.01}
              set={(start) => {
                player.stop()
                setCrop({
                  ...crop,
                  start,
                  end: Math.min(crop.audio.length / SR, start + Math.min(12, crop.end - crop.start)),
                })
              }}
            />
            <Num
              title={tr('끝 (초)', 'End (s)', '終了 (秒)')}
              value={crop.end}
              min={crop.start + 0.5}
              max={Math.min(crop.start + 12, crop.audio.length / SR)}
              step={0.01}
              set={(end) => {
                player.stop()
                setCrop({ ...crop, end })
              }}
            />
          </div>
          <div className="tools">
            <button
              onClick={() => player.play(tr('미리 듣기', 'Preview', '試聴'), [value], [0, value.length / SR])}
            >
              ▶ {(value.length / SR).toFixed(2)} s
            </button>
            <button
              className="primary"
              onClick={() => {
                if (!validSample(value))
                  return warn(
                    tr('다른 구간을 고르세요.', 'Choose another section.', '別の区間を選んでください。'),
                  )
                const sample = analyzeSample(value.slice())
                if (sample.evidence.issue) return warn(issueText(sample.evidence.issue))
                finish(sample)
              }}
            >
              {tr('구간 사용', 'Use clip', '区間を使用')}
            </button>
            <button onClick={() => finish()}>{tr('취소', 'Cancel', '取消')}</button>
          </div>
        </>
      )}
      {(!existing || crop) && (
        <small>
          {tr(
            '사용 권한이 있는 한 사람의 목소리만 · 기기 저장 0.5~12초',
            'Authorized solo clip only · Save 0.5–12 s locally',
            '使用許可のある一人の声のみ・端末に0.5〜12秒保存',
          )}
        </small>
      )}
      {error && <small role="alert">{error}</small>}
    </section>
  )
}

export function VoiceTarget({
  p,
  entry,
  target,
  reference,
  clip,
  close,
}: {
  p: ToolProps
  entry?: LogItem
  target?: Target
  reference?: LogItem
  clip?: Sample
  close: (id?: string) => void
}) {
  const { c } = context(p)
  const profile = c.profile
  const key = 'CV-edit-' + (entry?.id ?? 'new')
  const [x, set] = useState<Target>(() => JSON.parse(c.drafts.get(key) ?? 'null') ?? target ?? newTarget())
  const update = (patch: Partial<Target>) => {
    const next = { ...x, ...patch }
    c.drafts.set(key, JSON.stringify(next))
    set(next)
  }
  const [sample, change] = useState<Sample | null>()
  const current = sample === undefined ? clip : (sample ?? undefined)
  const [busy, wait] = useState(false)
  const [working, workingOn] = useState(false)
  const [remove, confirm] = useState(false)
  const [error, warn] = useState('')
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  async function save(deleting = false) {
    if (working || busy || (!deleting && !valid)) return
    p.player.stop()
    workingOn(true)
    const selected = entry ?? item(p.s, 'CV', [0, 0], { tag: 'target', source: undefined, take: undefined })
    const media = sample && !deleting ? crypto.randomUUID() : undefined
    let committed = false
    try {
      if (media) await putAsset(profile, media, sample!.audio)
      if (profile !== c.profile || !mounted.current) return
      const entries = c.book.entries ?? []
      const rest = entries.filter((e) => e.id !== selected.id && e.id !== reference?.id)
      const result: LogItem[] = []
      if (!deleting) {
        result.push({
          ...selected,
          at: Date.now(),
          text: named.name,
          data: JSON.stringify(named),
        })
        if (media)
          result.push(
            item(p.s, 'CV', [0, sample!.audio.length / SR], {
              tag: 'reference',
              link: selected.id,
              media,
              source: undefined,
              take: undefined,
            }),
          )
        else if (sample === undefined && reference) result.push(reference)
      }
      committed = c.update({ entries: [...result, ...rest] })
      if (!committed) return
      c.drafts.delete(key)
      close(deleting ? '' : selected.id)
      if (reference?.media && (deleting || sample !== undefined))
        await putAsset(profile, reference.media, null)
    } catch (e) {
      if (!committed && mounted.current)
        warn(
          tr(
            '목표를 저장하지 못했어요. 저장 공간을 확인하세요.',
            'Could not save the target. Check storage.',
            '保存できません。空き容量を確認してください。',
          ),
        )
      else if (profile === c.profile) p.s.error(e)
    } finally {
      if (media && !committed) await putAsset(profile, media, null).catch(p.s.error)
      if (mounted.current) workingOn(false)
    }
  }
  const preset = presets.findIndex(([, style]) => x.style.every((v, i) => v === style[i]))
  const fallback = !entry && preset >= 0 ? label(presets[preset][0]) : ''
  const named = { ...x, name: x.name.trim() || fallback }
  const valid = validTarget(named)
  return (
    <fieldset className="cv-editor" disabled={working}>
      <legend>
        {entry
          ? tr('목표 편집', 'Edit target', '目標を編集')
          : tr('어떤 목소리로 부를까요?', 'Who will you sing as?', 'どんな声で歌いますか？')}
      </legend>
      <div className="cv-field-grid">
        <label>
          {tr('캐릭터 이름', 'Character name', 'キャラクター名')}
          <input
            maxLength={48}
            value={x.name}
            placeholder={fallback || tr('예) 별빛 수사관', 'e.g. Star detective', '例　星の探偵')}
            onChange={(e) => update({ name: e.target.value })}
          />
        </label>
        <label>
          {tr('목소리 예시', 'Starting voice', '声の例')}
          <select
            value={preset}
            onChange={(e) => {
              const [name, style, axis] = presets[+e.target.value]
              update({
                style,
                axis,
                name: presets.some(([n]) => label(n) === x.name) ? label(name) : x.name,
              })
            }}
          >
            <option value={-1} disabled>
              {tr('직접 조합', 'Custom', 'カスタム')}
            </option>
            {presets.map(([name], i) => (
              <option value={i} key={name}>
                {label(name)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <details className="cv-lines">
        <summary>
          {tr('장면과 대사', 'Scene and lines', '場面と台詞')} · {x.line || '…'}
        </summary>
        <label>
          {tr(
            '누구에게 어떤 마음으로? · 선택',
            'Who is listening, and why? · optional',
            '誰にどんな気持ちで？・任意',
          )}
          <input
            maxLength={100}
            value={x.scene}
            placeholder={tr(
              '길을 잃은 친구를 안심시키며',
              'Reassuring a lost friend',
              '迷った友だちを安心させる',
            )}
            onChange={(e) => update({ scene: e.target.value })}
          />
        </label>
        <div className="cv-field-grid">
          {(['line', 'next'] as const).map((field, i) => (
            <label key={field}>
              {i ? tr('응용 대사', 'New line', '応用の台詞') : tr('연습 대사', 'Practice line', '練習の台詞')}{' '}
              · {units(x[field]).length}
              <input maxLength={100} value={x[field]} onChange={(e) => update({ [field]: e.target.value })} />
            </label>
          ))}
        </div>
        <small>
          {tr(
            '한 줄에 2~20음. ‘내가/널/찾을/게’처럼 /로 건반에 얹을 말을 나눌 수 있어요.',
            'Use 2–20 notes per line. Set note groups with / as in to/ge/ther.',
            '一行2〜20音。「きみ/を/みつ/ける/よ」のように / で区切れます。',
          )}
        </small>
      </details>
      <ReferenceInput p={p} existing={current} change={change} busy={wait} />
      {current && !current.evidence.issue && (
        <small>
          {tr('목표 추정 · 중앙 높이', 'Estimated median pitch', '推定・高さの中央値')}{' '}
          {Math.round(current.evidence.pitch)} Hz · {tr('높낮이 폭', 'Pitch span', '高低差')}{' '}
          {current.evidence.span.toFixed(1)} {tr('반음', 'st', '半音')}
        </small>
      )}
      {reference && !clip && sample === undefined && (
        <small role="alert">
          {tr(
            '저장한 음성을 열 수 없어요. 파일을 다시 고르세요.',
            'Clip unavailable. Choose the file again.',
            '音声を開けません。再選択してください。',
          )}
        </small>
      )}
      <details className="cv-shape">
        <summary>
          {tr('목소리 직접 조합', 'Shape the voice', '声を組み合わせる')} · {palette.length}
        </summary>
        {palette.map((a, i) => (
          <fieldset key={a.title} className="cv-choices">
            <legend>
              {label(a.title)} · {label(a.syllables)}
            </legend>
            {a.choices.map(([name], j) => (
              <label key={j}>
                <input
                  type="radio"
                  name={'cv-cue-' + i}
                  checked={x.style[i] === j}
                  onChange={() => update({ style: x.style.map((v, k) => (k === i ? j : v)), axis: i })}
                />
                <CueSketch axis={i} choice={j} />
                <span>{label(name)}</span>
              </label>
            ))}
          </fieldset>
        ))}
      </details>
      <label>
        {tr('먼저 훈련할 단서', 'First cue to practise', '最初に練習する特徴')}
        <select value={x.axis} onChange={(e) => update({ axis: +e.target.value })}>
          {palette.map((a, i) => (
            <option key={a.title} value={i}>
              {label(a.title)} · {direction(x.style, i).name}
            </option>
          ))}
        </select>
      </label>
      <div className="cv-gesture">
        <CueSketch axis={x.axis} choice={x.style[x.axis]} />
        <p>
          <b>{label(palette[x.axis].syllables)}</b>
          <br />
          {direction(x.style, x.axis).tryIt}
        </p>
      </div>
      {!valid && (
        <small role="status">
          {tr(
            '이름과 2~20음의 대사 두 줄을 확인하세요.',
            'Enter a name and two lines of 2–20 notes.',
            '名前と2〜20音の台詞を二行入力してください。',
          )}
        </small>
      )}
      {error && <small role="alert">{error}</small>}
      {entry && (
        <small>
          {tr(
            '대사나 조합을 바꾸면 이전 조건의 녹음은 레슨 기록에 남아요.',
            'Earlier takes stay in Lesson history if you change the words or voice.',
            '台詞や組み合わせを変えても以前の録音は履歴に残ります。',
          )}
        </small>
      )}
      <div className="tools cv-actions">
        <button className="primary" disabled={!valid || busy} onClick={() => void save()}>
          {fallback && !x.name.trim() ? fallback + ' · ' : ''}
          {tr('저장하고 훈련', 'Save and practise', '保存して練習')} →
        </button>
        <button
          onClick={() => {
            c.drafts.delete(key)
            close()
          }}
        >
          {tr('취소', 'Cancel', '取消')}
        </button>
        {entry && (
          <button disabled={busy} onClick={() => confirm(!remove)}>
            {tr('목표 삭제', 'Delete target', '目標を削除')}
          </button>
        )}
      </div>
      {remove && (
        <div className="tools">
          <span>
            {tr(
              '이 목표와 참고 음성을 삭제합니다. 내 녹음은 레슨 기록에 남습니다.',
              'Remove this target and clip? Takes stay in Lesson history.',
              '目標とお手本を削除します。録音は履歴に残ります。',
            )}
          </span>
          <button disabled={busy} onClick={() => void save(true)}>
            {tr('삭제 확인', 'Confirm deletion', '削除を確定')}
          </button>
        </div>
      )}
    </fieldset>
  )
}
