import type { ComponentProps } from 'react'
import {
  Save,
  Play,
  Square,
  ChevronRight,
  ChevronLeft,
  SlidersHorizontal,
  UserRound,
  Mic,
  FileMusic,
  FileDown,
  FolderInput,
  FolderPlus,
  Copy,
  History,
  Dumbbell,
  Circle,
  Trash2,
  FolderOpen,
  Check,
  Pencil,
  Plus,
  X,
  Layers2,
  Repeat2,
  RotateCcw,
  Undo2,
  ZoomIn,
} from 'lucide-react'

function FilesDown() {
  return (
    <FileDown viewBox="-2 0 25 27" aria-hidden="true">
      <path d="M0 6v17a3 3 0 0 0 3 3h13" />
    </FileDown>
  )
}

const symbols = {
  save: Save,
  play: Play,
  stop: Square,
  forward: ChevronRight,
  previous: ChevronLeft,
  settings: SlidersHorizontal,
  person: UserRound,
  mic: Mic,
  library: FolderOpen,
  import: FileMusic,
  importSong: FolderInput,
  saveSong: FileDown,
  saveLibrary: FilesDown,
  addToLibrary: FolderPlus,
  copy: Copy,
  history: History,
  training: Dumbbell,
  record: Circle,
  delete: Trash2,
  open: FolderOpen,
  accept: Check,
  edit: Pencil,
  add: Plus,
  cancel: X,
  compare: Layers2,
  repeat: Repeat2,
  reset: RotateCcw,
  undo: Undo2,
  zoom: ZoomIn,
}

// Native buttons keep form submission, disabled state and keyboard behaviour.
// Retain a localized name even where the same action occurs on every row.
export function Command({
  symbol,
  label,
  ...props
}: Omit<ComponentProps<'button'>, 'children'> & {
  symbol: keyof typeof symbols
  label: string
}) {
  const Icon = symbols[symbol]
  return (
    <button type="button" {...props} data-command={symbol} aria-label={label} title={label}>
      <Icon aria-hidden="true" />
    </button>
  )
}
