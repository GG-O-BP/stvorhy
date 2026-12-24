# Codex로 보컬 연습 앱을 설계할 때의 근거

2026년 12월 14일 기준으로 검토했다. 핵심 결정은 **구조를 먼저 다양화하고, 현재 과제에서 같은 조건으로 화면과 조작을 비교하며, 선택한 설계를 반례로 다시 검사**하는 것이다. 아래 연구에는 공개 사전 논문과 특정 모델·제품을 대상으로 한 실험이 포함된다. 제시된 수치는 각 연구의 결과다. Stvorhy에서 같은 효과가 난다고 가정하지 않는다.

## 어떤 후보를 만들 것인가

| 근거 | 관찰과 적용 |
| --- | --- |
| [Google Labs의 12월 Stitch 연구 소개](https://labs.google/code/experiments/stitch-creative-exploration)와 [Enabling Creative Exploration for Vibe Design Agents, 12월 2일 개정](https://arxiv.org/html/2609.15078v4) | 168개 프롬프트 실험에서 구현 전 디자인 선택지를 분리해 다양성을 넓혔다. 다양한 결과와 선호도 향상은 별개였다. 이 프로젝트에서는 색·폰트 후보에서 한 걸음 더 나아가 시간 표현과 사용자의 행동이 다른 후보를 만들고 직접 고른다. 논문의 확률 추출기를 재현한 것은 아니다. |
| [Exploration vs. Fixation](https://arxiv.org/abs/2512.18388)과 [The Effects of Generative AI on Design Fixation](https://arxiv.org/abs/2403.11164) | 포스터·시각 발상 과제에서 아이디어 확장과 초기 예시 고착을 다뤘다. STPR을 보기 전에 한 가지 독립 발상을 남기고, 발상 단계와 선택 단계에 서로 다른 질문을 쓴다. |
| [Designing UIs with GenAI, 11월 9일](https://arxiv.org/abs/2611.13211), [Misty](https://arxiv.org/abs/2409.13900), [FocusGen](https://arxiv.org/abs/2608.28001) | UI 디자이너 인터뷰, 예시의 부분 결합, 관점 다양화 연구다. 참고 사례에서 동작 원리만 추리며, 휴대폰을 들고 부를 때와 둘이 녹음을 들을 때의 차이를 발상에 활용한다. 가상 관점을 실사용자 인터뷰로 취급하지 않는다. |

## 어떻게 평가하고 고칠 것인가

| 근거 | 관찰과 적용 |
| --- | --- |
| [FigmaEval, 11월 24일, 표 3](https://arxiv.org/html/2611.32321v1) | Figma 평가에서 전문가 선호와의 일치율은 종합 인상 평가 65.6%, 세부 기준 평가 76.58%였다. 과제와 자료를 고정하고 레이아웃 결정은 열어 둔다. 요청한 작업의 성공 조건을 사전에 정한다. |
| [Co-Design Bench, 12월 2일 개정](https://arxiv.org/abs/2610.35138) | 기존 앱 수정 273개 과제에서 가장 강한 모델의 평균 기준 충족률은 69.9%였지만 모든 기준을 통과한 과제는 26.4%였다. 한 화면의 완성도와 전체 경로의 성공을 따로 본다. 성공으로 본 항목도 반대 증거를 찾는다. |
| [Vision-Guided Iterative Refinement, 표 3](https://arxiv.org/html/2604.05839v1) | 렌더링을 보고 구체적으로 비평한 뒤 수정했다. 한 모델에서 미적 평가가 개선되는 동안 코드 품질 평가는 낮아졌다. 화면 비평과 코드·오디오 회귀 검증을 분리하고 이전의 더 좋은 안을 되찾을 수 있게 한다. |
| [ScreenProof, 11월 6일](https://arxiv.org/abs/2611.10234)와 [TASTE](https://arxiv.org/abs/2605.20731) | 스크린샷 오류 검출과 그래픽 선호 평가에서 자동 판정의 한계가 드러났다. 한글 자간·잘림·버튼 크기·일관성을 위치와 함께 기록한다. 자동 점수로 아름다움을 확정하지 않는다. |
| [Cookie-Bench, 표 3](https://arxiv.org/html/2605.30000v2) | 사람의 선호와 일치하는 정도가 상호작용 증거와 판단 시점에 영향을 받았다. 완전한 절차의 평균 일치율도 61.6%였다. 첫 화면을 보고 결론을 내리기 전에 반복, 저장, 비교, 취소를 실제로 조작한다. |
| [AnimWeb-Bench, 11월 6일, 그림 5](https://arxiv.org/html/2611.09769v1)와 [Beyond Screenshots](https://arxiv.org/abs/2604.26148) | Codex의 동적 페이지 재현 실험에서는 개별 프레임을 원본 해상도로 확인하고 다시 렌더한 결과를 보는 것이 유용했다. 다른 연구에서는 움직임의 의미 해석이 불안정했다. 전환 자체와 그 전환으로 현재 위치를 이해할 수 있는지를 따로 본다. |

## 보컬 연습에 맞는 차별점

- [보컬 학습의 음향 피드백 체계적 문헌고찰, 8월 20일](https://www.frontiersin.org/journals/psychology/articles/10.3389/fpsyg.2026.1920074/full)은 제공 시점과 내용에 따라 피드백을 분류하고 장기 학습 기전에 관한 근거 부족을 짚었다. 노래 중에는 즉각적인 교정 단서, 멈춘 뒤에는 비교와 다음 행동을 두는 방안을 검증한다. 이것이 모든 사람에게 최적이라는 주장은 피한다.
- [UrSinger, 12월 2일](https://www.mdpi.com/2073-431X/15/12/906)은 초보 가창자와 전문가를 포함한 43명의 평가를 보고했다. 기본 화면의 이해 용이성과 전문가가 판단 근거를 확인할 수 있는지를 별도 과제로 둔다. 만족도와 실제 가창 실력 향상은 따로 본다.
- [Singing Carrots의 피치 모니터](https://singingcarrots.com/docs/singing-carrots-pitch-monitor/), [Moises의 구간 연습](https://help.moises.ai/hc/en-us/articles/10138829000988-How-do-I-use-Sections), [Ableton Live의 테이크 비교](https://www.ableton.com/en/live-manual/12/comping/)에 각각 선례가 있다. 각 사례에서 해결한 과제와 이 앱에서 필요한 동작을 대조한다. 이 사례들은 제품의 우선순위나 정체성을 정해 주지 않는다. 이 서비스들은 관찰용이며 계정을 만들거나 연동하지 않는다.

## Codex와 로컬 구현 선택

- [12월 변경 기록](https://learn.chatgpt.com/docs/changelog)과 [GPT-6.3 Astra 공개 자료](https://openai.com/index/introducing-gpt-6-3-astra/)를 확인했다. 이 기기의 CLI는 0.177.4이고 기존 설정은 GPT-6.3 Astra 및 `max`다. 새 모델이나 별도 제공자는 필요하지 않았다. 높은 추론 설정 자체로 미적 완성도가 보장되지는 않는다.
- [프로젝트 설정](https://learn.chatgpt.com/docs/config-file/config-reference), [AGENTS.md](https://learn.chatgpt.com/docs/agent-configuration/agents-md), [저장소 스킬](https://learn.chatgpt.com/docs/build-skills)에 역할을 나눴다. [OpenAI의 하네스 사례](https://openai.com/index/harness-engineering/)와 [반응형 화면 검증 절차](https://learn.chatgpt.com/use-cases/frontend-designs)를 참고해 로컬 브라우저에서 화면을 렌더링하고 조작하는 검사를 만들었다.
- [OpenAI 프런트엔드 지침](https://developers.openai.com/api/docs/guides/frontend-prompt), [Impeccable](https://github.com/pbakaus/impeccable), [Vercel의 인터페이스 지침](https://vercel.com/design/guidelines)에서 사용 목적에 맞춘 구성, 디자인 비평과 기술 검사의 분리, 키보드·터치 검토 방법을 참고했다. 외부 스킬은 설치하지 않았다.
- [컨테이너 쿼리](https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Containment/Container_queries), [Web Animations](https://developer.mozilla.org/en-US/docs/Web/API/Web_Animations_API), [View Transitions](https://developer.mozilla.org/en-US/docs/Web/API/View_Transition_API), [모션 성능](https://web.dev/articles/animations-guide), [모션 감소](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/%40media/prefers-reduced-motion), [WCAG 2.2](https://www.w3.org/TR/WCAG22/)를 검토했다. 대상 WebView에 없는 기능은 기본 상태 전환으로 대체한다.

## 비용 경계

[속도 설정](https://learn.chatgpt.com/docs/agent-configuration/speed)에 따라 이 저장소의 표준 속도를 유지한다. 검사용 Python 스크립트는 OpenAI API를 호출하지 않는다. [Codex 요금 안내](https://learn.chatgpt.com/docs/pricing)와 [개인 플랜의 크레딧 안내](https://help.openai.com/en/articles/12642688-using-credits-for-flexible-usage-in-chatgpt-personal-plans)에 따르면 Codex 대화는 사용량을 소비하며 포함량 이후 보유 크레딧이 자동으로 쓰일 수 있다. 자동 충전이 켜져 있으면 새 결제가 가능하다. 이 설정은 계정의 지출 한도나 자동 충전을 변경하지 않는다.
