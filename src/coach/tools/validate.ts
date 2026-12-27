import { validSample } from '../next/voiceFocus.ts'
import { checkScore, type Sheet } from '../score.ts'
import { clipOK, readSpec } from '../next/shortLesson.ts'
import { validMusic, type PartMusic } from '../next/attendance.ts'
import { validDamaged, type Damaged } from '../next/recovered.ts'
import type { Criteria, InputSetup } from '../criteria.ts'
import type { Segment, Song } from '../../audio/core.ts'
import type { Book, Setting } from '../book.ts'
import type { Duet } from './duet.ts'

const num = Number.isFinite
const string = (v: unknown) => typeof v === 'string'
const optional = (v: unknown) => v == null || string(v)
const switchValue = (v: unknown) => v == null || typeof v === 'boolean'
import { supportedTool as key } from '../next/registry.ts'
type RangeCheck = (v: Segment) => boolean
export function validCriteria(c: Criteria, range: RangeCheck) {
  return (
    !!c &&
    ['pitch', 'rhythm', 'both'].includes(c.mode) &&
    [c.cents, c.entry, c.length].every((x) => num(x) && x >= 0 && x <= 3000) &&
    (c.drill == null || Number.isInteger(c.drill)) &&
    (!c.vibrato || range(c.vibrato)) &&
    (c.expression == null ||
      (Array.isArray(c.expression) &&
        c.expression.every((e) => e && range(e.range) && ['rise', 'fall', 'turn'].includes(e.type))))
  )
}
export function validSetup(v: InputSetup) {
  return (
    v &&
    typeof v === 'object' &&
    optional(v.channel) &&
    [v.path, v.output, v.room].every(optional) &&
    switchValue(v.direct) &&
    [v.previousLatency, v.previousCheck].every((n) => n == null || num(n)) &&
    (v.effects == null ||
      (string(v.effects.name) &&
        typeof v.effects.enabled === 'boolean' &&
        ['mix', 'left', 'right'].includes(v.effects.mode))) &&
    [v.distance, v.gain, v.noise, v.checkedAt, v.rate].every((x) => x == null || num(x)) &&
    [v.agc, v.echo, v.noiseSuppression].every(switchValue)
  )
}
export function validBatch(
  v: unknown,
  range: RangeCheck,
): v is {
  ids: string[]
  range: Segment
  n: number
  low: number
  high: number
  gate: number
  version: string
  omit: string
} {
  const c = v as Record<string, unknown>
  return (
    !!c &&
    c.version === 'region/1' &&
    [2048, 4096, 8192].includes(Number(c.n)) &&
    num(c.n) &&
    [c.low, c.high, c.gate].every(num) &&
    Number(c.low) >= 0 &&
    Number(c.high) > Number(c.low) &&
    Number(c.high) <= 22050 &&
    string(c.omit) &&
    Array.isArray(c.ids) &&
    c.ids.every(string) &&
    range(c.range as Segment)
  )
}
export function validTools(
  b: Book,
  range: RangeCheck,
  ids: Set<string>,
  backup: boolean,
  media: [string, unknown][],
  validSong: (s: Song) => boolean,
) {
  if (
    (b.solfege != null && (!Number.isInteger(b.solfege) || b.solfege < 0 || b.solfege > 2)) ||
    (b.tonic != null && (!num(b.tonic) || b.tonic < 21 || b.tonic > 108)) ||
    !optional(b.progression)
  )
    return false
  if (
    b.criteria &&
    (typeof b.criteria !== 'object' || !Object.values(b.criteria).every((v) => validCriteria(v, range)))
  )
    return false
  if (b.favorites && (!Array.isArray(b.favorites) || !b.favorites.every((v) => string(v) && key(v))))
    return false
  if (b.inputSetup && !validSetup(b.inputSetup)) return false
  if (!backup && (b.entries?.length || media.length)) return false
  if (!Array.isArray(media) || !Array.isArray(b.entries ?? [])) return false
  const table = new Map(media)
  if (table.size !== media.length) return false
  const logs = new Set<string>()
  for (const e of b.entries ?? []) {
    if (
      !e ||
      !key(e.tool) ||
      !string(e.id) ||
      logs.has(e.id) ||
      !optional(e.tag) ||
      !string(e.text) ||
      ![e.at, e.key, e.tempo].every(num) ||
      ![e.value, e.due].every((v) => v == null || num(v)) ||
      !range(e.range) ||
      ![e.source, e.take, e.author, e.media, e.link, e.data].every(optional) ||
      !switchValue(e.done) ||
      (e.take && !ids.has(e.take)) ||
      (e.values != null && (!Array.isArray(e.values) || !e.values.every(num)))
    )
      return false
    if (e.tool === 'E01' && e.values && e.values.length < 3) return false
    logs.add(e.id)
    if (e.tool === 'E06' && e.data) {
      try {
        if (!validBatch(JSON.parse(e.data), range)) return false
      } catch {
        return false
      }
    }
    if (e.media) {
      if (!/^[a-f0-9-]{36}$/i.test(e.media) || !table.has(e.media)) return false
      const data = table.get(e.media)
      table.delete(e.media)
      switch (e.tool) {
        case 'CV':
          if (e.tag !== 'reference' || !e.link || !validSample(data)) return false
          break
        case 'N127':
          if (!validDamaged(data as Damaged)) return false
          break
        case 'N126': {
          const v = data as import('../next/roomSound.ts').RoomSample
          if (
            !v ||
            ![v.quiet, v.tone].every(
              (x) => x instanceof Float32Array && x.length >= 22050 && x.length <= 44100 * 5,
            )
          )
            return false
          break
        }
        case 'N122':
          if (!(
            data instanceof Blob &&
            data.type === 'application/octet-stream' &&
            data.size <= 512 * 1024 * 1024
          ))
            return false
          break
        case 'I07':
        case 'I08':
        case 'K07':
          if (!(data instanceof Blob && data.type.startsWith('video/'))) return false
          break
        case 'H02':
        case 'H03':
          if (!(data instanceof Float32Array)) return false
          break
        case 'N143':
          if (!['instructor', 'received'].includes(e.tag) || !readSpec(e.data) || !clipOK(data)) return false
          break
        case 'N139':
          if (e.tag !== 'music' || !validMusic(data as PartMusic)) return false
          break
        case 'N103':
          try {
            checkScore(data as Sheet)
          } catch {
            return false
          }
          break
        case 'N109':
        case 'N102':
        case 'H08': {
          const v = data as { song: Song; setting: Setting }
          if (
            !v ||
            !validSong(v.song) ||
            v.song.student ||
            !v.setting ||
            !range(v.setting.range) ||
            ![v.setting.bpm, v.setting.tempo, v.setting.key].every(num)
          )
            return false
          break
        }
        case 'I01': {
          const v = data as Duet
          if (
            !v ||
            !Array.isArray(v.channels) ||
            v.channels.length !== 2 ||
            !v.channels.every((x) => x instanceof Float32Array) ||
            !Array.isArray(v.warnings) ||
            !v.warnings.every(range) ||
            !v.alignment ||
            ![v.alignment.span, v.alignment.count].every(num)
          )
            return false
          break
        }
        default:
          return false
      }
    }
  }
  return table.size === 0
}
