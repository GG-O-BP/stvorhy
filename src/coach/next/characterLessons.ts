// Lesson references and the scope of the underlying research live in docs/character-voice.ko.md.
type Attempt = {
  title: string
  cue: string
  mode: 'speak' | 'rhythm' | 'sing' | 'solo'
}

export type CharacterLesson = {
  id: string
  recall?: string
  title: string
  score: 'line' | 'vowel' | 'pulse' | 'dialogue' | 'transfer'
  goal: string
  attempts: [Attempt, Attempt]
  check: string
  retry: string
}

export const phases = [
  '말투와 음색 찾기|Explore speech and tone|口調と声色を探す',
  '노래로 옮기기|Carry the voice into song|歌に移す',
  '배역 바꾸고 응용하기|Switch roles and apply|役を切り替えて応用する',
]

export const lessons: CharacterLesson[] = [
  {
    id: 'baseline',
    title: '평소 목소리 찾기|Your usual voice|いつもの声',
    goal: '늦는 친구에게 기다리겠다고 전해요.|Tell a friend who’s running late that you’ll wait.|遅れている友だちに待っていると伝えます。',
    score: 'line',
    attempts: [
      {
        mode: 'speak',
        title: '평소 말투|Speak|普段の話し声',
        cue: '건반 없이 편하게 말해요.|Speak naturally without piano.|鍵盤なしで楽に話します。',
      },
      {
        mode: 'sing',
        title: '평소 노래|Sing|普段の歌声',
        cue: '같은 크기로 건반에 맞춰 불러요.|Sing with the piano at the same volume.|同じ声量で鍵盤に合わせて歌います。',
      },
    ],
    check:
      '노래할 때도 말할 때처럼 첫 こ가 편했나요?|Was the first こ as easy to sing as to say?|最初の「こ」を話す時と同じくらい楽に歌えましたか？',
    retry:
      '불편하면 시작음을 바꾸고 ここで까지만 천천히 흥얼거려 보세요.|Adjust the starting note and try just ここで slowly.|無理のない高さに変え、「ここで」だけをゆっくり口ずさみます。',
  },
  {
    id: 'intent',
    title: '상대에게 말 걸기|Two ways to speak|相手に語りかける',
    goal: '두 친구가 같은 말을 건네요.|Two friends say the same line.|二人の友だちが同じ台詞を言います。',
    score: 'line',
    attempts: [
      {
        mode: 'speak',
        title: '나기 · 안심|Nagi · reassure|ナギ・安心',
        cue: 'ここで를 부드럽게 이어요.|Connect ここで gently.|「ここで」を柔らかくつなぎます。',
      },
      {
        mode: 'speak',
        title: '하루 · 환영|Haru · welcome|ハル・歓迎',
        cue: '첫 こ를 반갑고 또렷하게 말해요.|Start こ with a clear welcome.|最初の「こ」を明るくはっきり。',
      },
    ],
    check:
      '눈을 감고 들어도 어느 쪽이 안심시키는 말투인가요?|With your eyes closed, which one sounds reassuring?|目を閉じて聴くと、どちらが相手を安心させる声ですか？',
    retry:
      '두 목소리가 비슷하면 ここで에만 차이를 두고 나머지는 똑같이 말해요.|If they sound alike, change only ここで and keep the rest identical.|似ていたら「ここで」だけを変え、残りは同じにします。',
  },
  {
    id: 'colour',
    title: '한 음에서 밝기 바꾸기|One pitch, two colours|同じ音で明るさを変える',
    goal: '높이와 크기를 유지하며 밝기만 바꿔요.|Change the brightness at the same pitch and volume.|高さと声量を保って明るさだけを変えます。',
    score: 'vowel',
    attempts: [
      {
        mode: 'sing',
        title: '평소의 あ|Usual あ|普段の「あ」',
        cue: '편하게 건반을 따라가요.|Match the piano comfortably.|楽な声で鍵盤に合わせます。',
      },
      {
        mode: 'sing',
        title: '하루의 あ|Haru’s あ|ハルの「あ」',
        cue: '반가운 “아!”를 가볍게 이어요.|Sustain a light, welcoming あ.|うれしい「あ！」を軽く伸ばします。',
      },
    ],
    check:
      '같은 음을 유지하면서 밝기가 달라졌나요?|Did the brightness change while the pitch stayed steady?|高さを保ったまま明るさが変わりましたか？',
    retry:
      '음이 같이 올라가면 짧은 あ로 돌아가 건반과 번갈아 들어요.|If the pitch rises, alternate a short あ with the piano.|音が上がったら短い「あ」に戻り、鍵盤と交互に聴きます。',
  },
  {
    id: 'pulse',
    recall: 'intent',
    title: 'っ 한 칸 쉬어 가기|The gap in 待って|「待って」の「っ」',
    goal: 'ま 뒤에 한 칸 쉬고 て에서 다시 시작해요.|Leave a gap after ま. Come back on て.|「ま」の後を一つ空けて「て」で再開。',
    score: 'pulse',
    attempts: [
      {
        mode: 'rhythm',
        title: '리듬 읽기|Speak in time|リズム読み',
        cue: '손으로 박을 짚으며 말해요.|Tap the pulse and speak.|拍を取りながら読みます。',
      },
      {
        mode: 'sing',
        title: '한 음으로|One note|一音で歌う',
        cue: 'っ에 모음을 넣지 않고 불러요.|Sing without adding a vowel to っ.|「っ」に母音を足さずに歌います。',
      },
    ],
    check:
      'ま와 て 사이에 틈이 들리고 て가 건반과 함께 돌아오나요?|Can you hear the gap and does て return with the piano?|「ま」と「て」の間が空き、「て」が鍵盤に合っていますか？',
    retry:
      '속도를 낮추고 ま・っ・て만 손으로 세어 보세요.|Slow down and tap just ま・っ・て.|テンポを落とし「ま・っ・て」だけ手で拍を取ります。',
  },
  {
    id: 'bridge',
    recall: 'intent',
    title: '대사에서 선율로|From line to melody|台詞から旋律へ',
    goal: '나기의 부드러운 말투로 ここで를 이어요.|Connect ここで in Nagi’s gentle voice.|ナギの柔らかい口調で「ここで」をつなぎます。',
    score: 'line',
    attempts: [
      {
        mode: 'speak',
        title: '나기의 대사|Nagi speaks|ナギの台詞',
        cue: '곁에 있는 친구에게 말해요.|Speak to a friend beside you.|隣にいる友だちに語りかけます。',
      },
      {
        mode: 'sing',
        title: '나기의 노래|Nagi sings|ナギの歌',
        cue: '녹음 전에 ねえ 하고 그 말투로 불러요.|Say ねえ before recording. Sing in that voice.|録音前に「ねえ」と言い、その口調で歌います。',
      },
    ],
    check:
      '선율이 올라가는 で에서도 첫 こ의 말투가 남나요?|Does the rising で still sound like the speaker on こ?|高くなる「で」にも最初の「こ」の口調が残っていますか？',
    retry:
      '높은 음에서 힘이 들면 키를 내리고, 4단계의 한 음부터 다시 이어요.|If the rise feels hard, lower the key and return to the single note in lesson 4.|上の音がきつければキーを下げ、課題4の一音からつなぎ直します。',
  },
  {
    id: 'release',
    recall: 'bridge',
    title: '끝음으로 의도 바꾸기|Two endings|語尾で伝え分ける',
    goal: '나기로 부르면서 마지막 よ만 바꿔요.|Sing as Nagi. Change only the final よ.|ナギのまま最後の「よ」だけを変えます。',
    score: 'line',
    attempts: [
      {
        mode: 'sing',
        title: '약속|A promise|約束',
        cue: 'よ를 짧게 끊고 남은 박은 쉬어요.|End よ crisply and rest.|「よ」を短く切り、残りは休みます。',
      },
      {
        mode: 'sing',
        title: '위로|Comfort|いたわり',
        cue: 'よ를 같은 높이로 잇다가 줄여요.|Hold よ on pitch and fade out.|「よ」を同じ高さで伸ばし、弱めます。',
      },
    ],
    check:
      '끝의 여운은 달라도 같은 사람으로 들리나요?|Different endings, same character?|余韻が違っても同じ人に聞こえますか？',
    retry:
      'よ의 시작이 흔들리면 る부터 이어 불러 봐요.|If よ starts unevenly, connect it from る.|「よ」の入りが揺れたら「る」からつなぎます。',
  },
  {
    id: 'contrast',
    recall: 'colour',
    title: '한 선율로 두 역할 부르기|Two roles, one melody|一つの旋律で二役',
    goal: '같은 선율로 부르고 순서를 가려 들어요.|Sing the same melody. Listen with the order hidden.|同じ旋律で歌い、順番を隠して聴きます。',
    score: 'line',
    attempts: [
      {
        mode: 'sing',
        title: '나기|Nagi|ナギ',
        cue: '친구에게 말하듯 ここで를 이어요.|Connect ここで as if speaking to a friend.|友だちに話すように「ここで」をつなぎます。',
      },
      {
        mode: 'sing',
        title: '하루|Haru|ハル',
        cue: '밝은 あ를 떠올리며 こ를 또렷하게.|Recall the bright あ. Start こ clearly.|明るい「あ」を思い出し「こ」をはっきり。',
      },
    ],
    check:
      '소리 크기 외에 무엇으로 두 역할을 구분했나요?|Besides volume, what distinguished the two roles?|音量以外に、何で二役を聞き分けましたか？',
    retry:
      '잘 모르겠다면 두 배역의 대사를 다시 말한 후 첫 단어만 비교해요.|If unsure, speak both parts again and compare just the opening word.|迷ったら二役の台詞をもう一度言い、最初の言葉だけ比べます。',
  },
  {
    id: 'dialogue',
    recall: 'contrast',
    title: '한 사람이 주고받기|Sing both sides|一人で掛け合う',
    goal: '두 대사 사이에 한 박 쉬어요.|Rest one beat between lines.|台詞の間を一拍空けます。',
    score: 'dialogue',
    attempts: [
      {
        mode: 'sing',
        title: '한 목소리|One voice|一人の声',
        cue: '두 줄 모두 평소 목소리로 불러요.|Sing both lines in your usual voice.|二行とも普段の声で歌います。',
      },
      {
        mode: 'sing',
        title: '하루 → 나기|Haru → Nagi|ハル → ナギ',
        cue: '밝게 시작해 ここで로 부드럽게 답해요.|Start brightly. Answer softly on ここで.|明るく呼びかけ「ここで」で柔らかく返します。',
      },
    ],
    check:
      '두 번째 줄의 첫 こ에서 바로 화자가 바뀌었나요?|Did the voice switch on the very first こ of line two?|二行目の最初の「こ」で話し手が替わりましたか？',
    retry:
      '바꾸기 어렵다면 쉬는 박에 손을 바꾸며 두 대사부터 말해 보세요.|Speak the lines first. Switch tapping hands on the rest.|台詞に戻し、休みの拍で拍を取る手を替えます。',
  },
  {
    id: 'transfer',
    recall: 'contrast',
    title: '새 대사를 혼자 부르기|A new line on your own|新しい台詞を一人で',
    goal: '나기나 하루 한 역할로 두 번 불러요.|Choose Nagi or Haru for both takes.|ナギかハルを選び、二回とも同じ役で歌います。',
    score: 'transfer',
    attempts: [
      {
        mode: 'sing',
        title: '건반과 함께|With piano|鍵盤と一緒に',
        cue: '대사를 말한 뒤 그 말투로 불러요.|Speak, then sing in the same voice.|台詞を言ってから同じ口調で歌います。',
      },
      {
        mode: 'solo',
        title: '건반 없이|Without piano|鍵盤なし',
        cue: '첫 음을 떠올리고 혼자 불러요.|Recall the first note and sing alone.|最初の音を思い出して一人で歌います。',
      },
    ],
    check:
      '건반이 사라져도 같은 역할인가요? 박자와 음정도 따로 들어 보세요.|Did the role survive without piano? Listen again for pulse and pitch separately.|鍵盤がなくても同じ役ですか？拍と音程も別々に聴きましょう。',
    retry:
      '다음 연습 날에 먼저 건반 없이 불러 보세요. 남은 단서 하나를 다른 곡에도 써 봐요.|Next time, start without the piano. Carry one cue into another song.|次の練習ではまず鍵盤なしで歌い、手がかりを一つ別の曲にも使ってみましょう。',
  },
]
