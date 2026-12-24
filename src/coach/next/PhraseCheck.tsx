import { tr } from '../tools/catalog.ts'
import type { PhraseHold } from './earReview.ts'

// The counts belong to the current interval, not to the selected mora or
// an older summary for a take that may have been cropped or edited.
export function PhraseCheck({ hold }: { hold: PhraseHold }) {
  if (hold.kind === 'clipped')
    return (
      <p className="phrase-clipped">
        {tr(
          '녹음이 너무 커서 이 구간의 판정을 보류했어요. 입력을 낮추고 다시 불러 보세요.',
          'The input clipped. Lower the microphone level and retry this passage.',
          '音割れのため、この区間の判定を保留しました。入力レベルを下げてもう一度歌いましょう。',
        )}
      </p>
    )
  const { paired, targets, required } = hold
  return (
    <details className="phrase-check">
      <summary>
        {paired === 0
          ? tr(
              '가이드와 동시에 잡힌 음높이가 없어요',
              'No simultaneous pitch readings',
              '同時に音程を確認できませんでした',
            )
          : tr(
              '가이드와 겹친 시간이 짧아요',
              'Too little overlap with the guide',
              'ガイドと声が重なる時間が短いです',
            )}
      </summary>
      <p>
        {tr(
          `가이드에서 음높이가 잡힌 ${targets}개 시점 중 내 목소리의 음높이도 잡힌 곳은 ${paired}개예요. 두 음의 높이가 달라도 셉니다.`,
          `Your voice had a pitch reading at ${paired} of the ${targets} times the guide did. The pitches can differ.`,
          `ガイドの音程が分かった${targets}か所のうち、声の音程も分かったのは${paired}か所です。高さが違っても数えます。`,
        )}
      </p>
      <p>
        {required > targets
          ? tr(
              '확인할 구간이 너무 짧아요. 앞뒤를 포함해 주세요.',
              'The interval is too short. Include the sounds before and after it.',
              '確認する区間が短すぎます。前後の音も含めてください。',
            )
          : tr(
              `이 구간은 ${required}개 이상 필요해요. 내 녹음이 들리는지 확인한 뒤 가이드에 맞춰 모음을 조금 더 길게 내 보세요.`,
              `This passage needs at least ${required}. Check that you can hear your take, then hold the vowels a little longer with the guide.`,
              `この区間には${required}か所以上が必要です。録音を聴いて声が入っているか確かめ、ガイドに合わせて母音を少し長めに伸ばしましょう。`,
            )}
      </p>
    </details>
  )
}
