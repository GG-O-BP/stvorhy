import { Command } from '../Command.tsx'
import { ui, notice, term } from '../i18n/index.ts'
import { useEffect, useRef, useState } from 'react'
import { seconds, type Segment } from '../audio/core.ts'
import { analyzeStructure } from '../audio/io.ts'
import { lyricPhrases, segment, type Region } from '../audio/structure.ts'
import { Box, Num, Check, type Props } from './fields.tsx'

function suggestions(...args: Parameters<typeof segment>) {
  return segment(...args).map((r) => ({ ...r, name: term(r.name) }))
}
export function Structure({ s }: Props) {
  const c = s.coach,
    song = s.song,
    cache = c.structure
  const data = cache?.song === song && cache.offset === s.offset ? cache.result : undefined
  const [width, set] = useState(8),
    [merge, join] = useState(true),
    [show, focus] = useState(0)
  const [regions, edit] = useState<Region[]>(() => (data ? suggestions(data, s.duration, width, merge) : []))
  const [manual, fix] = useState(false),
    [bar, choose] = useState(0)
  const ref = useRef<HTMLDivElement>(null)
  const cues = song.lyrics?.cues ?? []
  useEffect(() => {
    if (cache?.jump && data) {
      const frame = requestAnimationFrame(() => {
        ref.current?.parentElement?.querySelector('h3')?.scrollIntoView({ block: 'start' })
        cache.jump = false
      })
      return () => cancelAnimationFrame(frame)
    }
  }, [cache, data])
  if (!song.backing && !song.guide && !cues.length) return null
  const run = async () => {
    const profile = c.profile,
      offset = s.offset
    await s.task(async (signal) => {
      const result = await analyzeStructure(song, offset, manual ? s.prefs.bpm : 0, signal, s.progress)
      if (!signal.aborted && c.profile === profile && song === s.song)
        c.structure = { song, offset, result, jump: true }
    }, '곡 구조 분석')
    if (c.structure?.jump) c.show('곡 연습')
  }
  const refresh = (w: number, m: boolean) => {
    set(w)
    join(m)
    focus(0)
    if (data) edit(suggestions(data, s.duration, w, m))
  }
  const save = (entries: Region[]) => {
    const old = c.book.sections,
      setting = c.setting
    const extra = entries
      .filter(
        (x) =>
          !old.some(
            (y) =>
              y.source === setting.source &&
              y.label === x.name.trim() &&
              y.tempo === setting.tempo &&
              y.key === setting.key &&
              y.range.every((t, i) => Math.abs(t - x.range[i]) < 0.01),
          ),
      )
      .map((x) => ({
        ...setting,
        id: crypto.randomUUID(),
        lead: 0,
        tail: 0,
        range: x.range,
        label: x.name.trim(),
      }))
    if (extra.length && c.update({ sections: [...old, ...extra] }))
      s.notify(notice('구간 지도에 {}개를 추가했습니다.', extra.length))
    else if (!extra.length) s.notify('이미 같은 구간이 있습니다.')
  }
  const selected = regions[show]
  const valid = (x: Region) => !!x.name.trim() && x.range[1] - x.range[0] >= 0.2
  const change = (x: Region) => edit(regions.map((r, i) => (i === show ? x : r)))
  const bars = data?.bars ?? []
  const range: Segment = [bars[bar], bars[bar + 1] ?? s.duration]
  return (
    <Box
      collapsible={false}
      title={ui('곡 구조와 가사 구절')}
      detail={ui('박과 반복을 찾아 연습 구간을 제안합니다. 경계와 이름을 확인한 뒤 저장하세요.')}
    >
      <div ref={ref} className="tools">
        {(song.backing || song.guide) && (
          <button className="primary" disabled={s.duration < 3} onClick={run}>
            {ui('곡 구조 분석')}
          </button>
        )}
        {!!cues.length && (
          <button
            onClick={() => {
              focus(0)
              edit(lyricPhrases(cues, song.guide?.frames ?? [], s.duration))
            }}
          >
            {ui('숨표와 가사로 나누기')}
          </button>
        )}
      </div>
      {(song.backing || song.guide) && (
        <Check
          title={ui('박 검출 생략 ·') + ' ' + s.prefs.bpm + ' ' + ui('BPM 사용')}
          value={manual}
          set={fix}
        />
      )}
      {data && (
        <>
          <p className="pulse-count">
            {ui('분석 결과')}
            {'　'}
            {data.bpm} BPM · {data.beats.length}
            {ui('박 · 첫 박')} {bars.length}
            {ui('개')}
          </p>
          <div className="tools">
            {data.bpm >= 40 && data.bpm <= 220 && (
              <button onClick={() => s.set({ bpm: data.bpm })}>{ui('메트로놈에 적용')}</button>
            )}
            {!!bars.length && (
              <>
                <Num
                  title={ui('첫 박 번호')}
                  min={1}
                  max={bars.length}
                  value={bar + 1}
                  set={(n) => choose(n - 1)}
                />
                <button disabled={range[1] - range[0] < 0.2} onClick={() => s.setLoop(range, true)}>
                  {seconds(range[0], true)}
                  {ui('부터 한 마디')}
                </button>
              </>
            )}
          </div>
          <details>
            <summary>{ui('분석 결과로 구간 다시 나누기')}</summary>
            <Num title={ui('경계 간격 (초)')} min={1} max={30} value={width} set={(w) => refresh(w, merge)} />
            <Check title={ui('같은 이름의 이웃 구간 합치기')} value={merge} set={(m) => refresh(width, m)} />
            <button onClick={() => refresh(width, merge)}>{ui('분석한 구간으로 복원')}</button>
          </details>
        </>
      )}
      {selected && (
        <>
          <div className="form-strip" aria-hidden="true">
            {regions.map(({ range }, i) => (
              <i
                key={i}
                style={{
                  left: (100 * range[0]) / s.duration + '%',
                  width: (100 * (range[1] - range[0])) / s.duration + '%',
                }}
                data-current={show === i}
              />
            ))}
          </div>
          <div className="form-map" role="group" aria-label={ui('제안 구간')}>
            {regions.map((r, i) => (
              <button key={i} aria-pressed={i === show} onClick={() => focus(i)}>
                <time>{seconds(r.range[0], true)}</time>
                {r.name}
              </button>
            ))}
          </div>
          <label>
            {ui('제안 이름')}
            <input
              value={selected.name}
              maxLength={80}
              onChange={(e) => change({ ...selected, name: e.target.value })}
            />
          </label>
          <div className="fields">
            {['제안 시작', '제안 끝'].map((title, i) => (
              <Num
                key={title}
                title={term(title)}
                min={0}
                max={s.duration}
                step={0.01}
                value={selected.range[i]}
                set={(n) => {
                  const range: Segment = [...selected.range]
                  range[i] = n
                  change({ ...selected, range })
                }}
              />
            ))}
          </div>
          <div className="tools">
            <button disabled={!valid(selected)} onClick={() => s.setLoop(selected.range, true)}>
              {ui('선택 구간 연습')}
            </button>
            <Command
              symbol="save"
              label={ui('선택 저장')}
              disabled={!valid(selected)}
              onClick={() => save([selected])}
            />
            <button disabled={!regions.every(valid)} onClick={() => save(regions)}>
              {ui('구간 지도에 모두 추가')}
            </button>
            <button
              onClick={() => {
                focus(Math.max(0, show - 1))
                edit(regions.filter((_, i) => i !== show))
              }}
            >
              {ui('제안에서 빼기')}
            </button>
          </div>
        </>
      )}
    </Box>
  )
}
