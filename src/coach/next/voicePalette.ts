// Original listening and production cues. These are choices for the performer,
// not diagnoses of anatomy or labels inferred from a character's name.
import { label } from '../tools/catalog.ts'

type Axis = {
  title: string
  syllables: string
  speech?: boolean
  // What to try in isolation, then what to carry over when melody fixes pitch.
  choices: [string, string, string][]
  check: string
}

export const palette: Axis[] = [
  {
    title: '모음 색깔|Vowel colour|母音の色',
    syllables: '미 마 미 마|mi ma mi ma|ミ マ ミ マ',
    choices: [
      [
        '밝게|Bright|明るく',
        '‘미’의 미소를 조금 남기고 ‘마’로 열어요.|Keep a hint of the smile in mi as you open to ma.|ミの微笑みを少し残してマに開きます。',
        '높은 음에서도 첫 모음의 밝기를 남겨요.|Keep the first vowel’s brightness as you go up.|上行しても最初の母音の明るさを残します。',
      ],
      [
        '둥글게|Round|丸く',
        '‘모’를 말한 뒤 입술의 둥근 느낌만 ‘마’에 남겨요.|Say mo, then keep a little lip rounding on ma.|モと言ってから唇の丸みを少しマに残します。',
        '긴 모음에 둥근 색을 더하되 가사는 또렷하게 불러요.|Round long vowels slightly and keep the words clear.|長い母音を少し丸くし、言葉は明瞭に。',
      ],
      [
        '담백하게|Plain|自然に',
        '평소 친구를 부르는 입 모양으로 가볍게 말해요.|Use the mouth shape you use to greet a friend.|友だちに話す時の口の形で軽く。',
        '모음을 길게 불러도 말할 때 입 모양으로 돌아와요.|Return to your speaking vowels even on long notes.|伸ばす音でも話す時の母音に戻ります。',
      ],
    ],
    check:
      '높이와 크기를 비슷하게 해도 모음의 색이 다른가요?|Can you hear the colour at a similar pitch and level?|高さと声量が近くても色が違いますか？',
  },
  {
    title: '소리의 무게|Vocal weight|声の重み',
    syllables: '누 누 나 나|nu nu na na|ヌ ヌ ナ ナ',
    choices: [
      [
        '가볍게|Light|軽く',
        '작은 물방울이 튀듯 ‘누’를 가볍게 튕겨요. 속삭이지 않아요.|Bounce nu like tiny drops, without whispering.|水滴のようにヌを軽く弾きます。ささやかずに。',
        '도약 직전에 짧은 ‘누’를 떠올리고 가볍게 건너요.|Imagine a short nu before the leap and float across.|跳躍の前に短いヌを思い浮かべて軽く渡ります。',
      ],
      [
        '알차게|Full|密に',
        '편한 크기로 ‘음, 맞아’ 할 때의 또렷한 울림을 ‘나’에 이어요.|Carry an easy, clear hum of agreement into na.|楽にうなずく時の「うん」の響きをナへ。',
        '긴 음의 가운데에도 말소리의 중심을 남겨요. 크기는 그대로예요.|Keep a clear speaking core midway through long notes at the same volume.|音量は変えず、伸ばす音の中ほどにも声の芯を。',
      ],
      [
        '매끈하게|Even|滑らかに',
        '가까운 사람에게 말하듯 ‘누’와 ‘나’의 크기를 맞춰요.|Speak to someone nearby, matching the level of nu and na.|近くの人に話すようにヌとナの声量をそろえます。',
        '계단을 오르듯 음만 옮기고 두께를 일정하게 두세요.|Move up one step at a time with an even weight.|階段のように高さを移し、声の厚みは一定に。',
      ],
    ],
    check:
      '크기만 바뀌었나요? 작은 소리로도 같은 무게가 들리는지 확인해요.|Is it only louder? Listen for the same weight at a quieter level.|音量だけの差ですか？小さくても同じ重みが聞こえますか？',
  },
  {
    title: '말 높이|Speaking pitch|話す高さ',
    syllables: '음 나 음 나|mm na mm na|ン ナ ン ナ',
    speech: true,
    choices: [
      [
        '살짝 높게|Slightly higher|少し高め',
        '신기한 걸 발견한 ‘응?’에서 시작해 편한 높이로 말해요.|Begin with a curious “hm?” and speak at an easy pitch.|発見した時の「ん？」から楽な高さで。',
        '노래 음은 건반에 두고 발견한 순간의 가벼운 첫소리만 옮겨요.|Keep the tune and carry across just the curious, light start.|旋律はそのまま、発見した時の軽い出だしだけ移します。',
      ],
      [
        '살짝 낮게|Slightly lower|少し低め',
        '안심하며 고개를 끄덕이는 ‘응’에서 편하게 이어요. 누르지 마세요.|Nod a reassuring “mm” and continue easily without pressing.|安心してうなずく「うん」から押さずに続けます。',
        '음은 낮추지 말고 차분한 첫 모음과 긴 호흡감을 옮겨요.|Keep the written notes and carry over the calm first vowel and flow.|音を下げず、穏やかな最初の母音と流れを移します。',
      ],
      [
        '평소 높이|Usual pitch|普段の高さ',
        '평소 대답하는 ‘응’ 높이에서 다른 단서만 더해요.|Answer with your usual “mm” and change a different cue.|普段の「うん」の高さで別の特徴を足します。',
        '건반을 따라가며 평소 말의 편안함을 유지해요.|Keep the ease of speech along the tune.|旋律に合わせて普段の話しやすさを保ちます。',
      ],
    ],
    check:
      '대사를 끝내고 바로 편한 말소리로 돌아올 수 있나요?|Can you return to your usual speaking voice right away?|台詞の直後に楽な話し声に戻れますか？',
  },
  {
    title: '억양|Inflection|抑揚',
    syllables: '나 니 나 니|na ni na ni|ナ ニ ナ ニ',
    speech: true,
    choices: [
      [
        '크게 굴곡|Lively|起伏を大きく',
        '두 번째 ‘나니?’에서 깜짝 놀라듯 위아래로 움직여요.|Let the second na-ni rise and fall in surprise.|二度目のナニで驚いたように上下します。',
        '음높이는 선율에 맡기고 중요한 단어를 살짝 부풀렸다 줄여요.|Follow the melody. Swell and release on the key word.|高さは旋律に合わせ、キーワードで少し膨らませて戻します。',
      ],
      [
        '잔잔하게|Restrained|控えめ',
        '비밀을 들려주듯 높이 변화를 좁혀요. 소리는 또렷하게 둬요.|Tell a secret with small pitch changes and clear vowels.|秘密を話すように高低差を小さく、母音は明瞭に。',
        '도약에서도 음량과 음색을 고르게 유지해요.|Keep volume and colour even across leaps.|跳躍でも声量と声色を一定に。',
      ],
      [
        '한 곳 강조|One accent|一点を強調',
        '한 음절에만 눈을 크게 뜨듯 작은 높이 변화를 줘요.|Lift one syllable as if opening your eyes wide.|目を見開くように一音節だけ軽く上げます。',
        '가장 전할 말 하나만 모음을 길게 채워요.|Fill the vowel of just one important word.|一番伝えたい言葉だけ母音を十分に保ちます。',
      ],
    ],
    check:
      '평소 말과 다른 높낮이가 노래에선 어느 단어의 강약으로 남나요?|Which sung word carries the speech contour in its dynamics?|話す時の抑揚は歌でどの言葉の強弱になりましたか？',
  },
  {
    title: '첫소리|Onset|出だし',
    syllables: '마 마 나 나|ma ma na na|マ マ ナ ナ',
    choices: [
      [
        '부드럽게|Soft start|柔らかく',
        '‘음’의 울림을 끊지 않고 첫 모음으로 이어요.|Flow from an easy hum into the first vowel.|軽いハミングから最初の母音へつなぎます。',
        '박 직전 ‘음’을 떠올리고 첫 모음을 부드럽게 열어요.|Imagine a hum just before the beat and ease into the first vowel.|拍の直前にハミングを思い出し、母音を柔らかく。',
      ],
      [
        '또렷하게|Crisp|明瞭に',
        '입술로 ‘마’를 짧게 준비하고 모음을 바로 열어요. 목은 편하게 둬요.|Prepare ma briefly at the lips and let the vowel out easily.|唇でマを短く準備し、楽に母音を出します。',
        '첫 자음을 미리 준비해 박에 모음이 들리게 해요.|Prepare the consonant so the vowel lands on the beat.|最初の子音を先に準備して母音を拍に乗せます。',
      ],
      [
        '작게 시작|Grow in|小さく入る',
        '첫 모음만 작게 시작해서 다음 글자까지 평소 크기로 키워요.|Start small and reach your usual volume by the next syllable.|最初だけ小さく入り、次の音までに普段の声量に。',
        '첫 박을 작게 열고 다음 박으로 소리를 키워요.|Start quietly and grow into the second beat.|最初の拍は小さく、次の拍へ膨らませます。',
      ],
    ],
    check:
      '첫 음을 짧게 떼어 들어도 배역의 시작이 들리나요?|Can you hear the character in the first sound alone?|最初の音だけでも役が聞き取れますか？',
  },
  {
    title: '발음과 연결|Articulation|発音とつなぎ',
    syllables: '타 라 타 라|ta la ta la|タ ラ タ ラ',
    choices: [
      [
        '톡톡 끊기|Detached|粒立てる',
        '작은 공이 튀듯 각 모음을 조금 일찍 놓아요.|Release each vowel a little early like a bouncing ball.|ボールが弾むように母音を少し早く離します。',
        '다음 박을 당기지 말고 음 사이에 작은 틈을 둬요.|Leave small spaces without rushing the next beat.|次の拍を急がず、音の間に小さな隙間を。',
      ],
      [
        '길게 잇기|Legato|つなぐ',
        '한 줄을 긋듯 모음을 잇고 자음만 짧게 스쳐요.|Trace a line of vowels, brushing the consonants briefly.|線を描くように母音をつなぎ、子音は短く。',
        '음이 바뀌어도 모음의 흐름을 이어 가요.|Keep vowels flowing across note changes.|音が変わっても母音の流れをつなぎます。',
      ],
      [
        '자음 살리기|Precise consonants|子音を立てる',
        '혀끝으로 ‘타’와 ‘라’의 차이만 선명하게 해요.|Let the tongue tip distinguish ta from la clearly.|舌先でタとラの違いを明瞭に。',
        '짧은 자음을 먼저 만들고 박의 나머지는 모음으로 채워요.|Shape a short consonant and fill the beat with the vowel.|子音を短く作り、残りの拍を母音で満たします。',
      ],
    ],
    check:
      '말을 빠르게 하거나 음정을 바꾸지 않아도 붙고 떨어지는 차이가 들리나요?|Can you hear the spacing without changing speed or pitch?|速さや高さを変えず、つながり方が違って聞こえますか？',
  },
  {
    title: '말끝|Release|語尾',
    syllables: '야 야 요|ya ya yo|ヤ ヤ ヨ',
    choices: [
      [
        '짧게 놓기|Short|短く',
        '마지막 모음을 짧게 놓고 남은 박을 쉬어요. 목을 닫지 않아요.|Release the last vowel early and rest, without squeezing.|最後の母音を早めに離し、締めずに余りを休みます。',
        '끝음을 일찍 놓아도 다음 박의 위치는 그대로 둬요.|Keep the next beat in place after the early release.|早く離しても次の拍は動かしません。',
      ],
      [
        '여운 남기기|Fade|余韻',
        '끝 모음의 높이를 지키며 소리만 점점 작게 놓아요.|Keep the pitch while letting the last vowel fade.|高さを保ち、最後の母音を少しずつ小さく。',
        '끝음의 뒤쪽만 작게 줄이고 숨을 억지로 빼지 않아요.|Fade just the tail without pushing air out.|語尾の後半だけ弱め、息を押し出さずに。',
      ],
      [
        '끝까지 뻗기|Sustain|保つ',
        '약속하듯 마지막 모음의 크기를 끝까지 지켜요.|Hold the last vowel evenly as if making a promise.|約束するように最後まで母音の強さをそろえます。',
        '건반이 멎을 때까지 편한 크기로 끝 모음을 이어요.|Keep the last vowel steady until the piano stops.|鍵盤が止まるまで楽な声量で語尾を保ちます。',
      ],
    ],
    check:
      '첫 부분을 가리고 끝만 들어도 누구의 말처럼 들리나요?|Can you tell who is talking from the ending alone?|出だしを隠し、語尾だけでも誰の声か分かりますか？',
  },
]

// The order matches palette. Presets are starting points, not character types.
export const presets: [string, number[], number][] = [
  ['반가운 탐험가|Eager explorer|陽気な探検家', [0, 0, 0, 0, 1, 0, 2], 3],
  ['다정한 길잡이|Gentle guide|優しい案内人', [1, 2, 2, 1, 0, 1, 1], 4],
  ['결의에 찬 대장|Resolute captain|決意の隊長', [2, 1, 1, 2, 1, 2, 0], 1],
  ['장난꾸러기 요정|Mischievous sprite|いたずらな妖精', [0, 0, 0, 0, 2, 0, 0], 5],
  ['비밀스러운 마법사|Mysterious mage|謎の魔法使い', [1, 0, 1, 2, 2, 1, 1], 6],
  ['무심한 로봇|Deadpan robot|淡々としたロボット', [2, 2, 2, 1, 1, 0, 0], 3],
  ['차분한 이야기꾼|Calm storyteller|穏やかな語り手', [1, 1, 2, 2, 0, 2, 2], 0],
  ['수줍은 친구|Shy friend|内気な友達', [2, 0, 0, 1, 2, 1, 1], 2],
]
export function direction(style: number[], axis: number) {
  const { title, choices } = palette[axis]
  const [name, tryIt, carry] = choices[style[axis]]
  return { title: label(title), name: label(name), tryIt: label(tryIt), carry: label(carry) }
}
