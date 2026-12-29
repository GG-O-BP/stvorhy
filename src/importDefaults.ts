import { guideMethods, type ImportMode, type LyricLanguage } from './audio/core.ts'
import {
  efforts,
  separatorNames,
  runpodGPUs,
  type RunpodGPU,
  type Effort,
  type SeparationModel,
} from './audio/separate.ts'

// Keep this device's import choices outside song and profile backups. Never
// store a file, URL, title, key, or an implicit switch to a paid provider.
const storage = 'stvorhy-import-v1'
export type ImportDefaults = {
  choice: ImportMode
  previous: Exclude<ImportMode, 'student'>
  model: SeparationModel
  effort?: Effort
  dereverb: boolean
  dereverbEffort: Effort
  runpod: boolean
  gpu: RunpodGPU
  dual: boolean
  sameBacking: boolean
  lyrics: boolean
  language: LyricLanguage
  youtube: boolean
  bedYoutube: boolean
}

function method(value: unknown): ImportDefaults['previous'] {
  return typeof value === 'string' && (value === 'bed' || Object.hasOwn(guideMethods, value))
    ? (value as ImportDefaults['previous'])
    : 'rmvpe'
}

export function readImportDefaults(): ImportDefaults {
  let saved: Partial<ImportDefaults> = {}
  try {
    saved = JSON.parse(localStorage.getItem(storage) ?? '{}') ?? {}
  } catch {
    // The picker still works when storage is blocked or corrupt.
  }
  const { choice, previous, model, effort, dereverbEffort, language, gpu } = saved
  const dual = saved.dual === true
  return {
    choice: choice === 'student' ? choice : method(choice),
    previous: method(previous),
    model: typeof model === 'string' && Object.hasOwn(separatorNames, model) ? model : 'neri',
    effort: typeof effort === 'string' && Object.hasOwn(efforts, effort) ? effort : undefined,
    dereverb: saved.dereverb === true,
    dereverbEffort:
      typeof dereverbEffort === 'string' && Object.hasOwn(efforts, dereverbEffort)
        ? dereverbEffort
        : 'highest',
    runpod: saved.runpod === true,
    gpu: typeof gpu === 'string' && Object.hasOwn(runpodGPUs, gpu) ? gpu : 'NVIDIA GeForce RTX 4090',
    dual,
    sameBacking: dual && choice !== 'student' && choice !== 'bed' && saved.sameBacking === true,
    lyrics: saved.lyrics === true,
    language: language === 'multi' ? language : 'ja',
    youtube: saved.youtube === true,
    bedYoutube: saved.bedYoutube === true,
  }
}

export function saveImportDefaults(options: ImportDefaults) {
  try {
    localStorage.setItem(storage, JSON.stringify(options))
  } catch {
    // Use the current selections for this dialog even in private browsing.
  }
}
