import { Assign } from '../tools/Lessons.tsx'
import { deferred } from '../../deferred.tsx'
import type { ToolProps } from '../tools/shared.tsx'
import { Materials, SearchHelp } from './Discovery.tsx'

type View = (p: ToolProps) => React.ReactNode
export function bundle(load: () => Promise<{ default: View }>): View {
  const series = deferred(load)
  return function Route(p) {
    return <series.Content>{({ default: Panel }) => <Panel {...p} />}</series.Content>
  }
}
export const modules: Record<string, View> = { N123: SearchHelp, N124: Materials }
export function register(min: number, max: number, view: View) {
  for (let i = min; i <= max; i++) modules['N' + String(i).padStart(3, '0')] = view
}
modules.N115 = Assign
modules.JP = bundle(() => import('./Japanese.tsx'))
modules.CV = bundle(() => import('./CharacterVoice.tsx'))
const lyricLab = bundle(() => import('./LyricsLab.tsx'))
register(33, 42, lyricLab)
modules.N142 = lyricLab
register(
  53,
  60,
  bundle(() => import('./Warmup.tsx')),
)
const instruments = bundle(() => import('./Instruments.tsx'))
register(61, 62, instruments)
modules.N072 = instruments
register(
  86,
  92,
  bundle(() => import('./Production.tsx')),
)
register(
  83,
  85,
  bundle(() => import('./Blind.tsx')),
)
register(
  73,
  82,
  bundle(() => import('./Musical.tsx')),
)
register(
  63,
  71,
  bundle(() => import('./Analyze.tsx')),
)
register(
  23,
  32,
  bundle(() => import('./Repertoire.tsx')),
)
register(
  13,
  22,
  bundle(() => import('./Plan.tsx')),
)
register(
  43,
  52,
  bundle(() => import('./Expression.tsx')),
)
register(
  93,
  95,
  bundle(() => import('./Soundstage.tsx')),
)
register(
  96,
  97,
  bundle(() => import('./Align.tsx')),
)
register(
  98,
  99,
  bundle(() => import('./ScanScore.tsx')),
)
modules.N100 = bundle(() => import('./Wait.tsx'))
register(
  101,
  102,
  bundle(() => import('./Versions.tsx')),
)
register(
  103,
  104,
  bundle(() => import('./Auditions.tsx')),
)
modules.N116 = bundle(() => import('./Clips.tsx'))
register(
  105,
  106,
  bundle(() => import('./Choir.tsx')),
)
modules.N107 = bundle(() => import('./Exchange.tsx'))
modules.N108 = bundle(() => import('./Revisions.tsx'))
register(
  109,
  112,
  bundle(() => import('./Stage.tsx')),
)
const reviewTasks = bundle(() => import('./ReviewTasks.tsx'))
for (const id of ['N113', 'N114', 'N118', 'N122']) modules[id] = reviewTasks
modules.N117 = bundle(() => import('./Agreement.tsx'))
modules.N121 = bundle(() => import('./Portfolio.tsx'))
modules.N119 = bundle(() => import('./FollowUp.tsx'))
modules.N120 = bundle(() => import('./PollStart.tsx'))
const inputLab = bundle(() => import('./InputLab.tsx'))
for (const id of ['N125', 'N126', 'N136', 'N141']) modules[id] = inputLab
register(
  129,
  130,
  bundle(() => import('./Backups.tsx')),
)
modules.N131 = bundle(() => import('./HearResults.tsx'))
modules.N133 = bundle(() => import('./TempoHistory.tsx'))
modules.N134 = bundle(() => import('./SpokenIndex.tsx'))
const monitorPractice = bundle(() => import('./MonitorPractice.tsx'))
modules.N132 = modules.N135 = monitorPractice
register(
  137,
  138,
  bundle(() => import('./Classroom.tsx')),
)
modules.N139 = bundle(() => import('./Attendance.tsx'))
modules.N140 = bundle(() => import('./Swara.tsx'))
modules.N143 = bundle(() => import('./MiniLesson.tsx'))
modules.N144 = bundle(() => import('./DrawNote.tsx'))
modules.N128 = bundle(() => import('./Offline.tsx'))
modules.N127 = bundle(() => import('./Interrupted.tsx'))
