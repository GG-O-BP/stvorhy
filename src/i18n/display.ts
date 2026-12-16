import { drills, drillIndex } from '../audio/exercises.ts'
import type { Song } from '../audio/core.ts'
import { locale, term, ui, type Language } from './index.ts'

export function songTitle(song: Pick<Song, 'kind' | 'uid' | 'name'>, lang: Language = locale) {
  const { name, uid = '', kind } = song
  if (lang === 'ko') return name
  if (kind === '자유 연습' && (name === kind || name === '말소리 연습')) return term(name, lang)
  const id = drillIndex(song)
  if (id >= 0 && drills[id].name === name) return term(name, lang)
  // Recognize generated titles by their stable source, never the title alone.
  // Preserve the editable part of a reading, chart or imported file verbatim.
  const translate = (part: string) => term(part, lang)
  if (uid.startsWith('VocalSet-1.2/'))
    return name.replace(/^(.+? · .+?) · (.+?) · (.+)$/, (_, singer, style, voice) =>
      [singer, style, voice].map(translate).join(' · '),
    )
  if (uid.startsWith('drone-'))
    return name.replace(/^(.+) · ([^·]+)$/, (_, mode, path) => translate(mode) + ' · ' + translate(path))
  if (uid.startsWith('ear-'))
    return name.replace(/^청음 · (.+)$/, (_, mode) => ui('청음 ·', lang) + ' ' + translate(mode))
  if (uid.startsWith('sight-')) return name.replace(/^시창/, translate).replace(/[가-힣]+$/, translate)
  if (uid.startsWith('pulse-')) return name.replace(/^변박 ·/, translate)
  if (uid.startsWith('interval-')) return name.replace(/^화음 속/, translate)
  if (uid.startsWith('groove-')) return name.replace(/^그루브 ·/, translate)
  if (uid.startsWith('group-')) return name.replace(/^나눠 부르기 ·/, translate)
  if (uid.startsWith('reading-')) return name.replace(/^[^·]+(?= · )/, translate)
  if (uid.startsWith('fleurs-'))
    return name.replace(/^(.+) · 낭독$/, (_, language) => translate(language) + ' ' + ui('· 낭독', lang))
  if (uid.startsWith('art-reading-')) return name.replace(/· 낭독$/, translate)
  if (uid.startsWith('art-song-')) return name.replace(/· 첫 구절|성악$/g, translate)
  if (kind === '가창 추종') return name.replace(/· 추종$/, translate)
  if (kind === '입력 점검') return translate(name)
  return name
}
export function takeTitle(item: { source?: string; title: string; kind?: string }) {
  const kind = item.kind ?? (item.source?.startsWith('exercise-') ? '트레이닝' : '')
  return songTitle({ kind, uid: item.source, name: item.title })
}
export function shiftText(key: number, backingKey = key, compact = false) {
  const signed = (n: number) => (n > 0 ? '+' + n : String(n))
  const shift = (v: number) => signed(v) + (locale === 'ko' ? '키' : locale === 'ja' ? '半音' : ' st')
  if (key === backingKey) return key ? shift(key) : ui('원키')
  return compact
    ? signed(key) + '/' + signed(backingKey)
    : ui('가이드') + ' ' + shift(key) + ' · ' + ui('반주') + ' ' + shift(backingKey)
}
