import { Command } from '../../Command.tsx'
import { useEffect, useMemo, useRef, useState } from 'react'
import { type Song, type Segment, type Frame, noteName, seconds, midi } from '../../audio/core.ts'
import { adjustBacking } from '../../audio/io.ts'
import { excerpt } from '../listening.ts'
import { songGuide, songList, previewSong, type SongInfo } from '../../library.ts'
import { pianoPlan, sequence } from '../piano.ts'
import { tr, label } from '../tools/catalog.ts'
import { voiced } from '../analysis.ts'
import { Field, Num, Check } from '../fields.tsx'
import { context, span, date, signed, Choose, needGuide, cut, type ToolProps } from '../tools/shared.tsx'
import { amend, day, type LogItem } from '../tools/log.ts'
import { record } from '../tools/Next.tsx'
import { examples, phrasePlan } from './mora.ts'
import { artist } from './originals.ts'
import { japaneseCue } from './jpReview.ts'
import {
  aliasesFor,
  findSong,
  transpositions,
  loadProfile,
  actualPitch,
  venueTuning,
  unknownVowels,
  noteWords,
  crossings,
  sharedKeys,
  arrangement,
  statusFor,
  technique,
  shortlist,
  actualLength,
  keyOrder,
  trialPlans,
  trialPoint,
  firstBias,
} from './repertoire.ts'

type Source = {
  name: string
  duration: number
  id: string
  uid: string
  profile: string
  key: number
  tempo: number
  lyrics?: Song['lyrics']
  catalog?: Song['catalog']
  frames: Frame[]
  info?: SongInfo
  render?: () => Song
  bpm?: number
  writer?: string
  citation?: string
}
function useShelf(p: ToolProps) {
  const { c, song } = context(p),
    { s, id, player } = p
  const [items, set] = useState<Source[]>([]),
    [busy, wait] = useState(false)
  const revision = useRef(0)
  useEffect(() => {
    let active = true
    const profile = c.profile
    set([])
    wait(true)
    const collect = async () => {
      const out: Source[] = []
      if (s.hasAudio && song.uid)
        out.push({
          name: song.name,
          uid: song.uid,
          id: s.library?.id ?? song.uid,
          profile,
          key: c.key,
          tempo: c.tempo,
          duration: song.duration,
          lyrics: song.lyrics,
          catalog: song.catalog,
          frames: song.guide?.frames ?? [],
        })
      for (const info of await songList(profile)) {
        if (!active || c.profile !== profile) return
        if (s.library?.id === info.id) continue
        const frames = id === 'N023' || id === 'N031' || !info.hasGuide ? [] : await songGuide(info)
        out.push({ ...info, uid: info.uid ?? info.id, info, frames: frames ?? [] })
      }
      if (!active || c.profile !== profile) return
      if (id === 'N023' || id === 'N030') {
        for (const x of examples) {
          const plan = phrasePlan(x, 60, s.prefs.a4)
          if (out.some((item) => item.uid === plan.uid)) continue
          out.push({
            ...plan,
            id: plan.uid,
            profile,
            key: 0,
            tempo: 1,
            bpm: x.bpm,
            writer: x.writer,
            citation: x.citation,
            catalog: { 가수: artist, 언어: '日本語', 갈래: 'J-POP', '내 선곡 이유': label(x.focus) },
          })
        }
      }
      if (id === 'N030') {
        for (const v of c.book.patterns) {
          try {
            const plan = pianoPlan(sequence(v), v.name, s.prefs.a4)
            out.push({ ...plan, id: plan.uid, profile, key: 0, tempo: 1, bpm: v.bpm })
          } catch {
            continue
          }
        }
      }
      if (active && profile === c.profile) set(out)
    }
    void collect()
      .catch((err) => {
        if (active) s.error(err)
      })
      .finally(() => {
        if (active) wait(false)
      })
    return () => {
      active = false
      revision.current++
    }
  }, [s.library?.id, song, c.profile, id, s.prefs.a4])
  const play = async (x: Source, r: Segment) => {
    const token = ++revision.current
    const name = x.name + ' ' + span(r)
    if (player.playing === name) {
      player.stop()
      return
    }
    const track = x.info ? await previewSong(x.info, r) : (x.render?.() ?? song).guide
    if (token === revision.current && c.tool === p.id && c.profile === x.profile && track)
      player.play(name, [track], r)
  }
  const open = async (x: Source, r?: Segment) => {
    if (x.profile !== c.profile || s.stage || s.liveOn || s.waiting) return
    revision.current++
    player.stop()
    if (x.info) await s.loadSong(x.id)
    if (x.render) c.practice({ ...x.render(), catalog: x.catalog }, x.bpm ?? s.prefs.bpm, true)
    if (c.profile !== x.profile || x.uid !== (s.song.uid ?? s.library?.id)) return
    if (x.info && s.library?.id !== x.id) return
    c.drafts.delete('requested-title')
    c.browse(
      s.song.lyrics?.cues.some(japaneseCue) ? 'JP' : s.song.guide ? 'N025' : 'N029',
      r ?? [0, s.duration],
    )
  }
  const actions = (x: Source, r?: Segment) => {
    const range: Segment = r ? [Math.max(0, r[0]), Math.min(r[1], x.duration)] : [0, Math.min(x.duration, 12)]
    return (
      <div className="tools">
        {(x.info?.hasGuide || x.frames.length > 0) && (
          <button onClick={() => void play(x, range).catch(s.error)}>
            {player.playing === x.name + ' ' + span(range) ? '■ ' : '▶ '}
            {r ? span(range) : tr('앞부분', 'Opening', '冒頭')}
          </button>
        )}
        <button onClick={() => void open(x, r && range).catch(s.error)}>
          {tr('열어 연습', 'Open to practise', '開いて練習')}
        </button>
      </div>
    )
  }
  return { items, actions, busy }
}
function Credit({ x }: { x: Source }) {
  return x.citation ? (
    <small>
      {artist} · {tr('피아노 연습용 발췌', 'Excerpt for piano drills', 'ピアノ練習用抜粋')} ·{' '}
      {tr('작사', 'Words by', '作詞')} {x.writer} ·{' '}
      <a href={x.citation} target="_blank" rel="noopener noreferrer">
        歌ネット ↗
      </a>
    </small>
  ) : null
}
function Search(p: ToolProps) {
  const { s } = p,
    { c, b, add, go } = context(p),
    { items, actions, busy } = useShelf(p)
  const [query, set] = useState(c.drafts.get('N023') ?? ''),
    [id, select] = useState(''),
    [kind, choose] = useState('number'),
    [labelText, setLabel] = useState(''),
    [number, edit] = useState('')
  const provider = kind === 'alias' ? 'alias' : labelText.trim().slice(0, 40) || 'number'
  const displayTag = (key: string) =>
    key === 'alias' ? tr('별칭', 'Alias', '別名') : key === 'number' ? tr('번호', 'ID', '番号') : key
  const own = items.filter((x) => !x.render)
  const x = own.find((x) => x.id === id) ?? own[0]
  const visible = items.flatMap((info) => {
    const m = findSong(info, c.profile, query, b.entries ?? [])
    return m ? [{ info, ...m }] : []
  })
  return (
    <>
      <Field
        title={tr(
          '제목·별칭·독음·가사·번호',
          'Title, alias, reading, lyrics, number',
          '曲名・別名・読み・歌詞・番号',
        )}
        value={query}
        set={(v) => {
          set(v)
          c.drafts.set('N023', v)
        }}
      />
      <div className="tools">
        <Command
          symbol="library"
          label={tr('곡 보관함', 'Song library', '曲ライブラリ')}
          onClick={() => c.requestMaterial(p.id, p.r, 'library')}
        />
        {go('JP')}
      </div>
      {x && (
        <details>
          <summary>
            {tr('별칭이나 노래방 번호 추가', 'Add an alias or karaoke ID', '別名・カラオケ番号を追加')}
          </summary>
          <Choose
            name={tr('곡', 'Song', '曲')}
            value={x.id}
            set={select}
            items={own.map((v) => [v.id, v.name])}
          />
          <div className="fields">
            <Choose
              name={tr('종류', 'Type', '種類')}
              items={['number', 'alias'].map((key) => [key, displayTag(key)])}
              value={kind}
              set={choose}
            />
            {kind === 'number' && (
              <Field
                title={tr('반주기 이름 · 선택', 'Machine name · optional', '機種名・任意')}
                value={labelText}
                set={(v) => setLabel(v.slice(0, 40))}
              />
            )}
            <Field title={tr('별칭 또는 번호', 'Alias or ID', '別名または番号')} value={number} set={edit} />
          </div>
          <button
            disabled={
              !number.trim() ||
              aliasesFor(x.uid, b.entries ?? []).some((e) => e.tag === provider && e.text === number.trim())
            }
            onClick={() => {
              add({
                source: x.uid,
                take: undefined,
                range: [0, x.duration],
                tag: provider,
                text: number.trim(),
              })
              edit('')
            }}
          >
            + {displayTag(provider)}
          </button>
        </details>
      )}
      <small role="status">{busy ? '…' : visible.length + ' / ' + items.length}</small>
      {!busy && !visible.length && (
        <p role="status">
          {tr(
            '일치하는 곡이 없습니다. 검색어를 줄여 보세요.',
            'No matches. Try fewer characters.',
            '該当する曲がありません。短い語で検索してください。',
          )}
        </p>
      )}
      {visible.map(({ info, r, phrase }) => (
        <div className="tool-line" key={info.id}>
          <strong>{info.name}</strong>
          <Credit x={info} />
          {phrase && !info.name.includes(phrase) && <span>{phrase}</span>}
          <div className="tools">
            {aliasesFor(info.uid, b.entries ?? []).map((e) => (
              <button key={e.id} onClick={() => amend(s, e)}>
                {displayTag(e.tag)} {e.text} ×
              </button>
            ))}
          </div>
          {actions(info, r)}
        </div>
      ))}
    </>
  )
}
function Band({ band: [a, b], set, name = '' }: { band: Segment; set: (v: Segment) => void; name?: string }) {
  return (
    <div className="fields">
      <Num title={name + ' ↓ ' + noteName(a)} value={a} min={12} max={b - 1} set={(n) => set([n, b])} />
      <Num title={name + ' ↑ ' + noteName(b)} value={b} min={a + 1} max={112} set={(n) => set([a, n])} />
    </div>
  )
}
const vOptions = () =>
  [['', tr('모든 모음', 'Any vowel', '全母音')], ...Array.from('あいうえお', (v) => [v, v])] as [
    string,
    string,
  ][]
function Compare(p: ToolProps) {
  const { s, id } = p,
    { b, c, go } = context(p),
    { items, actions, busy } = useShelf(p)
  const [band, set] = useState<Segment>(id === 'N027' ? [64, 67] : (b.comfort ?? [55, 72]))
  const [shift, key] = useState(0),
    [vowel, pick] = useState(''),
    [dir, orientation] = useState('all')
  const [leap, gap] = useState(3),
    [run, notes] = useState(1),
    [rest, mute] = useState(false),
    [bpm, rate] = useState(s.prefs.bpm)
  const [sort, by] = useState('high')
  const data = useMemo(
    () =>
      items
        .filter((x) => x.frames.length)
        .map((x) => ({ x, ns: noteWords(x.frames, x.duration, x.lyrics?.cues ?? [], s.prefs.a4) })),
    [items, s.prefs.a4],
  )
  const all = useMemo(
    () =>
      data
        .flatMap(({ x, ns }) => {
          const d = shift - x.key
          const measured = loadProfile(x.frames, [0, x.duration], band, d, s.prefs.a4)
          if (!measured) return []
          const unfamiliar = id === 'N024' ? unknownVowels(ns, d, b.entries ?? []) : undefined
          return [{ x, measured, unfamiliar, ns: ns.map((n) => ({ ...n, pitch: n.pitch + d })) }]
        })
        .sort((a, b) =>
          sort === 'vowels'
            ? (a.unfamiliar?.length ?? 999) - (b.unfamiliar?.length ?? 999)
            : sort === 'short'
              ? (a.measured.short ?? Infinity) - (b.measured.short ?? Infinity)
              : a.measured[sort as 'high' | 'longest' | 'low' | 'rest'] -
                b.measured[sort as 'high' | 'longest' | 'low' | 'rest'],
        ),
    [data, shift, ...band, s.prefs.a4, b.entries, sort, id],
  )
  const rows = all.flatMap(({ x, measured: m, ns, unfamiliar }) => {
    const moves = id === 'N027' ? crossings(ns, band) : []
    const match =
      id === 'N030' ? technique(ns, { run, min: band[0], leap, vowel, rest, bpm: x.bpm ?? bpm }) : undefined
    const inDirection = moves.filter((q) => dir === 'all' || dir === q.kind)
    const found = match?.found ?? inDirection.filter((q) => !vowel || vowel === q.note.vowel)
    const missing = match?.missing ?? (!!vowel && inDirection.some((q) => !q.note.vowel))
    if (id !== 'N024' && !found.length && !missing) return []
    return [{ x, m, unfamiliar, moves, missing, found }]
  })
  const matches = rows.filter((row) => row.found.length)
  const clear = () => {
    pick('')
    gap(0)
    notes(1)
    mute(false)
    orientation('all')
    key(0)
    set(id === 'N027' ? [64, 67] : [12, 112])
  }
  return (
    <>
      <Band
        band={band}
        set={set}
        name={id === 'N027' ? tr('전환', 'Shift', '換声') : tr('음역', 'Range', '音域')}
      />
      <Num title={tr('비교할 키', 'Key to test', '比較キー')} value={shift} set={key} min={-12} max={12} />
      <small>
        {tr(
          '비교는 가상 이동입니다. 들을 때는 저장한 키로 재생합니다.',
          'Virtual key comparison. Audio uses each saved key.',
          '仮の移調。試聴は保存キー。',
        )}
      </small>
      {id === 'N024' ? (
        <Choose
          name={tr('낮은 값부터', 'Sort ascending', '昇順')}
          value={sort}
          set={by}
          items={['high', 'longest', 'low', 'rest', 'short', 'vowels'].map((k, i) => [
            k,
            label(
              [
                '고음 합계|High total|高音合計',
                '연속 고음|High run|連続高音',
                '낮은 음|Low notes|低音',
                '쉼 합계|Total rests|休止の合計',
                '가장 짧은 쉼|Shortest rest|最短の休止',
                '낯선 모음|New vowels|未経験母音',
              ][i],
            ),
          ])}
        />
      ) : (
        <Choose name={tr('모음', 'Vowel', '母音')} value={vowel} set={pick} items={vOptions()} />
      )}
      {id === 'N027' && (
        <Choose
          name={tr('움직임', 'Direction', '動き')}
          value={dir}
          set={orientation}
          items={['all', 'up', 'down', 'inside'].map((v, i) => [
            v,
            label(['전체|All|すべて', '상행|Up|上行', '하행|Down|下行', '띠 안|Inside|範囲内'][i]),
          ])}
        />
      )}
      {id === 'N030' && (
        <>
          <div className="fields">
            <Num
              title={tr('도약 ≥ 반음', 'Leap ≥ semitones', '跳躍 ≥ 半音')}
              min={0}
              max={24}
              value={leap}
              set={gap}
            />
            <Num
              title={tr('이어진 빠른 음', 'Quick notes', '連続する速い音')}
              min={1}
              max={20}
              value={run}
              set={notes}
            />
            <Num title="BPM" min={32} max={250} value={bpm} set={rate} />
          </div>
          <Check
            title={tr('직전 한 박 이상 쉼', 'At least a beat of rest before', '直前に一拍以上の休み')}
            value={rest}
            set={mute}
          />
          <small>
            {tr(
              '끝 음은 설정 음역의 아래 경계 이상으로 찾습니다.',
              'Final pitch starts at the low limit.',
              '最後の音が下限以上。',
            )}
          </small>
        </>
      )}
      {busy ? <small>…</small> : !all.length && needGuide()}

      {!busy && all.length > 0 && id !== 'N024' && (
        <div className="tools">
          <small role="status">
            {tr('조건에 맞는 곡', 'Matching songs', '該当曲')} {matches.length} / {all.length}
          </small>
          {(id === 'N030' || !!vowel || dir !== 'all') && (
            <button onClick={clear}>{tr('검색 조건 풀기', 'Clear filters', '条件を解除')}</button>
          )}
          {!matches.length && (
            <small>
              {tr(
                '범위나 조건을 바꿔 보세요.',
                'Try changing the range or filters.',
                '範囲や条件を変更してください。',
              )}
            </small>
          )}
        </div>
      )}
      {rows.map(({ x, m, unfamiliar, moves, missing, found }) => {
        return (
          <div className="tool-line" key={x.id}>
            <strong>
              {x.name} · {noteName(m.bottom)}–{noteName(m.top)}
            </strong>
            <Credit x={x} />
            <small>
              {tr('들리는 키', 'Playback key', '再生キー')} {signed(x.key)} ·{' '}
              {tr('비교할 키', 'Key to test', '比較キー')} {signed(shift)}
              {id === 'N030' && ' · ' + (x.bpm ?? bpm) + ' BPM'}
            </small>
            {id === 'N024' ? (
              <>
                <small>
                  {tr(
                    '상단 3음 이상 합계 / 연속',
                    'Top 3 pitches and higher · total / run',
                    '上3音以上・合計 / 連続',
                  )}{' '}
                  {m.high.toFixed(2)}s / {m.longest.toFixed(2)}s
                </small>
                <small>
                  {tr('하한 미만 / 쉼', 'Below range / rests', '下限未満 / 休止')} {m.low.toFixed(2)}s /{' '}
                  {m.rest.toFixed(2)}s · {tr('최단', 'Shortest', '最短')}{' '}
                  {m.short == null ? '—' : m.short.toFixed(2) + 's'}
                </small>
                <small>
                  {tr('낯선 모음', 'Unfamiliar vowels', '未経験母音')} ·{' '}
                  {unfamiliar
                    ? unfamiliar.join(' ') || '—'
                    : tr('기록 부족', 'Insufficient data', '記録不足')}
                </small>
                <small>↑ {tr('고음 구절', 'High phrase', '高音句')}</small>
                {actions(x, m.highRange)}
                {m.low > 0 && (
                  <>
                    <small>↓ {tr('저음 구절', 'Low phrase', '低音句')}</small>
                    {actions(x, m.lowRange)}
                  </>
                )}
              </>
            ) : (
              <>
                {missing && <small>{tr('모음 미확인', 'Vowel unverified', '母音未確認')}</small>}
                {id === 'N027' && (
                  <small>
                    ↗ {moves.filter((m) => m.kind === 'up').length} · ↘{' '}
                    {moves.filter((m) => m.kind === 'down').length} · ≈{' '}
                    {moves.filter((m) => m.kind === 'inside').length}
                  </small>
                )}
                {found.length > 0 && (
                  <details open={found.length < 4 || undefined}>
                    <summary>
                      {found.length} {tr('곳', 'places', '箇所')}
                    </summary>
                    {found.map((q, i) => (
                      <div key={i}>
                        <small>
                          {'kind' in q ? (q.kind === 'up' ? '↗ ' : q.kind === 'down' ? '↘ ' : '≈ ') : ''}
                          {q.note.text} · {q.note.vowel || '—'} · {noteName(q.note.pitch)}{' '}
                          {'speed' in q && typeof q.speed === 'number' ? q.speed.toFixed(1) + ' ♪/s' : ''}
                        </small>
                        {actions(x, cut(q.range, 0.25))}
                      </div>
                    ))}
                  </details>
                )}
              </>
            )}
          </div>
        )
      })}
      <div className="tools">
        {go('N025')}
        {go('N023')}
        <Command
          symbol="library"
          label={tr('곡 보관함', 'Library', 'ライブラリ')}
          onClick={() => c.requestMaterial(id, p.r, 'library')}
        />
      </div>
    </>
  )
}

async function useKey(p: ToolProps, k: number, r: Segment) {
  const { s } = p,
    { c, song } = context(p)
  p.player.stop()
  const relative = k - s.baseKey
  if (!Number.isInteger(relative) || Math.abs(relative) > 12) return
  if (c.key !== k) await s.change(s.tempo, relative)
  if (c.key !== k || song.uid !== s.song.uid) return
  c.browse(p.id, r)
  return true
}
function useKeyPreview(p: ToolProps) {
  const { guide, c } = context(p)
  const { player, s } = p
  const request = useRef<AbortController | undefined>(undefined)
  const [pending, set] = useState('')
  useEffect(
    () => () => {
      request.current?.abort()
      request.current = undefined
    },
    [guide, c.profile, p.id],
  )
  const stop = () => {
    request.current?.abort()
    request.current = undefined
    set('')
    player.stop()
  }
  const play = async (key: number, r: Segment, name: string) => {
    stop()
    if (!guide || name === pending || name === player.playing || s.liveOn || s.stage) return
    if (key === c.key) return player.play(name, [guide], r)
    const controller = (request.current = new AbortController())
    set(name)
    try {
      const clip = excerpt(guide, r)
      if (!clip) return
      const { backing } = await adjustBacking(clip, 1, key - c.key, controller.signal, () => {})
      if (
        !controller.signal.aborted &&
        request.current === controller &&
        s.song.guide === guide &&
        c.tool === p.id
      )
        player.play(name, [backing], r)
    } catch (err) {
      if (!controller.signal.aborted) s.error(err)
    } finally {
      if (request.current === controller) {
        set('')
        request.current = undefined
      }
    }
  }
  const button = (key: number, r: Segment, side: number) => {
    const name = (side ? '↑ ' : '↓ ') + span(r) + ' · ' + signed(key)
    return (
      <button onClick={() => void play(key, r, name)}>
        {pending === name ? '… ' : player.playing === name ? '■ ' : '▶ '}
        {name}
      </button>
    )
  }
  return { button, stop }
}
function Keys(p: ToolProps) {
  const { s, id } = p,
    { guide, c, b, here, add, take, go } = context(p)
  const preview = useKeyPreview(p)
  const session = JSON.stringify([
    s.prefs.a4,
    arrangement(s.song, c.key, c.tempo, c.backingKey, s.offset, s.backingIdentity).version,
  ])
  const plans = trialPlans(here, session, c.tempo, s.duration)
  const [band, set] = useState<Segment>(plans[0]?.band ?? b.comfort ?? [55, 72])
  const [choice, pick] = useState(plans[0]?.choice ?? 1),
    [base, setBase] = useState(plans[0]?.base ?? 0)
  const [feel, rate] = useState(3),
    [memo, write] = useState('')
  const rows = useMemo(
    () => (guide ? transpositions(guide.frames, s.duration, band, c.key, s.prefs.a4) : []),
    [guide, c.key, ...band, s.prefs.a4, s.duration],
  )
  const test = id === 'N032'
  if (!guide || !rows.length) return needGuide()
  const root = rows.find((x) => x.key === 0) ?? rows[0]
  const plan = plans.find(
    (x) => x.base === base && x.choice === choice && x.band[0] === band[0] && x.band[1] === band[1],
  ) ?? { base, choice, band, ranges: [root.lowRange, root.highRange] as [Segment, Segment], session }
  const point = trialPoint(plan)
  const pair = here.filter((e) => e.data === point && Math.abs(e.tempo - c.tempo) < 1e-6)
  const order = keyOrder(base, base + choice, Date.now(), pair)
  const today = pair.filter((e) => day(e.at) === day())
  const watch = pair.filter((e) => e.tag === 'key')
  const attempt = today.find((e) => e.take === take?.id && e.tag === 'try')
  const assessed = (k: number) => today.find((e) => e.tag === 'key' && e.key === k)
  const applicable = (k: number) =>
    Math.abs(k - s.baseKey) <= 12 && (!s.song.backing || Math.abs(s.backingKey + k - c.key) <= 12)
  const tryAt = async (k: number, q: Segment, side: number, i: number) => {
    preview.stop()
    if (!applicable(k) || s.stage || s.waiting || s.liveOn || !(await useKey(p, k, q))) return
    record(
      { ...p, r: q },
      { tag: 'try', link: String(side), values: [i, side], data: point },
      { silentGuide: test },
      q,
    )
  }
  return (
    <>
      <Band band={band} set={set} name={tr('편한 범위', 'Comfortable', '楽な範囲')} />
      <small>
        {tr(
          '후보 키로 먼저 들어 보세요. 시험 녹음이나 키 적용을 눌러야 곡의 키가 바뀝니다.',
          'Preview each candidate. Recording a test or applying a key changes the song.',
          '候補のキーで試聴できます。曲のキーは試験録音または適用時に変更します。',
        )}
      </small>
      {!test && <div className="tools">{go('N032')}</div>}
      {test ? (
        <>
          <div className="fields">
            <Num title={tr('기준 키', 'Base key', '基準キー')} value={base} min={-5} max={5} set={setBase} />
            <Choose
              name={tr('옆 키', 'Neighbour', '隣のキー')}
              items={[
                ['-1', '−1'],
                ['1', '+1'],
              ]}
              set={(k) => pick(+k)}
              value={String(choice)}
            />
          </div>
          <p>
            {tr(
              '같은 낮은 부분과 높은 부분을 오늘의 순서대로 부르세요. 다른 날은 순서를 바꿉니다.',
              'Sing the same two sections in the order below. Reverse on another day.',
              '同じ低音部と高音部を試し、別日はキーの順を逆にします。',
            )}
          </p>
          {firstBias(watch) && (
            <div className="next-match">
              {tr(
                '두 순서에서 모두 첫 번째 키가 편했습니다. 순서의 영향이 있을 수 있습니다.',
                'The first position won in both orders. Possible order effect.',
                'どちらも先のキーを選択。順序の影響の可能性。',
              )}
            </div>
          )}
        </>
      ) : (
        <p>
          {tr(
            '상단 3음 이상에 머무른 시간과 양끝 이탈 시간을 함께 봅니다.',
            'Time near the top and beyond both limits.',
            '上3音以上の時間と上下限を超えた時間。',
          )}
        </p>
      )}
      {(test ? order.map((k) => rows.find((x) => x.key === k)!) : rows).map((x, i) => {
        const done = test && assessed(x.key)
        const locked = test && i === 1 && !assessed(order[0])
        const results = today.filter(
          (e) => e.tag === 'try' && e.key === x.key && c.records.some((v) => v.id === e.take),
        )
        const attempted = [0, 1].map((k) => results.find((e) => e.link === String(k)))
        const clips = (test ? plan.ranges : [x.lowRange, x.highRange]).map((r): Segment => [
          r[0],
          Math.min(r[1], s.duration),
        ])
        const trials = clips.map((r, j) => (
          <div key={j} className="tools">
            {preview.button(x.key, r, j)}
            <button
              disabled={!!done || locked || !applicable(x.key)}
              onClick={() => void tryAt(x.key, r, j, i).catch(s.error)}
            >
              ● {j ? tr('고음 시험', 'High', '高音') : tr('저음 시험', 'Low', '低音')} {signed(x.key)}
            </button>
            {attempted[j] && (
              <small>✓ {c.records.find((t) => t.id === attempted[j]?.take)?.match ?? '—'}</small>
            )}
          </div>
        ))
        return (
          <div className={i ? 'tool-line' : 'next-match'} key={x.key}>
            <b>
              {test ? i + 1 + ' · ' : ''}
              {signed(x.key)}　{noteName(x.bottom)}–{noteName(x.top)}
            </b>
            <small>
              ↓ {x.low.toFixed(2)}s　↑ {x.over.toFixed(2)}s · {tr('연속 고음', 'High run', '連続高音')}{' '}
              {x.longest.toFixed(2)}s
            </small>
            {x.low > 0 && (
              <small>
                {tr(
                  '낮은 줄이 범위 아래로 내려갑니다.',
                  'Low line goes below the lower limit.',
                  '低音部が下限を超えます。',
                )}
              </small>
            )}
            {(x.over > 0 || x.longest >= 2) && (
              <small>
                {tr(
                  '높은 줄의 길이와 최고음을 함께 확인하세요.',
                  'Check high duration and peak pitch.',
                  '高音の長さと最高音を確認。',
                )}
              </small>
            )}
            {test || i < 3 || c.key === x.key || x.key === 0 ? (
              <>
                {trials}
                {locked && (
                  <small>
                    {tr(
                      '첫 번째 키의 체감을 먼저 저장하세요.',
                      'Save comfort for the first key to continue.',
                      '最初のキーの体感を保存してから進んでください。',
                    )}
                  </small>
                )}
                {done && (
                  <small>
                    ✓ {tr('저장됨', 'Saved', '保存済み')} · {done.values?.[1]}/5
                  </small>
                )}
                {test && !done && !locked && attempted.every(Boolean) && (
                  <>
                    <Num
                      title={tr('체감 편안함 1–5', 'Comfort 1–5', '楽さ 1–5')}
                      min={1}
                      max={5}
                      value={feel}
                      set={rate}
                    />
                    <Field title={tr('개인 메모', 'Private note', '個人メモ')} value={memo} set={write} />
                    <button
                      onClick={() => {
                        const scores = attempted.flatMap((e) => {
                          const m = c.records.find((v) => v.id === e?.take)?.match
                          return m == null ? [] : [m]
                        })
                        if (
                          !add({
                            tag: 'key',
                            data: point,
                            key: x.key,
                            values: [i, feel, scores.length === 2 ? (scores[0] + scores[1]) / 2 : -1],
                            text: memo,
                            link: attempted[0]?.take,
                            take: attempted[1]?.take,
                          })
                        )
                          return
                        rate(3)
                        write('')
                      }}
                    >
                      {tr(
                        '체감과 음정 따로 저장',
                        'Save comfort and pitch separately',
                        '体感と音程を別々に保存',
                      )}
                    </button>
                  </>
                )}
              </>
            ) : (
              <details>
                <summary>
                  {tr('두 구절 시험', 'Test both phrases', '2か所を試す')} {signed(x.key)}
                </summary>
                {trials}
              </details>
            )}
            {!test && (
              <button
                disabled={!applicable(x.key) || c.key === x.key}
                onClick={() => {
                  preview.stop()
                  void useKey(p, x.key, p.r).catch(s.error)
                }}
              >
                {c.key === x.key
                  ? tr('현재 키', 'Current key', '現在のキー')
                  : tr('이 키 적용', 'Apply key', 'キー適用')}{' '}
                {signed(x.key)}
              </button>
            )}
          </div>
        )
      })}
      {attempt && (
        <p role="status">
          {signed(attempt.key)} · {tr('목표 음정 일치', 'Pitch match', '音程一致')}{' '}
          {take?.match == null ? '—' : take.match + '%'}
        </p>
      )}
      {test &&
        watch.map((e) => (
          <div className="tool-line" key={e.id}>
            <strong>
              {date(e.at)} · {tr('순서', 'Order', '順番')} {(e.values?.[0] ?? 0) + 1} ·{' '}
              {tr('키', 'Key', 'キー')} {signed(e.key)}
            </strong>
            <span>
              {tr('편안함', 'Comfort', '楽さ')} {e.values?.[1]}/5 ·{' '}
              {tr('목표 음정 일치', 'Pitch match', '音程一致')}{' '}
              {(e.values?.[2] ?? -1) >= 0 ? e.values![2] + '%' : '—'}
            </span>
            {e.text && (
              <small>
                {tr('개인 메모', 'Private note', '個人メモ')} · {e.text}
              </small>
            )}
            <button
              aria-label={
                tr('체감 기록 삭제', 'Delete comfort rating', '体感記録を削除') + ' ' + signed(e.key)
              }
              onClick={() => amend(s, e)}
            >
              ×
            </button>
          </div>
        ))}
      <div className="tools">
        {test ? go('N025') : null}
        {go('N026')}
      </div>
    </>
  )
}
function Venue(p: ToolProps) {
  const { s } = p,
    { guide, c, add, here, logs, go, song } = context(p)
  const first = guide?.frames.find(voiced)
  const version = s.library?.id ?? song.uid
  const anchor = here.find((e) => e.tag === 'origin' && e.value == null && e.link === version)
  const origin = anchor?.values?.[0] ?? here.find((e) => e.value != null && e.link === version)?.values?.[0]
  const [name, write] = useState(''),
    [original, root] = useState(origin ?? (first ? Math.round(midi(first.hz, s.prefs.a4)) - c.key : 60))
  const [key, set] = useState(c.key),
    [fine, tune] = useState(s.backingIdentity.cents),
    [scale, mode] = useState('')
  const target = actualPitch(original, key, fine)
  const sound = (pitch: number) => {
    p.player.stop()
    void c.tones([pitch]).catch(s.error)
  }
  const [more, expand] = useState(false)
  const tuning = (e: LogItem) =>
    venueTuning(
      e.value!,
      original,
      e.values?.[2] ?? 0,
      s.backingIdentity.bakedCents,
      e.values?.[3] ?? s.prefs.a4,
      s.prefs.a4,
    )
  const apply = async (e: LogItem) => {
    if (e.value == null || s.stage || s.waiting || s.liveOn) return
    const { key: k, cents, relative } = tuning(e)
    const profile = c.profile
    const backingKey = k - s.baseBackingKey
    p.player.stop()
    if (c.key !== k || c.backingKey !== k || s.backingIdentity.cents !== cents) {
      const correction = s.song.backing
        ? { ...s.backingSettings, key: backingKey, cents: relative }
        : undefined
      await s.change(s.tempo, k - s.baseKey, { backingKey, correction })
    }
    if (c.profile !== profile || song.uid !== s.song.uid || c.key !== k || s.backingIdentity.cents !== cents)
      return
    if (anchor) amend(s, anchor, { values: [original] })
    else add({ tag: 'origin', values: [original], link: version, take: undefined })
    set(k)
    tune(cents)
    c.browse(p.id, p.r)
  }
  return (
    <>
      <Field
        title={tr('장소와 편곡 버전', 'Venue and arrangement', '会場・編曲版')}
        value={name}
        set={write}
      />
      <Field title={tr('반주 기준 조', 'Backing key name', '伴奏の調')} value={scale} set={mode} />
      <div className="fields">
        <Num
          title={
            tr('이 버전의 원래 첫 음', 'First pitch, unshifted', 'この版の元の初音') +
            ' ' +
            noteName(original)
          }
          min={12}
          max={108}
          value={original}
          set={root}
        />
        <Num
          title={tr('반주기 키', 'Machine shift', 'カラオケキー')}
          min={-12}
          max={12}
          value={key}
          set={set}
        />
        <Num
          title={tr('미세 조율 ct', 'Tuning ct', '微調整 ct')}
          min={-99}
          max={99}
          value={fine}
          set={tune}
        />
      </div>
      <div className="tools">
        <button onClick={() => sound(target)}>
          ▶ {noteName(original + key)} · {signed(fine, ' ct')}
        </button>
        <Command
          symbol="save"
          label={tr('실제 시작음 저장', 'Save sounding pitch', '実際の初音を保存')}
          disabled={!name.trim()}
          onClick={() =>
            add({
              tag: scale,
              text: name,
              value: target,
              values: [original, key, fine, s.prefs.a4],
              link: version,
              take: undefined,
            })
          }
        />
      </div>
      <small>
        {tr('현재 가이드 키', 'Current guide key', '現在のガイドキー')} {signed(c.key)}
        {song.backing && (
          <>
            {' '}
            · {tr('반주', 'Backing', '伴奏')} {signed(c.backingKey)} /{' '}
            {signed(s.backingIdentity.cents, ' ct')}
          </>
        )}
      </small>
      <small>
        {tr(
          '미세 조율은 반주에 적용됩니다. 가이드만 있을 때는 시작음을 들어 보세요.',
          'Fine tuning affects backing. With a guide alone, preview the first pitch.',
          '微調整は伴奏に適用します。ガイドのみの場合は初音を試聴してください。',
        )}
      </small>
      {logs.some((e) => e.value != null && e.source !== song.uid) && (
        <Check
          title={tr(
            '다른 버전의 시작음도 보기',
            'Include saved pitches from other versions',
            '他の版の初音も表示',
          )}
          value={more}
          set={expand}
        />
      )}
      {(more ? logs : here)
        .filter((e) => e.value != null)
        .map((e) => {
          const { key: delta, cents, relative, target: desired } = tuning(e)
          const offLimits =
            Math.abs(delta - s.baseKey) > 12 ||
            Math.abs(delta) > 12 ||
            Math.abs(cents) > 99 ||
            (song.backing ? Math.abs(delta - s.baseBackingKey) > 12 || Math.abs(relative) > 99 : cents !== 0)
          return (
            <div className="tool-line" key={e.id}>
              <b>
                {e.text}　{e.tag} {e.source !== song.uid && tr('다른 버전', 'Other version', '別の版')}
              </b>
              <span>
                {noteName(e.values?.[0] ?? original)} · {signed(e.values?.[1])} ·{' '}
                {signed(e.values?.[2], ' ct')} → {noteName(e.value!)}
              </span>
              <div className="tools">
                <button onClick={() => sound(desired)}>▶ {noteName(desired)}</button>
                <button
                  disabled={(!guide && !song.backing) || offLimits}
                  onClick={() => void apply(e).catch(s.error)}
                >
                  {tr('현재 버전에 적용', 'Apply to this version', 'この版に適用')} {signed(delta)} ·{' '}
                  {signed(cents, ' ct')}
                </button>
                <button onClick={() => amend(s, e)}>×</button>
              </div>
            </div>
          )
        })}
      <div className="tools">
        {go('N029')}
        {go('I06')}
      </div>
    </>
  )
}
function Duet(p: ToolProps) {
  const { b, guide, go } = context(p)
  const [a, first] = useState<Segment>(b.comfort ?? [55, 72]),
    [other, second] = useState<Segment>([48, 67])
  const mel = guide && loadProfile(guide.frames, p.r, a, -context(p).c.key, p.s.prefs.a4)
  const [x, sx] = useState<Segment>(mel && mel.top > mel.bottom ? [mel.bottom, mel.top] : [57, 69]),
    [y, sy] = useState<Segment>([48, 64])
  const result = sharedKeys(a, other, x, y)
  const show = (v: number[]) => v.map((o) => signed(o)).join('　') || '—'
  return (
    <>
      <p>
        {tr(
          '본인이 입력했거나 사용에 동의한 범위만 넣으세요. 다른 사람의 녹음은 열지 않습니다.',
          'Use only manually entered or agreed ranges. No partner history is opened.',
          '入力または同意された範囲のみ。相手の録音は開きません。',
        )}
      </p>
      <Band band={a} set={first} name={tr('사람 A', 'Singer A', '歌い手 A')} />
      <Band band={other} set={second} name={tr('사람 B', 'Singer B', '歌い手 B')} />
      <strong>{tr('성부별 필요한 음역', 'Written ranges', '各パートの音域')}</strong>
      <Band band={x} set={sx} name={tr('성부 A', 'Part A', 'パート A')} />
      <Band band={y} set={sy} name={tr('성부 B', 'Part B', 'パート B')} />
      <div className="next-match">
        A　{show(result.left)}
        <br />
        B　{show(result.right)}
        <b>A ∩ B　{show(result.both)}</b>
      </div>
      {!result.both.length && (
        <>
          <p>
            {tr(
              '공통 키가 없습니다. 파트를 바꾸거나 어려운 음만 한 옥타브 옮겨 보세요.',
              'No common key. Try swapping parts or moving individual notes by an octave.',
              '共通キーなし。パート交換・一部の音のオクターブ変更を検討。',
            )}
          </p>
          <button
            onClick={() => {
              sx(y)
              sy(x)
            }}
          >
            {tr('파트 교환', 'Swap parts', 'パート交換')}
          </button>
        </>
      )}
      <div className="tools">
        {go('D08')}
        {go('I04')}
      </div>
    </>
  )
}

const status = ['practice', 'backing', 'solo', 'ready', 'hold']
const statusNames = [
  '준비 중|Practising|練習中',
  '반주 확정|Backing checked|伴奏確認',
  '무가이드 확인|Unaided test|補助なし確認',
  '공연 가능|Ready to perform|本番可',
  '보류|On hold|保留',
]
function Stage(p: ToolProps) {
  const { s } = p,
    { song, c, add, here, go } = context(p)
  const v = arrangement(song, c.key, c.tempo, c.backingKey, s.offset, s.backingIdentity)
  const selected = statusFor(here, v)
  const [approved, approve] = useState(false)
  const titleFor = (x: string) => label(statusNames[status.indexOf(x)] ?? statusNames[0])
  return (
    <>
      <strong>
        {song.name} · {signed(c.key)} · {c.tempo}×
      </strong>
      <div className="next-match">
        <b>{titleFor(selected)}</b>
        {!!here.length && !here.some((e) => e.data === v.full) && (
          <small>
            {selected === 'backing'
              ? tr(
                  '키·속도 변경 · 무가이드로 재확인',
                  'New key or tempo · repeat unaided',
                  'キー・速度変更。補助なしで再確認',
                )
              : tr('다른 편곡 · 반주부터 확인', 'New arrangement · check backing', '編曲変更。伴奏を確認')}
          </small>
        )}
      </div>
      <Check
        title={tr(
          '이 버전의 공연 가능 여부를 직접 확인함',
          'I have checked this version for performance',
          'この版で本番が可能と確認した',
        )}
        value={approved}
        set={approve}
      />
      <div className="tools">
        {status.map((k) => (
          <button
            key={k}
            aria-pressed={selected === k}
            disabled={!s.hasAudio || (k === 'ready' && !approved)}
            onClick={() => {
              add({
                tag: k,
                text: song.name + (song.bedName ? ' · ' + song.bedName : ''),
                link: v.version,
                take: undefined,
                data: v.full,
              })
              approve(false)
            }}
          >
            {titleFor(k)}
          </button>
        ))}
      </div>
      {!s.hasAudio && needGuide()}
      <div className="tools">
        {go('N017')}
        {go('N031')}
        {go('I06')}
      </div>
      {here.map((e) => (
        <div className="tool-line" key={e.id}>
          {date(e.at)} · {e.text} · {signed(e.key)} · {e.tempo}× · {titleFor(e.tag)}
          <button onClick={() => amend(s, e)}>×</button>
        </div>
      ))}
    </>
  )
}
const scenes = [
  '혼자|Solo|一人',
  '듀엣|Duet|デュエット',
  '오디션|Audition|オーディション',
  '앵콜|Encore|アンコール',
]
function Lists(p: ToolProps) {
  const { s } = p,
    { add, logs, go, c } = context(p),
    { items, busy } = useShelf(p)
  const [mode, set] = useState('0'),
    [speed, rate] = useState(1),
    [time, change] = useState(7),
    [include, toggle] = useState(true),
    [gap, mark] = useState(0),
    [id, pick] = useState('')
  const x = items.find((v) => v.id === id) ?? items[0]
  const duration = x && actualLength(x.duration, speed, Math.min(gap, x.duration), include, x.tempo)
  const chosen = shortlist(
    logs.filter((e) => e.tag === mode || e.tag === 'used'),
    time * 60,
  )
  const entry = (e: LogItem) => items.find((v) => v.uid === e.source && (!e.link || e.link === v.id))
  const possible = (e: LogItem) => {
    const v = entry(e)
    if (!v) return false
    const tempo = e.tempo / (v.info ? 1 : s.baseTempo)
    if (!v.info && !s.song.guide && !s.song.backing) return c.key === e.key && c.tempo === e.tempo
    return (
      tempo >= 0.5 &&
      tempo <= 1.5 &&
      Math.abs(e.key - (v.info ? 0 : s.baseKey)) <= 12 &&
      Math.abs((v.info?.backingKey ?? s.backingKey) + e.key - v.key) <= 12
    )
  }
  const open = async (e: LogItem) => {
    const x = entry(e)
    if (!x || !possible(e) || s.stage || s.liveOn || s.waiting) return
    p.player.stop()
    if (x.info) await s.loadSong(x.info.id)
    if (s.song.uid !== x.uid || x.profile !== c.profile || (x.info && s.library?.id !== x.id)) return
    if (Math.abs(e.tempo - c.tempo) > 1e-6 || e.key !== c.key)
      await s.change(e.tempo / s.baseTempo, e.key - s.baseKey)
    if (
      s.song.uid === x.uid &&
      c.profile === x.profile &&
      Math.abs(e.tempo - c.tempo) < 1e-6 &&
      c.key === e.key
    )
      c.browse('N029', [0, s.duration])
  }
  const row = ({ e }: (typeof chosen)[number]) => (
    <div className="tool-line" key={e.id}>
      <strong>
        {e.text}　{seconds(e.value!)} · {e.tempo}× · {signed(e.key)}
      </strong>
      <small>
        {e.values?.[0]
          ? tr('간주 포함', 'Includes instrumental', '間奏込み')
          : tr('간주 생략 예정', 'Planned cut', '間奏カット予定')}
      </small>
      <div className="tools">
        {!busy && !possible(e) && (
          <small>
            {entry(e)
              ? tr(
                  '이 버전에서 키나 속도를 조절할 수 없습니다.',
                  'Key or speed is unavailable for this version.',
                  'この版ではキーか速度が調整範囲外です。',
                )
              : tr('저장한 버전을 열어 주세요.', 'Open the saved version.', '保存した版を開いてください。')}
          </small>
        )}
        <button disabled={!possible(e)} onClick={() => void open(e).catch(s.error)}>
          {tr('이 속도로 열기', 'Apply speed and open', 'この速度で開く')}
        </button>
        <button onClick={() => add({ tag: 'used', link: e.id, take: undefined })}>
          {tr('방금 부름', 'Just sang', '歌った')}
        </button>
        <button onClick={() => amend(s, e)}>×</button>
      </div>
    </div>
  )
  return (
    <>
      <div className="fields">
        <Choose
          name={tr('상황', 'Occasion', '場面')}
          items={scenes.map((x, i) => [String(i), label(x)])}
          value={mode}
          set={set}
        />
        <Num title={tr('남은 분', 'Minutes left', '残り分数')} value={time} min={1} max={180} set={change} />
      </div>
      {x ? (
        <details open={!chosen.length || undefined}>
          <summary>{tr('후보곡 추가', 'Add a candidate', '候補を追加')}</summary>
          <Choose
            name={tr('곡', 'Song', '曲')}
            items={items.map((v) => [v.id, v.name])}
            value={x.id}
            set={(v) => {
              pick(v)
              mark(0)
            }}
          />
          <div className="fields">
            <Num
              title={tr('배속', 'Speed', '速度')}
              min={0.5}
              max={1.5}
              value={speed}
              step={0.05}
              set={rate}
            />
            <Check title={tr('간주 포함', 'Include instrumental', '間奏込み')} value={include} set={toggle} />
            {!include && (
              <small>
                {tr(
                  '생략 시간은 선곡 계산에만 반영됩니다.',
                  'Cuts affect the estimated duration only.',
                  'カットは所要時間の計算にのみ使用します。',
                )}
              </small>
            )}
            {!include && (
              <Num
                title={tr('생략할 초 (저장 속도)', 'Cut seconds at saved speed', '省く秒数（保存速度）')}
                min={0}
                max={x.duration}
                step={0.1}
                value={gap}
                set={mark}
              />
            )}
          </div>
          <button
            disabled={duration <= 0 || duration > time * 60 || (!include && !gap)}
            onClick={() =>
              add({
                text: x.name,
                source: x.uid,
                range: [0, x.duration],
                tempo: speed,
                link: x.id,
                tag: mode,
                key: x.key,
                value: duration,
                values: [Number(include), gap],
                take: undefined,
              })
            }
          >
            + {seconds(duration)}　{label(scenes[+mode])}
          </button>
        </details>
      ) : busy ? (
        '…'
      ) : (
        needGuide()
      )}
      <small>
        {chosen.filter((q) => !q.recent).length} ·{' '}
        {tr(
          '제한 시간 안에 한 곡씩 부를 수 있는 후보',
          'Candidates that fit individually',
          '一曲ずつ制限時間内の候補',
        )}
      </small>
      {chosen.filter((q) => !q.recent).map(row)}
      <details>
        <summary>
          {tr('오늘 부른 곡', 'Sung today', '今日歌った曲')} · {chosen.filter((q) => q.recent).length}
        </summary>
        {chosen.filter((q) => q.recent).map(row)}
      </details>
      <div className="tools">
        {go('N029')}
        {go('I06')}
      </div>
    </>
  )
}
export default function Repertoire(p: ToolProps) {
  const Panel = (
    {
      N023: Search,
      N024: Compare,
      N025: Keys,
      N026: Venue,
      N027: Compare,
      N028: Duet,
      N029: Stage,
      N030: Compare,
      N031: Lists,
      N032: Keys,
    } as Record<string, (p: ToolProps) => React.ReactNode>
  )[p.id]
  return <Panel {...p} />
}
