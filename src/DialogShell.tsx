import { useLayoutEffect, useRef } from 'react'
import {
  Ear,
  AudioLines,
  FileMusic,
  Film,
  Captions,
  Library,
  FolderOpen,
  Dumbbell,
  SlidersVertical,
  Settings as Cog,
  Repeat2,
  Users,
  Download,
  CircleHelp,
  NotebookPen,
  Gauge,
  Music2,
  ChevronLeft,
  Square,
  X,
} from 'lucide-react'
import { ui, term, profileName, noticeText } from './i18n/index.ts'
import { tr } from './coach/tools/catalog.ts'
import { songTitle } from './i18n/display.ts'
import { savedTakeNotice, type Studio, type Modal } from './studio.ts'
import { hidesSource } from './coach/next/registry.ts'
import { Workspace } from './coach/Workspace.tsx'
import { deferred } from './deferred.tsx'

const menus = deferred(() => import('./dialogs.tsx'))
export const prepareDialogs = menus.prepare

const titles: Record<NonNullable<Modal>, string> = {
  coach: '연습과 레슨',
  import: '곡 불러오기',
  background: '피치 그래프 배경',
  lyrics: '가이드 한글 발음',
  records: '레슨 기록',
  library: '곡 보관함',
  training: '트레이닝',
  shape: '강약 바꾸고 가려 듣기',
  mixer: '트랙 믹서',
  accompany: '실시간 반주',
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
  background: Film,
  lyrics: Captions,
  records: Library,
  library: FolderOpen,
  training: Dumbbell,
  shape: Ear,
  mixer: SlidersVertical,
  accompany: Music2,
  settings: Cog,
  loop: Repeat2,
  profiles: Users,
  export: Download,
  help: CircleHelp,
  notes: NotebookPen,
  tempo: Gauge,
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
    if (s.modal) {
      const target =
        s.modal === 'coach'
          ? body.current?.querySelector<HTMLElement>('.tool-space [data-initial-focus], .tool-title h3')
          : undefined
      ;(target ?? dialog.current?.querySelector('button'))?.focus({ preventScroll: true })
    }
  }, [s.modal])
  const menu = s.modal
  // The first tap on Retry must land in the same place before and after
  // the transient save notice, including WebViews caching accessibility bounds.
  const saved = menu === 'coach' && s.toast === savedTakeNotice
  const hiddenSource = menu === 'shape' || (menu === 'coach' && hidesSource(s.coach.tool))
  const Icon = s.modal && symbols[s.modal]
  const back = () => s.open(s.parentMenu)
  return (
    <dialog
      ref={dialog}
      aria-labelledby="dialog-title"
      data-menu={s.modal}
      data-hidden-source={hiddenSource || undefined}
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
          <div className="dialog-heading">
            {!hiddenSource && (
              <small>
                {profileName(s.prefs.profile)}　/　{songTitle(s.song)}
              </small>
            )}
            <div className="dialog-caption">
              <h2 id="dialog-title">
                {s.modal === 'shape'
                  ? tr('음높이와 강약', 'Pitch and dynamics', '音高と強弱')
                  : s.modal && term(titles[s.modal])}
              </h2>
              {saved && (
                <span className="take-saved" role="status">
                  {noticeText(savedTakeNotice)}
                </span>
              )}
            </div>
            {s.modal && s.toast && !saved && (
              <div className="inline-message" role="status">
                {noticeText(s.toast)}
              </div>
            )}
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
        <div className={s.modal === 'import' ? 'import-layout' : 'dialog-body'} ref={body}>
          {menu === 'coach' ? (
            <Workspace s={s} />
          ) : (
            menu && (
              <menus.Content>
                {({ views }) => {
                  const View = views[menu]
                  return <View s={s} />
                }}
              </menus.Content>
            )
          )}
        </div>
      </div>
    </dialog>
  )
}
