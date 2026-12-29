# 성도 단면과 성대 상면의 근거

2026년 12월 29일까지 공개된 자료 중 음성에서 조음 위치와 성대 상태를 추정하거나 그 결과를 영상으로 검증한 연구를 선별했다. 아래 표는 논문의 방법과 앱에서 채택한 부분을 구분한다. [UCLA 음성생성 연구실 논문 목록](https://www.surgery.medsch.ucla.edu/spl/papers.htm), ISCA, PubMed와 arXiv를 확인했다. 사전 논문과 단일 화자 연구도 포함한다. 논문의 인체 영상이나 녹음을 앱에 넣거나 학습에 사용하지 않았다.

## 성도 전체의 움직임

| 자료 | 구현과 적용 범위 |
| --- | --- |
| [Azzouz 외, RT-MRI 전체 성도 역추정, 2026](https://arxiv.org/html/2603.28723v1) | 선형 켑스트럼 30개와 윤곽 좌표를 사용한다. 혀뿌리와 인두 뒷벽 사이의 최소 수평 거리, 경구개를 기준으로 한 성문 높이를 별도로 학습한다. JD3 연구개 표면을 25점으로 다시 나누어 주성분을 구한다. 원논문은 MRI의 연구개 중심선을 사용했다. 실시간 경로에서는 미래 프레임을 요구하는 양방향 LSTM 대신 인과적 평활을 사용한다. |
| [Azzouz 외, 화자 사이의 해부학적 정렬, 2026](https://arxiv.org/html/2609.29766v1) | /u/ 기준 모형에서 치아·경구개, 경추, 인두벽을 나타내는 12개 도식 기준점으로 아핀 변환을 구한다. 아래 앞니 두 점을 더한 14점 박판 스플라인으로 잔차를 보정한다. [정렬 코드](../src/tract/registration.ts)는 JD3와 삽화를 맞추며 화자 MRI가 필요한 개인별 정합은 수행하지 않는다. |
| [ARTI-6](https://arxiv.org/abs/2509.21447), [비인두 통로의 협착 추정](https://pubmed.ncbi.nlm.nih.gov/39196104/) | 입술, 혀끝과 혀몸, 혀뿌리, 연구개, 후두를 분리해서 다룬다. 연구개 모양 VS와 통로 열림 VO를 독립적으로 바꾸며 합성한다. 비강 통로가 열리는 신호가 있을 때만 비강 쪽 경로를 강조한다. |
| [TensorTract2](https://github.com/Altavo/tensortract2), [TensorTract3](https://www.essv.de/paper.php?id=1285), [Chen 외, 미분 가능한 음향 시뮬레이션](https://arxiv.org/abs/2609.36737) | Linux 선택 엔진은 기존 WavLM과 TensorTract2를 사용한다. 새 내장 모델은 학습 중 조음 변수와 음높이에서 켑스트럼을 복원하는 작은 신경망을 먼저 학습하고 고정해 역추정의 오차에 반영한다. TT3 가중치나 GPU 파동 시뮬레이터를 실행하지 않는다. |
| [깨끗한 음성과 MRI 환경의 차이](https://www.isca-archive.org/interspeech_2026/azzouz26_interspeech.html), [다른 화자의 RT-MRI 검증](https://arxiv.org/abs/2611.20432), [음질의 개인차](https://www.isca-archive.org/interspeech_2026/paver26_interspeech.html) | 마이크 응답, 잡음, 기본주파수 추적 오차를 변화시킨 학습 입력을 추가했다. 동일한 소리에 여러 자세가 대응할 수 있다. 모형의 수치를 사람에 대한 정확도나 권장 위치로 표시하지 않는다. |

## 성대를 위에서 본 모형

| 자료 | 구현과 적용 범위 |
| --- | --- |
| [Zhaoyan Zhang, 음향 기반 추정](https://pmc.ncbi.nlm.nih.gov/articles/PMC7075716/), [특징 선택](https://pmc.ncbi.nlm.nih.gov/articles/PMC8502179/), [심층 앙상블과 불확실성, 2025](https://www.surgery.medsch.ucla.edu/spl/papers/2025JASAEL_DE_BNN.pdf) | 기본주파수, 배음 차이, 주기성, 켑스트럼 돌출도와 대역별 에너지를 쓴다. 마이크에서 얻는 상대값으로, 보정된 음압과 성문 유량은 없다. 세 모델의 예측 분산과 각 모델이 추정한 잔차 분산이 클수록 강조를 낮춘다. 신뢰구간이나 질병 판정에 쓰지 않는다. |
| [Traser 외, 동적 3D MRI, 2026](https://www.surgery.medsch.ucla.edu/spl/papers/2026JASA05_Dynamic3DMRI.pdf), [Zhang 외, OCT 발성 비교, 2026](https://www.surgery.medsch.ucla.edu/spl/papers/2026JASAEL_OCT_Registers.pdf), [성대 수직 두께 검토](https://www.surgery.medsch.ucla.edu/spl/papers/2025JVoice_VFVerticalThickness.pdf) | 성대의 유효 두께와 상하 가장자리의 위상차를 구분한다. 성대가 늘어나고 얇아지는 경향을 제한된 범위에서 도식화한다. 영상에 근거한 성구 분류와 근육별 활성도 판정은 하지 않는다. |
| [Patel 외, 성문 면적 파형, 2026](https://www.surgery.medsch.ucla.edu/spl/papers/2026JSLHR_GlottalAreaMeasures.pdf), [Tianyi Zhang 외, 접촉·분리의 기하 모형, 2026](https://www.isca-archive.org/interspeech_2026/zhang26j_interspeech.pdf) | 합성 주기 64점에서 최소·최대 면적 비, 진폭의 10%를 넘는 시간 비율, 최대 면적을 구한다. 열림과 닫힘의 비대칭, 점진적 접촉·분리, 뒤쪽 틈을 [진동 코드](../src/tract/phonation.ts)에 반영한다. 화면 속 반복은 느리게 재구성한 대칭 진동이다. |
| [설골 이동과 진성대·가성대, 2026](https://pubmed.ncbi.nlm.nih.gov/42823250/), [가성대와 후두 입구의 협착, 2025](https://www.surgery.medsch.ucla.edu/spl/papers/2025JASA04_EpilaryngealConstriction.pdf), [벨팅과 외침의 MRI 비교, 2026](https://www.surgery.medsch.ucla.edu/spl/papers/2026JASAEL_Scream.pdf) | 후두 높이와 성문 틈새를 별개로 추정한다. 가성대와 연골은 위치 관계를 위한 도식이다. 특정 발성법, 손상, 압력 또는 좌우 비대칭을 판정하지 않는다. |

## 해석을 제한한 연구

- [Zhang, 반폐쇄 성도 훈련과 성문 상태, 2026](https://www.surgery.medsch.ucla.edu/spl/papers/2026JASA10_SOVTE.pdf)에서는 같은 입구 협착에도 성대 내전 상태에 따라 반응이 달랐다. 입술 개방도 하나로 성문 접촉을 정하지 않는다. 빨대와 외부 저항은 학습 조건에 없다.
- [Al Khasawneh 외, 물리 정보 신경망, 2026](https://www.surgery.medsch.ucla.edu/spl/papers/2026JASAEL_EigenmodePINN.pdf)은 유체와 상호작용하지 않는 성대의 고유 진동을 계산한다. 마이크에서 개인의 근육 긴장을 복원하는 용도로 적용하지 않았다.

## 재현 조건

[합성](../tools/tract_samples.py)과 [학습](../tools/tract_fit.py)은 로컬 VocalTractLab JD3 한 화자에서만 진행했다. 76~540 Hz의 모음 및 중간 자세를 합성했다. 기본주파수가 이 범위를 벗어나거나 배음이 모호하면 표시를 약하게 하거나 보류한다. 합성 입력은 학습 시점에만 필요하다. 단말에는 절반 정밀도 가중치와 정규화 계수, 윤곽 기저를 [묶어](../src/tract/acoustics.json) 제공한다.

[검사 절차](../tests/README.md#마이크로-성도-추정하기)는 동일 합성기의 별도 표본에서 기기 내 추정기를 측정한다. 실제 사람의 성대 장력, 실제 근육 동원, MRI·내시경과의 일치도는 확인하지 않았다. 화살표는 [발성 역학](https://pubs.aip.org/asa/jasa/article/140/4/2614/920673/Mechanics-of-human-voice-production-and-control)에서 설명하는 현의 유추를 이용한 상대 신장 표시다. 기본주파수로 길이를 근사하고 주기 중 열린 시간과 길이로 두께를 근사해 무단위 지표를 구한다. 개인의 성대 질량·물성은 알 수 없다. 점선 경로는 소리가 전달되는 공간을 표시하며 공기의 양이나 속도를 재지 않는다.

## 합성음 검증

VocalTractLab JD3의 합성음 24,576개 중 23,040개로 학습했다. [기기 내 추정 경로](../tests/tract_inversion.py)에 남은 1,536개의 파형과 합성 시 지정한 기본주파수를 넣었다. 입력 선별을 통과한 1,506개에 대해 다음 결과를 얻었다. 30개는 보류했다. 화자, 합성기, 녹음 환경이 달라진 경우와 실시간 피치 검출 오차, 화면용 평활, TensorTract2 보정은 이 검사에 포함되지 않는다.

| 비교 대상 | 평균 절대 오차 | 피어슨 상관계수 |
| --- | ---: | ---: |
| 성문 중심면의 높이를 나타내는 위쪽 윤곽 시작점 | 1.55 mm | 0.951 |
| 연구개 끝의 세로 위치 | 0.99 mm | 0.924 |
| 혀뿌리와 인두 뒷벽 사이의 최소 가로 폭 | 1.03 mm | 0.966 |
| 비강 쪽 열림 제어값 (0~1) | 0.048 | 0.969 |
| 주기 중 성문 최소 면적 / 최대 면적 | 0.037 | 0.930 |
| 성문 면적이 최솟값에서 진폭의 10%를 넘긴 시간 비율 | 0.039 | 0.904 |

위치는 삽화로 변환하기 전의 합성 좌표다. 고정점과 입술까지 포함한 124개 점의 좌표 성분별 제곱평균제곱근 오차는 1.44 mm였다. 상면 그림은 좌우 대칭을 가정한다. 뒤쪽에 틈이 남는 모양은 같은 면적 비를 만족하는 여러 가능성 중 하나다.

### 한 변수씩 바꾼 별도 비교

160 Hz로 발성한 아·이·우에서 각각 한 변수만 바꿨다. 각 조건에서 발성 시작 650~750 ms에 끝나는 2,048표본 구간 11개의 중앙값을 사용했다. 아래는 기존 내장 모음 대조와 새 내장 추정기의 비교다.

| 조건 | 합성기 변화 | 기존 추정 | 새 추정 |
| --- | ---: | ---: | ---: |
| 아에서 후두를 올릴 때 성문 높이 | +10.00 mm | +1.65 mm | +10.24 mm |
| 우에서 비강 쪽을 열 때 연구개 끝 높이 | −5.44 mm | −0.84 mm | −5.82 mm |
| 같은 우에서 고정한 성문 높이 | 0.00 mm | +13.96 mm | 약 −0.5 mm |
| 이에서 통로를 닫고 연구개 모양만 바꿀 때 연구개 끝 높이 | +5.00 mm | +0.32 mm | +2.00 mm |
| 우에서 통로를 닫고 연구개 모양만 바꿀 때 연구개 끝 높이 | +5.00 mm | −0.37 mm | +2.97 mm |
| 같은 우에서 고정한 성문 높이 | 0.00 mm | −2.43 mm | −6.12 mm |

우에서 비강 쪽 통로가 닫힌 채 연구개 모양만 바뀌자, 고정된 성문 높이도 내려간 것으로 추정했다. 이 조건에서는 연구개와 후두의 움직임을 분리하는 오차가 커졌다. 같은 합성기에서의 비교만으로 실제 사용자의 해부학적 정확도를 알 수 없다.
