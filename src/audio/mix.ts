import { SR, clamp, type Song } from './core.ts'
export async function stretch(
  x: Float32Array,
  tempo: number,
  semitones: number,
  track: 'guide' | 'backing' = 'guide',
  progress?: (fraction: number) => void,
) {
  // The backing combines practice speed with a 70–130% file correction.
  const valid =
    track === 'backing'
      ? tempo >= 0.35 && tempo <= 1.5 * 1.3 && Math.abs(semitones) <= 12.5
      : tempo >= 0.5 && tempo <= 1.5 && Math.abs(semitones) <= 12
  if (!valid) throw Error('재생 속도와 키를 확인하세요.')
  if (tempo === 1 && semitones === 0) {
    progress?.(1)
    return x
  }
  const { renderTrack } = await import('./stretch.ts')
  return renderTrack(x, tempo, semitones, track === 'guide', progress)
}

export function mix(
  input: Float32Array,
  bed: Float32Array | undefined,
  start: number,
  voiceGain: number,
  bedGain: number,
  guide?: { samples: Float32Array; start: number; gain: number },
) {
  const result = new Float32Array(input.length)
  let peak = 1
  const offset = Math.round(start * SR)
  const guideOffset = Math.round((guide?.start ?? 0) * SR)
  const bedFrom = Math.max(0, -offset)
  const bedEnd = bed && bedGain ? bed.length - offset : 0
  const guideFrom = Math.max(0, -guideOffset)
  const guideEnd = guide?.gain ? guide.samples.length - guideOffset : 0
  for (let i = 0; i < input.length; i++) {
    let sample = input[i] * voiceGain
    if (bed && i >= bedFrom && i < bedEnd) sample += bed[i + offset] * bedGain
    // Keep the original Float32 rounding between the two additions.
    if (guide && i >= guideFrom && i < guideEnd)
      sample = Math.fround(sample) + guide.samples[i + guideOffset] * guide.gain
    result[i] = sample
    peak = Math.max(peak, Math.abs(result[i]))
  }
  if (peak > 1) for (let i = 0; i < result.length; i++) result[i] /= peak
  return result
}
// Align both sources to the take in song time, as in Studio.schedule.
// A positive mixer offset delays the backing.
export function takeMix(
  { student, guide, backing }: Pick<Song, 'student' | 'guide' | 'backing'>,
  levels: Record<'student' | 'guide' | 'backing', number>,
  offset: number,
) {
  if (!student?.samples.length) throw Error('내보낼 녹음이 없습니다.')
  return mix(
    student.samples,
    backing,
    student.start - offset,
    levels.student,
    levels.backing,
    guide && { samples: guide.samples, start: student.start - guide.start, gain: levels.guide },
  )
}

function header(v: DataView, length: number) {
  if (length > (0xffffffff - 36) / 2) throw RangeError('WAV')
  const word = (i: number, s: string) => {
    for (let j = 0; j < s.length; j++) v.setUint8(i + j, s.charCodeAt(j))
  }
  word(0, 'RIFF')
  v.setUint32(4, 36 + 2 * length, true)
  word(8, 'WAVEfmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, SR, true)
  v.setUint32(28, 2 * SR, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  word(36, 'data')
  v.setUint32(40, 2 * length, true)
}

function encode(v: DataView, start: number, samples: Float32Array) {
  for (let i = 0; i < samples.length; i++)
    v.setInt16(start + 2 * i, Math.round(clamp(samples[i], -1, 1) * 32767), true)
}

export function wave(samples: Float32Array) {
  const bytes = new Uint8Array(44 + samples.length * 2)
  const v = new DataView(bytes.buffer)
  header(v, samples.length)
  encode(v, 44, samples)
  return bytes
}

// The consumer acknowledges each block before its storage is reused.
export async function writeWave(
  samples: Float32Array,
  limit: number,
  write: (data: Uint8Array<ArrayBuffer>) => Promise<void>,
) {
  if (limit < 44 || !Number.isInteger(limit)) throw RangeError('WAV')
  const bytes = new Uint8Array(Math.min(44 + samples.length * 2, limit))
  const v = new DataView(bytes.buffer)
  header(v, samples.length)
  let offset = 44,
    first = 0
  do {
    const stop = Math.min(first + Math.floor((bytes.length - offset) / 2), samples.length)
    encode(v, offset, samples.subarray(first, stop))
    await write(bytes.subarray(0, offset + (stop - first) * 2))
    offset = 0
    first = stop
  } while (first < samples.length)
}
