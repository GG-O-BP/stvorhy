import { Command } from './Command.tsx'
import { DrillScore } from './PracticeIndex.tsx'
import { BackingMixer, StartControl } from './BackingMixer.tsx'
import { LiveBacking } from './LiveBacking.tsx'
import { csvHeader } from './i18n/csv.ts'
import { takeTitle, songTitle } from './i18n/display.ts'
import {
  ui,
  term,
  format,
  profileName,
  takeCount,
  choose,
  prepareTranslations,
  languages,
  preference,
  locale,
  type Preference,
} from './i18n/index.ts'
import {
  LocateFixed,
  CircleAlert,
  ChevronDown,
  Save,
  CircleDollarSign,
  Repeat2,
  Globe,
  Volume2,
  VolumeX,
  Mic,
  Timer,
  NotebookPen,
  Headphones,
  FolderOpen,
  BookOpen,
  ListMusic,
  AudioWaveform,
  SlidersVertical,
} from 'lucide-react'
import { canInstall, offline, offlineSize, watchOffline } from './offline'
import { useEffect, useState, useRef, useSyncExternalStore } from 'react'
import {
  FileAudio,
  Film,
  Upload,
  Split,
  Disc3,
  ChartSpline,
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
  TableProperties,
  ChartNoAxesColumn,
  Drama,
  Users,
  FileMusic,
  ArrowRight,
} from 'lucide-react'
import { type Studio } from './studio'
import { drills, exercise } from './audio/exercises.ts'
import {
  noteName,
  type Segment,
  SR,
  clamp,
  seconds,
  fullLabel,
  at,
  youtubeId,
  guideMethods,
  guideMethodLabel,
  type GuideMethod,
  type ImportMode,
} from './audio/core.ts'
import { SongLibrary } from './song-library.tsx'
import { Lyrics, LyricLanguagePicker } from './lyrics.tsx'
import { isPhoto } from './audio/background.ts'
import { saveFile, videoFile } from './audio/io.ts'
import {
  movieChoices,
  movieOptions,
  movieSize,
  movieAspects,
  movieFormats,
  type MovieAspect,
} from './charts/layout.ts'
import { ViewIcon } from './views.tsx'
import type { Choice } from './charts/download.ts'
import {
  efforts,
  runpodGPUs,
  type RunpodGPU,
  mobileSeparation,
  separatorNames,
  vocalModelNames,
  type Effort,
  type SeparationModel,
} from './audio/separate.ts'
import { readImportDefaults, saveImportDefaults, type ImportDefaults } from './importDefaults.ts'
import { hasRunpodKey, saveRunpodKey } from './audio/runpodKey.ts'
import { podIssueText, recentPodFailures, savePodFailure, watchPodFailures } from './audio/podFailures.ts'
import { androidApp, inputDevices, type InputDevice } from './audio/android.ts'
import { comparison, corrected } from './coach/analysis.ts'
const span = (n: number) => (n > 0 ? '+' + n : String(n))
function FilePick({
  file,
  select,
  title,
  background,
}: {
  file?: File
  select: (f?: File) => void
  title: string
  background?: boolean
}) {
  return (
    <label
      className="file"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        select(e.dataTransfer.files[0])
      }}
    >
      {file ? background ? <Film /> : <FileAudio /> : <Upload />}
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
        <span>{background ? 'MP4, WebM, JPG, PNG, WebP' : ui('MP3, WAV, M4A, FLAC, MP4, MOV, WebM 등')}</span>
      )}
      <input
        type="file"
        aria-label={title}
        accept={
          background
            ? 'video/*,image/*,.mp4,.mov,.webm,.m4v'
            : 'audio/*,video/*,.m4a,.mov,.flac,.mp4,.mp3,.wav'
        }
        onChange={(e) => select(e.target.files?.[0])}
      />
    </label>
  )
}
function useAudioInput(youtube: boolean, setYoutube: (value: boolean) => void) {
  const [url, setUrl] = useState('')
  const [file, setFile] = useState<File>()
  const videoId = youtube && youtubeId(url.trim())
  const source = youtube ? (videoId ? { videoId } : undefined) : file
  return { youtube, setYoutube, url, setUrl, file, setFile, source }
}

function AudioPicker({
  input,
  backing = false,
  background = false,
}: {
  input: ReturnType<typeof useAudioInput>
  backing?: boolean
  background?: boolean
}) {
  const { youtube, setYoutube, url, setUrl, file, setFile, source } = input
  const invalid = youtube && !!url.trim() && !source
  return (
    <div className="audio-picker" role="group" aria-label={backing ? ui('별도 반주') : ui('곡')}>
      <div className="tabs">
        <button aria-pressed={!youtube} onClick={() => setYoutube(false)}>
          <FileMusic />
          {background ? ui('영상·이미지 파일') : ui('음악·영상 파일')}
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
          background={background}
          key={file?.name}
          title={backing ? ui('반주 파일 선택') : ui('파일 선택 또는 여기에 놓기')}
          file={file}
          select={setFile}
        />
      )}
    </div>
  )
}

function SeparatorChoice({
  value,
  onChange,
}: {
  value: SeparationModel
  onChange: (model: SeparationModel) => void
}) {
  const [open, setOpen] = useState(false)
  const license = toolText(
    '비상업적 용도로만 사용하세요.',
    'Non-commercial use only.',
    '非商用利用に限ります。',
  )
  return (
    <div className="import-mode separator-choice">
      <label htmlFor="import-separator">
        {toolText('보컬 분리 모델', 'Vocal separation model', 'ボーカル分離モデル')}
      </label>
      <div className="separator-field">
        <select
          id="import-separator"
          value={value}
          aria-describedby={value === 'neri' ? 'separator-note' : undefined}
          onChange={(e) => {
            setOpen(false)
            onChange(e.target.value as SeparationModel)
          }}
        >
          {Object.entries(separatorNames).map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        {value === 'neri' && (
          <>
            <button
              type="button"
              className="separator-info"
              aria-label={license}
              title={open ? undefined : license}
              aria-expanded={open}
              aria-controls="separator-note"
              onClick={(e) => {
                e.currentTarget.focus({ preventScroll: true })
                setOpen(!open)
              }}
              onBlur={() => setOpen(false)}
              onKeyDown={(e) => {
                if (open && e.key === 'Escape') {
                  e.preventDefault()
                  e.stopPropagation()
                  setOpen(false)
                }
              }}
            >
              <CircleDollarSign aria-hidden>
                <path d="M4.9 4.9 19.1 19.1" />
              </CircleDollarSign>
            </button>
            <small hidden={!open} id="separator-note">
              {license}
            </small>
          </>
        )}
      </div>
    </div>
  )
}

function RunpodFailures() {
  const items = useSyncExternalStore(watchPodFailures, recentPodFailures)
  const latest = items[0]
  const section = useRef<HTMLDetailsElement>(null)
  const previous = useRef(latest?.time)
  useEffect(() => {
    if (latest && previous.current !== latest.time) {
      section.current?.scrollIntoView({ block: 'nearest' })
    }
    previous.current = latest?.time
  }, [latest])
  if (!latest) return null
  const unconfirmed = items.find((item) => item.cleanup === 'unconfirmed')
  const stamp = (time: number) =>
    new Date(time).toLocaleString(locale, {
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    })
  return (
    <details ref={section} className="pod-failures">
      <summary>
        <CircleAlert aria-hidden="true" />
        <span>
          {ui('최근 오류')} · {stamp(latest.time)}
        </span>
        <ChevronDown aria-hidden="true" />
        <strong>{podIssueText(latest, false)}</strong>
        {unconfirmed && (
          <strong data-cleanup="unconfirmed">
            {ui('Pod 삭제 확인 필요')} · {unconfirmed.id}
          </strong>
        )}
      </summary>
      <ol>
        {items.map((item, index) => (
          <li key={item.time + item.id}>
            {index > 0 && (
              <>
                <time>{stamp(item.time)}</time>
                <strong>{podIssueText(item, false)}</strong>
              </>
            )}
            <span>
              {runpodGPUs[item.gpu]} · {item.cloud === 'COMMUNITY' ? 'Community' : 'Secure'}
              {!!item.exit && (item.exit < 0 ? ' · signal ' + -item.exit : ' · exit ' + item.exit)}
            </span>
            {item.id && (
              <span data-cleanup={item.cleanup}>
                {item.cleanup === 'deleted'
                  ? ui('Pod 삭제됨')
                  : item.cleanup === 'pending'
                    ? ui('Pod 삭제 확인 중')
                    : ui('Pod 삭제 확인 필요')}
                {' · '}
                <code>{item.id}</code>
              </span>
            )}
          </li>
        ))}
      </ol>
      <button type="button" onClick={() => savePodFailure()}>
        <Trash2 aria-hidden="true" />
        {ui('오류 기록 삭제')}
      </button>
    </details>
  )
}

function BackgroundPicker({ s }: { s: Studio }) {
  const [youtube, setYoutube] = useState(() => readImportDefaults().youtube)
  const input = useAudioInput(youtube, setYoutube)
  const { source } = input
  const [removing, setRemoving] = useState(false)
  const invalid = source instanceof File && !videoFile(source) && !isPhoto(source)
  return (
    <>
      <AudioPicker input={input} background />
      {invalid && <p role="alert">{ui('영상이나 이미지 파일을 확인하세요.')}</p>}
      <div className="row background-actions">
        {s.pitchBackground && (
          <button
            type="button"
            onClick={() => (removing ? s.setPitchBackground() : setRemoving(true))}
            onBlur={() => setRemoving(false)}
          >
            <Trash2 aria-hidden="true" />
            {removing ? ui('배경 삭제 확인') : ui('배경 삭제')}
          </button>
        )}
        <button
          className="primary"
          disabled={!source || invalid}
          onClick={() => source && s.setPitchBackground(source)}
        >
          <Film aria-hidden="true" />
          {ui('적용하기')}
        </button>
      </div>
    </>
  )
}

function Import({ s }: { s: Studio }) {
  const [options, setOptions] = useState(readImportDefaults)
  const [includeVideo, setIncludeVideo] = useState(true)
  const { youtubeVideo } = options
  const { choice, previous, dual, sameBacking, lyrics, language, model, effort, runpod, gpu } = options
  function update(change: Partial<ImportDefaults>) {
    const next = { ...options, ...change }
    setOptions(next)
    saveImportDefaults(next)
  }
  const song = useAudioInput(options.youtube, (youtube) => update({ youtube }))
  const bed = useAudioInput(options.bedYoutube, (bedYoutube) => update({ bedYoutube }))
  const chooseMode = (next: ImportMode) => {
    update({ choice: next, previous: choice === 'student' ? previous : choice })
  }
  // Persist the manual choice, even while identical backing forces SwiftF0.
  const locked = dual && sameBacking
  const mode = locked ? 'swift' : choice
  const canAddBed = mode !== 'student' && mode !== 'bed'
  const withBed = canAddBed && dual
  const mobile = mobileSeparation()
  const [saved, setSaved] = useState(false)
  const [key, setKey] = useState('')
  const [saving, setSaving] = useState(false)
  const showSeparation = canAddBed && mode !== 'solo' && !locked
  const fission = showSeparation && model !== 'neri'
  const quality = effort ?? (model === 'v1-Large' ? 'highest' : 'medium')
  const large = fission && model === 'v1-Large'
  const unmixx = large && options.unmixx
  const melodyFirst = !large && (mode === 'split' || mode === 'mftfa')
  const remote = fission && runpod
  useEffect(() => {
    if (!remote) return
    let current = true
    hasRunpodKey().then((exists) => {
      if (current) setSaved(exists)
    }, s.error)
    return () => {
      current = false
    }
  }, [remote, s])
  async function storeKey(value: string) {
    setSaving(true)
    try {
      await saveRunpodKey(value)
      setSaved(!!value)
      setKey('')
      return true
    } catch (e) {
      s.error(e)
      return false
    } finally {
      setSaving(false)
    }
  }
  return (
    <>
      <div className="dialog-body">
        <AudioPicker input={song} />
        <div className="import-mode">
          <div className="import-method">
            <label htmlFor="import-method">{ui('피치 검출 방식')}</label>
            <button
              type="button"
              aria-pressed={mode === 'student'}
              disabled={locked}
              onClick={() => chooseMode(mode === 'student' ? previous : 'student')}
            >
              {toolText('내 녹음 분석', 'Analyze my take', '自分の録音を解析')}
            </button>
          </div>
          <select
            id="import-method"
            value={mode}
            disabled={locked}
            onChange={(e) => chooseMode(e.target.value as ImportMode)}
          >
            <optgroup label={ui('가이드 음정 분석')}>
              {Object.keys(guideMethods).map((key) => (
                <option value={key} key={key}>
                  {term(guideMethodLabel(key as GuideMethod, large))}
                </option>
              ))}
            </optgroup>
            <optgroup
              label={
                s.song.guide || s.song.backing
                  ? ui('현재 곡에 추가')
                  : toolText('녹음과 반주', 'Recordings and backing', '録音と伴奏')
              }
            >
              <option value="student">
                {s.song.guide
                  ? ui('수강생 음성 · 현재 가이드와 비교')
                  : s.song.backing
                    ? toolText(
                        '내 녹음 · 현재 반주에 추가',
                        'My take · Add to backing',
                        '自分の録音 · 伴奏に追加',
                      )
                    : toolText('내 녹음 · 가이드 없이 분석', 'My take · No guide', '自分の録音 · ガイドなし')}
              </option>
              <option value="bed">{ui('반주만 불러오기 · 현재 반주 교체')}</option>
            </optgroup>
          </select>
        </div>
        {mode === 'student' && (
          <small role="status">
            {s.song.guide
              ? toolText(
                  '현재 가이드와 같은 시작점에서 내 녹음을 비교합니다.',
                  'Your take and the current guide start together.',
                  '現在のガイドと同じ時刻から録音を比較します。',
                )
              : toolText(
                  '내 보컬의 음정과 음량을 봅니다. 가이드와의 일치율은 표시하지 않습니다.',
                  'View pitch and level. A match score requires a guide.',
                  '自分の音程と音量を確認します。ガイドがないため一致率は表示しません。',
                )}{' '}
            {toolText(
              '레슨 기록에 남기려면 직접 저장하세요.',
              'Save it to keep it in your lesson history.',
              'レッスン履歴に残すには保存してください。',
            )}
          </small>
        )}
        {canAddBed && (
          <>
            {(song.youtube || (song.file && videoFile(song.file))) && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={song.youtube ? youtubeVideo : includeVideo}
                  onChange={(e) =>
                    song.youtube
                      ? update({ youtubeVideo: e.target.checked })
                      : setIncludeVideo(e.target.checked)
                  }
                />
                {ui('피치 그래프에 원곡 영상 표시')}
              </label>
            )}
            <div className="import-order" aria-live="polite">
              <div>
                <span title={mode === 'solo' ? ui('무반주 원본') : ui('원곡')}>
                  {mode === 'solo' ? (
                    <Mic aria-label={ui('무반주 원본')} />
                  ) : (
                    <Disc3 aria-label={ui('원곡')} />
                  )}
                </span>
                <ArrowRight aria-hidden="true" />
                {mode !== 'solo' && !melodyFirst && (
                  <>
                    <span title={ui('보컬 분리')}>
                      <Split aria-label={ui('보컬 분리')} />
                    </span>
                    <ArrowRight aria-hidden="true" />
                  </>
                )}
                <strong title={ui('피치 검출')}>
                  <ChartSpline aria-label={ui('피치 검출')} />
                </strong>
                {melodyFirst && (
                  <>
                    <ArrowRight aria-hidden="true" />
                    <span title={ui('보컬 분리')}>
                      <Split aria-label={ui('보컬 분리')} />
                    </span>
                  </>
                )}
              </div>
            </div>
            {showSeparation && <SeparatorChoice value={model} onChange={(model) => update({ model })} />}
            {fission && (
              <div className="fission-options">
                <label htmlFor="import-effort">Effort</label>
                <select
                  id="import-effort"
                  value={quality}
                  onChange={(e) => update({ effort: e.target.value as Effort })}
                >
                  {Object.entries(efforts).map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
                <label className="check">
                  <input
                    id="import-runpod"
                    type="checkbox"
                    checked={runpod}
                    onChange={(e) => {
                      update({ runpod: e.target.checked })
                      if (e.target.checked)
                        requestAnimationFrame(() =>
                          document.getElementById('runpod-key')?.scrollIntoView({ block: 'nearest' }),
                        )
                    }}
                  />
                  Runpod
                </label>
                {large && (
                  <div className="vocal-options">
                    <label className="check">
                      <input
                        id="import-unmixx"
                        type="checkbox"
                        checked={options.unmixx}
                        onChange={(e) => update({ unmixx: e.target.checked })}
                      />
                      {ui('듀엣 분리')}
                      <i className="lead-key lead-a" aria-hidden="true">
                        A
                      </i>
                      <i className="lead-key lead-b" aria-hidden="true">
                        B
                      </i>
                      <span>{vocalModelNames.duet}</span>
                    </label>
                    <label className="check">
                      <input
                        id="import-bgv"
                        type="checkbox"
                        checked={options.bgv}
                        onChange={(e) => update({ bgv: e.target.checked })}
                      />
                      {ui('백보컬 분리')}
                      <span>{vocalModelNames.bgv}</span>
                    </label>
                    <label className="check">
                      <input
                        id="import-dereverb"
                        type="checkbox"
                        checked={options.dereverb}
                        onChange={(e) => update({ dereverb: e.target.checked })}
                      />
                      {ui('리버브 분리')}
                      <span>{vocalModelNames.dereverb}</span>
                    </label>
                  </div>
                )}
                {runpod && (
                  <>
                    <div>
                      <label htmlFor="runpod-gpu">GPU</label>
                      <span id="runpod-cloud">{unmixx ? 'Community' : 'Secure'}</span>
                    </div>
                    <select
                      id="runpod-gpu"
                      aria-describedby="runpod-cloud"
                      value={gpu}
                      onChange={(e) => update({ gpu: e.target.value as RunpodGPU })}
                    >
                      {Object.entries(runpodGPUs).map(([id, name]) => (
                        <option key={id} value={id}>
                          {name}
                        </option>
                      ))}
                    </select>
                    <div className="runpod-key">
                      <label htmlFor="runpod-key">Runpod API key</label>
                      <input
                        id="runpod-key"
                        type="password"
                        autoComplete="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        value={key}
                        placeholder={saved ? '••••••••' : undefined}
                        disabled={saving}
                        onChange={(e) => setKey(e.target.value)}
                      />
                      <button
                        type="button"
                        aria-label={ui('저장')}
                        disabled={saving || !key.trim()}
                        onClick={() => storeKey(key.trim())}
                      >
                        <Save />
                      </button>
                      {saved && (
                        <button
                          type="button"
                          aria-label={ui('삭제')}
                          disabled={saving}
                          onClick={() => storeKey('')}
                        >
                          <Trash2 />
                        </button>
                      )}
                    </div>
                    <RunpodFailures />
                  </>
                )}
              </div>
            )}
            <label className="check">
              <input
                type="checkbox"
                checked={dual}
                onChange={(e) => {
                  update({ dual: e.target.checked, sameBacking: false })
                }}
              />
              {ui('별도 반주 파일 사용')}
            </label>
            {dual && (
              <>
                <AudioPicker input={bed} backing />
                <label className="check">
                  <input
                    type="checkbox"
                    checked={sameBacking}
                    onChange={(e) => update({ sameBacking: e.target.checked })}
                  />
                  {ui('원곡과 동일한 반주')}
                </label>
              </>
            )}
            <label className="check">
              <input
                type="checkbox"
                checked={lyrics}
                onChange={(e) => update({ lyrics: e.target.checked })}
              />
              {ui('가이드에 한글 발음 표시')}
            </label>
            {lyrics && (
              <LyricLanguagePicker
                remote={remote}
                language={language}
                select={(language) => update({ language })}
              />
            )}
          </>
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
          title={ui('불러오기')}
          aria-label={ui('불러오기')}
          disabled={
            !song.source ||
            (withBed && !bed.source) ||
            saving ||
            (fission && mobile && !runpod) ||
            (remote && !saved && !key.trim())
          }
          onClick={async () => {
            if (!song.source || (remote && key.trim() && !(await storeKey(key.trim())))) return
            await s.load(
              song.source,
              mode,
              withBed ? bed.source : undefined,
              canAddBed && lyrics ? language : undefined,
              fission
                ? {
                    model,
                    effort: quality,
                    unmixx,
                    bgv: large && options.bgv,
                    dereverb: large && options.dereverb,
                    runpod,
                    gpu,
                  }
                : 'neri',
              locked,
              canAddBed && (song.youtube ? youtubeVideo : includeVideo),
            )
          }}
        >
          <ArrowRight />
        </button>
      </div>
    </>
  )
}
function Training({ s }: { s: Studio }) {
  const [drill, d] = useState(s.trainingDrill),
    [root, r] = useState(60),
    [bpm, b] = useState(s.prefs.bpm),
    [rounds, t] = useState(1)
  const preview = useRef<AudioBufferSourceNode | null>(null)
  const [sounding, showSound] = useState(false)
  function silence() {
    const source = preview.current
    if (source) {
      source.onended = null
      source.stop()
      source.disconnect()
      preview.current = null
    }
    showSound(false)
  }
  useEffect(() => silence, [root, bpm])
  function hear(i: number) {
    silence()
    if (s.liveOn || s.waiting || s.mode) return
    try {
      const ctx = (s.ctx ??= new AudioContext())
      const pcm = exercise(i, root, bpm, 1, false, s.prefs.a4).guide!.samples
      const offset = Math.round(SR * 0.22)
      const buffer = ctx.createBuffer(1, Math.min(3 * SR, pcm.length - offset), SR)
      const out = buffer.getChannelData(0)
      for (let j = 0; j < out.length; j++)
        out[j] = pcm[j + offset] * 0.5 * Math.min(1, (out.length - j) / 1400)
      const source = ctx.createBufferSource()
      source.buffer = buffer
      source.connect(ctx.destination)
      preview.current = source
      source.onended = () => {
        if (preview.current === source) silence()
      }
      showSound(true)
      void ctx
        .resume()
        .then(() => {
          if (preview.current === source) source.start()
        })
        .catch(s.error)
    } catch (error) {
      silence()
      s.error(error)
    }
  }
  const selected = drills[drill]
  const low = root + Math.min(...selected.seq)
  const high = root + rounds - 1 + Math.max(...selected.seq)
  return (
    <div className="workshop">
      <div className="singing-courses">
        <button className="jp-training" onClick={() => s.coach.browse('JP')}>
          <AudioLines />
          {toolText('일본어 가창 트레이너', 'Japanese singing', '日本語ボーカルトレーナー')}
        </button>
        <button onClick={() => s.coach.browse('CV')}>
          <Drama />
          {toolText('캬라보 가창', 'Character voice singing', 'キャラボ歌唱')}
        </button>
      </div>
      <div className="drills" role="group" aria-label={ui('트레이닝 선택')}>
        {drills.map((item, i) => (
          <button
            key={i}
            aria-pressed={drill === i}
            onClick={() => {
              d(i)
              if (drill === i && sounding) silence()
              else hear(i)
            }}
          >
            <small aria-hidden="true">{String(i + 1).padStart(2, '0')}</small>
            <span>{term(item.name)}</span>
            <DrillScore index={i} />
            {i === drill && <Check />}
          </button>
        ))}
      </div>
      <div className="rehearse">
        <div className="drill-preview" aria-live="polite">
          <div className="row spread">
            <h3>
              <small>{String(drill + 1).padStart(2, '0')}</small> {term(selected.name)}
            </h3>
            <b>
              {noteName(low)}
              {low !== high && ' – ' + noteName(high)}
            </b>
          </div>
          <button
            className="play-drill"
            title={ui('기준음 듣기')}
            aria-label={toolText('선택한 훈련 미리 듣기', 'Preview drill', '練習を試聴')}
            aria-pressed={sounding}
            disabled={!!s.mode || s.liveOn || s.waiting}
            onClick={() => (sounding ? silence() : hear(drill))}
          >
            <DrillScore key={drill} index={drill} />
            <Volume2 />
          </button>
          <p className="instruction">{term(selected.guide)}</p>
        </div>
        <details className="drill-settings">
          <summary>
            {noteName(root)} · {bpm} BPM · {rounds}
            {ui('회')}
          </summary>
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
        </details>
        <button
          className="primary full"
          aria-label={ui('연습 시작')}
          title={ui('연습 시작')}
          onClick={() => {
            silence()
            s.coach.practice(exercise(drill, root, bpm, rounds, false, s.prefs.a4), bpm)
            s.play()
          }}
        >
          <Play />
        </button>
      </div>
      <div className="drill-extras">
        <button className="list-row" onClick={() => s.reset(exercise(0, 60, 84, 1, true, s.prefs.a4))}>
          <FileMusic />
          {ui('합성 예시 열기')}
        </button>
        <button className="list-row" onClick={() => s.coach.show('훈련')}>
          <AudioLines />
          {ui('교대 녹음 · 건반 제작 · 청음')}
        </button>
      </div>
    </div>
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
        <Command type="submit" disabled={!name.trim()} className="primary" symbol="add" label={ui('추가')} />
      </form>
    </>
  )
}
// Apply one pitch axis across a profile, including while filtering. A single
// note is a dot. Missing or unvoiced takes have no range to draw.
function TakeRange({ low, high, axis }: { low: number; high: number; axis: Segment }) {
  if (!Number.isFinite(low) || !Number.isFinite(high) || low < 0 || high < low || high > axis[1]) return null
  const [a, b] = axis
  const x = (m: number) => 2 + (96 * (m - a)) / (b - a)
  const start = x(low),
    end = x(high)
  return (
    <span className="take-range" title={ui('음역')}>
      <svg viewBox="0 0 100 16" aria-hidden="true" fill="none" stroke="currentColor">
        <path d="M2 8H98" opacity=".35" />
        {Array.from({ length: (b - a) / 12 + 1 }, (_, i) => (
          <path key={i} d={'M' + x(a + 12 * i) + ' 3v10'} opacity=".6" />
        ))}
        <g stroke="var(--blue)" fill="var(--blue)">
          <path d={'M' + start + ' 8H' + end} strokeWidth="3" />
          <circle cx={start} cy="8" r="2.25" />
          <circle cx={end} cy="8" r="2.25" />
        </g>
      </svg>
      {noteName(low)}
      {Math.round(low) !== Math.round(high) && ' – ' + noteName(high)}
    </span>
  )
}
function Records({ s }: { s: Studio }) {
  const [confirm, set] = useState('')
  const records = s.records.filter((r) => r.profile === s.prefs.profile)
  const axis: Segment = [48, 72]
  for (const { low, high } of records) {
    if (Number.isFinite(low) && Number.isFinite(high) && low >= 0 && high >= low && high < 144) {
      axis[0] = Math.min(axis[0], 12 * Math.floor(low / 12))
      axis[1] = Math.max(axis[1], 12 * Math.ceil(high / 12))
    }
  }
  const [folder, filter] = useState(''),
    [q, find] = useState('')
  const folders = [
    ...new Set(
      records.flatMap((r) => r.folder?.split('/').map((_, i, a) => a.slice(0, i + 1).join('/')) ?? []),
    ),
  ].sort()
  const query = q.trim().toLowerCase()
  const contains = (value?: string) => value?.toLowerCase().includes(query)
  const matches = records.filter(
    (r) =>
      (!folder || r.folder === folder || r.folder?.startsWith(folder + '/')) &&
      (!query ||
        contains(r.title) ||
        contains(takeTitle(r)) ||
        contains(r.alias) ||
        contains(r.folder) ||
        contains(r.goal) ||
        r.notes.some((n) => contains(n.text))),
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
              <p className="take-facts">
                <TakeRange low={r.low} high={r.high} axis={axis} />
                <span>
                  <Timer />
                  {seconds(r.seconds)}
                </span>
                {r.role && (
                  <span>
                    <Mic />
                    {term(r.role)}
                  </span>
                )}
                {r.coverage != null && (r.coverage < 55 || r.match != null) && (
                  <span className="take-match">
                    {r.coverage < 55
                      ? ui('비교') + ' ' + r.coverage + ui('% · 일치율 보류')
                      : ui('음정 일치') + ' ' + r.match + '%　' + ui('비교') + ' ' + r.coverage + '%'}
                  </span>
                )}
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
                <summary>
                  <FolderOpen />
                  {ui('이름과 폴더')}
                </summary>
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
                  <Command type="submit" className="mini" symbol="save" label={ui('녹음 정보 저장')} />
                </form>
              </details>
              <div className="row">
                <Command
                  className="mini active"
                  onClick={() => s.recall(r)}
                  symbol="open"
                  label={ui('열기')}
                />
                <Command
                  className="mini"
                  onClick={() => s.recall(r, true)}
                  symbol="compare"
                  label={ui('비교')}
                />
                <small>
                  <NotebookPen aria-label={ui('노트')} /> {r.notes.length}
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
function NoteTime({ s }: { s: Studio }) {
  const time = useSyncExternalStore(s.subscribe, () => s.time)
  return format('{}에 메모', seconds(time, true))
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
        <NoteTime s={s} />
        <textarea
          rows={3}
          maxLength={2000}
          value={draft}
          onChange={(e) => set(e.target.value)}
          placeholder={ui('이 구간에서 관찰한 변화와 다음 연습 과제')}
        />
      </label>
      <Command className="primary full" onClick={save} symbol="save" label={ui('저장')} />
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
            <Trash2 />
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
            <button
              className="mini"
              aria-label={ui('현재 위치')}
              title={ui('현재 위치')}
              onClick={() => update(s.time)}
            >
              <LocateFixed />
              {seconds(s.time, true)}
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
        <Command className="mini" onClick={() => s.setLoop()} symbol="cancel" label={ui('해제')} />
        <Command
          disabled={!ok}
          className="mini"
          onClick={() => s.setLoop([a, b], true)}
          symbol="zoom"
          label={ui('구간 확대')}
        />
        <button
          disabled={!ok}
          className="primary"
          aria-label={ui('반복 재생')}
          title={ui('반복 재생')}
          onClick={() => {
            s.stop()
            s.setLoop([a, b])
            s.play()
          }}
        >
          <Repeat2 />
          <Play />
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
          ['guide', s.song.duet ? '보컬 A' : '가이드 보컬', s.song.guide],
          ['duet', '보컬 B', s.song.duet],
          ['bgv', '백보컬', s.song.bgv],
          ['reverb', '리버브', s.song.wetGuide],
          ['student', s.demo ? '예시 보컬' : '내 보컬', s.song.student],
          ['backing', '반주', s.song.backing],
        ] as const
      )
        .filter(
          ([id, , data]) =>
            (id !== 'duet' && id !== 'reverb' && id !== 'bgv' && !availableOnly && !s.hasAudio) || data,
        )
        .map(([id, name, data]) => (
          <div key={id} className="track-level" data-track={id} data-muted={!s.mix[id]}>
            <span
              className={
                s.song.duet && (id === 'guide' || id === 'duet')
                  ? 'lead-label ' + (id === 'guide' ? 'lead-a' : 'lead-b')
                  : undefined
              }
            >
              {term(name)}
            </span>
            <input
              disabled={!data}
              aria-label={term(name) + ' ' + ui('음량')}
              value={data ? (s.mix[id] ?? 0) : 0}
              onChange={(e) => s.gain(id, +e.target.value)}
              min={0}
              max={1.5}
              step={0.01}
              type="range"
            />
            <output>{data ? Math.round((s.mix[id] ?? 0) * 100) + '%' : ui('없음')}</output>
            <button
              className="mini"
              title={s.mix[id] ? ui('음소거') : ui('켜기')}
              aria-label={term(name) + (s.mix[id] ? ' ' + ui('음소거') : ' ' + ui('켜기'))}
              disabled={!data}
              onClick={() => s.gain(id, s.mix[id] ? 0 : 1)}
            >
              {s.mix[id] ? <Volume2 /> : <VolumeX />}
            </button>
          </div>
        ))}
      {s.song.backing && (availableOnly || !s.song.guide) && (
        <div>
          <small>{s.song.bedName ?? ui('트레이닝 반주')}</small>
          <StartControl
            value={s.offset}
            disabled={!!s.mode}
            change={(value) => {
              s.offset = value
              s.emit()
            }}
          />
        </div>
      )}
    </>
  )
}
function Mixer({ s }: { s: Studio }) {
  return (
    <>
      <MixerControls s={s} />
      {s.song.guide &&
        s.song.backing &&
        (!s.mode && !s.waiting ? (
          <BackingMixer s={s} />
        ) : (
          <div className="row spread">
            <small>{s.song.bedName ?? ui('트레이닝 반주')}</small>
            {s.mode === 'play' ? (
              <button onClick={() => s.stop()}>{ui('재생 멈추고 반주 맞추기')}</button>
            ) : (
              <small>{ui('정지 후 반주를 맞출 수 있습니다.')}</small>
            )}
          </div>
        ))}
      <p>
        {ui('녹음 다운로드의 오디오와 영상에 이 설정을 적용합니다. 음소거한 보컬도 영상에는 표시됩니다.')}
      </p>
      {(!s.song.guide || !s.song.backing || s.mode || s.waiting) && (
        <Command className="primary full" onClick={() => s.open(null)} symbol="accept" label={ui('완료')} />
      )}
    </>
  )
}
export function OfflineStorage() {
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
    void prepareTranslations().catch(() => {})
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
          onChange={async (e) => {
            try {
              if (!(await choose(e.currentTarget.value as Preference)))
                s.notify('언어 설정을 이번 실행에만 적용합니다.')
            } catch {
              s.notify('번역을 불러오지 못했습니다. 다시 시도하세요.')
            }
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
      {s.timingHint && <p>{term(s.timingHint)}</p>}
      <details className="menu-section">
        <summary>
          <Timer />
          {toolText('음정과 녹음 지연', 'Tuning and recording delay', '音程と録音の遅延')}
        </summary>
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
          {!s.timingHint && (
            <small>{ui('기기 출력 지연을 자동 보정합니다. 녹음이 늦으면 값을 높이세요.')}</small>
          )}
        </label>
      </details>
      <details className="menu-section">
        <summary>
          <Mic />
          {ui('연습과 녹음')}
        </summary>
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
      </details>
      {canInstall && <OfflineStorage />}
      <Licenses />
      <Command className="primary full" onClick={() => s.open(null)} symbol="accept" label={ui('완료')} />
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
        <Command
          className="mini"
          onClick={() => {
            setTempo(1)
            original()
          }}
          symbol="reset"
          label={ui('초기화')}
        />
        <Command
          className="primary"
          onClick={() => s.change(tempo, key, { backingKey })}
          symbol="accept"
          label={ui('적용하기')}
        />
      </div>
    </>
  )
}
function TakeExport({ s }: { s: Studio }) {
  const [choices, setChoices] = useState<Choice[]>(['audio'])
  const [aspect, setAspect] = useState<MovieAspect>('standard')
  const hasVideo = choices.some((id) => id !== 'audio')
  const tracks = [
    ['student', s.demo ? '예시 보컬' : '내 보컬'],
    ['guide', s.song.duet ? '보컬 A' : '가이드'],
    ['duet', '보컬 B'],
    ['bgv', '백보컬'],
    ['reverb', '리버브'],
    ['backing', '반주'],
  ] as const
  const active = tracks.filter(([id]) => (id === 'reverb' ? s.song.wetGuide : s.song[id]))
  const download = () =>
    s.task(async (signal) => {
      const { downloadTake } = await import('./charts/download.ts')
      await downloadTake(s, choices, signal, aspect)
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
            {active
              .map(([id, name]) => term(name) + ' ' + Math.round((s.mix[id] ?? 0) * 100) + '%')
              .join(' · ')}
          </span>
        </summary>
        <MixerControls s={s} availableOnly />
      </details>
      {active.every(([id]) => !s.mix[id]) && (
        <p role="alert">{ui('모든 트랙이 음소거되어 무음으로 저장됩니다.')}</p>
      )}
      <div role="group" aria-label={ui('다운로드 형식')}>
        {(['audio', ...movieChoices] as const).map((id) => {
          const movie = id === 'audio' ? undefined : movieOptions[id]
          const label = movie ? format('{} 영상', term(movie.name)) : ui('오디오')
          const size = movie && movieSize(movie.layout, aspect)
          const dimensions = size ? size.width + ' × ' + size.height : 'WAV'
          return (
            <label key={id} title={label + ' · ' + dimensions}>
              <input
                type="checkbox"
                checked={choices.includes(id)}
                aria-label={label}
                aria-description={dimensions}
                onChange={(e) =>
                  setChoices(e.target.checked ? [...choices, id] : choices.filter((i) => i !== id))
                }
              />
              {movie ? <ViewIcon layout={movie.layout} /> : <Volume2 aria-hidden />}
              {movie?.analysis && <TableProperties aria-hidden />}
              {movie?.analysis === 'harmonics' && <ChartNoAxesColumn strokeWidth={2.8} aria-hidden />}
            </label>
          )
        })}
      </div>
      {hasVideo && (
        <fieldset className="movie-aspects">
          <legend>{ui('영상 화면 비율')}</legend>
          <div>
            {movieAspects.map((id) => {
              const ratio = movieFormats[id].ratio
              const name = ui(movieFormats[id].name)
              const { width, height } = movieSize('pitch', id)
              const scale = 24 / Math.max(width, height)
              return (
                <label key={id}>
                  <input
                    type="radio"
                    name="movie-aspect"
                    value={id}
                    aria-label={[name, ratio].filter(Boolean).join(' ')}
                    checked={aspect === id}
                    onChange={() => setAspect(id)}
                  />
                  <svg viewBox="0 0 32 28" aria-hidden="true">
                    {id === 'standard' ? (
                      <path d="M5 4H27V19H5Z M9 23H23" />
                    ) : (
                      <rect
                        x={(32 - width * scale) / 2}
                        y={(28 - height * scale) / 2}
                        width={width * scale}
                        height={height * scale}
                        rx="1.5"
                      />
                    )}
                  </svg>
                  <span>{name}</span>
                  <b>{ratio || ui('자동')}</b>
                </label>
              )
            })}
          </div>
        </fieldset>
      )}
      {s.song.lyrics && hasVideo && (
        <p className="export-words">{ui('영상 아래에 발음과 음절별 진행이 표시됩니다.')}</p>
      )}
      <button
        className="primary full"
        disabled={!choices.length}
        onClick={download}
        aria-label={
          choices.length
            ? format('{}개 다운로드', choices.length) + (choices.length > 1 ? ' · ZIP' : '')
            : ui('형식을 선택하세요')
        }
        title={choices.length ? format('{}개 다운로드', choices.length) : ui('형식을 선택하세요')}
      >
        <Download />
        {choices.length > 1 && choices.length + ' · ZIP'}
      </button>
    </section>
  )
}
function Export({ s }: { s: Studio }) {
  const audio = (id: 'mix' | 'guide' | 'duet' | 'student' | 'backing') =>
    saveFile(
      songTitle(s.song) +
        '-' +
        {
          mix: ui('오디오 믹스'),
          guide: ui(s.song.duet ? '보컬 A' : '가이드'),
          duet: ui('보컬 B'),
          student: ui(s.demo ? '예시 보컬' : '내 보컬'),
          backing: ui('반주'),
        }[id] +
        '.wav',
      s.audioFile(id),
      'audio/wav',
    ).catch(s.error)
  const report = (csv: boolean) => {
    const f = s.song.student?.frames ?? s.song.guide?.frames ?? s.monitorReport ?? []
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
      {!s.hasAudio && s.monitorReport?.length ? (
        <p>
          {toolText(
            '자유 모니터 · 최근 분석 수치만 CSV로 저장할 수 있습니다. 원음은 지웠습니다.',
            'Free monitor · recent measurements only, as CSV. Audio was discarded.',
            'モニターの直近の計測結果だけをCSVで保存できます。原音は消去しました。',
          )}
        </p>
      ) : (
        <>
          <h3>{ui('트랙별 WAV')}</h3>
          <p>
            {ui('44.1 kHz · 16비트 모노 WAV로 저장합니다.')}
            {s.demo && ' ' + ui('현재 보컬은 합성 예시입니다.')}
          </p>
          {(
            [
              ['mix', s.demo ? '예시 보컬 + 반주' : '내 보컬 + 반주', s.song.student && s.song.backing],
              ['student', s.demo ? '예시 보컬' : '내 보컬', s.song.student],
              ['guide', s.song.duet ? '보컬 A' : '가이드 보컬', s.song.guide],
              ['duet', '보컬 B', s.song.duet],
              ['backing', '반주', s.song.backing],
            ] as const
          )
            .filter(([id, , enabled]) => id !== 'duet' || enabled)
            .map(([id, title, enabled]) => (
              <button className="list-row" key={id} disabled={!enabled} onClick={() => audio(id)}>
                <Download />
                {term(title)}
                <small>WAV</small>
              </button>
            ))}
        </>
      )}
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
      <button disabled={!s.hasAudio} className="list-row" onClick={() => report(false)}>
        <Download />
        {ui('레슨 요약과 노트')}
        <small>TXT</small>
      </button>
    </>
  )
}
import { tr as toolText } from './coach/tools/catalog.ts'
function Help({ s }: { s: Studio }) {
  return (
    <>
      <button disabled={s.liveOn || s.waiting || !!s.coach.run} onClick={() => s.coach.browse()}>
        {toolText('도구 찾기', 'Find tools', 'ツール検索')} · Ctrl / ⌘ + K
      </button>
      <p>
        {toolText(
          '‘고음’, ‘촉음’처럼 연습할 내용으로 검색하세요. 별표를 누르면 즐겨찾기에 저장됩니다.',
          'Search by topic and star the tools you use often.',
          '練習したい言葉で検索し、よく使うツールに星をつけましょう。',
        )}
      </p>
      <details className="menu-section">
        <summary>
          <AudioWaveform />
          {ui('음정과 볼륨 읽기')}
        </summary>
        <p>
          {toolText(
            '자유 연습에서 음표를 누르거나 쓸어 멜로디를 만드세요. 따라 부르기를 누르면 한 음씩 한 박으로 연주합니다. 마이크 켜기는 녹음 없이 소리를 확인할 때 씁니다.',
            'Tap or slide across the notes in free practice. Sing along plays your melody one beat per note. Enable mic lets you listen without saving a take.',
            '自由練習では音を押したり、なぞったりしてメロディーを作ります。「歌ってみる」で1音1拍ずつ再生します。「マイクをオン」では録音せずに声を確認できます。',
          )}
        </p>
        <p>
          {toolText(
            '음명 주위의 연두색 원은 보라색 기준보다 높게 부르면 위로, 낮게 부르면 아래로 움직입니다. 두 원이 겹칠수록 음정이 가깝습니다.',
            'The green ring moves up when you sing above the purple reference and down when you sing below it. The closer the rings, the closer the pitches.',
            '音名を囲む黄緑の輪は、紫の基準より高く歌うと上へ、低く歌うと下へ動きます。輪が重なるほど音程が近づきます。',
          )}
        </p>
        <p>
          {ui(
            '가운데 0 ct 선보다 위는 가이드보다 높고, 아래는 낮습니다. 화살표는 한 반음을 넘는 차이입니다.',
          )}
        </p>
        <p>
          {ui(
            '왼쪽 음이름을 누르면 기준음이 납니다. 목표가 있으면 같은 시점의 가이드와 얼마나 다른지 센트(ct)로 표시합니다. 100 ct는 한 반음입니다. 가이드가 쉬거나 음이 불분명할 때는 비교하지 않습니다. 자유 연습은 가장 가까운 음을 기준으로 합니다.',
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
      </details>
      <details className="menu-section">
        <summary>
          <SlidersVertical />
          {ui('그래프 선택')}
        </summary>
        <p>
          {ui(
            '위쪽 아이콘은 왼쪽부터 피치-볼륨, 스펙트로그램-파형, 통합, 성도 추정입니다. 옆얼굴을 고르고 마이크를 켜면 성도 단면과 성대를 위에서 본 모형이 목소리에 맞춰 움직여요. 모서리 네 개가 있는 버튼으로 꽉 찬 화면을 여세요.',
          )}
        </p>
        <p>
          {toolText(
            '선의 중심은 음높이입니다. 큰 소리일수록 빛이 넓어집니다. dBFS 옆 표시를 누르면 폭, 점, 선으로 바뀝니다. 흰색은 가이드, 연두색은 이번 소리, 보라색 점선은 이전 녹음입니다.',
            'The centre shows pitch. Louder notes spread further. Tap the mark by dBFS to switch between glow, width, dots and line. White is the guide, lime is this take, and violet dashes mark an earlier take.',
            '中心の線は音高で、大きな音ほど光が広がります。dBFS の横で光、幅、粒、線を切り替えます。白がガイド、黄緑が今回、紫の破線が前の録音です。',
          )}
        </p>
        <p>
          {toolText(
            '녹음에서 음절이나 짧은 구간을 고르고 귀 아이콘을 누르세요. dB는 좌우로 위치를, 위아래로 강약을 바꿉니다. ct는 구간의 음높이를 바꿉니다. 두 소리를 가려 듣거나 바꾼 소리를 세 번 따라 부르세요. 문제 파일에는 선택한 음성이 포함됩니다.',
            'Select a syllable or short range in a take and tap the ear. In dB, drag sideways for time and up or down for gain. In ct, change pitch. Listen blind or sing back three times. Saved quizzes contain the selected audio.',
            '録音から音節か短い区間を選び耳をタップします。dB は左右で位置、上下で強弱、ct は音高を変えます。聴き比べたり、3 回歌ったりできます。保存した問題は選択した音声を含みます。',
          )}
        </p>
        <p>
          {ui(
            '피치 그래프에서 두 손가락을 세로로 벌려 확대하고 위아래로 끌어 음역을 옮기세요. ↕ 버튼으로 전체 음역을 복원하거나 음정 편차와 볼륨 그래프를 켤 수 있습니다. 각 그래프 오른쪽의 손잡이를 끌면 높이가 바뀝니다.',
          )}
        </p>
        <p>
          {ui(
            '파형에서 짧게 튀는 소리를 찾고 드래그해 구간을 지정하세요. dB는 작은 소리도 크게 보여 주고 ±1은 표본의 원래 진폭을 보여 줍니다. 확대하면 표본을 잇는 선까지 볼 수 있습니다.',
          )}
        </p>
      </details>
      <details className="menu-section">
        <summary>
          <ListMusic />
          {ui('프레이즈를 이어 부르기')}
        </summary>
        <p>
          {toolText(
            '녹음 중 다시 듣고 싶은 곳에서 ‘여기 표시’나 M 키를 누르세요. 방금 부른 음절을 눌러도 됩니다. 중지 후 표시 시각을 누르면 그 주변을 내 목소리로 반복해서 듣습니다. 레슨 노트에서 표시를 지울 수 있습니다.',
            'Use Mark now or M during a recording. You can also tap a syllable you just sang. After stopping, pick a timestamp to replay your voice around that moment. Remove marks in lesson notes.',
            '録音中に「ここを記録」かMキーを押します。歌ったばかりの音節も押せます。停止後、記録した時刻を押すとその前後の自分の声を繰り返し聴けます。レッスンノートでマークを削除できます。',
          )}
        </p>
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
        <p>
          {ui('스페이스바는 재생과 정지, 좌우 방향키는 2초 이동, Esc는 창 닫기와 꽉 찬 화면 해제입니다.')}
        </p>
      </details>
      <details className="menu-section">
        <summary>
          <Headphones />
          {ui('발성 테크닉은 추정입니다')}
        </summary>
        <p>
          {ui(
            '트왱과 벨팅, 비브라토처럼 한 목소리에서 함께 검출한 특징은 나란히 표시합니다. 클린·언클린은 EMVD, 벨팅·브레시는 Vibrato v2.2와 음색 보조 모델, 트왱은 주파수 분포와 주기성, 공명 위치, 비브라토는 음높이 변화를 참고합니다. 잡음·모음·마이크·반주에 따라 결과가 달라집니다. 예시는 합성 가이드와 보컬입니다.',
          )}
        </p>
      </details>
      <details className="menu-section">
        <summary>
          <BookOpen />
          {ui('레슨에 활용하기')}
        </summary>
        <p>
          {ui(
            '수강생 프로필에서 같은 구절을 두 번 녹음하세요. 두 번째에는 숨을 쉬는 위치를 바꿔 보세요. 레슨 기록에서 첫 녹음 옆의 ‘비교’를 누르고, 가사의 흐름과 끝음의 길이가 어떻게 달라졌는지 레슨 노트에 남기세요.',
          )}
        </p>
        <p>
          {ui('처리는 기기에서 이루어집니다. 기기 데이터를 지우기 전에 중요한 녹음과 기록은 내보내세요.')}
        </p>
      </details>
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
import { ShapeLesson } from './ShapeLesson.tsx'
export const views = {
  shape: ShapeLesson,
  import: Import,
  background: BackgroundPicker,
  lyrics: Lyrics,
  training: Training,
  records: Records,
  library: SongLibrary,
  mixer: Mixer,
  accompany: LiveBacking,
  settings: Settings,
  loop: Loop,
  profiles: Profiles,
  export: Export,
  help: Help,
  notes: Notes,
  tempo: Tempo,
}
