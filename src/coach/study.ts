export type Progress = {
  id: string
  note: string
  saved: boolean
  correct: number
  trials: number
  last: number
}
export const topics = [
  {
    name: '입술 떨기',
    drill: 1,
    clip: 'dg6u4eqNojc',
    tip: '작은 소리로 입술을 떨며 다섯 음을 한 번에 이으세요.',
    question: '첫 음으로 돌아오는 길에 무엇을 들어야 할까요?',
    pair: ['떨림이 중간에 끊기는지', '가장 큰 소리를 냈는지'],
    answer: 0,
    why: '음이 바뀔 때에도 입술의 진동이 이어지는지 소리로 확인합니다.',
  },
  {
    name: '사이렌과 착지',
    drill: 2,
    clip: 'qI4cNNW7zJk',
    tip: '도착음을 먼저 듣고 두 음 사이를 천천히 미끄러지듯 이으세요.',
    question: '사이렌과 계단식 음형의 차이는 어디에 있나요?',
    pair: ['가장 높은 음의 크기', '음 사이가 연속으로 이어지는지'],
    answer: 1,
    why: '가이드는 도착점을 알려 줍니다. 사이렌의 중간 음높이는 자연스럽게 변합니다.',
  },
  {
    name: '같은 음의 두 음색',
    drill: 7,
    clip: 'Na30brdz7ag',
    tip: '첫 음과 모음을 유지하고 두 번째에 밝기만 바꿔 보세요.',
    question: '두 음색을 비교할 때 그대로 둘 것은 무엇일까요?',
    pair: ['음높이와 모음', '모음의 밝기'],
    answer: 0,
    why: '한 번에 한 조건만 바꾸면 두 번의 소리에서 차이를 듣기 쉽습니다.',
  },
  {
    name: '허밍과 모음',
    drill: 0,
    tip: '허밍에서 아로 열 때 높이가 어떻게 바뀌는지 들어 보세요.',
    question: '음이 움직였는지 확인하는 방법은 무엇일까요?',
    pair: ['입을 연 뒤의 음량만 확인', '시작과 끝의 기준음을 다시 듣기'],
    answer: 1,
    why: '음량과 음높이는 따로 비교할 수 있습니다.',
  },
  {
    name: '롱톤의 끝',
    drill: 3,
    tip: '한 음의 중간과 끝을 따로 들어 보세요.',
    question: '롱톤의 끝에서 중심이 흔들렸는지 무엇으로 알 수 있나요?',
    pair: ['중간과 끝의 음높이 비교', '전체 녹음의 길이 비교'],
    answer: 0,
    why: '평균 하나로는 끝부분의 음 이동을 알기 어렵습니다.',
  },
  {
    name: '크기와 중심',
    drill: 4,
    tip: '같은 음에서 서서히 커졌다가 다시 작아지세요.',
    question: '가장 큰 순간만 듣고 변화의 모양을 판단할 수 있나요?',
    pair: ['가능하다', '앞뒤 구간도 들어야 한다'],
    answer: 1,
    why: '커지는 과정과 작아지는 과정에서 음 중심이 어떻게 변하는지도 비교하세요.',
  },
  {
    name: '진동의 두 축',
    drill: 5,
    tip: '진동이 생긴 한 음을 듣고 속도와 폭을 나누어 적으세요.',
    question: '같은 시간 동안 진동 횟수가 늘면 어떤 값이 커지나요?',
    pair: ['진동 속도', '진동 폭'],
    answer: 0,
    why: '진동 속도는 초당 횟수로, 폭은 음높이의 차이로 살펴봅니다.',
  },
  {
    name: '반음 이어 부르기',
    drill: 6,
    tip: '한 칸씩 올라갈 때와 내려올 때 같은 음을 비교하세요.',
    question: '같은 기준음으로 돌아왔는지 확인할 두 음은 무엇일까요?',
    pair: ['첫 음과 최고음', '첫 음과 끝 음'],
    answer: 1,
    why: '이 음형은 올라간 간격을 되짚어 처음으로 돌아옵니다.',
  },
]
export const blankProgress = (id: string): Progress => ({
  id,
  note: '',
  saved: false,
  correct: 0,
  trials: 0,
  last: 0,
})
export function validStudy(v?: Progress[]) {
  if (v === undefined) return true
  return (
    Array.isArray(v) &&
    v.length <= topics.length + 2 &&
    v.every(
      (p, i) =>
        p &&
        typeof p.id === 'string' &&
        ['erl', 'pluie', ...topics.map((_, k) => 'topic-' + k)].includes(p.id) &&
        v.findIndex((q) => q.id === p.id) === i &&
        typeof p.saved === 'boolean' &&
        typeof p.note === 'string' &&
        p.note.length <= 2000 &&
        [p.correct, p.trials, p.last].every((n) => Number.isSafeInteger(n) && n >= 0) &&
        p.correct <= p.trials &&
        p.last <= 8640000000000000,
    )
  )
}
