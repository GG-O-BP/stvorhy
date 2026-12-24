import { Command } from '../../Command.tsx'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { taskCriteria } from '../criteria.ts'
import { isModel } from '../book.ts'
import { type Cue, type Segment, noteName } from '../../audio/core.ts'
import { reading } from '../../audio/kana.ts'
import {
  contextWindow,
  intersect,
  japaneseCue,
  moraReview,
  moraPlayback,
  recordedPart,
  slowerPhrase,
  type SlowPreview,
} from './jpReview.ts'
import { suggestPhrase } from './finder.ts'
import { heardPhrase, type Feedback, type Review } from './earReview.ts'
import { PhraseCheck } from './PhraseCheck.tsx'
import { excerpt } from '../listening.ts'
import { joinAudio } from '../tools/audio.ts'
import { amend } from '../tools/log.ts'
import { OriginalPicker, hasSound, type Topic } from './OriginalPicker.tsx'
import { MoraStrip, PhraseText, ReadingDisplay, useMoraCursor } from './PhraseText.tsx'
import { originals, artist } from './originals.ts'
import { Field, Num } from '../fields.tsx'
import { tr, label, title } from '../tools/catalog.ts'
import { AddScore, context, span, Trace, Choose, type ToolProps } from '../tools/shared.tsx'
import { record } from '../tools/Next.tsx'
import { vowelDifference } from '../tools/vowelTiming.ts'
import { regionCues, timing } from '../tools/words.ts'
import { AddLine, CueEditor, ReadingFields, Undo } from './ReadingEditor.tsx'
import { phraseTag } from './phrasePosition.ts'
import { examples, makePhrase, moraSlots, phraseSlots, slotID, type Slot } from './mora.ts'

export const kindNames = {
  stop: '촉음 · 닫고 한 모라|Closure · one mora|促音・一拍',
  nasal: 'ん · 코로 잇는 한 모라|Nasal · one mora|撥音・一拍',
  glide: '작은 가나와 한 모라|Combined kana · one mora|小さい仮名と一拍',
  long: '장음 · 앞 모음 유지|Hold the preceding vowel|長音・母音を保つ',
  plain: '모라|Mora|モーラ',
  unknown: '독음 확인|Check reading|読みを確認',
}
const timingNames = {
  marked: '직접 확인|Confirmed|確認済み',
  asr: '인식 추정|Estimated|認識推定',
  plan: '연습용 박자|Practice rhythm|練習の拍',
  line: '가사 시각|Lyric timestamp|歌詞時刻',
  draft: '균등 분할 초안|Even spacing draft|均等分割案',
}
export function PhraseStarter({
  p,
  onOpen,
  query = '',
  slow,
}: {
  p: ToolProps
  onOpen?: () => void
  query?: string
  slow?: SlowPreview
}) {
  const { s } = p,
    { c, listen } = context(p)
  const { index: requested, kind } = suggestPhrase(query)
  const currentTitle = originals.findIndex(([title]) => s.song.name.includes(title))
  const init =
    slow?.index ??
    (requested >= 0 ? requested : currentTitle >= 0 ? currentTitle : Number(c.drafts.get('stpr') ?? 0))
  const [ix, pick] = useState(init),
    [root, change] = useState(slow?.root ?? 60),
    [tempo, rate] = useState(slow?.bpm ?? examples[init].bpm)
  const [topic, setTopic] = useState<Topic>(() =>
    kind && requested === init && hasSound(init, kind) ? kind : 'all',
  )
  const [mark, setMark] = useState(slow?.slot ?? '')
  const [custom, changeText] = useState<Cue>({ text: '', original: '', t: 0 })
  const edit = (cue: Cue) => {
    p.player.stop()
    setMark('')
    changeText(cue)
  }
  const x = examples[ix]
  const token = reading({ ...custom, text: custom.original ?? '' })
  const use = !!custom.original?.trim()
  const sample =
    use && token.ready && token.m.length <= 96
      ? {
          ...x,
          name: tr('내 가사', 'My lyrics', '自分の歌詞'),
          citation: '',
          words: [
            [custom.original!, custom.kana || token.kana, custom.meaning || '', custom.spoken],
          ] as typeof x.words,
        }
      : x
  const demo = useMemo(() => {
    try {
      return makePhrase(sample, root, s.prefs.a4, tempo)
    } catch {
      return undefined
    }
  }, [ix, root, tempo, s.prefs.a4, custom])
  const current = demo?.lyrics?.cues ?? []
  const valid = demo && (!use || sample !== x)
  const slots = useMemo(() => (valid ? phraseSlots(demo, [0, demo.duration]) : []), [valid, demo])
  const cursor = useMoraCursor(p.player, slots)
  const marked =
    slots.find((q) => slotID(q) === mark) ??
    (!use && topic !== 'all' ? slots.find((q) => q.m.kind === topic) : undefined)
  const selectSong = (k: number, filter: Topic) => {
    setTopic(filter)
    pick(k)
    c.drafts.set('stpr', String(k))
    if (k !== ix) rate(examples[k].bpm)
    edit({ text: '', original: '', t: 0 })
  }
  const open = () => {
    if (!valid) return
    p.player.stop()
    if (!use) demo.catalog = { 가수: artist, 언어: '日本語', 갈래: 'J-POP', '내 선곡 이유': label(x.focus) }
    c.drafts.delete('requested-title')
    c.drafts.set('stpr', String(ix))
    onOpen?.()
    c.practice(demo, tempo, true, p.r)
    c.drafts.delete('phrase-start')
    const r: Segment = [0, demo.duration]
    if (marked) c.drafts.set('jp-slot/' + phraseTag(demo.uid, c.key, c.tempo, r), slotID(marked))
    c.browse(p.id, r)
  }
  return (
    <section className="jp-example">
      {!use && <OriginalPicker index={ix} topic={topic} choose={selectSong} />}
      {slow && !use && ix === slow.index && (
        <small className="jp-preview-rate" role="status">
          {tr('건반 미리보기', 'Piano preview', '鍵盤プレビュー')} · {slow.from} → {tempo} BPM
        </small>
      )}
      {valid && (
        <div className="jp-sheet">
          <PhraseText s={s} cues={current} />
          <MoraStrip cursor={cursor} slots={slots} active={marked} preview>
            {(q, i, keys) => (
              <button
                {...keys}
                key={slotID(q)}
                data-kind={q.m.kind}
                aria-pressed={q === marked}
                type="button"
                aria-label={
                  q.m.kana + ' · ' + (i + 1) + ' · ' + tr('앞뒤 듣기', 'Play in context', '前後を聴く')
                }
                onClick={() => {
                  setMark(slotID(q))
                  if (!demo.guide) return
                  const context = contextWindow(slots, q, [0, demo.duration], 0)
                  p.player.play(
                    '♩ ' +
                      (i + 1) +
                      ' · ' +
                      q.m.kana +
                      ' · ' +
                      tr('앞뒤 모라', 'Adjacent morae', '前後のモーラ'),
                    [demo.guide],
                    context,
                  )
                }}
              >
                <span lang="ja">{q.m.kana}</span>
              </button>
            )}
          </MoraStrip>
        </div>
      )}
      {use && !valid && (
        <p role="status">
          {tr(
            '96모라 이내로 가나 독음을 입력하세요.',
            'Enter a kana reading up to 96 morae.',
            '96モーラ以内の読みを入力してください。',
          )}
        </p>
      )}
      <div className="tools jp-primary">
        {valid && listen(demo.guide, [0, demo.duration], tr('▶ 건반 듣기', '▶ Piano', '▶ 鍵盤を聴く'))}
        <button className="primary" disabled={!valid} onClick={open}>
          {tr('이 소절로 시작', 'Use this phrase', 'この一節で開始')}
        </button>
      </div>
      <small>
        {!use && (
          <>
            {tr('작사', 'Lyrics by', '作詞')} {x.writer} ·{' '}
            <a target="_blank" rel="noreferrer noopener" href={x.citation}>
              {tr('가사 출처 · 歌ネット', 'Words · 歌ネット', '出典・歌ネット')} ↗
            </a>
            <br />
          </>
        )}
        {tr('음높이와 속도는 연습용입니다.', 'Practice pitch and tempo.', '練習用の音程とテンポです。')}
      </small>
      <ReadingDisplay s={s} />
      <details>
        <summary>
          {noteName(root)} · {tempo} BPM　{tr('높이·속도 조절', 'Pitch & speed', '高さと速さ')}
        </summary>
        <div className="fields">
          <Num
            title={tr('시작 음 · MIDI', 'Root · MIDI', '開始音 · MIDI')}
            value={root}
            min={36}
            max={80}
            set={(v) => {
              p.player.stop()
              change(v)
            }}
          />
          <Num
            title="BPM"
            value={tempo}
            min={45}
            max={230}
            set={(v) => {
              p.player.stop()
              rate(v)
            }}
          />
        </div>
      </details>
      <details>
        <summary>{tr('내 가사로 바꾸기', 'Use my lyrics', '自分の歌詞で練習')}</summary>
        <ReadingFields value={custom} update={edit} />
        {use && (
          <button onClick={() => edit({ t: 0, original: '', text: '' })}>
            {tr('선택한 곡으로 돌아가기', 'Back to selection', '選択曲に戻す')}
          </button>
        )}
      </details>
    </section>
  )
}
export function JapaneseMaterials({ p }: { p: ToolProps }) {
  const { c, song } = context(p)
  return (
    <details className="jp-material">
      <summary>{tr('내 곡으로 연습', 'Use my own song', '自分の曲で練習')}</summary>
      <div className="tools">
        <Command
          symbol="import"
          label={tr('곡 불러오기', 'Import song', '曲を読込')}
          onClick={() => c.requestMaterial(p.id, p.r, 'import')}
        />
        <Command
          symbol="library"
          label={tr('곡 보관함', 'Song library', '曲ライブラリ')}
          onClick={() => c.requestMaterial(p.id, p.r, 'library')}
        />
        {song.guide && (
          <button onClick={() => c.requestMaterial(p.id, p.r, 'lyrics')}>
            {tr('발음 자동 인식', 'Recognize vocals', '発音を認識')}
          </button>
        )}
        {p.s.hasAudio && <AddScore lyrics />}
      </div>
      {p.s.hasAudio && (
        <details>
          <summary>{tr('가사 한 줄 추가', 'Add a line', '一行追加')}</summary>
          <AddLine p={p} />
        </details>
      )}
    </details>
  )
}
const unverifiedHint = {
  coverage:
    '이 구간 전체의 판정을 보류했어요. 가이드에 맞춰 소리를 조금 더 이어 보세요.|The entire passage is on hold. Sustain the sound a little longer with the guide.|この区間全体の判定を保留しました。ガイドに合わせて少し長めに伸ばしましょう。',
  short:
    '음높이가 잡힌 시간이 짧아요. 소리를 조금 더 이어 보세요.|Too little pitch data. Hold the sound a little longer.|音程を確認できた時間が短いです。少し長めに伸ばしましょう。',
  uncertain:
    '이 음을 따로 확인하지 못했어요. 앞뒤 소리와 함께 들어 보세요.|This note could not be isolated. Listen to it in context.|この音だけでは確認できませんでした。前後と一緒に聴きましょう。',
  silence:
    '소리가 입력 기준보다 작아요. 내 녹음이 들리는지 확인하세요.|The input fell below the threshold. Check whether you can hear your take.|入力が基準を下回りました。録音した声を確認しましょう。',
  gap: '이 구간의 녹음 정보가 부족해요. 앞뒤 모라와 함께 다시 녹음해 보세요.|Not enough recorded data. Retry with adjacent morae.|録音データが足りません。前後のモーラと録り直しましょう。',
  clipped:
    '녹음이 너무 커서 소리가 찌그러질 수 있어요. 입력을 낮춰 보세요.|The input may be clipping. Reduce the recording level.|音が割れている可能性があります。入力を下げましょう。',
  leak: '가이드 소리가 섞였을 수 있어요. 이어폰으로 다시 들어 보세요.|The guide may have bled into the take. Check with headphones.|ガイドの音が混ざった可能性があります。イヤホンで確認しましょう。',
  manual:
    '직접 조정하거나 보류한 음이에요. 녹음을 듣고 확인하세요.|This note was edited or put on hold. Check the recording.|編集または保留された音です。録音を確認しましょう。',
  mix: '반주와 목소리가 섞여 있어요.|The take includes accompaniment.|伴奏が混ざっています。',
  latency:
    '입력 지연을 점검한 뒤 박자를 확인하세요.|Check input delay before reviewing timing.|入力遅延を確認してからリズムを調べましょう。',
} satisfies Record<NonNullable<Feedback['holdReason']>, string>

type RetryHint = {
  reason: NonNullable<Feedback['holdReason']>
  next?: () => void
  preview?: SlowPreview
  prepare: (preview: SlowPreview) => void
}

export function MoraDetail({
  p,
  slot: q,
  slots,
  range,
  retry,
  faults,
  hint,
}: {
  p: ToolProps
  slot: Slot
  slots: Slot[]
  range: Segment
  retry?: () => void
  faults?: Feedback[]
  hint?: RetryHint
}) {
  const { c, here, listen, guide, voice, add, take, song } = context(p)
  const saved = here.find(
    (e) =>
      e.tag === '?' &&
      e.key === c.key &&
      Math.abs(e.range[0] * e.tempo - q.range[0] * c.tempo) < 0.01 &&
      e.values?.[0] === q.index &&
      e.values?.[1] === q.part,
  )
  const playback = moraPlayback(slots, q, range, voice)
  if (!playback) return null
  const { clip, replay, guide: listenRange, wider } = playback
  const contextLabel = wider ? tr(' · 앞뒤 포함', ' in context', '・前後も') : ''
  const d =
    q.m.vowel &&
    voice &&
    clip &&
    timing(
      voice,
      song.lyrics!.cues,
      q.index,
      !!take?.conditions?.checked && !take.conditions.freeTime && q.origin !== 'draft',
      undefined,
      q.part,
    )
  return (
    <div className="jp-focus">
      <div aria-live="polite" aria-atomic="true">
        <b lang="ja">{q.m.kana}</b> <strong>{label(kindNames[q.m.kind])}</strong> ·{' '}
        {q.m.roman === 'cl' ? 'っ' : q.m.roman === 'N' ? 'n' : q.m.roman} / {q.m.ko}
      </div>
      <small>
        {label(timingNames[q.origin])} · {span(q.range)}
      </small>
      {faults?.map((n) => (
        <span className="jp-relisten" key={n.index}>
          {feedbackText(n)}
        </span>
      ))}
      {hint && (
        <div className="jp-unverified">
          <p role="status">
            <strong>{tr('미확인', 'Unverified', '未確認')} · </strong>
            {label(unverifiedHint[hint.reason])}
          </p>
          {(hint.preview || hint.next) && (
            <div className="tools">
              {hint.preview && (
                <button onClick={() => hint.preview && hint.prepare(hint.preview)}>
                  {tr('느리게 준비', 'Slow preview', 'ゆっくり練習')} · {hint.preview.bpm} BPM
                </button>
              )}
              {hint.next && (
                <button onClick={hint.next}>{tr('다음 미확인', 'Next unverified', '次の未確認')} →</button>
              )}
            </div>
          )}
        </div>
      )}
      {d ? (
        <p className="jp-vowel">
          {tr('내 모음 추정', 'Estimated vowel', '自分の推定母音')} {d.vowel.toFixed(3)} s ·{' '}
          {d.delta != null
            ? vowelDifference(d.reference, d.delta)
            : q.origin === 'draft'
              ? tr(
                  '모라 시작을 확인하면 비교할 수 있어요.',
                  'Confirm mora starts to compare.',
                  'モーラ開始位置の確認後に比較できます。',
                )
              : take?.conditions?.freeTime
                ? tr('자유 박자 · 시차 미표시', 'Free timing · no comparison', '自由テンポ・時差なし')
                : tr(
                    '입력 지연 미확인 · 시차 미표시',
                    'Latency unchecked · no comparison',
                    '遅延未確認・時差なし',
                  )}
        </p>
      ) : (
        q.m.vowel &&
        clip &&
        voice?.diction && (
          <p className="jp-vowel">
            {tr(
              '내 모음 시작 미확인 · 앞뒤를 함께 들어 보세요.',
              'Vowel onset unclear. Listen in context.',
              '母音の開始は未確認です。前後も聴いてください。',
            )}
          </p>
        )
      )}
      {q.m.kind === 'stop' && (
        <p>
          {q.origin === 'plan'
            ? tr(
                '건반이 한 모라 쉬어요. 다음 소리가 시작되는 때를 들어 보세요.',
                'The piano rests for one mora. Listen for the next onset.',
                '鍵盤が一拍休みます。次の音の入りを聴きましょう。',
              )
            : tr(
                '앞 소리를 닫고 다음 소리가 시작되는 때를 들어 보세요.',
                'Listen for the gap before the next sound.',
                '前の音を止めて次の音が入る瞬間を聴きましょう。',
              )}
        </p>
      )}
      {q.m.weak && (
        <p>
          {tr(
            '말할 때 모음이 약해질 수 있어요. 노래에서는 원곡을 듣고 모음을 살릴지 고르세요.',
            'Possible devoicing in speech. Check the sung vowel by ear.',
            '話し言葉で無声化しやすい母音。歌では原曲を聴いて確認。',
          )}
        </p>
      )}
      {q.m.sustain && (
        <p>
          {tr('앞 모음이 이어지는지 들어 보세요.', 'Listen for a sustained vowel.', '前の母音が続くか確認。')}
        </p>
      )}
      <div className="tools">
        {listenRange && listen(guide, listenRange, tr('▶ 가이드', '▶ Guide', '▶ ガイド') + contextLabel)}
        {replay &&
          listen(
            voice,
            replay,
            (isModel(take)
              ? tr('▶ 낭독·시범', '▶ Speech / model', '▶ 朗読・見本')
              : tr('▶ 내 소리', '▶ My voice', '▶ 自分')) +
              (clip && (replay[0] < clip[0] || replay[1] > clip[1]) ? contextLabel : ''),
          )}
        <button
          aria-pressed={!!saved}
          onClick={() =>
            saved
              ? amend(p.s, saved)
              : add({ tag: '?', range: q.range, text: q.m.kana, values: [q.index, q.part] })
          }
        >
          {saved
            ? tr('표시 해제', 'Unmark', '印を外す')
            : tr('어려운 모라로 표시', 'Mark for later', '苦手に追加')}
        </button>
        {take && clip && clip[1] - clip[0] >= 0.05 && (
          <button
            data-related="K04"
            onClick={() => {
              p.player.stop()
              c.browse('K04', clip)
            }}
          >
            {tr('이 모라에 질문', 'Ask about this mora', 'このモーラに質問')} →
          </button>
        )}
        {retry && (
          <button onClick={retry}>● {tr('앞뒤 모라와 녹음', 'Record in context', '前後と録音')}</button>
        )}
      </div>
    </div>
  )
}
function feedbackText(n: Feedback) {
  const signed = (x: number) => (x > 0 ? '+' : '') + Math.round(x)
  return [
    n.delta == null ? '' : tr('음높이', 'Pitch', '音程') + ' ' + signed(n.delta) + ' ct',
    n.entry == null ? '' : tr('진입', 'Entry', '入り') + ' ' + signed(n.entry) + ' ms',
    n.duration == null ? '' : tr('길이', 'Duration', '長さ') + ' ' + signed(n.duration) + ' ms',
  ]
    .filter(Boolean)
    .join(' · ')
}
function Trainer({ p, prepare }: { p: ToolProps; prepare: RetryHint['prepare'] }) {
  const { r } = p,
    { c, song, guide, voice, take, listen } = context(p)
  const cues = song.lyrics!.cues,
    sequence = regionCues(cues, r, song.duration)
  const tag = phraseTag(song.uid, c.key, c.tempo, r)
  const noteDraft = 'jp-note/' + tag
  const [selected, choose] = useState(() =>
      c.drafts.get('phrase-start')?.startsWith(tag + '/')
        ? Number(c.drafts.get('phrase-start')!.split('/').at(-1))
        : undefined,
    ),
    [mem, setFocus] = useState(() => c.drafts.get('jp-slot/' + tag) ?? ''),
    [notes, write] = useState(() => c.drafts.get(noteDraft) ?? '')
  const focus = (key: string) => {
    if (key) c.drafts.set('jp-slot/' + tag, key)
    else c.drafts.delete('jp-slot/' + tag)
    setFocus(key)
  }
  const offset = Math.max(
    0,
    sequence.findIndex((q) => q.i === selected),
  )
  const rows = sequence.slice(offset, offset + 5)
  const f = rows[0]
  const cueR: Segment = [Math.max(r[0], f.cue.t), Math.min(rows.at(-1)!.end, r[1])]
  const slots = rows
    .flatMap(({ cue, i, end }) => moraSlots(cue, i, end))
    .filter((q) => intersect(q.range, cueR))
  const played = recordedPart(cueR, voice)
  const sample = isModel(take) || take?.conditions?.intent === '낭독 재현'
  const clip = sample ? undefined : played
  const { notes: heard, hold } = useMemo<Review>(
    () => (clip && take && guide && !p.s.demo ? heardPhrase(song, take, clip) : { notes: [] }),
    [
      voice,
      voice?.frames,
      guide,
      guide?.frames,
      take,
      take?.conditions,
      take?.edits,
      song,
      cues,
      clip?.[0],
      clip?.[1],
    ],
  )
  const { hits, holds, held, faults, partial, complete, pitch, rhythm } = moraReview(slots, heard)
  const first = slots.find((x) => hits.has(slotID(x)))
  const unverified = slots.filter((x) => holds.has(slotID(x)))
  const active = slots.find((x) => slotID(x) === mem) ?? first ?? unverified[0] ?? slots[0]
  const part = active && contextWindow(slots, active, cueR)
  const decisions = new Set<string>()
  const weak = (c.book.entries ?? [])
    .filter((e) => {
      if (e.source !== song.uid || e.key !== c.key) return false
      if (e.tool === 'N034' && e.link && ['?', '✓'].includes(e.tag)) {
        if (decisions.has(e.link)) return false
        decisions.add(e.link)
      }
      return e.tag === '?' && ['JP', 'N034', 'F03'].includes(e.tool)
    })
    .map((e) => ({ ...e, range: e.range.map((t) => (t * e.tempo) / c.tempo) as Segment }))
    .filter((e) => intersect(e.range, [0, song.duration]))
  const changeStart = (i: number) => {
    c.drafts.set('phrase-start', tag + '/' + i)
    choose(i)
    focus('')
    p.player.stop()
  }
  const sing = (range: Segment, keepFocus = false) => {
    c.drafts.set('phrase-start', tag + '/' + f.i)
    if (active && keepFocus) focus(slotID(active))
    if (notes) c.drafts.set(noteDraft, notes)
    else c.drafts.delete(noteDraft)
    record(p, { tag: '♪', text: notes }, { intent: '따라 부르기', noteDraft }, range)
  }
  const line = useRef<HTMLDivElement>(null)
  const jump = (key: string) => {
    focus(key)
    p.player.stop()
    requestAnimationFrame(() => {
      const current = line.current
      current
        ?.querySelector<HTMLElement>('.jp-units button[aria-pressed="true"]')
        ?.focus({ preventScroll: true })
      current?.querySelector<HTMLElement>('.jp-focus')?.scrollIntoView({ block: 'nearest' })
    })
  }
  const heldIndex = unverified.indexOf(active)
  const reason = active && holds.get(slotID(active))?.[0]?.holdReason
  const hint: RetryHint | undefined =
    heldIndex < 0
      ? undefined
      : {
          reason: reason ?? 'uncertain',
          next:
            unverified.length > 1
              ? () => jump(slotID(unverified[(heldIndex + 1) % unverified.length]))
              : undefined,
          preview:
            hold?.kind !== 'clipped' &&
            (reason === 'short' || reason === 'uncertain' || reason === 'coverage')
              ? slowerPhrase(song, p.s.prefs.a4, c.key, c.tempo, active)
              : undefined,
          prepare,
        }
  const jumpTime = (range: Segment) => {
    const slot = slots.find((x) => intersect(x.range, range))
    if (slot) jump(slotID(slot))
    else p.select(range)
  }
  const comparison = tr('가이드 → 내 녹음', 'Guide → recording', 'ガイド → 自分')
  const pause = 0.32
  const cursor = useMoraCursor(p.player, slots, p.player.playing === comparison ? pause : undefined)
  const compare = () => {
    if (!clip || !voice || !guide) return
    const a = excerpt(guide, clip),
      b = excerpt(voice, clip)
    if (a && b) p.player.play(comparison, [joinAudio([a, b], pause)], clip)
  }
  const own = tr('▶ 내 녹음', '▶ My take', '▶ 自分の録音')
  const example = tr('▶ 소절 듣기', '▶ Phrase', '▶ 一節を聴く')
  const partly = clip && (clip[0] > cueR[0] + 0.05 || clip[1] < cueR[1] - 0.05)
  const mode = taskCriteria(take?.conditions).mode
  const timingHeld = !!(
    heard.length &&
    mode !== 'pitch' &&
    (!take?.conditions?.checked || take.conditions.freeTime)
  )
  const summaryText = hold
    ? tr('구간 판정 보류', 'Passage on hold', '区間の判定を保留')
    : faults.length
      ? tr('다시 들을 음', 'Revisit', '聞き直し') + ' ' + faults.length
      : !complete && !partial
        ? tr('소리로 비교해 보세요', 'Compare by ear', '耳で確認')
        : partial || held
          ? tr('일부 기준만 확인', 'Partial check', '一部の基準のみ確認')
          : tr('허용 범위 안', 'In range', '許容範囲内') + ' ' + complete + ' / ' + heard.length

  const source = examples.find((_, i) => song.uid?.startsWith('mora-' + originals[i][2] + '-'))
  return (
    <>
      <div className="tools jp-primary">
        {clip ? listen(voice, clip, own) : listen(guide, cueR, example)}
        <button className="primary" onClick={() => sing(cueR)}>
          ● {clip ? tr('다시 부르기', 'Retry', '歌い直す') : tr('소절 녹음', 'Record phrase', '一節を録音')}
        </button>
      </div>
      {p.s.microphoneDenied && (
        <div className="jp-mic-notice" role="status">
          {tr(
            '마이크를 허용하지 않아 녹음이 시작되지 않았어요. 듣기는 계속할 수 있어요. 녹음하려면 앱이나 사이트 설정에서 마이크를 허용하고 다시 눌러 주세요.',
            'Recording did not start. You can still listen. Allow the microphone in app or site settings and tap record again.',
            'マイクの許可がないため録音を開始できませんでした。再生はできます。アプリまたはサイトの設定でマイクを許可して、もう一度録音してください。',
          )}
        </div>
      )}
      {sample &&
        played &&
        listen(
          voice,
          played,
          take?.role === '강사 시범'
            ? tr('▶ 강사 시범', '▶ Teacher model', '▶ 講師の見本')
            : tr('▶ 낭독 녹음', '▶ Spoken take', '▶ 朗読の録音'),
        )}
      {clip && (
        <div className="jp-review">
          {partly && (
            <small>
              {tr('부분 녹음', 'Partial take', '部分録音')} · {span(clip)}
            </small>
          )}
          <div className="jp-step">
            <strong>{summaryText}</strong>
            {unverified.length ? (
              <button className="jp-held" onClick={() => jump(slotID(unverified[0]))}>
                {tr('미확인', 'Unverified', '未確認')} {held} · <span lang="ja">{unverified[0].m.kana}</span>{' '}
                ↓
              </button>
            ) : held ? (
              <span>
                {tr('미확인', 'Unverified', '未確認')} {held}
              </span>
            ) : null}
            {first && (
              <button onClick={() => jump(slotID(first))}>
                {first.m.kana} · {tr('여기부터 확인', 'Start here', 'ここから確認')} ↓
              </button>
            )}
          </div>
          {!!heard.length && (
            <small className="jp-evidence">
              {mode !== 'rhythm' && (
                <span>
                  {tr('음정 확인', 'Pitch checked', '音程確認')} {pitch}/{heard.length}
                </span>
              )}
              {mode !== 'pitch' && (
                <span>
                  {timingHeld
                    ? take?.conditions?.freeTime
                      ? tr('자유 박자 · 리듬 보류', 'Free timing · rhythm on hold', '自由テンポ・リズム保留')
                      : tr(
                          '입력 지연 미확인 · 리듬 보류',
                          'Latency unknown · rhythm on hold',
                          '遅延未確認・リズム保留',
                        )
                    : tr('리듬 확인', 'Rhythm checked', 'リズム確認') + ' ' + rhythm + '/' + heard.length}
                </span>
              )}
            </small>
          )}
          {hold && <PhraseCheck key={take?.id} hold={hold} />}
          {guide && (
            <div className="tools">
              {listen(guide, cueR, example)}
              {clip[1] - clip[0] <= 120 && <button onClick={compare}>▶ {comparison}</button>}
            </div>
          )}
        </div>
      )}
      <div className="jp-line">
        <strong>
          {slots.length ? slots.length + tr('모라', ' morae', 'モーラ') : tr('한 소절', 'Phrase', '一節')}
        </strong>
        {sequence.length > 1 && (
          <Choose
            name={tr('여기부터', 'Start at', 'ここから')}
            items={sequence.map((x) => [
              String(x.i),
              x.cue.t.toFixed(2) + 's · ' + (x.cue.original || x.cue.text),
            ])}
            value={String(f.i)}
            set={(n) => changeStart(+n)}
          />
        )}
      </div>
      <div className="jp-practice-line" ref={line}>
        <div className="jp-sheet">
          <PhraseText s={p.s} cues={rows.map((x) => x.cue)} />
          <MoraStrip cursor={cursor} slots={slots} active={active}>
            {(q, _i, keys) => (
              <button
                {...keys}
                key={q.index + '-' + q.part}
                data-kind={q.m.kind}
                data-revisit={hits.has(slotID(q)) || undefined}
                data-unverified={holds.has(slotID(q)) || undefined}
                aria-description={holds.has(slotID(q)) ? tr('미확인', 'Unverified', '未確認') : undefined}
                title={
                  hits.has(slotID(q))
                    ? tr('다시 들을 음', 'Revisit note', '聞き直す音')
                    : holds.has(slotID(q))
                      ? tr('미확인', 'Unverified', '未確認')
                      : undefined
                }
                aria-pressed={active === q}
                onClick={() => jump(slotID(q))}
              >
                <span lang="ja">{q.m.kana}</span>
              </button>
            )}
          </MoraStrip>
        </div>
        {active ? (
          <MoraDetail
            p={p}
            slot={active}
            slots={slots}
            range={cueR}
            faults={hits.get(slotID(active))}
            hint={hint}
            retry={
              part && (part[0] > cueR[0] + 0.05 || part[1] < cueR[1] - 0.05)
                ? () => sing(part, true)
                : undefined
            }
          />
        ) : (
          <p>
            {tr(
              '한자가 있다면 원문 아래에 후리가나를 추가하세요.',
              'Add furigana for kanji below.',
              '下で漢字にふりがなを付けてください。',
            )}
          </p>
        )}
      </div>
      <ReadingDisplay s={p.s} />
      {clip && voice && (
        <>
          <Trace lines={[guide?.frames, voice.frames]} r={clip} />
          <div className="tools">
            <button onClick={() => void p.s.diction(true)}>
              {tr('모라 시각 분석', 'Analyze timing', 'モーラ時刻を解析')}
            </button>
            {['N131', 'N001', 'F08', 'F04'].map((id) => (
              <button key={id} data-related={id} onClick={() => c.browse(id, clip)}>
                {title(id)} ›
              </button>
            ))}
          </div>
          {!!faults.length && (
            <details>
              <summary>
                {tr('다시 들을 음', 'Revisit notes', '聞き直す音')} · {faults.length}
              </summary>
              {faults.map((n) => (
                <button
                  className="jp-issue"
                  key={n.index}
                  onClick={() => {
                    const found = slots.find((x) => hits.get(slotID(x))?.includes(n))
                    if (found) jump(slotID(found))
                    const r = intersect(n.range, clip)
                    if (r) p.player.play('#' + n.index, [voice], r)
                  }}
                >
                  #{n.index} · {span(n.target ?? n.range)} · {feedbackText(n)}
                </button>
              ))}
            </details>
          )}
        </>
      )}
      {source && (
        <small className="jp-origin">
          {artist} · {source.name}　{tr('작사', 'Lyrics by', '作詞')} {source.writer} ·{' '}
          <a target="_blank" rel="noreferrer noopener" href={source.citation}>
            {tr('가사 출처 · 歌ネット', 'Words · 歌ネット', '出典・歌ネット')} ↗
          </a>
          <br />
          {tr(
            '건반 연습용 음높이와 박자입니다.',
            'Practice pitches and rhythm.',
            '練習用の音程とリズムです。',
          )}
        </small>
      )}
      <details open={!active || undefined}>
        <summary>
          {tr('읽기·뜻·모라 시각 편집', 'Reading, meaning and timing', '読み・意味・時刻の編集')}
        </summary>
        <CueEditor key={f.i + '-' + JSON.stringify(f.cue)} p={p} index={f.i} />
        <Undo p={p} />
      </details>
      <details>
        <summary>
          {tr('표시한 모라와 연습 메모', 'Flagged morae and notes', '苦手なモーラとメモ')} · {weak.length}
        </summary>
        <Field
          title={tr('다음 녹음에 남길 메모', 'Note for next take', '次の録音のメモ')}
          value={notes}
          set={write}
        />
        <div className="tools">
          {weak.map((e) => (
            <button key={e.id} onClick={() => jumpTime(e.range)}>
              {e.text} · {span(e.range)}
            </button>
          ))}
        </div>
      </details>
    </>
  )
}
export default function Japanese(p: ToolProps) {
  const { song, c } = context(p)
  const active = regionCues(song.lyrics?.cues ?? [], p.r, song.duration).some(({ cue }) => japaneseCue(cue))
  const [query, setQuery] = useState(() => c.drafts.get('requested-title') ?? '')
  const [slow, setSlow] = useState<SlowPreview>()
  const [picking, switcher] = useState(() => suggestPhrase(query).index >= 0)
  useLayoutEffect(() => {
    c.drafts.delete('requested-title')
  }, [c])
  const studio = useRef<HTMLDivElement>(null)
  const started = useRef(false)
  useLayoutEffect(() => {
    let cancelled = false
    const frame = requestAnimationFrame(async () => {
      const actions = studio.current?.querySelector<HTMLElement>('.jp-primary')
      if (!actions) return
      if (started.current) actions.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true })
      started.current = false
      // A new song replaces a tall picker without changing the tool ID.
      // Do not inherit its scroll position or reset scrolling on live updates.
      const body = actions.closest<HTMLElement>('.dialog-body')
      const short = body?.clientHeight ?? window.innerHeight
      const tabs = body?.querySelector<HTMLElement>('.coach-tabs')
      if (body && tabs && (!active || picking)) {
        // Font substitution can temporarily give a reading an extra line.
        // Measure the bundled fonts once, without undoing a user's scroll.
        if (document.fonts?.status === 'loading') {
          const initial = body.scrollTop
          await document.fonts.ready
          if (cancelled || !actions.isConnected || body.scrollTop !== initial || p.player.playing) return
        }
        // In a short viewport leave a complete row under the sticky tabs.
        // Scrolling just enough to expose Start can cut the heading in half.
        const top = tabs.getBoundingClientRect().bottom + 4
        const bottom = body.getBoundingClientRect().bottom - 4
        const end = actions.getBoundingClientRect().bottom
        const start = body.querySelector<HTMLElement>('.tool-head')?.getBoundingClientRect().top
        if (end <= bottom && start != null && start >= top) return
        const sections = body.querySelectorAll<HTMLElement>(
          '.tool-head,.tool-title,.jp-change,.jp-songs,.jp-example .jp-primary',
        )
        const first = Array.from(sections)
          .map((x) => x.getBoundingClientRect())
          .find((b) => b.height > 0 && end - b.top <= bottom - top)
        if (first) {
          body.scrollTop += first.top - top
          return
        }
      }
      // A permission prompt opens a fresh sheet. ResizeObserver may still
      // have its old sticky offset during the first frame of that animation.
      if (body && tabs && active && !picking && short < 405) {
        body.scrollTop += actions.getBoundingClientRect().top - tabs.getBoundingClientRect().bottom - 6
      } else actions.scrollIntoView({ block: 'nearest' })
    })
    return () => {
      cancelled = true
      cancelAnimationFrame(frame)
    }
  }, [song.uid, active, picking])
  const close = () => {
    setSlow(undefined)
    setQuery('')
    switcher(false)
    p.player.stop()
  }
  return (
    <div className="jp-studio" ref={studio}>
      {(active || c.before) && (
        <div className="jp-step jp-change">
          {c.before && (
            <button
              onClick={() => {
                close()
                const previousRange = c.before?.()
                c.browse(p.id, previousRange ?? c.range)
              }}
            >
              {tr('이전 곡으로 돌아가기', 'Return to previous song', '元の曲に戻る')}
            </button>
          )}
          {active && (
            <button
              aria-expanded={picking}
              onClick={() => {
                if (picking) close()
                else {
                  p.player.stop()
                  switcher(true)
                }
              }}
            >
              {picking
                ? tr('소절로 돌아가기', 'Back to phrase', '一節に戻る')
                : tr('다른 곡 고르기', 'Change song', '曲を選ぶ')}
            </button>
          )}
        </div>
      )}
      {active && !picking ? (
        <Trainer
          key={song.uid + p.r.join('/')}
          p={p}
          prepare={(preview) => {
            p.player.stop()
            setSlow(preview)
            switcher(true)
          }}
        />
      ) : (
        <PhraseStarter
          p={p}
          query={query}
          slow={slow}
          onOpen={() => {
            started.current = true
            close()
          }}
        />
      )}
      <JapaneseMaterials p={p} />
      {[
        {
          label: tr('발음과 가사 연습', 'Pronunciation & lyrics', '発音と歌詞の練習'),
          ids: ['N142', 'N033', 'N042', 'N034', 'N037'],
        },
        { label: tr('내 녹음 복습', 'Review my take', '自分の録音を復習'), ids: ['N043', 'N017'] },
        { label: tr('질문과 레슨', 'Questions & lessons', '質問とレッスン'), ids: ['K04', 'N113', 'N143'] },
      ].map((section) => (
        <details className="jp-more" key={section.ids[0]}>
          <summary>{section.label}</summary>
          <div className="jp-routes">
            {section.ids.map((id) => (
              <button key={id} data-related={id} onClick={() => c.browse(id)}>
                {title(id)} ›
              </button>
            ))}
          </div>
        </details>
      ))}
    </div>
  )
}
