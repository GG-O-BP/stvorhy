import { useState, useRef, useEffect, useMemo } from 'react'
import { SR, noteName, seconds, type Segment } from '../../audio/core.ts'
import {
  estimateSplit,
  localInstrumentModel,
  installInstrumentModel,
  instrumentModel,
} from '../../audio/stemSplit.ts'
import { mono, saveFile } from '../../audio/io.ts'
import { wave } from '../../audio/mix.ts'
import { combine } from '../ensemble.ts'
import { harmony, chordNames } from '../tools/music.ts'
import { applyMix } from '../tools/Arrange.tsx'
import { context, span, needGuide, Choose, History, type ToolProps } from '../tools/shared.tsx'
import { label, tr } from '../tools/catalog.ts'
import { Field, Num, Check } from '../fields.tsx'
import { excerpt } from '../listening.ts'
import { chordCandidates, voicing, swapLead } from './soundstage.ts'
import { piano } from '../piano.ts'

function Chords(p: ToolProps) {
  const { r, s } = p,
    { c, song, here, listen, add } = context(p)
  const [name, edit] = useState('Cmaj7'),
    [octave, shift] = useState(4),
    [tone, pick] = useState(0)
  const [results, set] = useState<ReturnType<typeof chordCandidates>>()
  const guess = useRef('')
  const change = (symbol: string) => {
    edit(symbol)
    pick(0)
  }
  const { a4 } = s.prefs
  const info = useMemo(() => {
    try {
      return voicing(name, octave)
    } catch {
      return undefined
    }
  }, [name, octave])
  const bass = tr('베이스', 'Bass', 'ベース'),
    voice = tr('부를 음', 'Sing', '歌う音')
  const key = String([song.uid, s.offset, r, a4])
  const backing = song.backing
  const note = info?.voices[tone]
  useEffect(() => p.player.stop(), [name, a4, octave, note, ...r])
  const samples = useMemo(
    () =>
      info && note != null
        ? {
            low: harmony([info.low], 1.2, a4),
            sing: harmony([note], 1.2, a4),
            all: harmony([info.low, ...info.voices], 1.7, a4),
          }
        : undefined,
    [info, note, a4],
  )
  return (
    <>
      <p>
        {tr(
          '코드를 입력하고 전위를 바꿔 보세요. 아래 음을 먼저 듣고 내가 부를 음을 고릅니다.',
          'Enter a chord and try inversions. Listen to the bass before choosing your note.',
          'コードの転回形を変えて、低音を聴いてから歌う音を選択。',
        )}
      </p>
      <div className="fields">
        <Field title={tr('코드', 'Chord', 'コード')} value={name} set={change} />
        <Num title={tr('옥타브', 'Octave', 'オクターブ')} min={2} max={5} value={octave} set={shift} />
      </div>
      <div className="tools">
        {['C', 'C/E', 'Cmaj7', 'Dm7', 'G7', 'Gsus4'].map((v) => (
          <button key={v} aria-pressed={name === v} onClick={() => change(v)}>
            {v}
          </button>
        ))}
      </div>
      {info && note != null && samples ? (
        <>
          <small>{tr('전위', 'Inversions', '転回形')}</small>
          <div className="tools">
            {info.inversions.map((v) => (
              <button key={v} onClick={() => change(v)} aria-pressed={name === v}>
                {v}
              </button>
            ))}
          </div>
          <Choose
            name={voice}
            value={String(tone)}
            items={info.voices.map((n, i) => [String(i), noteName(n)])}
            set={(k) => pick(+k)}
          />
          <div className="tools">
            {listen(samples.low, [0, 1.2], '▶ ' + bass + ' ' + noteName(info.low))}
            {listen(samples.sing, [0, 1.2], '▶ ' + voice + ' ' + noteName(note))}
            {listen(samples.all, [0, 1.7], '▶ ' + name)}
          </div>
          <button
            onClick={() => {
              const title = name + ' · ' + noteName(note)
              const phrase = piano([{ note, start: 0.9, end: 2.8 }], title, a4)
              phrase.backing = harmony([info.low, ...info.voices], phrase.duration, a4)
              add({ tag: name, text: title, values: [info.low, note] })
              c.practice(phrase, s.prefs.bpm, true)
            }}
          >
            {tr('한 음으로 연습', 'Practice one note', '一音で練習')}
          </button>
        </>
      ) : (
        <p role="alert">{tr('코드 확인', 'Check chord', 'コードを確認')} · Dm7, C/G, F♯sus2</p>
      )}
      {backing && (
        <>
          <button
            onClick={() => {
              guess.current = key
              set(chordCandidates(backing, r, s.offset, a4))
            }}
          >
            {tr('이 구간 반주에서 찾기', 'Estimate from section', 'この伴奏から推定')}
          </button>
          {results && guess.current === key && (
            <>
              <small>
                {tr(
                  '앞 12초 이내 · 짧은 한 화음씩 확인하세요.',
                  'Use one chord at a time, up to the first 12 s.',
                  '先頭12秒以内で一和音ずつ確認。',
                )}
              </small>
              <p>
                {results.uncertain
                  ? tr('불확실 · 직접 확인', 'Uncertain · verify', '不明確・要確認')
                  : tr('코드 후보', 'Candidates', '候補')}{' '}
                · {bass} {results.bass == null ? '?' : chordNames[results.bass]}
              </p>
              <div className="tools">
                {results.options.map((v) => (
                  <button key={v.name} onClick={() => change(v.name)}>
                    {v.name}
                  </button>
                ))}
              </div>
            </>
          )}
        </>
      )}
      <History p={p} rows={here} />
    </>
  )
}
function Lead(p: ToolProps) {
  const { s, r } = p,
    { song, guide, c, listen, add } = context(p)
  const [extra, choose] = useState<Float32Array>(),
    [mode, set] = useState<'swap' | 'exclude'>('swap')
  const profile = c.profile
  const upload = useRef<AbortController | null>(null)
  const [loading, wait] = useState(false)
  useEffect(() => () => upload.current?.abort(), [song, profile])
  const original = s.tempo === 1 && !s.backingKey && !s.raw?.cents && (!s.raw?.rate || s.raw.rate === 1)
  const selected = extra ?? (original ? song.backingVocals : undefined)
  const mismatch = selected && song.backing && Math.abs(selected.length - song.backing.length) > 1
  // null explicitly disables the source-song chorus after tempo or key changes.
  const chorus = mismatch || loading ? null : (selected ?? null)
  const tooLong = r[1] - r[0] > 30
  const result = useMemo(
    () => (tooLong || loading ? undefined : swapLead(song, r, s.offset, mode, chorus)),
    [song, r[0], r[1], s.offset, mode, chorus, loading],
  )
  const { b, diff } = useMemo(() => {
    if (tooLong || !chorus || !guide) return {}
    const a = excerpt(guide, r),
      b = excerpt({ samples: chorus, start: s.offset, frames: [] }, r)
    return { b, diff: a && b ? a.map((v, i) => (v - b[i]) * 0.5) : undefined }
  }, [guide, chorus, ...r, s.offset])
  useEffect(() => p.player.stop(), [result, chorus, ...r])
  if (!guide) return needGuide()
  return (
    <>
      <p>
        {tr(
          '두 성부가 뒤바뀐 곳만 고르세요. 코러스가 반주에 포함돼 있어야 전체 합이 유지됩니다.',
          'Select only the swapped passage. The chorus must be part of the backing to preserve the sum.',
          '入れ替わった箇所だけを選択。伴奏にコーラスが含まれている場合に総和を維持。',
        )}
      </p>
      {tooLong && (
        <button onClick={() => p.select([r[0], r[0] + 2])}>
          {tr('앞 2초', 'First 2 seconds', '先頭2秒')}
        </button>
      )}
      <label>
        {tr(
          '반주와 길이·시작점이 같은 코러스',
          'Chorus matching the backing length and start',
          '伴奏と同じ長さ・開始点のコーラス',
        )}
        <input
          type="file"
          accept="audio/*"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (!file) return
            upload.current?.abort()
            const request = (upload.current = new AbortController())
            wait(true)
            choose(undefined)
            void mono(file, request.signal)
              .then((x) => {
                if (!request.signal.aborted && s.song === song && profile === c.profile) choose(x)
              })
              .catch((e) => {
                if (!request.signal.aborted) s.error(e)
              })
              .finally(() => {
                if (!request.signal.aborted) wait(false)
              })
          }}
        />
      </label>
      {loading && (
        <small role="status">{tr('코러스를 읽고 있습니다.', 'Reading chorus…', 'コーラスを読込中。')}</small>
      )}
      {mismatch && selected && song.backing && (
        <p role="alert">
          {tr(
            '길이가 달라 교체할 수 없습니다. 같은 위치에서 시작하고 끝나는 파일을 선택하세요.',
            'Lengths differ. Choose a chorus with the same start and end.',
            '長さが異なります。同じ開始・終了のファイルを選択。',
          )}{' '}
          {seconds(selected.length / SR, true)} / {seconds(song.backing.length / SR, true)}
        </p>
      )}
      {!extra && !original && song.backingVocals && (
        <p>
          {tr(
            '반주의 키나 속도가 바뀌었습니다. 현재 반주에 맞는 코러스를 선택하세요.',
            'Choose a chorus matching the current key and tempo.',
            '現在の調と速度に合うコーラスを選択。',
          )}
        </p>
      )}
      {extra && <button onClick={() => choose(undefined)}>{tr('선택 해제', 'Clear', '解除')}</button>}
      {!tooLong && (
        <div className="tools">
          {listen(guide, r, '▶ ' + tr('리드', 'Lead', 'リード'))}
          {listen(b, r, '▶ ' + tr('코러스', 'Chorus', 'コーラス'))}
          {listen(diff, r, '▶ Δ')}
        </div>
      )}
      <Choose
        name={tr('변경', 'Change', '変更')}
        value={mode}
        items={[
          ['swap', tr('성부 교체', 'Swap parts', '入れ替え')],
          ['exclude', tr('평가에서만 제외', 'Exclude from assessment', '評価から除外')],
        ]}
        set={(v) => set(v === 'swap' ? 'swap' : 'exclude')}
      />
      {!result && !tooLong && !mismatch && !loading && (
        <p>
          {tr(
            '이 구간의 두 트랙과 반주가 필요합니다. 제외만 할 수도 있습니다.',
            'Need both parts and backing covering this range. Exclusion also works alone.',
            '両声部と伴奏が必要。除外のみでも可。',
          )}
        </p>
      )}
      {mode === 'swap' &&
        listen(result?.guide, r, '▶ ' + tr('교체 후 추정', 'Swapped estimate', '入れ替え後の推定'))}
      <button
        disabled={!result}
        onClick={() => {
          if (!result) return
          const saved = {
            mix: s.mix,
            offset: s.offset,
            baseTempo: c.tempo,
            baseKey: c.key,
            baseBackingKey: c.backingKey,
          }
          const tag =
            mode === 'swap' ? tr('성부 교체', 'Swapped', '入替') : tr('평가 제외', 'Exclude', '評価除外')
          add({ tag, text: span(r), link: result.uid, take: undefined })
          c.practice({ ...result, name: song.name + ' · ' + tag }, s.prefs.bpm, true)
          Object.assign(s, saved)
          s.setLoop(r, true)
        }}
      >
        {tr('복사본으로 연습', 'Practice on copy', 'コピーで練習')}
      </button>
      <small>
        {tr(
          '상단의 곡으로 복귀를 누르면 원본과 기존 위치로 돌아옵니다.',
          'Return to song restores the original and its position.',
          '元の曲へ戻ると位置も復元。',
        )}
      </small>
    </>
  )
}
const labels = [
  '드럼|Drums|ドラム',
  '베이스|Bass|ベース',
  '기타 악기|Other|その他',
  '보컬|Vocals|ボーカル',
  '기타|Guitar|ギター',
  '피아노|Piano|ピアノ',
]
const fallback = ['타격 성분|Attacks|打撃成分', '저역 성분|Low band|低音成分', '나머지|Residual|残り']
function Instrument(p: ToolProps) {
  const { s, r } = p,
    { song, guide, listen, go, add } = context(p)
  const job = useRef<Worker | null>(null)
  const [ready, readySet] = useState(false),
    [neural, useModel] = useState(false),
    [progress, tick] = useState<number>(),
    [status, tell] = useState(''),
    [tracks, render] = useState<Float32Array[]>([]),
    [gains, adjust] = useState<number[]>([])
  const [working, lock] = useState(false),
    [lead, include] = useState(!song.backing)
  const [secondsPerBlock, estimate] = useState(20)
  const clear = () => {
    p.player.stop()
    job.current?.terminate()
    job.current = null
    tick(undefined)
    render([])
    tell('')
  }
  useEffect(() => {
    let gone = false
    localInstrumentModel()
      .then((b) => {
        if (!gone) readySet(b?.size === instrumentModel.bytes)
      })
      .catch(() => {})
    return () => {
      gone = true
      job.current?.terminate()
      job.current = null
    }
  }, [song, s.prefs.profile])
  const store = async (file?: File) => {
    lock(true)
    tell('')
    try {
      await installInstrumentModel(file)
      readySet(!!file)
      useModel(!!file)
      clear()
    } catch (e) {
      tell(
        e instanceof TypeError
          ? tr(
              '지정된 모델과 일치하지 않습니다.',
              'File does not match the specified model.',
              '指定ファイルと一致しません。',
            )
          : tr(
              '모델을 저장하지 못했습니다. 여유 공간을 확인하세요.',
              'Cannot save. Check free storage.',
              '保存できません。空き容量を確認。',
            ),
      )
    } finally {
      lock(false)
    }
  }
  const cost = estimateSplit(song.duration, neural, secondsPerBlock)
  const reset = tr('기본 2트랙 유지', 'Keep original two tracks', '元の2トラックを維持')
  const failed = () => {
    clear()
    tell(tr('분리를 중지했습니다.', 'Separation stopped.', '分離を中止。') + ' · ' + reset)
  }
  const run = () => {
    clear()
    const channels = []
    if (song.backing) channels.push({ samples: song.backing, start: s.offset, gain: 1 })
    if (lead && guide) channels.push({ ...guide, gain: 1 })
    try {
      const input = combine(channels, song.duration),
        frames = input.length
      const worker = new Worker(new URL('../../audio/stems.worker.ts', import.meta.url), { type: 'module' })
      job.current = worker
      const start = performance.now()
      let blocks = 0
      tick(0)
      worker.onerror = () => {
        if (worker === job.current) failed()
      }
      worker.onmessage = ({ data }) => {
        if (worker !== job.current) return
        if (data.error) return failed()
        if (data.n != null) {
          if (neural) {
            blocks++
            tick(blocks / cost.chunks)
            estimate((performance.now() - start) / 1000 / blocks)
          } else tick(data.n)
          return
        }
        const xs = data.tracks as Float32Array[]
        if (
          xs?.length !== (neural ? 6 : 3) ||
          !xs.every((x) => x instanceof Float32Array && x.length === frames)
        )
          return failed()
        render(xs)
        adjust(xs.map((_, i) => (i === 3 ? 0 : 1)))
        tick(undefined)
        worker.terminate()
        job.current = null
      }
      worker.postMessage({ x: input, neural }, [input.buffer])
    } catch {
      failed()
    }
  }
  useEffect(() => p.player.stop(), [gains, ...r])
  const names = (neural ? labels : fallback).map(label)
  const disabled = working || progress != null
  const mix = (q?: Segment) => {
    if (!q)
      return combine(
        tracks.map((samples, i) => ({ samples, start: 0, gain: gains[i] })),
        song.duration,
      )
    return combine(
      tracks.map((samples, i) => ({ samples, start: -q[0], gain: gains[i] })),
      q[1] - q[0],
    )
  }
  const ok = !!song.duration && !!(song.backing || (lead && guide))
  return (
    <>
      <p>
        {tr(
          '현재 키·속도에서 악기 초안을 만듭니다. 작업 중 취소하거나 원본으로 돌아갈 수 있습니다.',
          'Draft stems at the current key and speed. Cancel or return to the original at any time.',
          '現在のキーと速度で楽器の下書きを作成。中止・原曲復帰が可能。',
        )}
      </p>
      <details open={!ready && !ok}>
        <summary>
          HT-Demucs 6s ·{' '}
          {ready ? tr('설치됨', 'Installed', '導入済み') : tr('선택 설치', 'Optional install', '任意導入')} ·
          136.4 MB
        </summary>
        <p>
          {tr(
            '드럼·베이스·기타·피아노 등 6개 트랙. 기기 전체에서 사용합니다. 파일은 직접 선택하며 앱이 음원을 전송하지 않습니다.',
            'Six tracks including drums, bass, guitar and piano. Device-wide. Choose a local file. No audio uploads.',
            'ドラム・ベース・ギター・ピアノなど6トラック。端末共通。ファイルを選択。音源送信なし。',
          )}
        </p>
        <a href={instrumentModel.page} target="_blank" rel="noreferrer noopener">
          Meta · StemSplitio · MIT ↗
        </a>
        {!ready ? (
          <label>
            {instrumentModel.name}
            <input
              type="file"
              disabled={disabled}
              accept=".onnx"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void store(file)
                e.target.value = ''
              }}
            />
          </label>
        ) : (
          <button disabled={disabled} onClick={() => void store()}>
            {tr('선택 모델 제거', 'Remove optional model', '追加モデルを削除')}
          </button>
        )}
      </details>
      <Check
        disabled={disabled || !ready}
        value={neural}
        set={(v) => {
          clear()
          useModel(v)
        }}
        title="HT-Demucs 6s"
      />
      {!neural && (
        <small>
          {tr(
            '기본 간이 분리 · 타격·저역·나머지를 주파수로 추정합니다.',
            'Quick split estimates percussive, low and residual bands.',
            '簡易分離で打撃音・低音・残りを推定。',
          )}
        </small>
      )}
      {guide && song.backing && (
        <Check
          disabled={disabled}
          title={tr('분리할 소리에 가이드 포함', 'Include guide in input', 'ガイドも分離対象に含む')}
          value={lead}
          set={(v) => {
            clear()
            include(v)
          }}
        />
      )}
      {ok ? (
        <>
          <small>
            {progress == null
              ? tr('예상 시간', 'Estimated time', '所要目安')
              : tr('예상 남은 시간', 'Estimated remaining', '推定残り')}{' '}
            ≈ {seconds(cost.seconds * (1 - (progress ?? 0)))} · {tr('결과', 'Outputs', '出力')}{' '}
            {(cost.bytes / 1e6).toFixed(1)} MB ·{' '}
            {tr(
              '메모리 별도 · 기기별 차이',
              'Extra memory needed · varies by device',
              '別途メモリが必要・端末差あり',
            )}
          </small>
          {progress != null ? (
            <>
              <progress value={progress} max={1} />
              <button onClick={clear}>
                {tr('중단', 'Stop', '中止')} · {reset}
              </button>
            </>
          ) : (
            !tracks.length && (
              <button disabled={disabled} onClick={run}>
                {tr('이 기기에서 분리', 'Separate on device', '端末で分離')}
              </button>
            )
          )}
        </>
      ) : (
        needGuide()
      )}
      {status && <p role="alert">{status}</p>}
      {!!tracks.length && (
        <>
          <b>
            {tr('분리 초안', 'Estimated stems', '推定トラック')} · {tracks.length} ×{' '}
            {seconds(tracks[0].length / SR, true)}
          </b>
          {tracks.map((x, i) => (
            <div className="tool-line" key={i}>
              <div className="tools">
                {listen({ samples: x, start: 0, frames: [] }, r, '▶ ' + names[i])}
                <button
                  onClick={() =>
                    void saveFile(song.name + '-' + names[i] + '.wav', wave(x), 'audio/wav').catch(s.error)
                  }
                >
                  ↓ {names[i]} WAV
                </button>
              </div>
              <Num
                title={names[i] + ' ×'}
                min={0}
                max={2}
                step={0.05}
                value={gains[i]}
                set={(n) => adjust(gains.map((v, j) => (i === j ? n : v)))}
              />
            </div>
          ))}
          <small>
            {tr(
              '연습 시 원래 가이드가 남습니다. 보컬을 겹치지 않도록 믹스를 확인하세요.',
              'The original guide stays. Avoid doubling the vocal.',
              '元のガイドは残ります。声の重複に注意。',
            )}
          </small>
          <div className="tools">
            <button onClick={() => p.player.play('mix', [mix(r)], r)}>
              ▶ {tr('믹스', 'Mix', 'ミックス')}
            </button>
            <button
              disabled={!gains.some(Boolean)}
              onClick={() => {
                const bed = mix()
                add({
                  text: names.join(' · '),
                  tag: neural ? 'HT-Demucs 6s' : 'HPSS',
                  values: gains,
                  take: undefined,
                })
                applyMix(p, bed, 0)
              }}
            >
              {tr('이 믹스로 연습', 'Practice with mix', 'このミックスで練習')}
            </button>
            <button
              onClick={() => {
                p.player.stop()
                clear()
              }}
            >
              {reset}
            </button>
          </div>
        </>
      )}
      {go('H03')}
    </>
  )
}
export default function Soundstage(p: ToolProps) {
  if (p.id === 'N093') return <Chords {...p} />
  if (p.id === 'N094') return <Instrument {...p} />
  return <Lead {...p} />
}
