import { categoryIcons } from '../../PracticeIndex.tsx'
import { useId, useLayoutEffect, useMemo, useRef, useEffect, useState } from 'react'
import { deferred } from '../../deferred.tsx'
import { ArrowLeft, CircleHelp, Search, Star, ChevronDown } from 'lucide-react'
import type { Props } from '../fields.tsx'
import { term, ui } from '../../i18n/index.ts'
import { songTitle } from '../../i18n/display.ts'
import { type Segment, clamp } from '../../audio/core.ts'
import { Num } from '../fields.tsx'
import { ToolContext, usePlayer, span, Trace, type ToolProps } from './shared.tsx'
import { groups, label, catalog, title, tr } from './catalog.ts'
import { activityById, revised, hidesSource } from '../next/registry.ts'
import { defaultTools, discover, symptoms, suggestPhrase, taskFor } from '../next/finder.ts'
import { searchHints } from '../next/searchPaths.ts'
import { originals } from '../next/originals.ts'
import { FindHelp, Related, RequirementText } from '../next/Discovery.tsx'
import { modules } from '../next/modules.tsx'
import '../next/trainer.css'
import { Device } from './Device.tsx'
import { Teaching } from './Lessons.tsx'
import { Routine } from './Routine.tsx'
import { Performance } from './Performance.tsx'
import { Arrange } from './Arrange.tsx'
import { Music } from './Music.tsx'
import { Words } from './Words.tsx'
import { Lab } from './Lab.tsx'
import { Range } from './Range.tsx'
import { Compare } from './Compare.tsx'
import { Next } from './Next.tsx'
import { Assessment } from './Assessment.tsx'
import { day, daysAfter, recallDate } from './log.ts'
import './tools.css'
const panels: Record<string, (p: ToolProps) => React.ReactNode> = {
  A: Assessment,
  B: Next,
  C: Compare,
  D: Range,
  E: Lab,
  F: Words,
  G: Music,
  H: Arrange,
  I: Performance,
  J: Routine,
  K: Teaching,
  L: Device,
}
const help = deferred(() => import('../next/ToolHelp.tsx'))
function ToolTitle({ s, id, player }: Pick<ToolProps, 's' | 'id' | 'player'>) {
  const c = s.coach
  const item = activityById.get(id) ?? catalog.find((row) => row.id === id)!
  const pins = c.book.favorites ?? [],
    pinned = pins.includes(id)
  const back = tr('도구 찾기', 'Find tools', 'ツール検索')
  const favorite = tr('즐겨찾기', 'Favorite', 'お気に入り')
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const target = useId()
  const name = tr('사용법', 'How to use', '使い方')
  return (
    <div
      className="tool-heading"
      onKeyDown={(e) => {
        if (open && e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          setOpen(false)
          button.current?.focus()
        }
      }}
    >
      <div className="tool-title tool-head">
        <button title={back} aria-label={back} onClick={() => c.browse()}>
          <ArrowLeft />
        </button>
        <h3 tabIndex={-1}>{title(id)}</h3>
        {id === 'JP' && (
          <button
            type="button"
            className="jp-skip"
            onClick={(e) => {
              const actions = e.currentTarget.closest('.tool-detail')?.querySelector('.jp-primary')
              actions?.querySelector<HTMLButtonElement>('button:enabled')?.focus()
              actions?.scrollIntoView({ block: 'nearest' })
            }}
          >
            {tr('소절 버튼으로 이동', 'Skip to phrase actions', '一節の操作に移動')}
          </button>
        )}
        {player.playing && (
          <button className="tool-stop" onClick={player.stop}>
            ■ {ui('중지')} <span>· {player.playing.replace(/^▶\s*/, '')}</span>
          </button>
        )}
        <button
          title={favorite}
          aria-label={favorite}
          aria-pressed={pinned}
          onClick={() => c.update({ favorites: pinned ? pins.filter((x) => x !== id) : [id, ...pins] })}
        >
          <Star fill={pinned ? 'currentColor' : 'none'} />
        </button>
        <button
          className="tool-help"
          title={name}
          aria-label={name}
          ref={button}
          onPointerEnter={help.prepare}
          onFocus={help.prepare}
          aria-expanded={open}
          aria-controls={open ? target : undefined}
          onClick={() => setOpen(!open)}
        >
          <CircleHelp aria-hidden />
        </button>
      </div>
      {open && (
        <section id={target} className="tool-instructions" aria-label={name}>
          <help.Content>{({ ToolHelp }) => <ToolHelp id={id} />}</help.Content>
          <button
            className="tool-group"
            onClick={() => {
              c.search = ''
              c.category = item.group
              c.browse()
            }}
          >
            {label(groups[item.group])}
          </button>
        </section>
      )}
    </div>
  )
}
function Tool({ s, id }: Props & { id: string }) {
  const c = s.coach,
    route = revised[id] ?? id,
    Panel = modules[route] ?? panels[route[0]],
    player = usePlayer(s)
  const change = (range?: Segment) => {
    c.toolSelection = range ? { song: s.song, range } : undefined
    s.emit()
  }
  const r = c.toolSelection?.song === s.song ? c.toolSelection.range : c.range
  const select = ([a, b]: Segment) => {
    player.stop()
    const start = clamp(a, 0, Math.max(0, s.duration - 0.05))
    change([start, clamp(b, start + 0.05, s.duration)])
  }
  const isBlind = hidesSource(route)
  return (
    <section className="tool-detail coach-box" data-tool={id}>
      <ToolTitle s={s} id={id} player={player} />
      {!isBlind && id !== 'JP' && c.phraseReturn && (
        <button
          data-related="JP"
          onClick={() => {
            player.stop()
            c.browse('JP', c.phraseReturn)
          }}
        >
          ← {tr('일본어 소절로 돌아가기', 'Back to Japanese phrase', '日本語の一節に戻る')}
        </button>
      )}
      {['I07', 'K07'].includes(route) &&
        c.drafts.get('N052-back-' + route) === [s.song.uid, c.key, c.tempo, ...r].join('/') && (
          <button
            onClick={() => {
              c.drafts.delete('N052-back-' + route)
              c.browse('N052', r)
            }}
          >
            ← {title('N052')}
          </button>
        )}
      {!isBlind &&
        ![
          'CV',
          'N059',
          'N125',
          'N126',
          'N127',
          'N128',
          'N129',
          'N130',
          'N131',
          'N132',
          'N135',
          'N136',
          'N141',
          'L01',
          'L02',
          'L03',
          'L04',
          'K06',
        ].includes(id) &&
        (id !== 'JP' || s.hasAudio) && (
          <div className="tool-range">
            {id !== 'JP' && (!s.free || s.current) && (
              <small>
                {s.demo
                  ? tr('연습 예시', 'Example', '練習例')
                  : s.current
                    ? tr('내 녹음', 'My take', '自分の録音')
                    : term(s.song.kind)}{' '}
                · {songTitle(s.song)}
              </small>
            )}
            {s.duration > 0.1 && (
              <details>
                <summary>
                  {span(r)}　{tr('구간 바꾸기', 'Change range', '区間変更')}
                </summary>
                <Trace r={r} lines={[s.song.guide?.frames, s.song.student?.frames]} />
                <div className="fields">
                  <Num
                    title={tr('시작 (초)', 'Start (s)', '開始 (秒)')}
                    value={r[0]}
                    min={0}
                    max={r[1] - 0.05}
                    step={0.01}
                    set={(a) => select([a, r[1]])}
                  />
                  <Num
                    title={tr('끝 (초)', 'End (s)', '終了 (秒)')}
                    value={r[1]}
                    min={r[0] + 0.05}
                    max={s.duration}
                    step={0.01}
                    set={(b) => select([r[0], b])}
                  />
                </div>
                <div className="tools">
                  <button onClick={() => change(undefined)}>
                    {tr('원래 구간', 'Original range', '元の区間')}
                  </button>
                  <button onClick={() => select([0, s.duration])}>
                    {tr('곡 전체', 'Whole song', '全曲')}
                  </button>
                  <button onClick={() => s.setLoop(r, true)}>
                    {tr('이 구간 반복', 'Loop here', 'ここを反復')}
                  </button>
                </div>
              </details>
            )}
          </div>
        )}
      <ToolContext.Provider value={{ s, id: route, r, select, player }}>
        {Panel && <Panel s={s} id={route} r={r} select={select} player={player} />}
      </ToolContext.Provider>
      {!isBlind && id !== 'JP' && id !== 'CV' && !(id === 'N124' && c.reconnect) && (
        <Related s={s} id={route} />
      )}
    </section>
  )
}
const prompts = {
  오늘: ['JP', 'N014', 'J01', 'N021'],
  훈련: ['JP', 'N042', 'G02', 'J02'],
  '곡 연습': ['JP', 'N025', 'D02', 'F03', 'H07'],
  복습: ['B02', 'JP', 'N016', 'B01', 'C01'],
  레슨: ['K01', 'K02', 'K05', 'N143'],
}
export function Toolbox({ s }: Props) {
  const c = s.coach,
    id = c.tool,
    ref = useRef<HTMLDivElement>(null)
  const all = tr('도구 찾기', 'Find tools', 'ツール検索')
  // A tab can stay open past local midnight or sleep across a time zone change.
  const [, onDay] = useState(day)
  useEffect(() => {
    let timer: number
    const refresh = () => {
      clearTimeout(timer)
      const now = Date.now()
      onDay(day(now))
      timer = window.setTimeout(refresh, Math.max(1000, daysAfter(now, 1) - now + 25))
    }
    refresh()
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
      clearTimeout(timer)
    }
  }, [])
  const due = id
    ? undefined
    : c.book.entries?.filter(
        (e) => e.tool === 'B03' && e.due && recallDate(e, c.book.entries ?? []) <= Date.now() && !e.done,
      )
  const group = c.category,
    q = c.search,
    found = useMemo(() => (id === 'find' ? discover(q, group) : []), [id, q, group])
  const searching = id === 'find' && group < 0 && !!q.trim()
  const direct = searching ? symptoms(q) : []
  const path = searching ? taskFor(q) : undefined
  const song = q.trim() && found.some((x) => x.id === 'JP') ? suggestPhrase(q) : undefined
  const songIndex = song?.index ?? -1
  const choices = !direct.length && !path && song?.choices
  const more = found.filter(
    (x) => !direct.some((d) => d.id === x.id) && !path?.tools.includes(x.id) && !(choices && x.id === 'JP'),
  )
  const choose = (g: number) => {
    c.category = g
    s.emit()
  }
  const search = (query: string) => {
    c.search = query
    c.category = -1
    s.emit()
  }
  const openTool = (key: string, query = q) => {
    if (key === 'JP' && id === 'find') c.drafts.set('requested-title', query)
    c.browse(key)
  }
  const shortcut = () => {
    if (!path?.shortcut || s.liveOn || s.waiting || c.run || s.stage) return
    if (path.shortcut === 'records') return s.open('records')
    if (path.shortcut !== 'record') return
    // Leave the explicit microphone action to the singer. A search must
    // never start a take or ask for hardware access.
    s.open(null)
    requestAnimationFrame(() => {
      if (s.modal || s.stage || s.liveOn || s.waiting || c.run) return
      const record = document.querySelector<HTMLButtonElement>('.transport .record-btn')
      if (!record) return
      record.focus({ preventScroll: true })
      if (document.activeElement !== record) return
      const hint = tr(
        '녹음 버튼을 눌러 시작하세요.',
        'Press Record to start.',
        '録音ボタンを押して始めてください。',
      )
      s.notify(hint)
      record.addEventListener(
        'blur',
        () => {
          if (s.toast !== hint) return
          s.toast = ''
          s.emit()
        },
        { once: true },
      )
    })
  }
  const links = (ids: string[], showNeed = false) =>
    ids.map((x) => (
      <button key={x} data-open={x} onClick={() => openTool(x)}>
        <span>
          {title(x)}
          {showNeed &&
            (path && searchHints[x] ? (
              <small>{label(searchHints[x])}</small>
            ) : x === 'JP' && songIndex >= 0 ? (
              <small lang="ja">すとぷり · {originals[songIndex][0]}</small>
            ) : (
              <RequirementText id={x} />
            ))}
        </span>
      </button>
    ))
  useLayoutEffect(() => {
    const root = ref.current
    if (!root || !id) return
    root
      .querySelector<HTMLElement>(id === 'find' ? '[data-initial-focus]' : 'h3')
      ?.focus({ preventScroll: true })
  }, [id])
  if (!id)
    return (
      <div className="tool-entry">
        <button
          title={all}
          aria-label={all}
          className="tool-find"
          onClick={() => {
            c.category = -1
            c.search = ''
            c.browse()
          }}
        >
          <Search />
        </button>
        {s.pendingRecovery && links(['L03'])}
        {links(
          [
            ...new Set([
              ...(due?.length && c.page === '오늘' ? ['B03'] : []),
              ...(c.page === '오늘' && c.book.entries?.some((e) => e.tool === 'N021' && e.take && !e.done)
                ? ['N021']
                : []),
              ...(c.page === '오늘' &&
              c.book.entries?.some((e) => e.tool === 'N143' && e.tag === 'received' && e.media && !e.done)
                ? ['N143']
                : []),
              ...(c.lastTool ? [c.lastTool] : []),
              ...prompts[c.page],
            ]),
          ].slice(0, 2),
        )}
      </div>
    )
  return (
    <div ref={ref} className="tool-space">
      {id !== 'find' ? (
        <Tool key={id} s={s} id={id} />
      ) : (
        <>
          <div className="tool-nav">
            <button onClick={() => c.show(c.page)}>
              <ArrowLeft />
              {term(c.page)}
            </button>
            <label className="tool-search">
              <Search />
              <input
                type="search"
                data-initial-focus={group < 0 || undefined}
                aria-label={all}
                placeholder={tr(
                  '곡명, 발음, 고민, 도구 번호',
                  'Song, sound, issue, ID',
                  '曲名・発音・悩み・番号',
                )}
                value={q}
                onChange={(e) => search(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' || e.nativeEvent.isComposing || !found.length) return
                  e.preventDefault()
                  if (choices || path?.shortcut === 'choose') {
                    ref.current?.querySelector<HTMLButtonElement>('.search-routes button')?.focus()
                    return
                  }
                  if (path?.shortcut) return shortcut()
                  const first = ref.current?.querySelector<HTMLButtonElement>('.next-match [data-open]')
                  if (!first) openTool(found[0].id)
                  else if (direct.length === 1) first.click()
                  else ref.current?.querySelector<HTMLButtonElement>('.next-match button')?.focus()
                }}
              />
            </label>
          </div>
          {c.privateCues.active && (
            <div className="tools">
              <button onClick={() => c.browse('N110')}>
                {tr('개인 큐 사용 중 · 출력 확인', 'Private cue on · Outputs', '個人キュー有効・出力確認')}
              </button>
              <button
                onClick={() => {
                  c.releaseOutputs()
                  s.emit()
                }}
              >
                {tr('개인 큐 끄기', 'Turn off cue', '個人キューを切る')}
              </button>
            </div>
          )}
          {group < 0 && <FindHelp s={s} q={q} search={search} />}
          {choices && (
            <section className="coach-box search-routes">
              <h3>{tr('이 소리가 들어간 소절', 'Phrases containing this sound', 'この音を含むフレーズ')}</h3>
              <div className="tool-links">
                {choices.map((i) => (
                  <button key={i} data-song={i} onClick={() => openTool('JP', originals[i][0])}>
                    <span lang="ja">{originals[i][0]}</span>
                  </button>
                ))}
              </div>
            </section>
          )}
          {path && (
            <section className="coach-box search-routes">
              <h3>{label(path.heading)}</h3>
              <div className="tool-links">
                {path.shortcut && path.shortcut !== 'choose' && (
                  <button
                    data-shortcut={path.shortcut}
                    onClick={shortcut}
                    disabled={s.liveOn || s.waiting || !!c.run || !!s.stage}
                  >
                    <span>
                      {path.shortcut === 'records'
                        ? ui('레슨 기록')
                        : tr('녹음 버튼으로 이동', 'Go to Record', '録音ボタンへ')}
                      <small>
                        {path.shortcut === 'records'
                          ? tr('이 기기에 저장한 녹음', 'Recordings on this device', 'この端末の録音')
                          : tr(
                              '연습실에서 직접 시작',
                              'Start when ready in the studio',
                              '練習室で自分で開始',
                            )}
                      </small>
                    </span>
                  </button>
                )}
                {links(path.tools, true)}
              </div>
            </section>
          )}
          {group < 0 && !q && (
            <div className="tool-entry">
              {links([
                ...new Set([
                  ...(c.lastTool ? [c.lastTool] : []),
                  ...(c.book.favorites ?? []),
                  ...(c.lastTool || c.book.favorites?.length ? [] : prompts[c.page].slice(0, 2)),
                ]),
              ])}
            </div>
          )}
          {group >= 0 && (
            <div
              className="tool-categories"
              role="group"
              aria-label={tr('분야별 도구', 'Tool categories', '分野別ツール')}
            >
              {groups.map((g, i) => {
                const Icon = categoryIcons[i]
                return (
                  <button
                    data-initial-focus={group === i || undefined}
                    key={i}
                    aria-pressed={group === i}
                    onClick={() => {
                      c.search = ''
                      choose(group === i ? -1 : i)
                    }}
                  >
                    <Icon aria-hidden="true" />
                    {label(g)}
                  </button>
                )
              })}
            </div>
          )}
          <small role="status" className={!q || direct.length || path || choices ? 'sr-only' : undefined}>
            {found.length} / {defaultTools.length}
          </small>
          {q || group >= 0 ? (
            more.length > 0 && (
              <section key={group} className="coach-box tool-matches">
                <h3>
                  {group >= 0
                    ? label(groups[group])
                    : direct.length || path || choices
                      ? tr('그 밖의 검색 결과', 'Other matches', 'その他の候補')
                      : tr('검색 결과', 'Results', '検索結果')}
                </h3>
                <div className="tool-links">
                  {links(
                    more.map((x) => x.id),
                    true,
                  )}
                </div>
              </section>
            )
          ) : (
            <div className="tool-groups">
              {[5, 1, 3, 0, 2, 4, 6, 7, 8, 9, 10, 11].map((i) => {
                const Icon = categoryIcons[i]
                const rows = found.filter((x) => x.group === i)
                return (
                  <details key={i} className="next-shelf">
                    <summary data-jump-label={label(groups[i])}>
                      <Icon aria-hidden="true" />
                      <span>{label(groups[i])}</span> <small>{rows.length}</small>
                      <ChevronDown aria-hidden="true" />
                    </summary>
                    <div className="tool-links">{links(rows.map((x) => x.id))}</div>
                  </details>
                )
              })}
            </div>
          )}
          {!found.length && (
            <div className="next-empty" role="status">
              <p>
                {tr(
                  '맞는 도구를 찾지 못했어요. 곡명이나 짧은 단어로 다시 검색해 보세요.',
                  'No matches. Try a song title or a shorter term.',
                  '曲名や短い言葉で検索し直してください。',
                )}
              </p>
              <FindHelp s={s} q="" search={search} />
              <button onClick={() => search('')}>
                {tr('모든 도구 보기', 'Show all tools', 'すべて表示')}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
