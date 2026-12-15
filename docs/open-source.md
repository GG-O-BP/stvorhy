# 공개 구현 대조와 로컬 검증

[구현별 점검표](reference-audit.md) · [Linux WebRTC·WebM과 Android·ALSA 건반](native-lesson.md) · [구조 분석·시창·발음·원격 건반의 추가 근거와 재현](source-methods-20261215.md)

2026년 12월 15일 기준으로 채택 여부는 입력 종류, 신뢰도, 시간축 보존, 수정 가능성, 오프라인 동작과 사용 조건을 함께 보고 결정했다. 링크는 검토한 구현을 가리킨다. 표의 접근법이 전부 라이브러리 의존성으로 추가된 것은 아니다.

| 공개 구현과 검토 지점 | 앱에 반영한 판단 |
|---|---|
| [pymatchmaker/matchmaker](https://github.com/pymatchmaker/matchmaker/blob/6e6f2713b5f6dc5dec51e939993b9c163189f3cf/matchmaker/dp/oltw_arzt.py) · [oltw_dixon.py](https://github.com/pymatchmaker/matchmaker/blob/6e6f2713b5f6dc5dec51e939993b9c163189f3cf/matchmaker/dp/oltw_dixon.py) · [tempo_models.py](https://github.com/pymatchmaker/matchmaker/blob/6e6f2713b5f6dc5dec51e939993b9c163189f3cf/matchmaker/utils/tempo_models.py) | 실시간 입력과 기준 시간축을 좁은 띠 안에서 갱신한다. 프레임이 빠지면 추종을 제한한다. |
| [CPJKU/accompanion](https://github.com/CPJKU/accompanion/blob/0b6141cf6d74f5655f89ba1d90955c09f48447cb/accompanion/accompanist/tempo_models.py) | 음의 경계가 바뀐 간격으로 칼만 속도 추정치를 갱신한다. 매 프레임 반주 속도가 튀는 현상을 줄인다. |
| [gillosae/phoneme-conditional-singing-analysis](https://github.com/gillosae/phoneme-conditional-singing-analysis/blob/2965c0acddb2da7a344a7aff03aee28300d3ec7e/pipeline/scaffold/phase2/alignment.py) · [features.py](https://github.com/gillosae/phoneme-conditional-singing-analysis/blob/2965c0acddb2da7a344a7aff03aee28300d3ec7e/pipeline/scaffold/phase2/features.py) | 발음 순서와 음향 관찰을 분리한다. 한글 원문, 들리는 음절, 화자별 추정 시점, 사람이 붙인 시점을 구분한다. |
| [Junst/stft-vocal-mpe](https://github.com/Junst/stft-vocal-mpe/blob/2da17b728728cf64eab5198dc9307999b6760239/mpe/features.py) · [model_pitchconv.py](https://github.com/Junst/stft-vocal-mpe/blob/2da17b728728cf64eab5198dc9307999b6760239/mpe/model_pitchconv.py) | 다중 F0는 한 성부 전용 피치 점수 경로에서 분리했다. 위상과 다중 창을 사용하는 M0TET으로 시험했다. |
| [lars76/pitch-benchmark](https://github.com/lars76/pitch-benchmark/blob/9d6bab29ce1102c519f991a71510c4746ffa0a71/score.py) · [swiftf0.py](https://github.com/lars76/pitch-benchmark/blob/9d6bab29ce1102c519f991a71510c4746ffa0a71/algorithms/swiftf0.py) | 유성음 적중, 무성 오탐, 옥타브 오류를 따로 집계한다. 모든 입력에서 동일한 엔진이 좋다고 가정하지 않는다. |
| [helenacuesta/intonation-assessment](https://github.com/helenacuesta/intonation-assessment/blob/a24c95f61ad68db511adf0dd479568a4c2329e1b/assessment.py) | 음표별 대응을 구한다. 성부가 다른 녹음과 편집 기준이 다른 테이크는 자동 향상 비교에서 제외한다. |
| [openvpi/SOFA](https://github.com/openvpi/SOFA/blob/9549c6a86d16019c817eefe4bb8183405da524cc/modules/task/forced_alignment.py) | 가사 순서와 부분 신호를 함께 사용한다. 별도의 한국어 학습 체크포인트가 필요해 기기에 있는 ZIPA 출력을 사용했다. |
| [byseon/voxalign](https://github.com/byseon/voxalign/blob/b0bede04917f93e862f3922081b399359f666194/src/voxalign/align/backends/ctc_trellis.py) | 프레임별 기호 확률에서 순서가 유지되는 경로를 구한다. 지지가 약하면 비운다. |
| [openmirlab/rmvpe-infer](https://github.com/openmirlab/rmvpe-infer/blob/bbe955d17adfbc947ddb5d5a2b79da5d72222fa0/src/rmvpe_infer/inference.py) | 음성 판정과 피치 복호화를 분리했다. 이 모델 자체의 성능은 아래 5개 경로 비교에 넣지 않았다. |
| [marl/crepe](https://github.com/marl/crepe/blob/c9b71ce61491454125a0693f584f7244f29d9884/crepe/core.py) | 정점 인접 구간과 무성 신뢰도를 분리해서 다룬다. 조정한 피치와 입력 즉시 추정값을 구분한다. |
| [spotify/basic-pitch](https://github.com/spotify/basic-pitch/blob/fa5997af0a8210982619003269994a1be25eddf3/basic_pitch/note_creation.py) | 음표 시작과 지속을 구분한다. 음표 길이와 진입 시차를 따로 표시한다. |
| [librosa/librosa](https://github.com/librosa/librosa/blob/052e15f59e858bc32effb31323284a73314eb0c3/librosa/core/pitch.py) | 시간축 연속성, 후보 간 이동, 무성 상태를 검토했다. 합창에서 각 성부의 비터비 경로를 독립적으로 찾는다. |
| [cuthbertLab/music21](https://github.com/cuthbertLab/music21/blob/564085f367b599afea761a41ebe2e3766aeab8c5/music21/chord/tools.py) | 같은 시각의 음을 구별하고 불러온 화음의 음표별 편집을 허용한다. |
| [magenta/note-seq](https://github.com/magenta/note-seq/blob/35825508885343fb06f93dc87ff491dbbf034505/note_seq/midi_io.py) | 박 단위 시각과 실제 초를 분리했다. 여러 트랙의 템포 변화를 한 시계에서 처리한다. |
| [pytorch/audio](https://github.com/pytorch/audio/blob/7840e7deba8b3f0e04d6d402cff41e4c7dc3279c/src/torchaudio/functional/_alignment.py) | 프레임과 토큰 시퀀스를 대응시킨다. 누락된 초성이나 받침을 강제로 출력하지 않는다. |
| [Junst/M0TET](https://github.com/Junst/M0TET/blob/f5b415c14178d34937b959e9fd683982c9ce0fb7/m0tet/decode.py) · [논문](https://arxiv.org/abs/2612.08680) | 최대 5성부 피치·유성 추정과 음색 벡터로 구간 사이의 순서를 맞춘다. 창 내 이동 최솟값은 단조 큐로 계산한다. |
| [Junst/VESPA](https://github.com/Junst/VESPA/blob/fcde7bfbd0ccf0e1ed90c166fc0736ac98057f35/vespa/separation.py) · [논문](https://arxiv.org/abs/2612.13907) | F0 기반 마스크를 적용하고 원본 위상과 겹쳐 복원한다. [별도 가중치, 변환과 실측](ensemble-models.md)을 참고한다. |
| [OhMyMelody](https://github.com/Fan2me/OhMyMelody/blob/73f2b95ec0b539b1be7e97c55e160cfa6085b6ca/packages/core/cfp.py) · [SwiftF0](https://swift-f0.github.io/how/) | 원곡을 분리하기 전에 피치를 구한다. 독창 가이드에는 신경망과 파형·배음 보정을 쓴다. |
| [abcjs](https://github.com/paulrosen/abcjs) · [PDF.js](https://github.com/mozilla/pdf.js) · [fflate](https://github.com/101arrowz/fflate) | 앱의 편집 가능한 박·성부 정보에서 악보를 조판하고 PDF는 쪽별로 그린다. 압축 MusicXML은 컨테이너에서 지정한 악보를 읽는다. |

## 원곡과 독창에 따른 F0 경로 선택

[MIR-1K 공개 사본](https://huggingface.co/datasets/AnhP/Mir-1k-use-DJCM-training)의 Wavfile 파일 순서에서 0부터 세어 17번부터 54개 간격으로 19곡을 뽑았다. 합계 145.35초, 20ms 기준 유성 정답 5,068개다. 오른쪽 채널로 독창을, 두 채널 평균으로 혼합 조건을 구성했다. 파일 목록과 [개별 결과](../tests/pitch-results-2026-12-15.jsonl)를 남겼다. 음원은 저장소에 포함하지 않는다.

정답 i의 시각은 (i+1) × 0.02초로 두고 가장 가까운 추정값을 대조했다. 전체 F1은 2 × 50센트 이내 적중 수 ÷ (유성 정답 수 + 유성 추정 수)다. 옥타브 오류는 11~13반음 차이, 오탐은 무성 정답에 음을 낸 횟수다. 아래 시간에는 공통 전처리와 복호화가 들어간다. 모델을 미리 불러왔고 중간 재시작과 동시 작업이 있어 시간은 대략적인 비용만 나타낸다.

| 입력 | 방법 | F1 ±50ct | 재현율 | 옥타브 오류 | 무성 오탐 | 총 처리 초 |
|---|---|---:|---:|---:|---:|---:|
| 독창 | Pitchy + 배음 | 93.74% | 95.94% | 14 | 336 | 1.4 |
| 독창 | SwiftF0 + 배음 보정 | 93.56% | 93.76% | 0 | 189 | 4.1 |
| 독창 | Mamba B | 85.88% | 86.88% | 0 | 247 | 152.3 |
| 독창 | MF-TFA B | 92.36% | 90.47% | 0 | 119 | 257.5 |
| 독창 | 두 모델 확률 평균 | 88.13% | 88.89% | 0 | 225 | 387.4 |
| 혼합 | Pitchy + 배음 | 35.07% | 38.08% | 586 | 1626 | 1.4 |
| 혼합 | SwiftF0 + 배음 보정 | 69.02% | 67.03% | 60 | 740 | 4.2 |
| 혼합 | Mamba B | 80.13% | 79.99% | 31 | 351 | 155.6 |
| 혼합 | MF-TFA B | 85.82% | 83.92% | 62 | 293 | 258.5 |
| 혼합 | 두 모델 확률 평균 | 82.43% | 81.67% | 32 | 293 | 392.6 |

이 실험 당시 원곡 분석의 기본값은 MF-TFA B였다. 혼합 F1은 단독 모델이 높았고 옥타브 오류는 두 모델 결합에서 더 적었다. 현재는 [분리 전 두 모델 결합, 분리 후 RMVPE, 분리 없이 SwiftF0](import-methods.md) 중에서 고른다. 독창은 SwiftF0 보정에서 빠른 검출보다 F1이 0.18%p 낮았으나 옥타브 오류가 14회에서 0회로, 오탐은 336회에서 189회로 줄었다. 즉시 표시에는 빠른 검출을 유지한다. 이 표본을 보고 기본값을 선택했으므로 독립 검증 점수로 해석할 수 없다. 가창 언어, 나이, 음역대와 녹음 방식이 다른 자료에서 같은 순위를 보장하지 않는다.

[비교 코드](../tests/compare-pitch.js)는 모델만 비교하기 위해 전체 독창을 한 번에 처리한다. 제품은 메모리 사용을 줄이기 위해 문맥을 붙여 나누므로 경계 부근에서 약간 다른 결과가 나올 수 있다. 개발 서버를 시작한 뒤 WAV와 같은 이름의 .pv를 한 폴더에 놓고 실행한다. 한글 발음은 [FLEURS](https://huggingface.co/datasets/google/fleurs) ko_kr test의 10015989594226850325.wav로 확인했다.

```bash
.venv-test/bin/python tests/compare-pitch.py /path/to/pairs
.venv-test/bin/python tests/diction.py /path/to/10015989594226850325.wav
```

## 발음과 시간축

- [한글 정렬](../src/audio/articulation.ts)은 기기에서 ZIPA 프레임별 출력에 발음 순서와 음절 시각을 적용한 뒤 파형 경계로 보정한다. 한글 한 음절만 처리한다. 직접 지정한 경계는 우선하며 원문은 보존한다. 위 낭독 파일의 한국어 인식 결과 40개 중 모음 위치를 추정한 것은 33개, 초성 22개, 받침 9개였다. 별도의 무음 2초에는 0개였다. 정답 경계와 대조한 결과는 아니다.
- [추종 시험](../tests/follow.test.ts)은 23개 음으로 구성한 합성 선율에서 0.86배, 1배, 1.15배의 내부 위치 평균 오차를 약 34, 14, 38ms로 측정한다. 마이크와 스피커 지연은 이 수치에 들어 있지 않다. 추종 녹음은 별도로 시작하며 자유 박자와 같은 방식으로 타이밍 점수를 보류한다. 입력 경계가 없을 때는 새 박자를 추정하지 않는다.
- 가창 평가는 [MusicJudge](https://www.isca-archive.org/interspeech_2026/saini26_interspeech.html) 등에서 다루는 다면 평가를 참고했다. [음표 대응](../src/coach/performance.ts)은 공통 시간에 관찰된 비율, 음정 중심, 강약 흐름, 시작과 끝을 나눠 보여준다. 마이크 한 개의 합창이나 입력 조건이 불명확한 녹음의 해석은 제한한다. 점수로 건강이나 발성 유형을 진단하지 않는다.
