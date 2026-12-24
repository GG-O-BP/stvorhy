import { label, tr } from './catalog.ts'
import type { VowelReference } from './words.ts'

const names = {
  manual: '지정한 모음|Marked vowel|指定した母音',
  aligned: '가이드 모음 추정|Estimated guide vowel|ガイドの推定母音',
  beat: '연습 박자|Practice beat|練習の拍',
  marked: '지정한 모라|Marked mora|指定したモーラ',
  estimated: '인식한 모라|Detected mora|推定モーラ',
  lyric: '가사 시작|Lyric onset|歌詞の開始',
}
export function describeReference(reference: VowelReference) {
  return label(names[reference.source]) + ' ' + reference.at.toFixed(3) + ' s'
}
export function vowelDifference(reference?: VowelReference, delta?: number) {
  if (!reference || delta == null) return tr('시차 미확인', 'Timing unverified', '時差未確認')
  const time = describeReference(reference)
  if (!delta) return time + tr('와 일치', ' · on time', 'と一致')
  const amount = Math.abs(delta) + ' ms'
  return (
    time +
    (delta < 0
      ? tr('보다 ' + amount + ' 빠름', ' · ' + amount + ' early', 'より' + amount + '早い')
      : tr('보다 ' + amount + ' 늦음', ' · ' + amount + ' late', 'より' + amount + '遅い'))
  )
}
