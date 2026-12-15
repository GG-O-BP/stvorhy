import { checkScore, type Sheet } from './score.ts'

// Each row corresponds to the notated syllable, including the sung schwa in "pleure".
// Plain recital and a sung text often divide the same words differently.
export const poems = [
  {
    id: 'erl',
    name: 'Erlkönig',
    locale: 'de',
    author: 'Goethe · Schubert',
    work: 'lc29062370',
    length: 9,
    reader: 'Gesine · LibriVox',
    artist: 'Ernestine Schumann-Heink · 1913',
    video: '-BX6Bk8pW8U',
    coach: 'Anna · 독일어 발음 수업',
    text: 'Wer reitet so spät durch Nacht und Wind?',
    meaning: '누가 이리 늦게 밤과 바람을 뚫고 말을 달리는가?',
    ipa: 'veːɐ̯ ˈʁaɪ̯tət zoː ʃpɛːt dʊʁç naxt ʊnt vɪnt',
    sung: ['veːɐ̯', 'ʁaɪ̯', 'tət', 'zoː', 'ʃpɛːt', 'dʊʁç', 'naxt', 'ʊnt', 'vɪnt'],
    lyrics: ['Wer', 'rei', 'tet', 'so', 'spät', 'durch', 'Nacht', 'und', 'Wind'],
    midi: [69, 70, 69, 67, 69, 69, 70, 67, 74],
    groups: ['누가', '말을', '달리나', '이리', '늦게', '뚫고', '밤', '그리고', '바람'],
    tip: 'durch 끝의 [ç]와 Nacht의 [x]를 구분하세요. Wind의 끝은 [t]로 닫힙니다.',
  },
  {
    id: 'pluie',
    name: 'Il pleure dans mon cœur',
    locale: 'fr',
    author: 'Verlaine · Debussy',
    work: 'lc5060918',
    length: 6,
    reader: 'Laura Dussard · Thalie Envolée',
    artist: 'Xiaobo Su · Giorgi Latsabidze · 2010',
    video: 'oAd4dsve1g4',
    coach: 'SingersBabel · 같은 시의 포레 가곡 발음 안내',
    text: 'Il pleure dans mon cœur',
    meaning: '내 마음속에 눈물이 내린다.',
    ipa: 'il plœʁ dɑ̃ mɔ̃ kœʁ',
    sung: ['il', 'plœ', 'ʁə', 'dɑ̃', 'mɔ̃', 'kœʁ'],
    lyrics: ['Il', 'pleu', 're', 'dans', 'mon', 'cœur'],
    midi: [68, 71, 68, 68, 68, 71],
    groups: ['비인칭', '눈물이', '내린다', '안에', '나의', '마음'],
    tip: '낭독의 pleure와 악보의 두 음절 pleu-re를 비교하세요. 두 번째 음에 짧은 [ə]가 놓입니다.',
  },
]
export function opening(sheet: Sheet, count: number) {
  const line = sheet.parts[sheet.selected].notes
  if (line.length < count || sheet.selected !== 0) throw Error('첫 성악 구절을 찾지 못했습니다.')
  const first = line[0].start,
    last = line[count - 1].end
  const bar = (sheet.meter[0] * 4) / sheet.meter[1]
  const offset = Math.floor((first + 1e-6) / bar) * bar
  const parts = sheet.parts
    .map((part, k) => ({
      ...part,
      name: k ? '피아노 ' + k : '성악',
      notes: part.notes
        .filter((n) => n.end - offset > 1e-6 && n.start < last - 1e-6)
        .map((n) => ({ ...n, start: Math.max(0, n.start - offset), end: Math.min(last, n.end) - offset })),
    }))
    .filter((p) => p.notes.length)
  return checkScore({
    ...sheet,
    parts,
    tempo: [{ at: 0, bpm: sheet.tempo.filter((t) => t.at <= offset).at(-1)!.bpm }],
    title: sheet.title + ' · 첫 구절',
  })
}
