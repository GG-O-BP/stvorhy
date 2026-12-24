import { Command } from '../../Command.tsx'
import { useLayoutEffect, useRef, useState } from 'react'
import type { Cue } from '../../audio/core.ts'
import { reading, hiragana, fromRomaji, parseKana } from '../../audio/kana.ts'
import type { Lexeme } from '../../audio/reading.ts'
import { suggestReading } from '../../audio/readCandidates.ts'
import { Field, Num, Check } from '../fields.tsx'
import { context, Choose, type ToolProps } from '../tools/shared.tsx'
import { tr } from '../tools/catalog.ts'
import { keepDiction } from '../tools/words.ts'
import { editReading, moraSlots, rephrase } from './mora.ts'

export async function changeCues(p: ToolProps, cues: Cue[]) {
  const { c, song, voice } = context(p),
    prev = song.lyrics?.cues ?? []
  if (p.s.liveOn || p.s.waiting || p.s.stage) return
  c.lyricUndo = { source: song.uid, previous: { cues: prev, voice: voice?.diction } }
  const keep = keepDiction(prev, cues, voice?.diction)
  const mixed = cues.some((x) => x.lang && x.lang !== 'ja') || song.lyrics?.language === 'multi'
  await p.s.updateLyrics({ language: mixed ? 'multi' : 'ja', cues }, keep, true)
}
export function Undo({ p }: { p: ToolProps }) {
  const { c, song } = context(p),
    undo = c.lyricUndo
  if (
    !undo ||
    undo.source !== song.uid ||
    undo.applied !== song.lyrics?.cues ||
    undo.take !== p.s.current?.id
  )
    return null
  return (
    <button
      onClick={() => {
        c.lyricUndo = undefined
        void p.s
          .updateLyrics(
            undo.previous.cues.length
              ? { language: undo.previous.language ?? 'ja', cues: undo.previous.cues }
              : undefined,
            undo.previous.voice,
            true,
            true,
          )
          .catch(p.s.error)
      }}
    >
      {tr('직전 편집 취소', 'Undo last edit', '直前の編集を戻す')}
    </button>
  )
}
export function ReadLayers({ cue }: { cue: Cue }) {
  const data = reading(cue)
  if (cue.lang && cue.lang !== 'ja')
    return (
      <div className="jp-layers">
        <strong lang={cue.lang === 'en' ? 'en' : undefined}>{cue.original || cue.text}</strong>
        {cue.text !== cue.original && <p>{cue.text}</p>}
        {cue.readingKo && <span lang="ko">{cue.readingKo}</span>}
        {cue.ipa && <p>/{cue.ipa}/</p>}
        {cue.meaning && <p>{cue.meaning}</p>}
      </div>
    )
  return (
    <div className="jp-layers">
      <ruby lang="ja">
        {cue.original || data.kana || cue.text}
        <rt>{cue.kana || (data.ready ? data.kana : '')}</rt>
      </ruby>
      {data.ready && (
        <p>
          <span lang="ja-Latn">{data.roman}</span>　<span lang="ko">{data.ko}</span>
        </p>
      )}
      {cue.spoken && cue.spoken !== cue.kana && (
        <small>
          {tr('노래할 소리', 'Sung reading', '歌う音')}　{cue.spoken}
        </small>
      )}
      {cue.meaning && <p>{cue.meaning}</p>}
      {cue.ipa && <p>/{cue.ipa}/</p>}
    </div>
  )
}
export function ReadingFields({ value: v, update }: { value: Cue; update: (v: Cue) => void }) {
  const [tokens, set] = useState<Lexeme[]>([]),
    [busy, wait] = useState(false),
    [failed, error] = useState(false)
  const controller = useRef<AbortController | undefined>(undefined)
  const latest = useRef(v)
  const text = v.original ?? v.text
  useLayoutEffect(() => {
    latest.current = v
  })
  useLayoutEffect(() => {
    set([])
    error(false)
  }, [text])
  useLayoutEffect(() => () => controller.current?.abort(), [text, v.kana, v.spoken])
  const manual = (patch: Parameters<typeof editReading>[1]) => {
    controller.current?.abort()
    set([])
    error(false)
    update(editReading(v, patch))
  }
  const apply = (list: Lexeme[]) => {
    set(list)
    const kana = list.map((x) => x.kana).join(''),
      spoken = list.map((x) => x.sound).join('')
    update(editReading(latest.current, { original: text, kana, spoken: spoken === kana ? '' : spoken }))
  }
  const fill = async () => {
    const signal = (controller.current = new AbortController()).signal
    wait(true)
    error(false)
    try {
      const tokens = await suggestReading(text, signal)
      if (!signal.aborted) apply(tokens)
    } catch {
      if (!signal.aborted) error(true)
    } finally {
      if (controller.current?.signal === signal) {
        controller.current = undefined
        wait(false)
      }
    }
  }
  return (
    <>
      <Field
        title={tr('일본어 원문', 'Japanese text', '日本語の原文')}
        value={text}
        set={(original) => manual({ original, kana: '', spoken: '' })}
      />
      <div className="tools">
        <button disabled={busy || !text.trim()} onClick={() => void fill()}>
          {busy
            ? tr('사전 읽는 중…', 'Reading…', '辞書読込中…')
            : tr('기기에서 후리가나 찾기', 'Look up furigana offline', '端末でふりがな検索')}
        </button>
        <button
          disabled={!text.trim() || busy}
          onClick={() => manual({ kana: fromRomaji(hiragana(text)), spoken: '' })}
        >
          {tr('가나·로마자 변환', 'Convert kana / romaji', 'かな・ローマ字変換')}
        </button>
      </div>
      {failed && (
        <small role="status">
          {tr(
            '사전을 열지 못했습니다. 아래에서 직접 입력할 수 있습니다.',
            'Dictionary unavailable. Enter a reading below.',
            '辞書を開けません。手入力できます。',
          )}
        </small>
      )}
      {tokens.length > 0 && (
        <>
          <small>
            {tr(
              'IPA 사전의 읽기 후보입니다. 원곡과 다른 곳을 고쳐 주세요.',
              'Dictionary candidates. Check against the song.',
              '辞書の候補です。原曲に合わせて修正してください。',
            )}
          </small>
          {tokens.map((x, i) =>
            x.unknown ? (
              <small key={i}>
                {x.word} · {tr('직접 입력', 'Manual', '手入力')}
              </small>
            ) : x.alternatives.length ? (
              <Choose
                key={i}
                name={x.word}
                value={x.kana}
                items={[x.kana, ...x.alternatives].map((k) => [k, k])}
                set={(k) =>
                  apply(
                    tokens.map((y, j) =>
                      j === i
                        ? {
                            ...x,
                            kana: k,
                            sound: k,
                            alternatives: [x.kana, ...x.alternatives.filter((v) => v !== k)],
                          }
                        : y,
                    ),
                  )
                }
              />
            ) : null,
          )}
        </>
      )}
      <div className="fields">
        <Field
          title={tr('후리가나', 'Furigana', 'ふりがな')}
          value={v.kana ?? ''}
          set={(kana) => manual({ kana, spoken: '' })}
        />
        <Field
          title={tr('노래할 소리 · 가나', 'Sung kana', '歌う音・かな')}
          value={v.spoken ?? ''}
          set={(spoken) => manual({ spoken })}
        />
      </div>
      <Field
        title={tr('한국어 뜻 · 직접 입력', 'Korean meaning · manual', '韓国語訳・手入力')}
        value={v.meaning ?? ''}
        set={(meaning) => update({ ...v, meaning })}
      />
      <ReadLayers cue={v} />
    </>
  )
}
export function CueEditor({ p, index }: { p: ToolProps; index: number }) {
  const { song, listen, guide } = context(p),
    cues = song.lyrics!.cues,
    ref = cues[index]
  const [v, update] = useState(ref),
    [marks, position] = useState<number[]>()
  const end = cues[index + 1]?.t ?? song.duration
  const slots = moraSlots(v, index, end)
  const points = marks?.length === slots.length ? marks : slots.map((q) => q.range[0])
  const save = async () => {
    const next = rephrase(cues, index, {
      ...v,
      text:
        v.lang && v.lang !== 'ja'
          ? v.text
          : v.spoken?.trim() || v.kana?.trim() || v.original?.trim() || v.text,
    })
    if (marks && marks.length === slots.length) {
      next[index].marks = marks
      next[index].planned = false
      next[index].plannedEnd = undefined
    }
    await changeCues(p, next)
  }
  if (ref.locked)
    return (
      <div className="tool-line">
        <p>{tr('원문과 시각이 잠겨 있습니다.', 'Text and timing locked.', '原文と時刻を固定中。')}</p>
        <button onClick={() => void changeCues(p, rephrase(cues, index, { locked: false })).catch(p.s.error)}>
          {tr('잠금 해제', 'Unlock', '固定を解除')}
        </button>
      </div>
    )
  return (
    <div className="tool-line">
      <Choose
        name={tr('이 단어의 언어', 'Word language', '単語の言語')}
        value={v.lang ?? 'ja'}
        items={[
          ['ja', '日本語'],
          ['en', 'English'],
          ['other', tr('기타', 'Other', 'その他')],
        ]}
        set={(lang) => {
          position(undefined)
          update({
            ...v,
            lang: lang as Cue['lang'],
            mora: undefined,
            alignment: undefined,
            marks: undefined,
            kana: undefined,
            spoken: undefined,
            planned: undefined,
            plannedEnd: undefined,
            allowed: undefined,
          })
        }}
      />
      {!v.lang || v.lang === 'ja' ? (
        <ReadingFields
          value={v}
          update={(n) => {
            update(n)
            if (reading(n).kana !== reading(v).kana) position(undefined)
          }}
        />
      ) : (
        <>
          <Field
            title={tr('원문', 'Original', '原文')}
            value={v.original ?? v.text}
            set={(original) => update({ ...v, original })}
          />
          <Field
            title={tr('발음', 'Pronunciation', '発音')}
            value={v.text}
            set={(text) => update({ ...v, text })}
          />
          <Field
            title={tr('뜻', 'Meaning', '意味')}
            value={v.meaning ?? ''}
            set={(meaning) => update({ ...v, meaning })}
          />
        </>
      )}
      <div className="fields">
        <Field title="IPA" value={v.ipa ?? ''} set={(ipa) => update({ ...v, ipa })} />
        <Field
          title={tr('한글 독음 수정', 'Override Hangul', 'ハングル発音の修正')}
          value={v.readingKo ?? ''}
          set={(readingKo) => update({ ...v, readingKo })}
        />
      </div>
      {slots.length > 0 && (
        <details>
          <summary>
            {tr('모라 시작점 듣고 확인', 'Check mora onsets', 'モーラの開始を確認')} · {slots.length}
          </summary>
          <small>
            {tr(
              '균등 분할은 초안입니다. 가이드를 듣고 시점을 조정하세요.',
              'Equal spacing is a draft. Adjust by listening.',
              '均等分割は下書きです。聴いて調整してください。',
            )}
          </small>
          {slots.map((q, i) => (
            <div className="tools" key={i}>
              <Num
                title={q.m.kana + ' · s'}
                min={i ? points[i - 1] + 0.005 : v.t}
                max={(points[i + 1] ?? end) - 0.005}
                step={0.005}
                value={points[i]}
                set={(n) => position(points.map((t, k) => (k === i ? n : t)))}
              />
              {listen(guide, [points[i], points[i + 1] ?? end], '▶ ' + q.m.kana + ' ' + (i + 1))}
            </div>
          ))}
          <button onClick={() => position(points)}>
            {marks ? '✓ ' : ''}
            {tr('모든 시작점 확인', 'Confirm onsets', '全開始点を確認')}
          </button>
        </details>
      )}
      <Check
        title={tr('이 단어와 경계 잠금', 'Lock word and boundaries', '単語と境界を固定')}
        value={!!v.locked}
        set={(locked) => update({ ...v, locked })}
      />
      <div className="tools">
        <button
          className="primary"
          disabled={
            v.lang && v.lang !== 'ja' ? !v.text.trim() : !(v.spoken || v.kana || v.original || v.text)?.trim()
          }
          onClick={() => void save().catch(p.s.error)}
        >
          {tr('이 위치에 저장', 'Save here', 'この位置に保存')}
        </button>
      </div>
    </div>
  )
}
export function AddLine({ p }: { p: ToolProps }) {
  const { song } = context(p)
  const [v, set] = useState<Cue>({ t: p.r[0], text: '', original: '' })
  const [at, move] = useState(p.r[0])
  const current = song.lyrics?.cues ?? []
  const duplicate = current.some((x) => Math.abs(x.t - at) < 0.001)
  const m = parseKana(v.spoken || v.kana || v.original || '')
  return (
    <div className="tool-line">
      <ReadingFields value={v} update={set} />
      <Num
        title={tr('시작 시각 (초)', 'Start (s)', '開始（秒）')}
        value={at}
        min={0}
        max={song.duration - 0.001}
        step={0.01}
        set={move}
      />
      {duplicate && (
        <small>{tr('이미 가사가 있는 위치입니다.', 'A line already starts here.', '歌詞があります。')}</small>
      )}
      <Command
        symbol="add"
        label={tr('가사 한 줄 추가', 'Add a line', '一行追加')}
        disabled={duplicate || !m.length}
        onClick={() =>
          void changeCues(
            p,
            [...current, { ...v, t: at, text: v.spoken || v.kana || v.original! }].sort((a, b) => a.t - b.t),
          ).catch(p.s.error)
        }
      />
    </div>
  )
}
