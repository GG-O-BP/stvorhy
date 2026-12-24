import { useState } from 'react'
import type { Segment, Track } from '../../audio/core.ts'
import { context, span, type ToolProps } from './shared.tsx'
import { tr } from './catalog.ts'
import { steadyWindow, type MicroHold } from './research.ts'

const hints: Record<MicroHold, [string, string, string]> = {
  length: [
    '녹음 안에서 0.8~6초를 선택하세요.',
    'Select 0.8–6 s inside the recording.',
    '録音内で0.8〜6秒を選択してください。',
  ],
  coverage: [
    '분석된 시간이 짧습니다. 음높이 선이 이어지는 곳을 고르세요.',
    'Too few frames. Choose a continuous pitch trace.',
    '解析時間不足。音高線が続く区間を選択。',
  ],
  bleed: [
    '다른 소리가 샜습니다. 반주가 들리지 않는 모음을 고르세요.',
    'Bleed detected. Choose a vowel without backing in the mic.',
    '音漏れがあります。伴奏が入らない母音を選択。',
  ],
  peak: [
    '입력이 너무 큽니다. 찌그러지지 않은 녹음을 고르세요.',
    'Near clipping. Choose a quieter recording.',
    '入力が大きすぎます。音割れのない録音を選択。',
  ],
  gap: [
    '음높이가 끊기거나 불분명합니다. 자음과 숨을 빼고 고르세요.',
    'Pitch gap or uncertainty. Exclude consonants and breaths.',
    '音高が不明瞭です。子音や息継ぎを外して選択。',
  ],
  pitch: [
    '분석 범위 70~400 Hz를 벗어났습니다. 다른 음을 고르세요.',
    'Outside 70–400 Hz. Choose a different note.',
    '測定範囲の70〜400 Hzを超えています。別の音を選択。',
  ],
  rough: [
    '거친 소리가 감지됐습니다. 다른 구간을 들어 보세요.',
    'Possible roughness. Listen to another region.',
    '粗い声の候補です。別の区間を聴いてください。',
  ],
  modulation: [
    '음높이가 주기적으로 흔들립니다. 비브라토가 없는 부분을 고르세요.',
    'Periodic pitch change. Select a section without vibrato.',
    '周期的な揺れがあります。ビブラートのない区間を選択。',
  ],
  spread: [
    '음높이 변화가 큽니다. 같은 높이로 이어지는 부분을 고르세요.',
    'Pitch varies too much. Choose one steady note.',
    '音高変化が大きいです。同じ高さが続く区間を選択。',
  ],
  pulses: [
    '확인한 주기가 부족합니다. 더 긴 모음을 고르세요.',
    'Not enough reliable cycles. Select a longer vowel.',
    '周期が不足しています。より長い母音を選択。',
  ],
  breaks: [
    '소리가 끊겼습니다. 모음의 가운데를 고르세요.',
    'Voice interruption. Choose the middle of the vowel.',
    '途切れがあります。母音の中央を選択。',
  ],
  noise: [
    '배음과 잡음의 비가 15 dB 미만입니다. 또렷한 모음을 고르세요.',
    'HNR below 15 dB. Select a clearer vowel.',
    'HNRが15 dB未満です。明瞭な母音を選択。',
  ],
  disagreement: [
    '두 방식의 음높이가 40센트 넘게 다릅니다. 옥타브를 확인하세요.',
    'Pitch estimates differ by over 40 cents. Check the octave.',
    '音高推定の差が40セントを超えています。オクターブを確認。',
  ],
  unavailable: [
    '주기를 확인하지 못했습니다. 원음과 분석 파일을 확인하세요.',
    'Cycles unavailable. Check the original and analysis files.',
    '周期を測定できません。原音と解析ファイルを確認。',
  ],
}
export function microHint(why?: string) {
  if (why && Object.hasOwn(hints, why)) return tr(...hints[why as MicroHold])
}

export function SteadySelection({ p, voice, range }: { p: ToolProps; voice: Track; range: Segment }) {
  const [found, set] = useState<{ track: Track; lo: number; hi: number; range?: Segment }>()
  const [lo, hi] = range
  if (hi - lo < 1 - 1e-8) return null
  const ready = found?.track === voice && found.lo === lo && found.hi === hi
  const candidate = ready ? found.range : undefined
  return (
    <>
      {!ready && (
        <button onClick={() => set({ track: voice, lo, hi, range: steadyWindow(voice.frames, range) })}>
          {tr('안정된 1초 찾기', 'Find a steady second', '安定した1秒を探す')}
        </button>
      )}
      <div aria-live="polite">
        {ready && (
          <>
            <small>
              {tr(
                '선택 구간의 처음 30초 안에서 음높이만 살폈습니다.',
                'Pitch screening only, up to the first 30 s of this selection.',
                '選択区間の先頭30秒以内で音高のみ確認。',
              )}
            </small>
            {candidate ? (
              <>
                <small>
                  {tr(
                    '한 모음인지 먼저 들어 보세요. 주기는 분석할 때 확인합니다.',
                    'Listen for one vowel. Cycles are checked during analysis.',
                    '母音が一つか試聴を。周期は解析時に確認します。',
                  )}
                </small>
                <div className="tools">
                  {context(p).listen(
                    voice,
                    candidate,
                    '▶ ' + tr('후보', 'Candidate', '候補') + ' ' + span(candidate),
                  )}
                  <button
                    onClick={() => {
                      p.player.stop()
                      p.select(candidate)
                      set(undefined)
                    }}
                  >
                    {tr('이 1초 선택', 'Use this second', 'この1秒を選択')}
                  </button>
                </div>
              </>
            ) : (
              <small>
                {tr(
                  '이어지는 후보를 찾지 못했습니다. 다른 구간을 선택하세요.',
                  'No continuous candidate. Choose another range.',
                  '連続した候補がありません。別の範囲を選択。',
                )}
              </small>
            )}
          </>
        )}
      </div>
    </>
  )
}
