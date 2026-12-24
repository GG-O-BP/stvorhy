import { supportedTool } from './registry.ts'
import { originals } from './originals.ts'

// The offline guide sends only a catalogue number, never a typed query or a file.
// A fragment can prefill a search on initial load. It cannot start an exercise.
export function guideSearch(fragment: string): string | undefined {
  if (!fragment.startsWith('#find=') || fragment.length > 15) return
  const id = fragment.slice(6)
  if (supportedTool(id)) return id
  return originals.find(([, , number]) => id === 'JP-' + number)?.[0]
}
