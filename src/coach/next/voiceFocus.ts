import { type Segment, type Song, SR } from '../../audio/core.ts'
import { piano, type Tone } from '../piano.ts'
import { label, title, tr } from '../tools/catalog.ts'
import type { LogItem } from '../tools/log.ts'
import type { CharacterLesson } from './characterLessons.ts'
import { direction, palette, presets } from './voicePalette.ts'

export type Target = {
  name: string
  line: string
  next: string
  scene: string
  style: number[]
  axis: number
}

export function newTarget(): Target {
  return {
    name: '',
    line: tr('내가 널 찾을게', 'I will find you', 'きみをみつけるよ'),
    next: tr('다시 같이 가자', 'Let us go together', 'またいっしょにいこう'),
    scene: '',
    style: presets[0][1],
    axis: presets[0][2],
  }
}

// A user can set every attack explicitly with slashes. The automatic split is
// just an editable practice grid, never a claim about phoneme alignment.
export function units(text: string) {
  if (text.includes('/'))
    return text
      .split('/')
      .map((x) => x.trim())
      .filter((x) => /[\p{L}\p{N}]/u.test(x))
  return (
    text
      .normalize()
      .match(/[\p{Script=Latin}\p{M}]+(?:['’][\p{Script=Latin}\p{M}]+)*|[\p{L}\p{N}]\p{M}*/gu) ?? []
  )
}

export function validTarget(x: Target) {
  return (
    !!x &&
    [x.name, x.line, x.next, x.scene].every((v) => typeof v === 'string' && v.length <= 100) &&
    !!x.name.trim() &&
    [x.line, x.next].every((v) => units(v).length >= 2 && units(v).length <= 20) &&
    Array.isArray(x.style) &&
    x.style.length === palette.length &&
    x.style.every((n, i) => Number.isInteger(n) && !!palette[i].choices[n]) &&
    Number.isInteger(x.axis) &&
    !!palette[x.axis]
  )
}

export function targets(logs: LogItem[]) {
  return logs.flatMap((entry) => {
    if (entry.tool !== 'CV' || entry.tag !== 'target' || !entry.data) return []
    try {
      const target: Target = JSON.parse(entry.data)
      return validTarget(target) ? [{ entry, target }] : []
    } catch {
      return []
    }
  })
}

export function validSample(x: unknown): x is Float32Array {
  return x instanceof Float32Array && x.length >= SR / 2 && x.length <= SR * 12 && x.every(Number.isFinite)
}

export const stages = [
  ['speak', '평소 말과 배역 대사|Voice contrast|普段の声と役の台詞'],
  ['isolate', '단서 하나씩|Isolate a cue|特徴を一つずつ'],
  ['pulse', '박에서 한 음으로|Beat to one note|リズムから一音へ'],
  ['bridge', '대사에서 선율로|Speech to melody|台詞から旋律へ'],
  ['songVoice', '같은 선율로 두 목소리|Two voices, one tune|同じ旋律で二つの声'],
  ['leap', '도약과 모음 연결|Leaps and vowels|跳躍と母音'],
  ['recall', '새 대사와 무반주|New line, no piano|新しい台詞と無伴奏'],
  ['song', '내 곡에 적용|Apply to my song|自分の曲で試す'],
] as const
export type Stage = (typeof stages)[number][0]
export type Attempt = CharacterLesson['attempts'][number]

export function exerciseId(stage: Stage, axis: number) {
  return 'focus/' + stage + (stage === 'isolate' ? '/' + axis : '')
}

export function assignments(
  stage: Stage,
  x: Target,
  axis: number,
): { attempts: [Attempt, Attempt]; check: string; retry: string } {
  const { tryIt, carry, name } = direction(x.style, axis)
  const drill = label(palette[axis].syllables)
  const prepare = tr(
    `녹음 전 ‘${drill}’로 준비해요. 녹음할 땐 대사만 말해요.`,
    `Warm up with “${drill}” first. Record just the line.`,
    `録音前に「${drill}」で準備し、台詞だけ録音します。`,
  )
  const ordinary = tr('평소처럼', 'Usual voice', '普段の声')
  const character = tr('배역으로', 'In character', '役の声')
  const check = label(palette[axis].check)
  const neutral = tr(
    '평소 말투와 편한 크기로 말해요.',
    'Speak naturally at an easy volume.',
    '普段の口調で楽に話します。',
  )
  const melody = tr(
    '같은 크기로 평소처럼 불러요.',
    'Sing in your usual voice at the same volume.',
    '同じ声量で普段どおりに歌います。',
  )
  switch (stage) {
    case 'speak':
      return {
        attempts: [
          { mode: 'speak', title: ordinary, cue: neutral },
          { mode: 'speak', title: character + ' · ' + name, cue: prepare },
        ],
        check,
        retry: tr(
          '첫 두 음절만 평소와 배역으로 번갈아 말한 뒤 한 줄을 이어요.',
          'Alternate the first two syllables, then extend to the line.',
          '最初の二音だけ交互に言ってから一行に伸ばします。',
        ),
      }
    case 'isolate': {
      const mode = palette[axis].speech ? 'speak' : 'sing'
      return {
        attempts: [
          {
            mode,
            title: ordinary,
            cue:
              mode === 'speak'
                ? neutral
                : tr('같은 음으로 편하게 이어요.', 'Keep one easy note.', '楽な一音でつなぎます。'),
          },
          { mode, title: direction(x.style, axis).name, cue: tryIt },
        ],
        check,
        retry: tr(
          '평소와 배역의 중간 정도로 줄인 뒤 같은 단서를 대사에 넣어요.',
          'Try half the contrast, then add this cue to the line.',
          '変化を半分にしてから台詞に戻します。',
        ),
      }
    }
    case 'pulse':
      return {
        attempts: [
          {
            mode: 'rhythm',
            title: tr('박에 맞춰 말하기', 'Speak in rhythm', '拍に乗せて話す'),
            cue:
              tr(
                '건반이 울릴 때마다 한 칸씩 말해요.',
                'Speak one group per piano attack.',
                '鍵盤に合わせて一つずつ話します。',
              ) +
              ' · ' +
              name,
          },
          {
            mode: 'sing',
            title: tr('한 음으로', 'One note', '一音で'),
            cue: tr(
              '같은 말투로 건반 한 음에 얹어요.',
              'Put that delivery on one piano note.',
              '同じ口調のまま鍵盤の一音に乗せます。',
            ),
          },
        ],
        check,
        retry: tr(
          '무너지는 단어만 말한 뒤 한 음으로 늘여 보세요.',
          'Speak just the word that changed, then stretch it on one pitch.',
          '変わった言葉だけ話し、一音で伸ばします。',
        ),
      }
    case 'bridge':
      return {
        attempts: [
          { mode: 'speak', title: tr('배역 대사', 'Spoken line', '役の台詞'), cue: prepare },
          { mode: 'sing', title: tr('배역 가창', 'Sung line', '役の歌'), cue: carry },
        ],
        check: tr(
          '말할 때의 단서가 선율이 오르는 곳에서도 들리나요?',
          'Is the cue still there as the tune rises?',
          '旋律が上がっても台詞の特徴が残りますか？',
        ),
        retry: tr(
          '높은 음에서 달라지면 한 음 단계로 돌아가 같은 모음을 이어요.',
          'If it changes up high, return to one note and connect that vowel.',
          '高い音で変わるなら一音に戻って母音をつなぎます。',
        ),
      }
    case 'leap':
      return {
        attempts: [
          {
            mode: 'sing',
            title: tr('모음만', 'Vowels', '母音だけ'),
            cue: tr(
              '배역의 ‘아’로 건반을 따라가요.',
              'Sing the tune on the character’s ah.',
              '役の「ア」で旋律を歌います。',
            ),
          },
          { mode: 'sing', title: tr('가사 붙이기', 'Add words', '歌詞を付ける'), cue: carry },
        ],
        check: tr(
          '도약 뒤에 모음을 바꿔도 같은 사람으로 들리나요?',
          'Does it sound like the same person after the leap and vowel change?',
          '跳躍の後で母音が変わっても同じ人に聞こえますか？',
        ),
        retry: tr(
          '높은 음 앞뒤만 들어요. 불편하면 시작음을 낮추세요.',
          'Listen around the high note. Lower the key if needed.',
          '高い音の前後を聴き、きつければ開始音を下げます。',
        ),
      }
    case 'recall':
      return {
        attempts: [
          { mode: 'sing', title: tr('새 대사', 'New line', '新しい台詞'), cue: carry },
          {
            mode: 'solo',
            title: tr('건반 없이', 'Unaided', '鍵盤なし'),
            cue: tr(
              '건반과 목표를 다시 듣지 않고 배역을 떠올려 불러요.',
              'Recall the character without replaying the piano or target.',
              '鍵盤もお手本も聴き直さず、役を思い出して歌います。',
            ),
          },
        ],
        check: tr(
          '말이 바뀌어도 같은 인물인가요? 음정은 두 번째에 들어요.',
          'Same character with new words? Check pitch on the second listen.',
          '言葉が変わっても同じ人物ですか？音程は二度目に。',
        ),
        retry: tr(
          '다음날에는 B부터 불러 보고 처음 대사와 번갈아 들어요.',
          'Tomorrow start with B, then alternate it with the first line.',
          '翌日はBから歌い、最初の台詞と交互に聴きます。',
        ),
      }
    case 'songVoice':
    case 'song':
      return {
        attempts: [
          { mode: 'sing', title: ordinary, cue: melody },
          { mode: 'sing', title: character, cue: carry },
        ],
        check: tr(
          '순서를 가리고 배역이 들리는 단어 하나를 찾아요.',
          'Hide the order and pick one word where the character comes through.',
          '順番を隠し、役が聞こえる言葉を一つ探します。',
        ),
        retry: tr(
          '모호하면 그 단어만 배역으로 말하고 선율에 다시 얹어요.',
          'Speak that word in character, then put it back on the tune.',
          '曖昧ならその言葉だけ役で話してから旋律に戻します。',
        ),
      }
  }
}

export function focusScore(
  id: string,
  x: Target,
  stage: Exclude<Stage, 'song'>,
  axis: number,
  root: number,
  bpm: number,
  a4: number,
  referenceSeconds = 0,
) {
  const text = stage === 'isolate' ? label(palette[axis].syllables) : stage === 'recall' ? x.next : x.line
  const parts = units(text)
  const flat = ['speak', 'pulse', 'isolate'].includes(stage)
  const pattern = stage === 'leap' ? [0, 7, 4, 2, 0] : [0, 2, 4, 2]
  const beat = 60 / bpm
  let time = 0.48
  const tones: Tone[] = parts.map((text, i) => {
    const start = time
    const last = i === parts.length - 1
    time += (last ? 1.6 : parts.length <= 5 ? 1 : 0.6) * beat
    // Both readings are timed but never played/scored as pitched targets.
    // A longer reference must fit the response, even for a short written line.
    if (stage === 'speak' && last) time = Math.max(time, 0.48 + referenceSeconds)
    const note = root + (flat || (last && i > 1) ? 0 : pattern[i % pattern.length])
    return { start, end: time, note, text, accent: i === 0 }
  })
  const uid = [
    'cv2',
    id,
    stage,
    axis,
    x.style.join(''),
    root,
    bpm,
    a4,
    Math.round(time * SR),
    stage === 'isolate' ? 'drill' : parts.join('/'),
  ].join('-')
  const song = piano(tones, title('CV') + ' · ' + x.name + ' · ' + text, a4, uid)
  song.lyrics = {
    language: 'multi',
    cues: tones.map((t) => ({ t: t.start, text: t.text!, planned: true, plannedEnd: t.end, lang: 'other' })),
  }
  const range: Segment = [0, song.duration]
  return { song, tones, text, range, uid }
}

export function cvSong(song: Song) {
  return /^cv[12]-/.test(song.uid ?? '')
}

// Use the original source ID for real songs. Distinguish role, axis, passage
// and playback conditions in the log instead of relabelling the studio song.
export function passageId(
  id: string,
  x: Target,
  axis: number,
  range: Segment,
  a4: number,
  backingKey: number,
) {
  return JSON.stringify([id, axis, x.style, ...range, a4, backingKey])
}
