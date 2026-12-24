import { hiragana } from '../../audio/kana.ts'

// Share the vocabulary of the tool finder with the offline guide. A short
// request can offer a choice of existing tools without inventing another ID.
export const compact = (x: string) =>
  hiragana(x)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}ーっ]+/gu, '')

export type SearchPath = {
  queries: string[]
  heading: string
  tools: string[]
  shortcut?: 'record' | 'records' | 'choose'
}

function path(
  queries: string,
  heading: string,
  tools: string,
  shortcut?: SearchPath['shortcut'],
): SearchPath {
  return { queries: queries.split('|'), heading, tools: tools.split(' '), shortcut }
}

export const paths = [
  path(
    '분석|보컬 분석|보컬 분석기|보컬 분석 툴|보컬 분석 도구|목소리 분석|음성 분석|노래 분석|녹음 분석|가창 분석|보컬 체크|vocal analysis|voice analysis|singing analysis|analyze my voice|analyze my singing|ボーカル分析|歌声分析|声の分析|歌声を分析',
    '음정·박자·음색 중에서 고르세요|Choose pitch, timing or tone|音程・リズム・声質を選択',
    'N131 N077 N069',
    'choose',
  ),
  path(
    '음정|피치|음정 확인|음정 분석|피치 확인|피치 분석|음높이 분석|음정 체크|음정 검사|음정 교정|음정 연습|음정이 안 맞아요|피치가 안 맞아요|음이 안 맞아요|pitch analysis|pitch check|check my pitch|pitch practice|音程分析|音程チェック|音程が合わない|音程練習',
    '음높이 듣기와 확인|Hear and check pitch|音の高さを聴いて確認',
    'N131 A04 N001 N045',
  ),
  path(
    '박자|리듬|박자 확인|박자 분석|리듬 분석|박자 연습|리듬 연습|rhythm practice|rhythm check|timing practice|リズム練習|リズムチェック',
    '박자 확인과 연습|Check and practise timing|リズムの確認と練習',
    'N077 N078 G05 N079',
    'choose',
  ),
  path(
    '모음 분석|모음 연습|모음 확인|모음 비교|포먼트 분석|vowel analysis|vowel practice|母音分析|母音練習',
    '내 모음과 공명|Vowels and resonance|母音と共鳴',
    'E01 N067 N070',
  ),
  path(
    '목소리|음색|음색 분석|음질 분석|음색 확인|목소리 비교|내 목소리 듣기|목소리 확인|발성 분석|tone analysis|voice quality|check my voice|声質チェック|声を確認',
    '목소리를 남기고 살펴보기|Record and inspect your voice|声を録って確かめる',
    'B06 N069 E04 N066',
  ),
  path(
    '보컬|노래|가창|연습|보컬 트레이닝|보컬 트레이닝 도구|목소리 훈련|보컬 트레이너|보컬 연습|보컬 훈련|가창 트레이닝|가창 연습|노래 연습|발성 연습|발성 훈련|어떻게 시작|연습 시작|첫 연습|vocal training|voice training|singing practice|vocal exercises|ボイストレーニング|ボイトレ|発声練習|歌の練習',
    '어디서 시작할까요?|Where would you like to start?|どこから始めますか？',
    'JP N014 B06 N056',
  ),
  path(
    '발음|독음|한 소절|한 소절 연습|한 줄 연습|일본 가사|일본 발음|가나|히라가나|가타카나|모라|모라 연습|모라 발음|모라 반복|이 모라 반복|모라 듣기|발음 연습|발음 확인|발음 교정|발음 분석|독음 연습|JPOP 연습|JPOP 발음|JPOP 노래|JPOP 노래 연습|한 소절 반복|mora|mora practice|pronunciation practice|j-pop practice|sing a phrase|モーラ|モーラ練習|発音練習|フレーズ練習',
    '한 소절로 발음 연습|Diction in one phrase|一節で発音練習',
    'JP N142 N033 N085',
  ),
  path(
    '녹음|녹음하기|바로 녹음|첫 녹음|녹음 시작|자유 녹음|노래 녹음|보컬 녹음|목소리 녹음|녹음하고 싶어요|record my voice|record a song|record now|start recording|録音したい|歌を録音|声を録音|録音開始',
    '녹음 준비|Prepare to record|録音の準備',
    'B06 JP L01',
    'record',
  ),
  path(
    '기록|저장한 곡 듣기|이전 녹음 듣기|이전 녹음|지난 녹음|지난 녹음 찾기|전에 부른 노래|저장한 녹음|내 녹음|녹음 듣기|녹음 찾기|녹음 기록|다시 듣기|레슨 기록|녹음 보관함|이전 테이크|my recordings|previous take|saved recordings|listen again|recording history|前の録音|自分の録音|録音履歴|録音を聴く|録音を聞く',
    '저장한 녹음 다시 듣기|Review a saved recording|保存した録音を聴く',
    'N085 C02 N021',
    'records',
  ),
  path(
    '재녹음|다시 녹음|다시 부르기|부분 녹음|한 소절 다시|재시도|한 부분만 녹음|다시 불러보기|re-record|record again|retry a phrase|録り直し|歌い直し|歌い直したい',
    '현재 구간으로 다시 시도|Try this passage again|今の区間で再挑戦',
    'JP C07 K04',
    'record',
  ),
  path(
    '두 녹음 비교|녹음 비교|이전 녹음과 비교|두 번 부른 것 비교|테이크 비교|내 녹음 비교|녹음 전후 비교|compare takes|compare recordings|録音比較|録音を比較|聴き比べたい',
    '두 녹음 번갈아 듣기|Switch between two takes|録音を交互に聴く',
    'C02 C01 N085 N016',
  ),
  path(
    '질문|질문하기|레슨 질문|질문 남기기|선생님께 질문|선생님 질문|이 모라에 질문|구간 질문|질문과 답변|선생님 피드백|ask my teacher|lesson question|先生に質問|質問したい',
    '듣고 싶은 구간에 질문 남기기|Ask about a passage|区間を選んで質問',
    'K04 JP N113 C05',
  ),
]

export const searchHints: Record<string, string> = {
  N131: '음정 · 내 녹음과 목표 음을 하나씩 듣기|Pitch · Listen note by note|音程・録音と目標を一音ずつ聴く',
  N077: '박자 · 시작부터 늦는지 점점 밀리는지 확인|Timing · Check the start and drift|リズム・入りとずれを確認',
  N069: '음색 · 녹음의 모음과 배음 살펴보기|Tone · Inspect vowels and harmonics|声質・母音と倍音を見る',
  JP: '스토푸리 12곡 또는 내 소절로 시작|Start with 12 songs or your own phrase|すとぷりの12曲または自分の一節',
  K04: '구간을 듣고 질문과 재시도 연결|Hear a passage and link a question to a retry|区間を聴き、質問と再挑戦をつなぐ',
  B06: '말소리·지속음·짧은 노래 녹음|Record speech, a held note or a phrase|話し声・ロングトーン・短い歌を録音',
  C02: '현재 녹음·이전 녹음·가이드|Current take, earlier take and guide|今の録音・前の録音・ガイド',
  C07: '바꿀 부분만 녹음하고 이어 듣기|Record a section and hear the join|一部分を録り直してつながりを確認',
  L01: '녹음 전에 입력 장치 확인|Check the input device first|録音前に入力機器を確認',
}

const byQuery = new Map(paths.flatMap((p) => p.queries.map((q) => [compact(q), p] as const)))
export function searchPath(query: string) {
  const q = compact(query)
  if (byQuery.has(q)) return byQuery.get(q)
  const plain = q
    .replace(/^(?:저의|나의|내|제|please|iwantto)/, '')
    .replace(
      /(?:을|를)?(?:하세요|해주세요|해줘요?|하고싶(?:어(?:요)?|습니다)|하기|하는법|해보기|할래요|하는방법|하고싶은데요)$/,
      '',
    )
  return (
    byQuery.get(plain) ??
    byQuery.get(plain.replace(/^(.+?)(?:을|를)(분석|확인|비교|녹음|듣기|찾기|연습)$/, '$1$2'))
  )
}
