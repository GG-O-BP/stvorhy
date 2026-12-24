import { reading } from '../../audio/kana.ts'
import { aliases, originals } from './originals.ts'
import { examples as songs } from './stpr.ts'
import { compact, searchPath } from './searchPaths.ts'
import { initials } from '../tools/words.ts'
import { catalog, groups, words } from '../tools/catalog.ts'
import { activities, newTools, revised, type Requirement } from './registry.ts'

export { compact }
type Row = { id: string; group: number; text: string }
export const defaultTools: Row[] = [...catalog, ...newTools]
const related = new Map<string, string[]>()
for (const r of newTools)
  for (const ref of r.related) {
    const items = related.get(ref) ?? []
    items.push(r.id)
    related.set(ref, items)
  }
export const companions = (id: string) => newTools.find((x) => x.id === id)?.related ?? related.get(id) ?? []
const corpus = [...catalog, ...activities].map((row) => {
  const names = row.text.split('|').slice(0, 3)
  const terms = [
    row.id,
    row.text,
    words[row.id] ?? '',
    groups[row.group],
    row.id === 'JP' ? [aliases, ...originals.map(([jp, ko]) => jp + ' ' + ko)].join('|') : '',
  ].join('|')
  return {
    row,
    names: names.map(compact),
    terms: terms.split('|').map(compact),
    short: compact(initials(terms)),
  }
})
// Keep title matching scoped to the song chooser. A sound such as っ or
// general requests for a trainer should not select a song by accident.
export function requestedPhrase(search: string) {
  const query = compact(search)
  if (query.length < 2) return -1
  const scores = originals.map(([title, ko]) =>
    Math.max(
      ...[title, ...ko.split(' ')].map((name) => {
        const key = compact(name)
        return key === query
          ? 1000
          : query.includes(key)
            ? 100 + key.length
            : key.includes(query)
              ? query.length
              : 0
      }),
    ),
  )
  const best = Math.max(...scores)
  return best && scores.indexOf(best) === scores.lastIndexOf(best) ? scores.indexOf(best) : -1
}

// Only index the built-in excerpts. No user text, search history or recording
// is read. Keep both spellings for particles whose sung reading differs.
export const excerptTerms = songs.map(({ words }) => {
  const all = words.map(([text, kana, , spoken]) => reading({ t: 0, text, kana, spoken }))
  return [
    words.map(([text]) => text),
    words.map(([, kana]) => kana),
    all.map((x) => x.kana),
    all.map((x) => x.roman),
    all.map((x) => x.ko),
  ].map((line) => compact(line.join('')))
})

function excerptMatches(q: string) {
  if (q.length < 2 || (/^[a-z]+$/.test(q) && q.length < 4) || searchPath(q)) return []
  return excerptTerms.flatMap((line, index) => (line.some((x) => x.includes(q)) ? [index] : []))
}

// A sound search previews a suitable original before the user changes songs.
// Title matches still take precedence. Single kana are not title fragments.
const sounds = [
  { kind: 'stop', id: 287983, match: /^(?:っ|sokuon|geminate|closure)$|촉음|促音|smalltsu|っの練習/ },
  {
    kind: 'nasal',
    id: 270523,
    match: /^(?:ん|hatsuon|nasaln|비음|코소리)$|(?:받침|비음|발음)ん|하츠온|撥音|んの練習|moraicn/,
  },
  {
    kind: 'long',
    id: 270524,
    match: /^(?:ー|chouon|choon)$|장음|장모음|長音|長母音|longvowel|prolongedvowel/,
  },
  { kind: 'glide', id: 270531, match: /^(?:きゃ|きゅ|きょ|ゃ|ゅ|ょ|yoon|youon|glide)$|요음|拗音|smallkana/ },
] as const
export function suggestPhrase(search: string) {
  const q = compact(search)
  if (!q) return { index: -1 }
  const term = q
    .replace(/^(?:일본어|日本語の?|japanese)(?:발음)?/, '')
    .replace(/(?:연습|練習|발음|practice)$/, '')
  const sound = sounds.find((x) => x.match.test(q) || x.match.test(term))
  const title = requestedPhrase(search)
  if (title < 0 && !sound) {
    const matches = excerptMatches(q)
    if (matches.length === 1) return { index: matches[0] }
    if (matches.length > 1) return { index: -1, choices: matches }
  }
  return {
    index: title >= 0 ? title : sound ? originals.findIndex((x) => x[2] === sound.id) : -1,
    kind: sound?.kind,
  }
}

// Direct names beat broad symptom phrases such as ‘offline’ in the
// title of a different tool. Use the same priority for the Enter key.
const exactNames = new Map(corpus.flatMap((x) => x.names.map((name) => [name, x.row] as const)))
export type Symptom = {
  regex: RegExp
  id: string
  issue?: 'pitch' | 'rhythm' | 'hold'
  label: string
  need: Requirement
  next: string
}
const problems: Symptom[] = [
  {
    regex:
      /처지|처져|처짐|처집|쳐져|쳐지|쳐짐|쳐집|늘어져|음이낮|음정이?낮|플랫|음정이?떨어|음이떨어|음이내려|소리낮|고음이안|flatpitch|notesgoflat|音程が低|音が下が/,
    id: 'B01',
    issue: 'pitch',
    need: 'voice',
    label: '음이 낮아져요|Notes go flat|音が低くなる',
    next: '같은 음에서 반복되는 편차 듣기|Listen to repeated deviations|同じ音のずれを聴く',
  },
  {
    regex:
      /처지|처져|처짐|처집|쳐져|쳐지|쳐짐|쳐집|늘어져|(?:박자|리듬).*(?:밀|늦|놓|안맞|못맞)|박치|느려져|타이밍|빨라져|리듬이안|latebeat|beatsdrift|りずむが遅|走って|拍が遅|拍がずれ/,
    id: 'N077',
    issue: 'rhythm',
    need: 'voice',
    label: '박자가 늦거나 빨라져요|Beats drift|拍がずれる',
    next: '첫 진입과 이후 박자 비교|Compare entry and later beats|入りと後の拍を比較',
  },
  {
    regex: /삑사리|음이튐|뒤집|갈라|음이안잡|끊겨|안잡혀|voicecrack|pitchjumps|声が裏返/,
    id: 'N064',
    issue: 'hold',
    need: 'voice',
    label: '음이 튀거나 끊겨요|Pitch jumps or drops out|音が飛ぶ',
    next: '원음과 검출 후보를 대조하기|Check the recording and pitch candidates|録音と検出候補を照合',
  },
  {
    regex: /가사.*(까먹|잊|틀|못외|외우|외워|암기|기억)|가살까먹|가사를몰|forgetlyrics|歌詞.*(?:忘|覚え)/,
    id: 'N034',
    need: 'lyrics',
    label: '가사를 자꾸 잊어요|I forget the words|歌詞を忘れる',
    next: '일부 모라를 가리고 부르기|Sing with hidden morae|モーラを隠して歌う',
  },
  {
    regex: /내키|내음역|키추천|몇키|키가높|어떤키|mykey|自分のきー|歌いやすいきー/,
    id: 'N025',
    need: 'guide',
    label: '나에게 맞는 키|Find my key|自分に合うキー',
    next: '편한 최저음과 최고음 입력|Set comfortable low and high notes|楽な最低音と最高音を設定',
  },
  {
    regex: /일본어|일어발음|일본노래|후리가나|한글독음|한자읽|무성화|ふりがな|日本語|japanese|제이팝/,
    id: 'JP',
    need: 'any',
    label: '일본어를 읽고 따라 불러요|Read and sing Japanese|日本語を読んで歌う',
    next: '가나·독음과 모라 열기|Open readings and morae|読みとモーラを見る',
  },
  {
    regex: /빠른가사|혀.*꼬|입.*안따라|보카로|속사포|가사가빨|早口|fastlyrics/,
    id: 'N042',
    need: 'lyrics',
    label: '빠른 말이 꼬여요|Fast lyrics trip me up|早口が苦手',
    next: '초당 모라 수로 속도 정하기|Set a mora rate|モーラ速度を設定',
  },
  {
    regex: /가이드없이|무가이드|반주만으로|가이드끄|がいどなし/,
    id: 'N017',
    need: 'voice',
    label: '도움 없이 부르고 싶어요|Sing independently|自力で歌う',
    next: '가이드 없는 테이크와 비교|Compare with unaided take|ガイドなしで比較',
  },
  {
    regex: /고음.*힘|고음부담|목이힘|높은음이힘|高音が大変/,
    id: 'N024',
    need: 'guide',
    label: '고음이 부담돼요|Demanding high notes|高音の負担',
    next: '높은 음이 머무는 시간 보기|Check time in upper range|高音の長さを見る',
  },
  {
    regex: /숨.*(모자|부족|차|딸|짧|가빠|가쁘)|호흡이안|息が続/,
    id: 'N060',
    need: 'lyrics',
    label: '숨이 모자라요|Running out of breath|息が足りない',
    next: '숨표 양옆의 말 길이 듣기|Compare either side of a breath|息の前後を聴く',
  },
  {
    regex: /음정.*흔|음.*떨|목소리.*떨|피치.*흔|声が揺/,
    id: 'N045',
    need: 'voice',
    label: '소리가 흔들려요|Unsteady pitch|声の揺れ',
    next: '느린 밀림과 떨림 나눠 듣기|Separate drift and vibration|ずれと揺れを分ける',
  },
  {
    regex: /오프라인|비행기모드|인터넷없이|offline|おふらいん/,
    id: 'N128',
    need: 'any',
    label: '인터넷 없이 연습해요|Practice offline|オフラインで練習',
    next: '기기에서 자료 열어 보기|Test local files|端末内の素材を確認',
  },
  {
    regex: /녹음.*사라|복구|날아갔|잃어버/,
    id: 'L03',
    need: 'any',
    label: '녹음을 되찾고 싶어요|Recover a recording|録音を復旧',
    next: '기기에 남은 임시 녹음 확인|Check temporary recordings|一時録音を確認',
  },
]
export function symptoms(query: string) {
  const q = compact(query)
  if (exactNames.has(q)) return []
  const jamo = q.length > 1 && /^[ᄀ-ᄒ]+$/.test(q)
  return problems.filter((x) => x.regex.test(q) || (jamo && shortcuts.get(q) === x.id))
}
const shortcuts = new Map(
  ['삑사리', '가사 까먹음', '박자 밀림', '내 키', '일본어', '고음 부담', '숨 부족', '가이드 없이'].map(
    (word) => {
      const id = problems.find((p) => p.regex.test(compact(word)))?.id
      return [compact(initials(word)), id]
    },
  ),
)
export function taskFor(search: string) {
  const q = compact(search)
  if (!q || exactNames.has(q) || symptoms(q).length) return
  return searchPath(q)
}
export function discover(query: string, group = -1): Row[] {
  const q = compact(query)
  if (!q) return defaultTools.filter((x) => group < 0 || group === x.group)
  const exact = corpus.find((x) => x.row.id.toLowerCase() === q)
  if (exact) return [exact.row]
  const named = exactNames.get(q)
  if (named && (group < 0 || named.group === group)) return [named]
  const keys = query.trim().split(/\s+/).map(compact).filter(Boolean)
  const direct = symptoms(q)
  const phrase = suggestPhrase(q)
  const path = direct.length ? undefined : searchPath(q)
  // A single small kana or length mark is present incidentally in many
  // translated labels. Show pronunciation tools for these exact searches.
  const shortMora = q.length === 1 && !!phrase.kind
  const matches = corpus
    .flatMap(({ row, names, terms, short }) => {
      if (group >= 0 && row.group !== group) return []
      if (shortMora && !['JP', 'N033', 'N041', 'F01', 'N042', 'N142'].includes(row.id)) return []
      const i = direct.findIndex((d) => d.id === row.id)
      const suggested = path?.tools.indexOf(row.id) ?? -1
      const has = (s: string) => terms.some((x) => x.includes(s))
      const rank =
        suggested >= 0
          ? suggested
          : row.id === 'JP' && (phrase.index >= 0 || phrase.choices) && direct.length === 0
            ? -1
            : shortMora
              ? 20
              : i >= 0
                ? i
                : names.includes(q)
                  ? 20
                  : names.some((n) => n.includes(q))
                    ? 30
                    : has(q)
                      ? 40
                      : keys.every(has)
                        ? 50
                        : q.length >= 2 && short.includes(q)
                          ? 60
                          : 100
      return rank === 100 ? [] : [{ rank, row }]
    })
    .sort((a, b) => a.rank - b.rank)
  const seen = new Set<string>()
  return matches.flatMap(({ row }) => {
    const key = revised[row.id] ?? row.id
    if (seen.has(key)) return []
    seen.add(key)
    return [row]
  })
}
export const examples = [
  '삑사리|Voice crack|声が裏返る',
  '가사 까먹음|Forget lyrics|歌詞を忘れる',
  '박자 밀림|Late beat|リズムが遅れる',
  '내 키|My key|自分のキー',
]
