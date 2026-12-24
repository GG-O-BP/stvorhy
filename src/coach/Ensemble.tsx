import { Command } from '../Command.tsx'
import { songTitle } from '../i18n/display.ts'
import { ui, term, locale } from '../i18n/index.ts'
import { useEffect, useRef, useState } from 'react'
import { read } from '../history.ts'
import { saveFile } from '../audio/io.ts'
import { wave } from '../audio/mix.ts'
import { midi, seconds, noteName } from '../audio/core.ts'
import { Box, Check, Field, Num, type Props } from './fields.tsx'
import {
  chorus,
  individual,
  interval,
  bus,
  renderPassage,
  type AuditionMode,
  type Part,
  type Stem,
} from './ensemble.ts'
import { isModel } from './book.ts'
import { Double } from './Double.tsx'
import { Plot } from './Plot.tsx'

export function Ensemble({ s }: Props) {
  const c = s.coach,
    b = c.book,
    all = b.voices ?? [],
    records = c.related.filter((t) => !t.conditions?.mixed)
  const parts = all.filter((p) => records.some((t) => t.id === p.take))
  const key = JSON.stringify([c.profile, parts.map((v) => [v.id, v.take, v.model])])
  const [source, pick] = useState(''),
    [focus, select] = useState('')
  const [loaded, store] = useState<{ key: string; stems: Stem[] }>()
  useEffect(() => {
    let active = true
    void Promise.all(
      parts.map(async (part) => {
        const track = (await read(part.take))?.student
        const model =
          part.model && records.some((t) => t.id === part.model)
            ? (await read(part.model))?.student
            : undefined
        if (!track) throw Error('삭제된 성부의 녹음을 다시 선택하세요.')
        return { part, track, model }
      }),
    )
      .then((stems) => {
        if (active) store({ key, stems })
      })
      .catch(s.error)
    return () => {
      active = false
    }
  }, [key])
  const stems = key === loaded?.key ? loaded.stems.map((v, i) => ({ ...v, part: parts[i] })) : []
  const target = stems.find((t) => t.part.id === focus) ?? stems[0]
  const selected = records.find((t) => t.id === source) ?? records[0]
  const range = c.range
  const update = (part: Part, d: Partial<Part>) =>
    c.update({ voices: all.map((v) => (v === part ? { ...v, ...d } : v)) })
  const [includeBed, toggleBed] = useState(true)
  const bed = includeBed && s.song.backing ? s.mix.backing : 0
  const signature = JSON.stringify([key, parts, focus, range, s.offset, bed])
  const preview = useRef<{ samples: Float32Array; mode: AuditionMode; peak: number } | undefined>(undefined)
  const playing = s.filtered && preview.current?.samples === s.filtered.samples ? preview.current : undefined
  function stop() {
    if (preview.current && preview.current.samples === s.filtered?.samples) s.stop()
    preview.current = undefined
  }
  useEffect(() => stop, [s, signature])
  const render = (mode: AuditionMode) => renderPassage(bus(s.song, stems, target, mode, s.offset, bed), range)
  const listen = (mode: AuditionMode) => {
    if (s.waiting || s.liveOn || c.run) return
    stop()
    if (playing?.mode === mode) return
    try {
      const mix = render(mode)
      preview.current = { ...mix, mode }
      s.playFiltered(mix.samples, range)
    } catch (e) {
      s.error(e)
    }
  }
  const practice = (mode: '강조' | '균형' | '제외' | '믹스') => {
    try {
      stop()
      if (mode === '믹스') {
        void saveFile(
          songTitle(s.song) + ' · ' + target.part.name + '.wav',
          wave(render('저장할 믹스').samples),
          'audio/wav',
        ).catch(s.error)
        return
      }
      const song = chorus(s.song, stems, target, mode, s.offset, bed)
      c.practice(song, s.prefs.bpm, true)
      s.mix.guide = mode === '제외' ? 0 : mode === '강조' ? 0.95 : target.part.gain
      s.mix.backing = 0.8
      s.setLoop(range, true)
    } catch (e) {
      s.error(e)
    }
  }
  const analyses = stems.map((stem) => individual(stem, range, s.prefs.a4))
  return (
    <Box
      title={ui('성부별 리허설')}
      detail={ui(
        '같은 곡·키·속도의 분리 녹음을 사용합니다. 내 성부를 고르면 그 성부의 시범만 목표음이 됩니다.',
      )}
    >
      <Check
        title={ui('여러 목소리를 마이크 하나로 녹음 · 개별 평가 보류')}
        value={!!b.mixed}
        set={(mixed) => c.update({ mixed })}
      />
      {!selected ? (
        <p>{ui('성부마다 한 번씩 따로 녹음한 뒤 여기에 추가하세요.')}</p>
      ) : (
        <>
          <label>
            {ui('성부 녹음')}
            <select aria-label={ui('성부 녹음')} value={selected.id} onChange={(e) => pick(e.target.value)}>
              {records.map((t) => (
                <option key={t.id} value={t.id}>
                  {term(t.role)}　{new Date(t.created).toLocaleString(locale)} · {t.seconds.toFixed(1)}
                  {ui('초')}
                </option>
              ))}
            </select>
          </label>
          <Command
            symbol="add"
            label={ui('분리 성부 추가')}
            disabled={parts.length >= 12 || parts.some((v) => v.take === selected.id)}
            onClick={() =>
              c.update({
                voices: [
                  ...all,
                  {
                    id: crypto.randomUUID(),
                    take: selected.id,
                    gain: 0.6,
                    shift: 0,
                    name: ui('성부') + ' ' + (parts.length + 1),
                    mute: false,
                    solo: false,
                  },
                ],
              })
            }
          />
        </>
      )}
      {target && (
        <>
          {stems.length >= 2 && <Double s={s} target={target} stems={stems} />}
          <div className="stem-listen">
            <b>
              {target.part.name}　·　{seconds(range[0], true)} – {seconds(range[1], true)}
            </b>
            {s.song.backing && (
              <Check
                title={ui('반주 포함 · 현재 음량') + ' ' + Math.round(s.mix.backing * 100) + '%'}
                value={includeBed}
                set={toggleBed}
              />
            )}
            <div className="tools">
              {(['내 성부만', '저장할 믹스', '내 성부 없이'] as const).map((mode) => (
                <button
                  key={mode}
                  disabled={s.waiting}
                  aria-pressed={playing?.mode === mode}
                  onClick={() => listen(mode)}
                >
                  {term(mode)}
                </button>
              ))}
            </div>
            {playing ? (
              <>
                <progress
                  aria-label={ui('성부 재생 위치')}
                  max={range[1] - range[0]}
                  value={Math.max(0, s.time - range[0])}
                />
                <div>
                  {term(playing.mode)}　
                  {playing.peak > 1
                    ? ui('피크 보정 −') + (20 * Math.log10(playing.peak)).toFixed(1) + ' dB'
                    : ''}
                  <button onClick={stop}>{ui('성부 듣기 중지')}</button>
                </div>
              </>
            ) : (
              <small>
                {ui('내 성부만 들을 때는 음량·음소거 설정을 잠시 무시합니다. 진입 보정은 유지합니다.')}
              </small>
            )}
          </div>
          <Plot data={analyses.map((x, i) => [parts[i].name, x.frames])} range={range} />
          {stems.map((v, i) => {
            const p = v.part,
              info = analyses[i],
              lead = p.entry ?? (info.frames[0] ? Math.round(midi(info.frames[0].hz, s.prefs.a4)) : 60)
            const dist = v !== target ? interval(target, v, range) : undefined
            const timing = records.find((r) => r.id === p.take)?.conditions
            return (
              <div className="voice-stem" key={p.id}>
                <div className="tools">
                  <button aria-pressed={v === target} onClick={() => select(p.id)}>
                    {v === target ? ui('내 성부') : ui('선택')}　{p.name}
                  </button>
                  <button aria-pressed={p.solo} onClick={() => update(p, { solo: !p.solo, mute: false })}>
                    {ui('독주')}
                  </button>
                  <button aria-pressed={p.mute} onClick={() => update(p, { mute: !p.mute, solo: false })}>
                    {ui('음소거')}
                  </button>
                  <button onClick={() => void c.tones([lead]).catch(s.error)}>
                    {ui('진입음')} {noteName(lead)}
                  </button>
                </div>
                <p>
                  {ui('첫 유성음')} {info.entry} ·{' '}
                  {info.first == null ? ui('검출 대기') : seconds(info.first, true)}{' '}
                  {dist &&
                    ' ' +
                      ui('· 내 성부와 중앙 음정차') +
                      ' ' +
                      dist.center +
                      ' ' +
                      ui('ct · 가운데 80% 폭') +
                      ' ' +
                      dist.spread +
                      ' ct'}
                </p>
                {v.model && (
                  <p>
                    {ui('시범과 비교')} {info.stats.coverage == null ? '—' : info.stats.coverage + '%'} ·{' '}
                    {term(info.stats.reason) || ui('±50 ct 안') + ' ' + info.stats.match + '%'}{' '}
                    {!info.stats.reason &&
                      info.gap != null &&
                      timing?.checked &&
                      !timing.freeTime &&
                      ' ' + ui('· 진입 차이') + ' ' + info.gap + ' ms'}
                  </p>
                )}
                <div className="fields">
                  <Num
                    title={p.name + ' ' + ui('음량 (%)')}
                    value={Math.round(p.gain * 100)}
                    min={0}
                    max={100}
                    set={(x) => update(p, { gain: x / 100 })}
                  />
                  <Num
                    title={ui('진입 보정 (ms)')}
                    min={-5000}
                    max={5000}
                    value={p.shift}
                    set={(shift) => update(p, { shift })}
                  />
                </div>
                <details>
                  <summary>{ui('성부 이름과 시범 지정')}</summary>
                  <Field title={ui('성부')} value={p.name} set={(name) => update(p, { name })} />
                  <Num
                    title={ui('진입음 (MIDI)')}
                    min={24}
                    max={100}
                    value={lead}
                    set={(entry) => update(p, { entry })}
                  />
                  <label>
                    {ui('시범 녹음')}
                    <select
                      value={p.model ?? ''}
                      onChange={(e) => update(p, { model: e.target.value || undefined })}
                    >
                      <option value="">{ui('이 성부 자체를 목표로')}</option>
                      {records
                        .filter((t) => t.id !== p.take && isModel(t))
                        .map((t) => (
                          <option key={t.id} value={t.id}>
                            {term(t.role)} · {new Date(t.created).toLocaleString(locale)}
                          </option>
                        ))}
                    </select>
                  </label>
                  <button onClick={() => c.update({ voices: all.filter((v) => v !== p) })}>
                    {ui('합창에서 빼기')}
                  </button>
                </details>
              </div>
            )
          })}
          <p>
            {ui(
              '독주와 음소거를 반영해 선택 구간의 WAV를 저장합니다. 연습곡으로 열면 내 성부의 시범이 가이드가 되고 반주에는 다른 성부의 녹음이 들어갑니다.',
            )}
          </p>
          <div className="tools">
            {(['강조', '균형', '제외'] as const).map((v) => (
              <button key={v} onClick={() => practice(v)}>
                {v === '균형' ? ui('전체 균형') : ui('내 성부') + ' ' + term(v)}
              </button>
            ))}
            <button onClick={() => practice('믹스')}>{ui('합창 WAV 저장')}</button>
          </div>
        </>
      )}
    </Box>
  )
}
