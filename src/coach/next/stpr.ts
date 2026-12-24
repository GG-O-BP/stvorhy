import { originals } from './originals.ts'
export type JapaneseExample = {
  name: string
  bpm: number
  beats: number
  melody: number[]
  words: [string, string, string, string?][]
  focus: string
  writer: string
  citation: string
}
// Short text quotations for analysis, one per song. Source numbers refer
// to the individual 歌ネット pages. These exercises use independent scales,
// training tempi and spacing, not the recording or its melody.
const material: Record<
  (typeof originals)[number][2],
  [string, string, number, number, JapaneseExample['words']]
> = {
  '270523': [
    'HoneyWorks',
    '비음 ん|Nasal n|撥音',
    96,
    0.5,
    [
      ['僕だけの', 'ぼくだけの', '나만의'],
      ['プリンセス', 'ぷりんせす', '공주'],
    ],
  ],
  '270524': [
    '金崎真士',
    '장음 ー|Prolonged vowel|長音',
    112,
    0.5,
    [
      ['その', 'その', '그'],
      ['スピード', 'すぴーど', '속도'],
    ],
  ],
  '270531': [
    'HoneyWorks',
    '요음과 촉음|Glide and closure|拗音と促音',
    104,
    0.5,
    [
      ['ギュっと', 'ぎゅっと', '꼭'],
      ['抱きしめる', 'だきしめる', '끌어안아'],
    ],
  ],
  '270542': [
    'Naohisa Taniguchi',
    '장음과 ん|Long vowel & n|長音と撥音',
    92,
    0.75,
    [
      ['どうして', 'どうして', '어째서', 'どーして'],
      ['そんなに', 'そんなに', '그렇게'],
    ],
  ],
  '280230': [
    'ナユタン星人',
    '빠른 반복|Fast repetition|反復',
    136,
    0.5,
    [
      ['ギンギラ', 'ぎんぎら', '번쩍'],
      ['ギンギラ', 'ぎんぎら', '번쩍'],
    ],
  ],
  '280231': [
    'ナユタン星人',
    '빠른 가사|Rapid morae|早口',
    154,
    0.5,
    [
      ['絶対的な', 'ぜったいてきな', '절대적인'],
      ['ドキドキ', 'どきどき', '두근거림'],
    ],
  ],
  '287333': [
    'ななもり。・TOKU',
    '촉음·요음·ん|Closure, glide, n|促音・拗音・撥音',
    100,
    0.75,
    [
      ['その', 'その', '그'],
      ['一瞬', 'いっしゅん', '순간'],
    ],
  ],
  '287337': [
    'TOKU・ななもり。',
    '이어 부르기|Connected vowels|レガート',
    92,
    0.75,
    [
      ['花火が', 'はなびが', '불꽃이'],
      ['夜を', 'よるを', '밤을', 'よるお'],
      ['照らした', 'てらした', '비췄어'],
    ],
  ],
  '287983': [
    'ナユタン星人',
    '촉음 っ|Closure|促音',
    96,
    0.75,
    [
      ['もっと', 'もっと', '더'],
      ['君に', 'きみに', '너에게'],
      ['恋したい', 'こいしたい', '반하고 싶어'],
    ],
  ],
  '303104': [
    'HoneyWorks',
    '연속 모음|Vowel sequence|母音の連続',
    76,
    1,
    [
      ['永遠の', 'えいえんの', '영원한'],
      ['幸せ', 'しあわせ', '행복'],
    ],
  ],
  '313650': [
    'HoneyWorks',
    '요음과 장음|Glide and length|拗音と長音',
    102,
    0.5,
    [
      ['チョコレート', 'ちょこれーと', '초콜릿을'],
      ['溶かして', 'とかして', '녹여'],
    ],
  ],
  '326640': [
    '2200',
    '조사 を|Particle を|助詞を',
    88,
    0.75,
    [
      ['手を', 'てを', '손을', 'てお'],
      ['つないで', 'つないで', '잡고'],
      ['歩こう', 'あるこう', '걷자', 'あるこー'],
    ],
  ],
}
export const examples: JapaneseExample[] = originals.map(([name, , id], i) => {
  const [writer, focus, bpm, beats, words] = material[id]
  const scales = [
    [0, 0, 2, 4, 5, 4, 2, 0, 0, 0, 2, 0],
    [0, 2, 4, 5, 7, 5, 4, 2, 0, 0, 0, 0],
    [0, 2, 0, 2, 4, 5, 4, 2, 4, 2, 0, 0],
  ]
  return {
    name,
    writer,
    focus,
    bpm,
    beats,
    words,
    melody: scales[i % scales.length],
    citation: 'https://www.uta-net.com/song/' + id + '/',
  }
})
