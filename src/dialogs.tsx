import { csvHeader } from './i18n/csv.ts'
import { takeTitle, songTitle } from './i18n/display.ts'
import {
  ui,
  term,
  noticeText,
  format,
  profileName,
  takeCount,
  choose,
  languages,
  preference,
  locale,
  type Preference,
} from './i18n/index.ts'
import { Globe } from 'lucide-react'
import { canInstall, offline, offlineSize, watchOffline } from './offline'
import { useEffect, useState, useRef, useLayoutEffect } from 'react'
import {
  FileAudio,
  Link,
  Link2,
  Unlink2,
  Minus,
  RotateCcw,
  Check,
  Download,
  Clock,
  Play,
  Plus,
  Trash2,
  X,
  AudioLines,
  Users,
  FileMusic,
  Layers2,
  ArrowRight,
  Captions,
  Library,
  FolderOpen,
  Dumbbell,
  SlidersVertical,
  Settings as Cog,
  Repeat2,
  CircleHelp,
  NotebookPen,
  Gauge,
  Square,
  ChevronLeft,
} from 'lucide-react'
import { type Studio, type Modal } from './studio'
import { drills, exercise } from './audio/exercises.ts'
import {
  noteName,
  SR,
  clamp,
  seconds,
  fullLabel,
  at,
  youtubeId,
  guideMethods,
  type ImportMode,
  type LyricLanguage,
} from './audio/core.ts'
import { SongLibrary } from './song-library.tsx'
import { Lyrics, LyricLanguagePicker } from './lyrics.tsx'
import { saveFile } from './audio/io.ts'
import { layouts, layoutNames } from './charts/layout.ts'
import { ViewIcon } from './views.tsx'
import type { Choice } from './charts/download.ts'
import { androidApp, inputDevices, type InputDevice } from './audio/android.ts'
import { comparison, corrected } from './coach/analysis.ts'
import { Workspace } from './coach/Workspace.tsx'
const titles: Record<NonNullable<Modal>, string> = {
  coach: '연습과 레슨',
  import: '곡 불러오기',
  lyrics: '가이드 한글 발음',
  records: '레슨 기록',
  library: '곡 보관함',
  training: '트레이닝',
  mixer: '트랙 믹서',
  settings: '환경 설정',
  loop: '구간 반복',
  profiles: '수강생 관리',
  export: '내보내기',
  help: '보컬 분석 가이드',
  notes: '레슨 노트',
  tempo: '속도와 키',
}
const symbols = {
  coach: AudioLines,
  import: FileMusic,
  lyrics: Captions,
  records: Library,
  library: FolderOpen,
  training: Dumbbell,
  mixer: SlidersVertical,
  settings: Cog,
  loop: Repeat2,
  profiles: Users,
  export: Download,
  help: CircleHelp,
  notes: NotebookPen,
  tempo: Gauge,
}
const span = (n: number) => (n > 0 ? '+' + n : String(n))
function FilePick({ file, select, title }: { file?: File; select: (f?: File) => void; title: string }) {
  return (
    <label
      className="file"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        select(e.dataTransfer.files[0])
      }}
    >
      <FileAudio />
      <strong>{file?.name ?? title}</strong>
      {file ? (
        <button
          title={ui('파일 선택 해제')}
          onClick={(e) => {
            e.preventDefault()
            select()
          }}
        >
          <X />
        </button>
      ) : (
        <span>{ui('MP3, WAV, M4A, FLAC, MP4, MOV, WebM 등')}</span>
      )}
      <input
        type="file"
        aria-label={title}
        accept="audio/*,video/*,.m4a,.mov,.flac,.mp4,.mp3,.wav"
        onChange={(e) => select(e.target.files?.[0])}
      />
    </label>
  )
}
function useAudioInput() {
  const [youtube, setYoutube] = useState(false)
  const [url, setUrl] = useState('')
  const [file, setFile] = useState<File>()
  const videoId = youtube && youtubeId(url.trim())
  const source = youtube ? (videoId ? { videoId } : undefined) : file
  return { youtube, setYoutube, url, setUrl, file, setFile, source }
}

function AudioPicker({
  input,
  backing = false,
}: {
  input: ReturnType<typeof useAudioInput>
  backing?: boolean
}) {
  const { youtube, setYoutube, url, setUrl, file, setFile, source } = input
  const invalid = youtube && !!url.trim() && !source
  return (
    <div className="audio-picker" role="group" aria-label={backing ? ui('별도 반주') : ui('곡')}>
      <div className="tabs">
        <button aria-pressed={!youtube} onClick={() => setYoutube(false)}>
          <FileMusic />
          {ui('음악·영상 파일')}
        </button>
        <button aria-pressed={youtube} onClick={() => setYoutube(true)}>
          <Link />
          YouTube
        </button>
      </div>
      {youtube ? (
        <>
          <input
            autoFocus
            type="url"
            value={url}
            aria-label={backing ? ui('반주 YouTube 주소') : ui('곡 YouTube 주소')}
            aria-invalid={invalid}
            placeholder={backing ? ui('반주용 YouTube 영상 주소 붙여넣기') : ui('YouTube 영상 주소 붙여넣기')}
            onChange={(e) => setUrl(e.target.value)}
          />
          {invalid && <small role="alert">{ui('올바른 YouTube 영상 주소를 넣어 주세요.')}</small>}
        </>
      ) : (
        <FilePick
          key={file?.name}
          title={backing ? ui('반주 파일 선택') : ui('파일 선택 또는 여기에 놓기')}
          file={file}
          select={setFile}
        />
      )}
    </div>
  )
}

function Import({ s }: { s: Studio }) {
  const song = useAudioInput()
  const bed = useAudioInput()
  const [mode, change] = useState<ImportMode>('split')
  const [dual, setDual] = useState(false)
  const [lyrics, showLyrics] = useState(false)
  const [language, select] = useState<LyricLanguage>('ja')
  const canAddBed = mode !== 'student' && mode !== 'bed'
  const withBed = canAddBed && dual
  return (
    <>
      <div className="dialog-body">
        <AudioPicker input={song} />
        <label>
          {ui('피치 검출 방식')}
          <select value={mode} onChange={(e) => change(e.target.value as ImportMode)}>
            <optgroup label={ui('가이드 음정 분석')}>
              {Object.entries(guideMethods).map(([key, text]) => (
                <option value={key} key={key}>
                  {term(text)}
                </option>
              ))}
            </optgroup>
            <optgroup label={ui('현재 곡에 추가')}>
              {s.song.guide && <option value="student">{ui('수강생 음성 · 현재 가이드와 비교')}</option>}
              <option value="bed">{ui('반주만 불러오기 · 현재 반주 교체')}</option>
            </optgroup>
          </select>
        </label>
        {canAddBed && (
          <>
            <div className="import-order" aria-live="polite">
              <div>
                <span>{mode === 'solo' ? ui('무반주 원본') : ui('원곡')}</span>
                <ArrowRight aria-hidden="true" />
                {mode === 'rmvpe' && (
                  <>
                    <span>{ui('보컬 분리')}</span>
                    <ArrowRight aria-hidden="true" />
                  </>
                )}
                <strong>{ui('피치 검출')}</strong>
                {mode === 'split' && (
                  <>
                    <ArrowRight aria-hidden="true" />
                    <span>{ui('보컬 분리')}</span>
                  </>
                )}
              </div>
              <p>
                {mode === 'solo'
                  ? ui('반주가 없는 녹음에 적합합니다. 원본을 그대로 가이드로 쓰고 반주를 만들지 않습니다.')
                  : mode === 'rmvpe'
                    ? ui(
                        'SC-Former로 분리한 보컬에서 음정을 찾습니다. 분리 중 사라진 소리는 놓칠 수 있습니다.',
                      )
                    : ui('두 모델로 원곡에서 음정을 찾은 뒤 SC-Former로 보컬과 반주를 나눕니다.')}
              </p>
            </div>
            <label className="check">
              <input type="checkbox" checked={dual} onChange={(e) => setDual(e.target.checked)} />
              {ui('별도 반주 파일 사용')}
            </label>
            {dual && <AudioPicker input={bed} backing />}
            <label className="check">
              <input type="checkbox" checked={lyrics} onChange={(e) => showLyrics(e.target.checked)} />
              {ui('가이드에 한글 발음 표시')}
            </label>
            {lyrics && <LyricLanguagePicker language={language} select={select} />}
          </>
        )}
        {mode !== 'student' && (
          <small>{ui('가이드·반주·한글 발음은 이 기기의 곡 보관함에 자동 저장됩니다.')}</small>
        )}
        {(song.youtube || (withBed && bed.youtube)) && (
          <p>
            {ui(
              '이용 권한이 있는 공개 영상만 사용하세요. 주소는 YouTube에 전달되며 로그인·지역 제한에 따라 접근이 어려울 수 있습니다.',
            )}
          </p>
        )}
      </div>
      <div className="import-action">
        <button
          className="primary"
          disabled={!song.source || (withBed && !bed.source)}
          onClick={() =>
            song.source &&
            s.load(
              song.source,
              mode,
              withBed ? bed.source : undefined,
              canAddBed && lyrics ? language : undefined,
            )
          }
        >
          {ui('불러오기')}
          <ArrowRight />
        </button>
      </div>
    </>
  )
}
function Training({ s }: { s: Studio }) {
  const [drill, d] = useState(0),
    [root, r] = useState(60),
    [bpm, b] = useState(s.prefs.bpm),
    [rounds, t] = useState(1)
  return (
    <>
      <div className="drills" role="group" aria-label={ui('트레이닝 선택')}>
        {drills.map((item, i) => (
          <button key={i} aria-pressed={drill === i} onClick={() => d(i)}>
            <small aria-hidden="true">{String(i + 1).padStart(2, '0')}</small>
            <span>{term(item.name)}</span>
            <svg viewBox="0 0 180 36" role="presentation" aria-hidden="true" preserveAspectRatio="none">
              {[6, 12, 18, 24, 30].map((y) => (
                <path key={y} d={'M0 ' + y + 'H180'} stroke="currentColor" opacity=".15" strokeWidth=".65" />
              ))}
              {item.seq.map((note, j) => {
                const width = 176 / item.seq.length,
                  x = 2 + width * j,
                  y = 28 - note * 1.82
                if (i === 5)
                  return (
                    <path
                      key={j}
                      d={
                        'M' +
                        x +
                        ' ' +
                        y +
                        Array.from(
                          { length: 4 },
                          () => 'q' + width / 16 + ' -5 ' + width / 8 + ' 0t' + width / 8 + ' 0',
                        ).join('')
                      }
                      stroke="currentColor"
                      strokeWidth="1.5"
                      fill="none"
                    />
                  )
                if (i === 4)
                  return (
                    <path
                      key={j}
                      d={
                        'M' +
                        x +
                        ' 19 q' +
                        width * 0.48 +
                        ' -13 ' +
                        width * 0.94 +
                        ' 0 q-' +
                        width * 0.46 +
                        ' 13 -' +
                        width * 0.94 +
                        ' 0'
                      }
                      fill="currentColor"
                    />
                  )
                return (
                  <path
                    key={j}
                    d={'M' + x + ' ' + y + 'h' + (width - 2)}
                    stroke="currentColor"
                    strokeWidth="3.3"
                  />
                )
              })}
            </svg>
            {i === drill && <Check />}
          </button>
        ))}
      </div>
      <p className="instruction">{term(drills[drill].guide)}</p>
      <button className="list-row" onClick={() => s.reset(exercise(0, 60, 84, 1, true, s.prefs.a4))}>
        <FileMusic />
        {ui('합성 예시 열기')}
      </button>
      <button className="list-row" onClick={() => s.coach.show('훈련')}>
        <AudioLines />
        {ui('교대 녹음 · 건반 제작 · 청음')}
      </button>
      <label>
        {ui('시작 음')} <b>{noteName(root)}</b>
        <input type="range" min="36" max="76" value={root} onChange={(e) => r(+e.target.value)} />
      </label>
      <label>
        {ui('속도')} <b>{bpm} BPM</b>
        <input type="range" min="45" max="160" value={bpm} onChange={(e) => b(+e.target.value)} />
      </label>
      <label>
        {ui('반음씩 높여 반복')}{' '}
        <b>
          {rounds}
          {ui('회')}
        </b>
        <input type="range" min="1" max="8" value={rounds} onChange={(e) => t(+e.target.value)} />
      </label>
      <button
        className="primary full"
        onClick={() => {
          s.coach.practice(exercise(drill, root, bpm, rounds, false, s.prefs.a4), bpm)
          s.play()
        }}
      >
        <Play />
        {ui('연습 시작')}
      </button>
    </>
  )
}
function Profiles({ s }: { s: Studio }) {
  const [name, set] = useState('')
  const select = (profile: string) => {
    if (profile !== s.prefs.profile) {
      s.set({ profile, profiles: [...new Set([...s.prefs.profiles, profile])] })
      s.reset()
    }
    s.open(null)
  }
  return (
    <>
      <p>{ui('보관한 곡, 녹음, 목표, 레슨 노트와 맞춤 음색을 수강생별로 이 기기에 저장합니다.')}</p>
      {s.prefs.profiles.map((x) => (
        <button className="list-row" aria-current={x === s.prefs.profile} key={x} onClick={() => select(x)}>
          <Users />
          {profileName(x)}
          <small>{takeCount(s.records.filter((r) => r.profile === x).length)}</small>
          {s.prefs.profile === x && <Check />}
        </button>
      ))}
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim()) select(name.trim())
        }}
      >
        <input
          value={name}
          maxLength={30}
          aria-label={ui('수강생 이름')}
          placeholder={ui('수강생 이름')}
          onChange={(e) => set(e.target.value)}
        />
        <button disabled={!name.trim()} className="primary">
          <Plus />
          {ui('추가')}
        </button>
      </form>
    </>
  )
}
function Records({ s }: { s: Studio }) {
  const [confirm, set] = useState('')
  const records = s.records.filter((r) => r.profile === s.prefs.profile)
  const [folder, filter] = useState(''),
    [q, find] = useState('')
  const folders = [
    ...new Set(
      records.flatMap((r) => r.folder?.split('/').map((_, i, a) => a.slice(0, i + 1).join('/')) ?? []),
    ),
  ].sort()
  const matches = records.filter(
    (r) =>
      (!folder || r.folder === folder || r.folder?.startsWith(folder + '/')) &&
      [r.title, takeTitle(r), r.alias, r.folder, r.goal, ...r.notes.map((n) => n.text)].some((t) =>
        t?.toLowerCase().includes(q.trim().toLowerCase()),
      ),
  )
  return (
    <>
      <button className="list-row" onClick={() => s.open('profiles')}>
        <Users />
        {profileName(s.prefs.profile)}
        <small>{ui('수강생 변경')}</small>
      </button>
      {!records.length ? (
        <div className="empty">
          <AudioLines />
          <h3>{ui('아직 저장한 녹음이 없어요')}</h3>
          <p>{ui('녹음 버튼으로 연습하면 음정 일치율과 음역을 함께 저장합니다.')}</p>
        </div>
      ) : (
        <>
          <div className="fields">
            <label>
              {ui('녹음과 노트 검색')}
              <input type="search" value={q} onChange={(e) => find(e.target.value)} />
            </label>
            <label>
              {ui('연습 폴더')}
              <select aria-label={ui('연습 폴더')} value={folder} onChange={(e) => filter(e.target.value)}>
                <option value="">
                  {ui('모두 ·')} {records.length}
                </option>
                {folders.map((f) => (
                  <option key={f}>{f}</option>
                ))}
              </select>
            </label>
          </div>
          {!matches.length && <p>{ui('일치하는 녹음이 없습니다.')}</p>}
          {matches.map((r) => (
            <article className="record" key={r.id} aria-current={r.id === s.current?.id}>
              <small className="take">
                {format('녹음 {}', records.length - records.indexOf(r))}
                {r.id === s.current?.id ? ' ' + ui('· 현재 녹음') : ''}
              </small>
              <div className="row spread">
                <strong dir="auto">{r.alias || takeTitle(r)}</strong>
                <small>
                  {new Date(r.created).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' })}
                </small>
              </div>
              <p>
                {term(r.role)} {seconds(r.seconds)} · {noteName(r.low)} – {noteName(r.high)}
                {r.match == null || (r.coverage ?? 0) < 55
                  ? r.coverage != null && r.coverage < 55
                    ? ' ' + ui('· 비교') + ' ' + r.coverage + ui('% · 일치율 보류')
                    : ''
                  : ' ' +
                    ui('· 일치율') +
                    ' ' +
                    r.match +
                    '%' +
                    (r.coverage != null ? ' ' + ui('· 비교') + ' ' + r.coverage + '%' : '')}
              </p>
              {r.alias && <p>{takeTitle(r)}</p>}
              {r.folder && <small>{r.folder}</small>}
              {r.goal && (
                <p>
                  {ui('목표')}
                  {'　'}
                  {r.goal}
                </p>
              )}
              <details>
                <summary>{ui('이름과 폴더')}</summary>
                <form
                  className="fields"
                  onSubmit={(e) => {
                    e.preventDefault()
                    const data = new FormData(e.currentTarget)
                    void s
                      .describeTake(r, String(data.get('alias')), String(data.get('folder')))
                      .then(() => {
                        filter('')
                        s.notify('녹음 정보를 저장했습니다.')
                      })
                      .catch(s.error)
                  }}
                >
                  <label>
                    {ui('시도 이름')}
                    <input name="alias" maxLength={120} defaultValue={r.alias} />
                  </label>
                  <label>
                    {ui('폴더 경로')}
                    <input
                      name="folder"
                      placeholder={ui('오디션/후렴')}
                      maxLength={180}
                      defaultValue={r.folder}
                    />
                  </label>
                  <button className="mini">{ui('녹음 정보 저장')}</button>
                </form>
              </details>
              <div className="row">
                <button className="mini active" onClick={() => s.recall(r)}>
                  <Play />
                  {ui('열기')}
                </button>
                <button className="mini" onClick={() => s.recall(r, true)}>
                  <Layers2 />
                  {ui('비교')}
                </button>
                <small>
                  {ui('노트')} {r.notes.length}
                </small>
                <button
                  title={ui('녹음 삭제')}
                  className="delete"
                  onClick={() =>
                    confirm === r.id
                      ? s
                          .delete(r.id)
                          .then(() => s.notify('녹음을 삭제했습니다.'))
                          .catch(s.error)
                      : set(r.id)
                  }
                >
                  {confirm === r.id ? ui('삭제 확인') : <Trash2 />}
                </button>
              </div>
            </article>
          ))}
        </>
      )}
    </>
  )
}
function Notes({ s }: { s: Studio }) {
  const [draft, set] = useState(''),
    [goal, g] = useState(s.goal)
  const save = async () => {
    const notes = draft.trim()
      ? [...s.notes, { t: s.time, text: draft.trim() }].sort((a, b) => a.t - b.t)
      : s.notes
    if (!(await s.note(notes, goal))) return
    set('')
    if (!s.current && s.song.student && !s.demo && !s.liveOn) await s.save()
    else s.notify(s.current ? '레슨 노트를 저장했습니다.' : '현재 연습에 표시하고 다음 녹음에 저장합니다.')
  }
  return (
    <>
      <label>
        {ui('연습 목표')}
        <input
          value={goal}
          maxLength={200}
          placeholder={ui('예) 후렴의 고음에서 볼륨 유지')}
          onChange={(e) => g(e.target.value)}
        />
      </label>
      <label>
        {format('{}에 메모', seconds(s.time, true))}
        <textarea
          rows={3}
          maxLength={2000}
          value={draft}
          onChange={(e) => set(e.target.value)}
          placeholder={ui('이 구간에서 관찰한 변화와 다음 연습 과제')}
        />
      </label>
      <button className="primary full" onClick={save}>
        {ui('저장')}
      </button>
      {s.notes.map((n, i) => (
        <div key={i} className="row">
          <button
            className="list-row"
            onClick={() => {
              s.seek(n.t)
              s.open(null)
            }}
          >
            <Clock />
            {seconds(n.t, true)}　{n.text}
          </button>
          <button title={ui('메모 삭제')} onClick={() => s.note(s.notes.filter((_, j) => j !== i))}>
            <X />
          </button>
        </div>
      ))}
    </>
  )
}
function Loop({ s }: { s: Studio }) {
  const [a, setA] = useState(s.loop?.[0] ?? s.time)
  const [b, setB] = useState(s.loop?.[1] ?? Math.min(s.duration, s.time + 5))
  const ok = a >= 0 && b - a >= 0.06 && b <= s.duration + 0.001
  return (
    <>
      <p>
        {ui(
          '그래프를 드래그하거나 시작과 끝을 초 단위로 지정하세요. 재생은 반복되고 녹음은 구간을 한 번 부르면 저장됩니다.',
        )}
      </p>
      <div className="selection" aria-hidden="true">
        {ok && (
          <i style={{ left: (100 * a) / s.duration + '%', width: (100 * (b - a)) / s.duration + '%' }} />
        )}
      </div>
      <div className="two">
        {(
          [
            ['시작', a, setA],
            ['끝', b, setB],
          ] as const
        ).map(([name, value, update]) => (
          <label key={name}>
            {term(name)} {ui('· 초')}
            <input
              type="number"
              min="0"
              step=".01"
              aria-label={term(name) + ' ' + ui('· 초')}
              value={+value.toFixed(3)}
              onChange={(e) => update(+e.target.value)}
            />
            <button className="mini" onClick={() => update(s.time)}>
              {ui('현재 위치')}
            </button>
          </label>
        ))}
      </div>
      <small>
        {ok
          ? ui('선택') + ' ' + (b - a).toFixed(2) + ui('초 ·') + ' '
          : ui('시작과 끝을 0.06초 이상 벌려 주세요.') + ' '}
        {ui('전체')} {s.duration.toFixed(2)}
        {ui('초')}
      </small>
      <div className="row">
        <button className="mini" onClick={() => s.setLoop()}>
          {ui('해제')}
        </button>
        <button disabled={!ok} className="mini" onClick={() => s.setLoop([a, b], true)}>
          {ui('구간 확대')}
        </button>
        <button
          disabled={!ok}
          className="primary"
          onClick={() => {
            s.stop()
            s.setLoop([a, b])
            s.play()
          }}
        >
          {ui('반복 재생')}
        </button>
      </div>
    </>
  )
}
function MixerControls({ s, availableOnly = false }: { s: Studio; availableOnly?: boolean }) {
  return (
    <>
      {(
        [
          ['guide', '가이드 보컬', s.song.guide],
          ['student', s.demo ? '예시 보컬' : '내 보컬', s.song.student],
          ['backing', '반주', s.song.backing],
        ] as const
      )
        .filter(([, , data]) => !availableOnly || data)
        .map(([id, name, data]) => (
          <label key={id}>
            <div className="row spread">
              <span>
                {term(name)}　{data ? Math.round(s.mix[id] * 100) + '%' : ui('없음')}
              </span>
              <button
                className="mini"
                aria-label={term(name) + (s.mix[id] ? ' ' + ui('음소거') : ' ' + ui('켜기'))}
                disabled={!data}
                onClick={() => s.gain(id, s.mix[id] ? 0 : 1)}
              >
                {s.mix[id] ? ui('음소거') : ui('켜기')}
              </button>
            </div>
            <input
              disabled={!data}
              aria-label={term(name) + ' ' + ui('음량')}
              value={s.mix[id]}
              onChange={(e) => s.gain(id, +e.target.value)}
              min={0}
              max={1.5}
              step={0.01}
              type="range"
            />
          </label>
        ))}
      {s.song.backing && (
        <label>
          {ui('반주 시작 보정 · 초')}
          <input
            type="number"
            step=".01"
            value={s.offset}
            disabled={!!s.mode}
            onChange={(e) => {
              s.offset = clamp(+e.target.value, -60, 60)
              s.emit()
            }}
          />
          <small>
            {s.song.bedName ?? ui('트레이닝 반주')} {ui('· 양수는 늦게, 음수는 일찍 시작합니다.')}
          </small>
        </label>
      )}
    </>
  )
}
function Mixer({ s }: { s: Studio }) {
  return (
    <>
      <MixerControls s={s} />
      <p>
        {ui('녹음 다운로드의 오디오와 영상에 이 설정을 적용합니다. 음소거한 보컬도 영상에는 표시됩니다.')}
      </p>
      <button className="primary full" onClick={() => s.open(null)}>
        {ui('완료')}
      </button>
    </>
  )
}
function OfflineStorage() {
  const [state, show] = useState<'' | 'busy' | 'ready' | 'waiting' | 'error'>('')
  useEffect(() => (state === 'busy' ? undefined : watchOffline(show)), [state === 'busy'])
  return (
    <>
      <button
        className="list-row"
        disabled={state === 'busy'}
        onClick={async () => {
          show('busy')
          try {
            show(await offline())
          } catch {
            show('error')
          }
        }}
      >
        <Download />
        {ui('오프라인 사용 준비')}
        {offlineSize && (
          <small>
            {ui('약')} {offlineSize} MB
          </small>
        )}
      </button>
      <div role="status" aria-live="polite">
        {state === 'busy' && ui('오프라인용 파일을 준비합니다.')}
        {state === 'waiting' && ui('업데이트를 저장했습니다. 연습을 마친 뒤 앱 탭을 모두 닫고 다시 여세요.')}
        {state === 'ready' && ui('오프라인 사용 준비를 마쳤습니다.')}
        {state === 'error' && ui('파일을 저장하지 못했습니다. 저장 공간과 네트워크 연결을 확인하세요.')}
      </div>
    </>
  )
}

function Licenses() {
  const [text, setText] = useState('')
  async function read() {
    const files = ['NOTICE.txt', 'THIRD-PARTY.txt', 'licenses/MPL-2.0', 'licenses/GPL-3']
    const parts = await Promise.all(
      files.map(async (file) => {
        const res = await fetch('/' + file)
        if (!res.ok) throw new Error(file)
        return res.text()
      }),
    )
    setText(parts.join('\n\n'))
  }
  return (
    <details
      className="legal"
      onToggle={(e) => {
        if (e.currentTarget.open && !text) void read().catch(() => setText('고지 파일을 열지 못했습니다.'))
      }}
    >
      <summary>{ui('스토보리 · 오픈소스 라이선스')}</summary>
      <p>{ui('자체 소스 MPL 2.0 · 결합 빌드 GPLv3')}</p>
      <pre tabIndex={0}>{term(text) || ui('불러오는 중…')}</pre>
    </details>
  )
}
function Settings({ s }: { s: Studio }) {
  const [devices, set] = useState<InputDevice[]>([])
  useEffect(() => {
    let id = 0
    const refresh = () => {
      const request = ++id
      inputDevices()
        .then((devices) => {
          if (request === id) set(devices)
        })
        .catch(s.error)
    }
    refresh()
    window.addEventListener('studio-audiochange', refresh)
    navigator.mediaDevices?.addEventListener?.('devicechange', refresh)
    return () => {
      ++id
      window.removeEventListener('studio-audiochange', refresh)
      navigator.mediaDevices?.removeEventListener?.('devicechange', refresh)
    }
  }, [s])
  const p = s.prefs
  return (
    <>
      <label className="language-setting">
        <span>
          <Globe aria-hidden />
          {ui('표시 언어')}
        </span>
        <select
          id="ui-language"
          value={preference}
          onChange={(e) => {
            if (!choose(e.currentTarget.value as Preference))
              s.notify('언어 설정을 이번 실행에만 적용합니다.')
          }}
        >
          <option value="auto">{ui('시스템 설정 따르기')}</option>
          {Object.entries(languages).map(([lang, name]) => (
            <option lang={lang} key={lang} value={lang}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <h3>{ui('마이크와 음정')}</h3>
      <label>
        {ui('마이크')}
        <select value={p.device} onChange={(e) => s.set({ device: e.target.value })}>
          <option value="">
            {androidApp ? ui('자동 · 유선/USB 우선, 없으면 내장') : ui('시스템 기본 입력')}
          </option>
          {p.device && !devices.some((d) => d.deviceId === p.device) && (
            <option value={p.device}>{ui('연결되지 않은 마이크')}</option>
          )}
          {devices.map((d, i) => (
            <option value={d.deviceId} key={d.deviceId}>
              {(androidApp ? term(d.label) : d.label) || ui('장치') + ' ' + (i + 1)}
            </option>
          ))}
        </select>
        <small>
          {androidApp
            ? ui('블루투스 이어폰은 음악 재생에만 사용합니다. 녹음할 때는 선택한 마이크에 대고 노래하세요.')
            : ui('마이크 권한을 허용한 후 목록이 표시됩니다.')}
        </small>
      </label>
      <label>
        {ui('기준음 A4')}
        {'　'}
        {p.a4} Hz
        <input
          type="range"
          min={420}
          max={460}
          value={p.a4}
          onChange={(e) => s.set({ a4: +e.target.value })}
        />
      </label>
      <label>
        {ui('입력 감지 기준')}
        {'　'}
        {p.gate} dBFS
        <input
          type="range"
          min={-80}
          max={-20}
          value={p.gate}
          onChange={(e) => s.set({ gate: +e.target.value })}
        />
      </label>
      <label>
        {ui('녹음 지연 보정')}
        {'　'}
        {span(p.latency)} ms
        <input
          type="range"
          min={-200}
          max={600}
          step={1}
          value={p.latency}
          onChange={(e) => s.set({ latency: +e.target.value })}
        />
        <small>
          {term(s.timingHint) || ui('기기 출력 지연을 자동 보정합니다. 녹음이 늦으면 값을 높이세요.')}
        </small>
      </label>
      <h3>{ui('연습과 녹음')}</h3>
      <label className="check">
        <input type="checkbox" checked={p.metronome} onChange={() => s.set({ metronome: !p.metronome })} />
        {ui('메트로놈')}
      </label>
      <label>
        {ui('박자')}
        {'　'}
        {p.bpm} BPM
        <input
          type="range"
          min="40"
          max="220"
          value={p.bpm}
          onChange={(e) => s.set({ bpm: +e.target.value })}
        />
      </label>
      <label>
        {ui('녹음 준비 박자')}
        <select value={p.count} onChange={(e) => s.set({ count: +e.target.value })}>
          <option value="0">{ui('없음')}</option>
          <option value="4">{ui('4박')}</option>
          <option value="8">{ui('8박')}</option>
        </select>
      </label>
      <label className="check">
        <input type="checkbox" checked={p.stayAwake} onChange={() => s.set({ stayAwake: !p.stayAwake })} />
        {ui('연습 중 화면 켜짐 유지')}
      </label>
      {canInstall && <OfflineStorage />}
      <Licenses />
      <button className="primary full" onClick={() => s.open(null)}>
        {ui('완료')}
      </button>
    </>
  )
}
function Tempo({ s }: { s: Studio }) {
  const [tempo, setTempo] = useState(s.tempo)
  const [key, setKey] = useState(s.key)
  const [backingKey, setBackingKey] = useState(s.backingKey)
  const [linked, setLinked] = useState(true)
  const pair = !!s.song.guide && !!s.song.backing
  const original = () => {
    setKey(0)
    setBackingKey(0)
  }
  function control(name: string, backing = false) {
    const value = backing ? backingKey : key
    // Clamp the movement, not the tracks, so linking never undoes a correction.
    const low = -12 - (linked ? Math.min(key, backingKey) : value)
    const high = 12 - (linked ? Math.max(key, backingKey) : value)
    const move = (step: number) => {
      const delta = clamp(step, low, high)
      if (linked || !backing) setKey(key + delta)
      if (linked || backing) setBackingKey(backingKey + delta)
    }
    const prefix = pair && (!linked || backing) ? term(name) + ' ' : ''
    return (
      <div className="key-track" role="group" aria-label={term(name)}>
        <div className="key-value">
          <strong>{term(name)}</strong>
          <b>
            {span(value)} {ui('반음')}
          </b>
        </div>
        <div className="key-adjust">
          <button aria-label={prefix + ui('반음 내리기')} disabled={low === 0} onClick={() => move(-1)}>
            <Minus />
          </button>
          <input
            type="range"
            aria-label={term(name) + ' ' + ui('키')}
            aria-describedby="key-hint"
            aria-valuetext={span(value) + ' ' + ui('반음')}
            style={{ '--pitch-position': (value / 24 + 0.5) * 100 + '%' } as React.CSSProperties}
            min={-12}
            max={12}
            value={value}
            disabled={low === high}
            onChange={(e) => move(+e.target.value - value)}
          />
          <button aria-label={prefix + ui('반음 올리기')} disabled={high === 0} onClick={() => move(1)}>
            <Plus />
          </button>
        </div>
      </div>
    )
  }
  return (
    <>
      <label>
        {ui('재생 속도')} <b>{tempo.toFixed(2)}×</b>
        <input
          type="range"
          step=".05"
          min=".5"
          max="1.5"
          value={tempo}
          onChange={(e) => setTempo(+e.target.value)}
        />
      </label>
      <div className="key-panel">
        <div className="key-mode">
          {pair ? (
            <div role="group" aria-label={ui('키 조절 방식')}>
              <button aria-pressed={linked} onClick={() => setLinked(true)}>
                <Link2 />
                {ui('함께 조절')}
              </button>
              <button aria-pressed={!linked} onClick={() => setLinked(false)}>
                <Unlink2 />
                {ui('따로 조절')}
              </button>
            </div>
          ) : (
            <strong>{ui('키 변경')}</strong>
          )}
          <button className="mini" disabled={!key && !backingKey} onClick={original}>
            <RotateCcw />
            {ui('원키')}
          </button>
        </div>
        {control(s.song.guide ? '가이드 보컬' : '반주')}
        {pair && control('반주', true)}
      </div>
      <p id="key-hint" aria-live="polite">
        {pair &&
          (linked
            ? Math.abs(key - backingKey) === 24
              ? ui('두 트랙이 조절 한계에 있습니다. 따로 조절을 선택해 주세요.')
              : ui('두 트랙의 키 차이를 유지하며 함께 움직입니다.')
            : ui('각 파일의 원키를 기준으로 따로 조절합니다.'))}
        {s.song.guide
          ? ' ' + ui('피치 그래프는 가이드 보컬을 따릅니다.')
          : ui('반주의 속도와 키를 조절합니다.')}
        {s.current && ' ' + ui('이전 녹음은 레슨 기록에서 다시 열 수 있습니다.')}
      </p>
      <div className="row">
        <button
          className="mini"
          onClick={() => {
            setTempo(1)
            original()
          }}
        >
          {ui('초기화')}
        </button>
        <button className="primary" onClick={() => s.change(tempo, key, { backingKey })}>
          {ui('적용하기')}
        </button>
      </div>
    </>
  )
}
function TakeExport({ s }: { s: Studio }) {
  const [choices, setChoices] = useState<Choice[]>(['audio'])
  const tracks = [
    ['student', s.demo ? '예시 보컬' : '내 보컬'],
    ['guide', '가이드'],
    ['backing', '반주'],
  ] as const
  const active = tracks.filter(([id]) => s.song[id])
  const download = () =>
    s.task(async (signal) => {
      const { downloadTake } = await import('./charts/download.ts')
      await downloadTake(s, choices, signal)
    }, '내보내기 준비')
  return (
    <section className="take-export" aria-label={ui('녹음 다운로드')}>
      <div className="row spread">
        <h3>{s.demo ? ui('합성 예시') : ui('녹음 다운로드')}</h3>
        <small>{seconds(s.song.student!.samples.length / SR, true)}</small>
      </div>
      <details>
        <summary>
          <span>{ui('트랙 믹서')}</span>{' '}
          <span>
            {active.map(([id, name]) => term(name) + ' ' + Math.round(s.mix[id] * 100) + '%').join(' · ')}
          </span>
        </summary>
        <MixerControls s={s} availableOnly />
      </details>
      {active.every(([id]) => !s.mix[id]) && (
        <p role="alert">{ui('모든 트랙이 음소거되어 무음으로 저장됩니다.')}</p>
      )}
      <div role="group" aria-label={ui('다운로드 형식')}>
        {(['audio', ...layouts] as const).map((id) => {
          const label = id === 'audio' ? ui('오디오') : format('{} 영상', term(layoutNames[id]))
          const dimensions = id === 'audio' ? 'WAV' : id === 'combined' ? '960 × 1080' : '960 × 540'
          return (
            <label key={id}>
              <input
                type="checkbox"
                checked={choices.includes(id)}
                aria-label={label}
                onChange={(e) =>
                  setChoices(e.target.checked ? [...choices, id] : choices.filter((i) => i !== id))
                }
              />
              {id === 'audio' ? <AudioLines aria-hidden /> : <ViewIcon layout={id} />}
              <span>{label}</span>
              <small>{dimensions}</small>
            </label>
          )
        })}
      </div>
      {s.song.lyrics && <p className="export-words">{ui('영상 아래에 발음과 음절별 진행이 표시됩니다.')}</p>}
      <button className="primary full" disabled={!choices.length} onClick={download}>
        <Download />
        {choices.length ? format('{}개 다운로드', choices.length) : ui('형식을 선택하세요')}
        {choices.length > 1 && ' · ZIP'}
      </button>
    </section>
  )
}
function Export({ s }: { s: Studio }) {
  const audio = (id: 'mix' | 'guide' | 'student' | 'backing') =>
    saveFile(
      songTitle(s.song) +
        '-' +
        {
          mix: ui('오디오 믹스'),
          guide: ui('가이드'),
          student: ui(s.demo ? '예시 보컬' : '내 보컬'),
          backing: ui('반주'),
        }[id] +
        '.wav',
      s.audioFile(id),
      'audio/wav',
    ).catch(s.error)
  const report = (csv: boolean) => {
    const f = s.song.student?.frames ?? s.song.guide?.frames ?? []
    const guide = s.song.guide?.frames
    const rows = f.map((x) =>
      [
        x.t.toFixed(4),
        x.hz || '',
        x.level,
        x.peak,
        at(guide, x.t)?.hz || '',
        at(guide, x.t)?.level ?? '',
        fullLabel(x, s.shown, term),
        x.confidence ?? '',
        x.ai?.rough ?? '',
        x.ring,
        x.center,
        x.hz ? (x.vibrato ?? '') : '',
        x.ai?.belt ?? '',
        x.ai?.breathy ?? '',
        x.ai?.timbre?.belt ?? '',
        x.ai?.timbre?.breathy ?? '',
        x.midBand ?? '',
        x.air,
      ].join(','),
    )
    const a = s.current?.conditions?.a4 ?? s.prefs.a4,
      edits = s.current?.edits ?? []
    const stats = comparison(
      s.current?.conditions?.mixed ? [] : corrected(f, edits, false, a),
      s.song.student &&
        !s.current?.conditions?.mixed &&
        (!s.current?.conditions?.intent || s.current.conditions.intent === '따라 부르기')
        ? corrected(guide ?? [], edits, true, a)
        : undefined,
      a,
      s.current?.conditions?.range,
    )
    const out = csv
      ? [
          csvHeader(
            'time_s,f0_Hz,rms_dBFS,peak_dBFS,guide_Hz,guide_dBFS,technique,pitch_confidence,distortion_score,ring_ratio,centroid_Hz,vibrato_Hz,belt_score,breathy_score,timbre_belt,timbre_breathy,mid_ratio,air_ratio',
            s.prefs.technicalCsv,
          ),
          ...rows,
        ]
      : [
          profileName(s.prefs.profile) + ' · ' + songTitle(s.song),
          ui('목표') + '　' + s.goal,
          ui('음역') + '　' + noteName(stats.low) + ' – ' + noteName(stats.high),
          ui('음정 비교 범위') + '　' + (stats.coverage == null ? '—' : stats.coverage + '%'),
          ui('일치율 (±50ct)') + '　' + (stats.match == null ? term(stats.reason) || '—' : stats.match + '%'),
          ui('평균 절대 오차') + '　' + (stats.error ?? '—') + ' ct',
          '',
          ...s.notes.map((n) => seconds(n.t, true) + '　' + n.text),
        ]
    void saveFile(
      songTitle(s.song) + (csv ? '.csv' : '.txt'),
      new TextEncoder().encode('\uFEFF' + out.join('\r\n')),
      csv ? 'text/csv' : 'text/plain',
    ).catch(s.error)
  }
  return (
    <>
      {!!s.song.student?.samples.length && <TakeExport s={s} />}
      <h3>{ui('트랙별 WAV')}</h3>
      <p>
        {ui('44.1 kHz · 16비트 모노 WAV로 저장합니다.')}
        {s.demo && ' ' + ui('현재 보컬은 합성 예시입니다.')}
      </p>
      {(
        [
          ['mix', s.demo ? '예시 보컬 + 반주' : '내 보컬 + 반주', s.song.student && s.song.backing],
          ['student', s.demo ? '예시 보컬' : '내 보컬', s.song.student],
          ['guide', '가이드 보컬', s.song.guide],
          ['backing', '반주', s.song.backing],
        ] as const
      ).map(([id, title, enabled]) => (
        <button className="list-row" key={id} disabled={!enabled} onClick={() => audio(id)}>
          <Download />
          {term(title)}
          <small>WAV</small>
        </button>
      ))}
      <h3>{ui('레슨 자료')}</h3>
      <label className="check">
        <input
          type="checkbox"
          checked={s.prefs.technicalCsv}
          onChange={(e) => s.set({ technicalCsv: e.target.checked })}
        />
        {ui('모든 CSV에 기존 분석용 열 이름 사용')}
      </label>
      <button className="list-row" onClick={() => report(true)}>
        <Download />
        {ui('음정·볼륨·음색 데이터')}
        <small>CSV</small>
      </button>
      <button className="list-row" onClick={() => report(false)}>
        <Download />
        {ui('레슨 요약과 노트')}
        <small>TXT</small>
      </button>
    </>
  )
}
function Help({ s }: { s: Studio }) {
  return (
    <>
      <h3>{ui('음정과 볼륨 읽기')}</h3>
      <p>
        {ui(
          '보라색 띠는 가이드, 연두색 실선은 보컬, 살구색 점선은 이전 녹음입니다. 왼쪽 음이름을 누르면 기준음이 납니다. 목표가 있으면 같은 시점의 가이드와 얼마나 다른지 센트(ct)로 표시합니다. 100 ct는 한 반음입니다. 가이드가 쉬거나 음이 불분명할 때는 비교하지 않습니다. 자유 연습은 가장 가까운 음을 기준으로 합니다.',
        )}
      </p>
      <p>
        {ui(
          '음정 일치율은 두 음이 모두 검출된 시점 중 차이가 ±50 ct 이내인 비율입니다. 평균 편차는 차이의 절댓값을 평균합니다. 아래 면적은 기기 신호의 음량(RMS dBFS)입니다.',
        )}
      </p>
      <p>
        {ui(
          '마이크를 켜면 음높이를 가는 연두색 실선으로 바로 표시합니다. 보정이 끝난 부분은 같은 자리에서 선이 굵어집니다. ≈는 배음 간격으로 추정한 음높이입니다. 음높이가 뚜렷하지 않으면 선을 비워 둡니다.',
        )}
      </p>
      <h3>{ui('그래프 선택')}</h3>
      <p>
        {ui(
          '위쪽 아이콘은 왼쪽부터 피치-볼륨, 스펙트로그램-파형, 통합입니다. 통합에서 재생선을 따라 한 음의 높이와 크기, 배음과 파형을 함께 읽을 수 있어요. 모서리 네 개가 있는 버튼으로 꽉 찬 화면을 여세요.',
        )}
      </p>
      <p>
        {ui(
          '파형에서 짧게 튀는 소리를 찾고 드래그해 구간을 지정하세요. dB는 작은 소리도 크게 보여 주고 ±1은 표본의 원래 진폭을 보여 줍니다. 확대하면 표본을 잇는 선까지 볼 수 있습니다.',
        )}
      </p>
      <h3>{ui('프레이즈를 이어 부르기')}</h3>
      <p>
        {ui(
          '고음에 늦게 도달한다면 앞 구절부터 들어 보세요. 직전 모음을 얼마나 길게 끌었는지, 다음 단어의 모음이 어느 박에 시작되는지 확인합니다. 발음이나 음명을 누르면 그 위치로 이동합니다.',
        )}
      </p>
      <p>
        {ui(
          '그래프를 드래그해 숨을 들이쉬는 곳부터 다음 구절로 이어지는 곳까지 선택하세요. 구간 반복에서 시작과 끝을 조절할 수 있습니다. 재생하면 구간이 반복되고, 녹음하면 한 번 부른 뒤 저장됩니다. 모니터링은 자동 저장되지 않습니다.',
        )}
      </p>
      <p>{ui('스페이스바는 재생과 정지, 좌우 방향키는 2초 이동, Esc는 창 닫기와 꽉 찬 화면 해제입니다.')}</p>
      <h3>{ui('발성 테크닉은 추정입니다')}</h3>
      <p>
        {ui(
          '트왱과 벨팅, 비브라토처럼 한 목소리에서 함께 검출한 특징은 나란히 표시합니다. 클린·언클린은 EMVD, 벨팅·브레시는 Vibrato v2.2와 음색 보조 모델, 트왱은 주파수 분포와 주기성, 비브라토는 음높이 변화를 참고합니다. 잡음·모음·마이크·반주에 따라 결과가 달라집니다. 예시는 합성 가이드와 보컬입니다.',
        )}
      </p>
      <h3>{ui('레슨에 활용하기')}</h3>
      <p>
        {ui(
          '수강생 프로필에서 같은 구절을 두 번 녹음하세요. 두 번째에는 숨을 쉬는 위치를 바꿔 보세요. 레슨 기록에서 첫 녹음 옆의 ‘비교’를 누르고, 가사의 흐름과 끝음의 길이가 어떻게 달라졌는지 레슨 노트에 남기세요.',
        )}
      </p>
      <p>{ui('처리는 기기에서 이루어집니다. 기기 데이터를 지우기 전에 중요한 녹음과 기록은 내보내세요.')}</p>
      <button
        className="primary full"
        onClick={() => {
          s.layout = 'spectrum'
          s.open(null)
        }}
      >
        {ui('스펙트로그램-파형 열기')}
      </button>
    </>
  )
}
const views = {
  coach: Workspace,
  import: Import,
  lyrics: Lyrics,
  training: Training,
  records: Records,
  library: SongLibrary,
  mixer: Mixer,
  settings: Settings,
  loop: Loop,
  profiles: Profiles,
  export: Export,
  help: Help,
  notes: Notes,
  tempo: Tempo,
}
export function Dialog({ s }: { s: Studio }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const visible = !!s.modal && !s.stage
  useLayoutEffect(() => {
    const el = dialog.current!
    if (visible) el.showModal()
    else el.close()
  }, [visible])
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = 0
    if (s.modal) dialog.current?.querySelector('button')?.focus({ preventScroll: true })
  }, [s.modal])
  const View = s.modal && views[s.modal]
  const Icon = s.modal && symbols[s.modal]
  const back = () => s.open(s.parentMenu)
  return (
    <dialog
      ref={dialog}
      aria-labelledby="dialog-title"
      data-menu={s.modal}
      onCancel={(event) => {
        event.preventDefault()
        back()
      }}
      onClick={(event) => {
        if (event.target === dialog.current) s.open(null)
      }}
    >
      <div className="sheet">
        <div className="dialog-head row">
          {s.parentMenu ? (
            <button title={ui('뒤로')} onClick={back}>
              <ChevronLeft />
            </button>
          ) : (
            Icon && (
              <span className="menu-icon">
                <Icon />
              </span>
            )
          )}
          <div>
            <small>
              {profileName(s.prefs.profile)}　/　{songTitle(s.song)}
            </small>
            <h2 id="dialog-title">{s.modal && term(titles[s.modal])}</h2>
          </div>
          {s.liveOn && (
            <button className="live-stop" onClick={() => s.stop()}>
              <Square />
              {ui('중지')}
            </button>
          )}
          <button title={ui('닫기')} onClick={() => s.open(null)}>
            <X />
          </button>
        </div>
        {s.modal && s.toast && (
          <div className="inline-message" role="status">
            {noticeText(s.toast)}
          </div>
        )}
        <div className={s.modal === 'import' ? 'import-layout' : 'dialog-body'} ref={body}>
          {View && <View s={s} />}
        </div>
      </div>
    </dialog>
  )
}
