import { SongFiles, type FileChoice } from './SongFiles.tsx'
import { Command } from './Command.tsx'
import { findSong } from './coach/next/repertoire.ts'
import { title as toolTitle, tr } from './coach/tools/catalog.ts'
import { shiftText, songTitle } from './i18n/display.ts'
import { ui, term, profileName, locale } from './i18n/index.ts'
import { ClipPlayer } from './ClipPlayer.tsx'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Download, MicVocal, Mic, Music2, Save, Trash2, Users } from 'lucide-react'
import { noteName, seconds, songFields, type Catalog } from './audio/core.ts'
import { aims, chooseSong, type Choice } from './coach/repertoire.ts'
import { originalWave, wave } from './audio/mix.ts'
import { saveFile } from './audio/io.ts'
import { originalAudio, previewSong, songGuide, songList, type SongInfo } from './library.ts'
import type { Studio } from './studio.ts'

function Preview({ item, range }: { item: SongInfo; range?: [number, number] }) {
  const [url, open] = useState(''),
    [error, fail] = useState(false)
  useEffect(() => {
    let active = true,
      href = ''
    void previewSong(item, range)
      .then((samples) => {
        if (active) open((href = URL.createObjectURL(new Blob([wave(samples)], { type: 'audio/wav' }))))
      })
      .catch(() => {
        if (active) fail(true)
      })
    return () => {
      active = false
      if (href) URL.revokeObjectURL(href)
    }
  }, [item.id, item.updated, range])
  return url ? (
    <ClipPlayer
      key={url}
      url={url}
      autoPlay
      label={range ? ui('저장된 가이드 구절') : ui('후보곡 전체 미리 듣기')}
    />
  ) : (
    <small>{error ? ui('미리 들을 수 없습니다.') : ui('곡 여는 중…')}</small>
  )
}
export function SongLibrary({ s }: { s: Studio }) {
  const [items, setItems] = useState<SongInfo[]>()
  const [error, setError] = useState(false)
  const [revision, refresh] = useState(0)
  const [query, search] = useState('')
  const [preview, audition] = useState('')
  const [editing, edit] = useState('')
  const nameInput = useRef<HTMLInputElement>(null)
  const previousEdit = useRef('')
  const [deleting, confirm] = useState('')
  const [catalog, describe] = useState<Catalog>({})
  const [rank, order] = useState<Map<string, Choice>>()
  const [position, selectPosition] = useState<Record<string, number>>({})
  const [aim, pick] = useState(0)
  const { comfort, patterns } = s.coach.book
  const [title, rename] = useState('')
  const [busy, setBusy] = useState(false)
  const [transfer, choose] = useState<FileChoice>()
  const input = useRef<HTMLInputElement>(null)
  const trigger = useRef('')
  const [added, setAdded] = useState(new Set<string>())
  const profile = s.prefs.profile
  const saving = s.library?.state === 'saving'
  useLayoutEffect(() => {
    const input = nameInput.current
    if (!input && previousEdit.current && document.activeElement === document.body) {
      document.getElementById('rename-' + previousEdit.current)?.focus()
    }
    previousEdit.current = editing
    if (!input) return
    input.focus({ preventScroll: true })
    input.select()
    // Android shrinks the WebView after the keyboard opens.
    const reveal = () => {
      if (document.activeElement !== input) return
      input.form?.scrollIntoView({ block: 'nearest' })
      input.scrollIntoView({ block: 'nearest' })
    }
    reveal()
    window.addEventListener('resize', reveal)
    window.visualViewport?.addEventListener('resize', reveal)
    return () => {
      window.removeEventListener('resize', reveal)
      window.visualViewport?.removeEventListener('resize', reveal)
    }
  }, [editing])
  useEffect(() => {
    let active = true
    if (!saving)
      songList(profile)
        .then((list) => {
          if (active) {
            setItems(list)
            order(undefined)
            setError(false)
          }
        })
        .catch(() => {
          if (active) setError(true)
        })
    return () => {
      active = false
    }
  }, [profile, revision, s.library])
  async function update(job: () => Promise<void>) {
    setBusy(true)
    try {
      await job()
      edit('')
      confirm('')
      refresh((n) => n + 1)
    } catch {
      s.notify('보관함을 변경하지 못했습니다. 저장 공간과 권한을 확인하세요.')
    } finally {
      setBusy(false)
    }
  }
  async function suggest() {
    if (!items || !comfort) return
    setBusy(true)
    const result = new Map<string, Choice>()
    try {
      for (const item of items) {
        if (!item.hasGuide) continue
        const frames = await songGuide(item)
        if (profile !== s.prefs.profile || s.modal !== 'library') return
        if (!frames) continue
        const choice = chooseSong(
          frames,
          item.duration,
          item.key,
          comfort,
          s.prefs.a4,
          aim,
          patterns[aim - aims.length],
        )
        if (choice) result.set(item.id, choice)
      }
      selectPosition({})
      audition('')
      order(result)
    } catch (e) {
      s.error(e)
    } finally {
      setBusy(false)
    }
  }
  function recommendation(item: SongInfo) {
    if (!rank) return
    const match = rank.get(item.id)
    if (!match) return <p>{ui('비교할 가이드 음이 부족합니다.')}</p>
    const { options, key, percent } = match
    const index = position[item.id] ?? 0
    const snippet = options[index]
    const previewId = 'excerpt/' + item.id
    const listening = preview === previewId
    const words =
      snippet &&
      item.lyrics?.cues
        .filter((x) => x.t >= snippet.range[0] && x.t < snippet.range[1])
        .map((x) => x.original || x.text)
        .join('')
        .slice(0, 48)
    const apply = async (section: boolean) => {
      await s.loadSong(item.id)
      if (s.library?.id !== item.id || s.prefs.profile !== profile) return
      if (s.key !== key) await s.change(s.tempo, key)
      if (s.key === key && section && snippet && s.library?.id === item.id) s.setLoop(snippet.range, true)
    }
    return (
      <div className="repertoire">
        <strong>
          {key === 0 ? ui('원키') : (key > 0 ? '+' : '') + key + ui('키')} {ui('· 가이드의')} {percent}
          {ui('%가 범위 안')}
        </strong>
        {options.length > 1 && (
          <label>
            {ui('추천 구절 선택 ·')} {options.length}
            {ui('곳')}
            <select
              value={index}
              onChange={(e) => {
                audition('')
                selectPosition({ ...position, [item.id]: Number(e.target.value) })
              }}
            >
              {options.map((x, i) => (
                <option key={i} value={i}>
                  {i + 1}. {seconds(x.focus[0], true)}　{term(x.why)}
                </option>
              ))}
            </select>
          </label>
        )}
        {snippet ? (
          <div className="passage-choices">
            <div className="passage-locations" aria-hidden="true">
              {options.map(({ focus: [a, b] }, i) => (
                <i
                  key={i}
                  data-active={index === i}
                  style={{
                    left: (a / item.duration) * 100 + '%',
                    width: ((b - a) / item.duration) * 100 + '%',
                  }}
                />
              ))}
            </div>
            <p>
              {seconds(snippet.range[0], true)} – {seconds(snippet.range[1], true)}　{term(snippet.why)}
              {words ? '　' + words : ''}
            </p>
            <button
              className="mini"
              aria-pressed={listening}
              onClick={() => {
                s.stop()
                audition(listening ? '' : previewId)
              }}
            >
              {listening ? ui('구절 듣기 닫기') : ui('저장된 키로 구절 듣기')}
            </button>
            {listening && (
              <Preview key={previewId + item.updated + index} item={item} range={snippet.range} />
            )}
          </div>
        ) : (
          <p>{ui('일치하는 구절을 찾지 못했습니다.')}</p>
        )}
        <div className="row">
          {snippet && (
            <button className="mini active" disabled={busy} onClick={() => apply(true)}>
              {ui('추천 구절 열기')}
            </button>
          )}
          <button className="mini" disabled={busy} onClick={() => apply(false)}>
            {ui('추천 키로 완곡 열기')}
          </button>
        </div>
      </div>
    )
  }
  useLayoutEffect(() => {
    if (!transfer && trigger.current) {
      document.getElementById(trigger.current)?.focus()
      trigger.current = ''
    }
  }, [transfer])
  if (transfer)
    return (
      <SongFiles
        s={s}
        choice={transfer}
        close={(ids) => {
          choose(undefined)
          if (ids) {
            setAdded(new Set(ids))
            order(undefined)
            search('')
            edit('')
            confirm('')
            refresh((n) => n + 1)
            s.notify(tr('곡 보관함에 추가했습니다.', 'Added to the song library.', '曲一覧に追加しました。'))
          }
        }}
      />
    )
  const fileBusy = busy || saving || s.liveOn
  function downloadTrack(item: SongInfo, track: 'guide' | 'wetGuide' | 'backing') {
    const wet = track === 'wetGuide'
    const Icon = track === 'guide' ? MicVocal : wet ? Mic : Music2
    const label = wet
      ? tr(
          '리버브 포함 가이드 보컬 원본 다운로드',
          'Download original guide vocal with reverb',
          'リバーブ付きガイドボーカルの原音をダウンロード',
        )
      : track === 'guide'
        ? tr(
            '가이드 보컬 원본 다운로드',
            'Download original guide vocal',
            'ガイドボーカルの原音をダウンロード',
          )
        : item.hasBgv
          ? tr(
              '백보컬 포함 반주 다운로드',
              'Download backing with backing vocals',
              'バックボーカル付き伴奏をダウンロード',
            )
          : tr('반주 원본 다운로드', 'Download original backing', '伴奏の原音をダウンロード')
    return (
      <button
        type="button"
        className="mini download-track"
        title={label}
        aria-label={label}
        disabled={fileBusy}
        onClick={async () => {
          setBusy(true)
          try {
            const samples = await originalAudio(item, track)
            if (profile !== s.prefs.profile || s.modal !== 'library') return
            const part = wet ? ui('리버브 포함 가이드') : track === 'guide' ? ui('가이드') : ui('반주')
            const name = songTitle(item) + ' · ' + part + '.wav'
            await saveFile(name, originalWave(samples), 'audio/wav')
          } catch (error) {
            s.error(error)
          } finally {
            setBusy(false)
          }
        }}
      >
        {wet ? (
          <svg
            className="wet-guide-icon"
            viewBox="0 0 32 24"
            aria-hidden="true"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          >
            <Icon x="0" y="0" width="23" height="24" />
            <path d="M22 8q3 4 0 8m4-11q6 7 0 14" />
          </svg>
        ) : (
          <Icon aria-hidden="true" />
        )}
        <Download aria-hidden="true" />
      </button>
    )
  }
  const save = (button: HTMLButtonElement, songs: SongInfo[]) => {
    trigger.current = button.id
    audition('')
    choose({ songs })
  }
  const hits = new Map(
    items?.map((item) => [
      item.id,
      findSong(item, profile, query, s.coach.book.entries ?? [], songTitle(item)),
    ]),
  )
  const matches = items?.filter((item) => hits.get(item.id)?.ok)
  if (added.size) matches?.sort((a, b) => Number(added.has(b.id)) - Number(added.has(a.id)))
  if (rank)
    matches?.sort((a, b) => {
      const x = rank.get(a.id),
        y = rank.get(b.id)
      return (
        Number(!x?.snippet) - Number(!y?.snippet) ||
        (x?.loss ?? Infinity) - (y?.loss ?? Infinity) ||
        Math.abs(x?.key ?? 99) - Math.abs(y?.key ?? 99)
      )
    })
  return (
    <>
      <div className="row song-file-actions">
        <button className="list-row" onClick={() => s.open('profiles')} title={ui('수강생 변경')}>
          <Users />
          <span>{profileName(profile)}</span>
          <small>{ui('수강생 변경')}</small>
        </button>
        <span className="vline" aria-hidden="true" />
        <input
          type="file"
          hidden
          ref={input}
          accept={/Android/i.test(navigator.userAgent) ? undefined : '.stvs'}
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file && !fileBusy) {
              audition('')
              choose({ file })
            }
          }}
        />
        <Command
          symbol="importSong"
          label={tr('곡 파일 불러오기', 'Import song file', '曲ファイル読込')}
          id="import-song-file"
          className="mini"
          disabled={fileBusy}
          onClick={(e) => {
            trigger.current = e.currentTarget.id
            input.current?.click()
          }}
        />
        {!!items?.length && (
          <Command
            symbol="saveLibrary"
            label={tr('전체 저장', 'Save all', 'すべて保存')}
            id="export-all-songs"
            className="mini"
            disabled={fileBusy}
            onClick={(e) => save(e.currentTarget, items)}
          />
        )}
      </div>
      {s.canSaveSong && s.library?.state !== 'saved' && (
        <button
          className="primary full"
          data-command="save"
          title={s.library ? ui('현재 곡 다시 저장') : ui('현재 곡 저장')}
          aria-label={saving ? ui('저장 중…') : s.library ? ui('현재 곡 다시 저장') : ui('현재 곡 저장')}
          disabled={saving || busy}
          onClick={() => {
            search('')
            void s.keepSong(true)
          }}
        >
          {saving ? ui('저장 중…') : <Save />}
        </button>
      )}
      {error ? (
        <div className="stack">
          <p role="alert">{ui('곡 보관함을 읽지 못했습니다. 기기의 저장 공간과 권한을 확인하세요.')}</p>
          <button className="mini" onClick={() => refresh((n) => n + 1)}>
            {ui('다시 시도')}
          </button>
        </div>
      ) : !items ? (
        <small>{ui('곡 목록을 불러오는 중…')}</small>
      ) : items.length === 0 ? (
        <div className="empty">
          <Music2 />
          <h3>{ui('아직 저장한 곡이 없어요')}</h3>
          <button className="mini active" onClick={() => s.open('import')}>
            {ui('새 곡 불러오기')}
          </button>
        </div>
      ) : (
        <>
          {comfort ? (
            <div className="repertoire">
              <label>
                {ui('내 음역으로 선곡')}
                {'　'}
                {comfort.map(noteName).join(' – ')}
                <select
                  disabled={busy}
                  value={aim}
                  onChange={(e) => {
                    audition('')
                    pick(+e.target.value)
                    order(undefined)
                  }}
                >
                  {[...aims, ...patterns.map((p) => ui('내 음형 ·') + ' ' + p.name)].map((x, i) => (
                    <option value={i} key={i}>
                      {term(x)}
                    </option>
                  ))}
                </select>
              </label>
              <div className="row">
                <button className="mini active" disabled={busy || saving} onClick={suggest}>
                  {ui('음역과 구절로 추천')}
                </button>
                {rank && (
                  <button
                    className="mini"
                    disabled={busy}
                    onClick={() => {
                      audition('')
                      order(undefined)
                    }}
                  >
                    {ui('최신순')}
                  </button>
                )}
              </div>
              {rank && (
                <p role="status">
                  {ui('가이드')} {rank.size}
                  {ui('곡을 비교했습니다. 추천 키로 열면 보관함에 새 키가 저장됩니다.')}
                </p>
              )}
            </div>
          ) : (
            <button className="list-row" onClick={() => s.coach.show('오늘')}>
              {ui('선곡을 위한 음역 설정')}
            </button>
          )}
          <div className="row" style={{ flexWrap: 'wrap' }}>
            {['N023', 'N025', 'N029', 'N031'].map((id) => (
              <button
                key={id}
                className="mini"
                onClick={() => {
                  s.coach.search = ''
                  s.coach.drafts.set('N023', query)
                  s.coach.browse(id)
                }}
              >
                {toolTitle(id)}
              </button>
            ))}
          </div>
          {
            <input
              type="search"
              aria-label={ui('곡 이름 검색')}
              placeholder={tr(
                '곡 이름·가수·가사·독음·노래방 번호',
                'Song, artist, lyric, reading, karaoke ID',
                '曲・歌手・歌詞・読み・カラオケ番号',
              )}
              value={query}
              onChange={(e) => {
                search(e.target.value)
                edit('')
                confirm('')
              }}
            />
          }
          {!matches?.length && <p>{ui('일치하는 곡이 없습니다.')}</p>}
          {matches?.map((item) => (
            <article className="record saved-song" key={item.id}>
              <div className="row spread">
                <strong>{songTitle(item)}</strong>
                {added.has(item.id) && (
                  <small className="current-song">{tr('새로 추가됨', 'Imported', '追加済み')}</small>
                )}
                {s.library?.id === item.id && s.library.state === 'saved' && (
                  <small className="current-song">{ui('현재 곡')}</small>
                )}
              </div>
              <p>
                {[
                  seconds(item.duration),
                  item.hasGuide && ui('가이드'),
                  item.hasBacking && ui('반주'),
                  item.lyrics && ui('한글 발음'),
                  item.tempo !== 1 && item.tempo + '×',
                  (item.key || item.backingKey) && shiftText(item.key, item.backingKey),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              <small>
                {new Date(item.updated).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' })}{' '}
                {ui('저장')}
              </small>
              {item.catalog && <p>{Object.values(item.catalog).filter(Boolean).join(' · ')}</p>}
              {hits.get(item.id)?.r && (
                <div className="row">
                  <button
                    className="mini"
                    disabled={busy || saving}
                    onClick={() => {
                      const r = hits.get(item.id)!.r!
                      void s
                        .loadSong(item.id)
                        .then(() => {
                          if (profile === s.prefs.profile && s.library?.id === item.id) {
                            s.setLoop(r, true)
                            s.play()
                          }
                        })
                        .catch(s.error)
                    }}
                  >
                    ▶ {seconds(hits.get(item.id)!.r![0], true)}　{hits.get(item.id)?.phrase}
                  </button>
                </div>
              )}
              {recommendation(item)}
              <div className="row song-audio">
                <button
                  className="mini"
                  aria-pressed={preview === item.id}
                  onClick={() => {
                    s.stop()
                    audition(preview === item.id ? '' : item.id)
                  }}
                >
                  {preview === item.id
                    ? ui('미리 듣기 닫기')
                    : item.hasBacking
                      ? ui('반주 전체 미리 듣기')
                      : ui('가이드 전체 미리 듣기')}
                </button>
                <div className="song-downloads">
                  {item.hasGuide && downloadTrack(item, 'guide')}
                  {item.hasReverb && downloadTrack(item, 'wetGuide')}
                  {item.hasBacking && downloadTrack(item, 'backing')}
                </div>
              </div>
              {preview === item.id && <Preview key={item.id + item.updated} item={item} />}

              {editing === item.id ? (
                <form
                  className="song-editor"
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return
                    if (e.key === 'Escape') {
                      e.preventDefault()
                      if (!busy) edit('')
                    }
                  }}
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (busy || saving || !title.trim()) return
                    void update(() => s.renameSong(item, title.trim(), catalog))
                  }}
                >
                  <label>
                    {ui('곡 이름')}
                    <input
                      ref={nameInput}
                      type="text"
                      enterKeyHint="done"
                      autoComplete="off"
                      aria-invalid={!title.trim()}
                      value={title}
                      onChange={(e) => rename(e.target.value)}
                      maxLength={180}
                      readOnly={busy}
                      required
                    />
                  </label>
                  {!title.trim() && <small role="alert">{ui('곡 이름을 입력해 주세요.')}</small>}
                  <details>
                    <summary>{ui('레퍼토리 정보')}</summary>
                    <div className="fields">
                      {songFields.map((k) => (
                        <label key={k}>
                          {term(k)}
                          <input
                            maxLength={180}
                            readOnly={busy}
                            value={catalog[k] ?? ''}
                            onChange={(e) => describe({ ...catalog, [k]: e.target.value })}
                          />
                        </label>
                      ))}
                    </div>
                  </details>
                  <div className="song-editor-actions">
                    <Command
                      type="button"
                      className="plain"
                      disabled={busy}
                      onClick={() => edit('')}
                      symbol="cancel"
                      label={ui('취소')}
                    />
                    <Command
                      type="submit"
                      className="primary"
                      disabled={busy || saving || !title.trim()}
                      symbol="save"
                      label={ui('이름 저장')}
                    />
                  </div>
                </form>
              ) : deleting === item.id ? (
                <>
                  <p>{ui('보관함에서 이 곡을 삭제할까요? 레슨 기록은 유지됩니다.')}</p>
                  <div className="row">
                    <Command
                      className="mini"
                      disabled={busy}
                      onClick={() => confirm('')}
                      symbol="cancel"
                      label={ui('취소')}
                    />
                    <button
                      className="mini delete"
                      disabled={busy}
                      onClick={() =>
                        update(async () => {
                          await s.deleteSong(item.id)
                          s.notify('곡을 삭제했습니다.')
                        })
                      }
                    >
                      <Trash2 />
                      {ui('삭제 확인')}
                    </button>
                  </div>
                </>
              ) : (
                <div className="row">
                  <Command
                    className="mini active"
                    disabled={saving || busy}
                    onClick={() => s.loadSong(item.id)}
                    symbol="open"
                    label={ui('열기')}
                  />
                  <Command
                    id={'rename-' + item.id}
                    className="mini"
                    disabled={saving || busy}
                    onClick={() => {
                      rename(songTitle(item))
                      describe(item.catalog ?? {})
                      edit(item.id)
                      confirm('')
                    }}
                    symbol="edit"
                    label={ui('이름 변경')}
                  />
                  <Command
                    symbol="saveSong"
                    label={tr('파일 저장', 'Save file', 'ファイル保存')}
                    id={'export-song-' + item.id}
                    className="mini"
                    disabled={fileBusy}
                    onClick={(e) => save(e.currentTarget, [item])}
                  />
                  <button
                    title={ui('곡 삭제')}
                    className="delete"
                    disabled={saving || busy}
                    onClick={() => {
                      confirm(item.id)
                      edit('')
                    }}
                  >
                    <Trash2 />
                  </button>
                </div>
              )}
            </article>
          ))}
        </>
      )}
    </>
  )
}
