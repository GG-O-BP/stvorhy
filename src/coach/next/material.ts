import type { Cue } from '../../audio/core.ts'
import { fromRomaji, hiragana } from '../../audio/kana.ts'
import { midiSheet, xmlSheet } from '../score.ts'
import type { Studio } from '../../studio.ts'

// LRC stays backwards compatible. Optional columns are explicit learner
// annotations, never an inferred translation. A repeated time tag repeats
// the text, not references to the same mutable annotation.
export function timedLyrics(raw: string, duration: number) {
  const rows: Cue[] = []
  let shift = 0
  const offset = raw.match(/\[offset:\s*([+-]?\d+)\s*\]/i)
  if (offset) shift = Number(offset[1]) / 1000
  for (const line of raw.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const tags = Array.from(line.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g))
    if (!tags.length) continue
    const last = tags.at(-1)!
    const [original, pronunciation, meaning] = line
      .slice(last.index! + last[0].length)
      .trim()
      .split(/\s*(?:\t|\|)\s*/, 3)
    if (!original) continue
    for (const m of tags) {
      const t = Number(m[1]) * 60 + Number(m[2]) + shift
      const kana = pronunciation
        ? hiragana(/^[a-zāēīōū '’-]+$/i.test(pronunciation) ? fromRomaji(pronunciation) : pronunciation)
        : undefined
      rows.push(
        kana || meaning ? { t, text: kana || original, original, kana, meaning } : { t, text: original },
      )
    }
  }
  rows.sort((a, b) => a.t - b.t)
  if (
    !rows.length ||
    rows.length > 50000 ||
    rows.some((x, i) => !Number.isFinite(x.t) || x.t < 0 || x.t >= duration || x.t === rows[i - 1]?.t)
  )
    throw Error('곡 길이 안에 겹치지 않는 LRC 시점이 필요합니다.')
  return rows
}
export async function compressed(file: Blob) {
  const { unzipSync } = await import('fflate')
  let size = 0
  const files = unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter: (entry) => {
      if (!/\.(musicxml|xml)$/i.test(entry.name)) return false
      size += entry.originalSize
      if (size > 16 * 1024 * 1024) throw Error('압축을 풀면 악보가 너무 큽니다.')
      return true
    },
  })
  const text = new TextDecoder()
  const path = new DOMParser()
    .parseFromString(text.decode(files['META-INF/container.xml']), 'application/xml')
    .querySelector('rootfile')
    ?.getAttribute('full-path')
  if (!path || !Object.hasOwn(files, path)) throw Error('MXL 악보의 본문을 찾지 못했습니다.')
  return text.decode(files[path])
}
export async function scoreFile(f: File, bpm: number) {
  if (f.size > 32 * 1024 * 1024) throw Error('32MB 이하 파일을 선택하세요.')
  const ext = f.name.split('.').at(-1)?.toLowerCase()
  return ext === 'mid' || ext === 'midi'
    ? midiSheet(new Uint8Array(await f.arrayBuffer()), f.name)
    : xmlSheet(ext === 'mxl' ? await compressed(f) : await f.text(), f.name, bpm)
}
export async function attachFile(s: Studio, f: File, lyrics: boolean) {
  const song = s.song,
    c = s.coach,
    profile = c.profile
  if (f.size > 32 * 1024 * 1024) throw Error('32MB 이하 파일을 선택하세요.')
  const active = () => s.song === song && c.profile === profile && !s.liveOn && !s.stage && !s.waiting
  if (lyrics) {
    const cues = timedLyrics(await f.text(), s.duration)
    if (!active()) return
    c.lyricUndo = {
      source: song.uid,
      previous: { cues: song.lyrics?.cues ?? [], voice: song.student?.diction },
    }
    await s.updateLyrics({ language: 'ja', cues }, undefined, true)
  } else {
    const sheet = await scoreFile(f, s.prefs.bpm)
    if (!active()) return
    c.draft = sheet
    if (s.hasAudio) {
      song.sheet = sheet
      s.emit()
      if (s.library) await s.keepSong()
      if (active() && s.current) await s.save(true)
    }
  }
  return active()
}
