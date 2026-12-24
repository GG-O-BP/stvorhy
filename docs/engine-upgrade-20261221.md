# 분석 엔진 교체 기록 · 2026년 12월 21일

> 이 문서는 12월 21일의 설치와 시험 기록입니다. 12월 22일판의 [가창 트레이너](next-tools.ko.md)는 일본어 소절만 다룹니다. 한국어 화면과 한글 독음은 계속 사용할 수 있습니다. 아래 한국어 인식·정렬 기록은 당시의 엔진 시험을 재현하기 위한 자료입니다.

새 원곡은 보컬을 먼저 분리하고 RMVPE로 분석한다. 보관함의 기존 피치와 수동 편집은 그대로 둔다. 별도 설치 파일이 없을 때도 기본 빌드에서 불러오기, 마이크 녹음, 악보, 교재와 오프라인 분석을 쓸 수 있다. 선택 모델은 설치할 때만 외부에서 받는다. 추론 단계에서는 로컬 파일과 현재 기기 안의 프로세스를 이용한다.

## 우선 검토 항목

| 기능 | 적용한 변경 | 작동 범위와 대체 경로 |
|---|---|---|
| 원곡의 주선율 | [분리 후 RMVPE](../src/audio/rmvpe.ts)를 기본으로 지정하고 분리 전 MF-TFA B 단독을 추가했다. | 기존 Mamba B와 MF-TFA B 합산, 무반주 SwiftF0도 열 수 있다. 기존 실험의 [19개 클립 결과](import-methods.md#분리한-보컬의-음정)는 선택 근거로만 사용했다. |
| 보컬 분리 | [SubRoformer Base 4-stem FP16](https://huggingface.co/archimickey/SubRoformer)을 설치하면 분리 후 피치 경로에 우선 사용한다. | Linux의 `sub` 팩. 두 채널을 같은 시계로 48 kHz로 바꾸고 44.1 kHz로 복원한다. 가이드 길이를 검사하고 원곡 좌우 평균에서 빼서 반주를 만든다. |
| 리드와 코러스 | [Duality + KARA 2](https://huggingface.co/musetric/mel-band-roformer-duality-kara2-student-onnx)의 두 복소 마스크를 순차 적용한다. | `duality` 팩. 리드는 가이드에, 코러스는 반주에 남긴다. 분리 전 피치 경로와 SubRoformer를 쓰지 않는 분리에 적용한다. 실패하면 SC-Former가 처리한다. |
| 한국어 가사 인식 | [Qwen3-ASR](https://github.com/QwenLM/Qwen3-ASR)의 1.7B, 0.6B를 차례로 탐색한다. | Linux의 `qwen17`, `qwen` 팩. 20초씩 처리하고 결과가 없으면 Zipformer로 돌아간다. 가창에서는 반주·발음·호흡과 구간 경계가 인식에 영향을 준다. |
| 발음 분석 | [ZIPA Large CRCTC 500k](https://huggingface.co/anyspeech/zipa-large-crctc-500k) INT8을 음소 분석과 한국어 정렬에 연결했다. | `zipa-large` 팩. NS가 있으면 NS부터 시도한다. 두 팩의 토큰 표는 기본 Small과 바이트 단위로 같다. |
| 모음 지도 | 공명 주파수의 [상한을 여러 값으로 설정](https://doi.org/10.1515/lingvan-2020-0051)하고 시간에 따른 후보를 연결한다. | 기본. 7개 Burg 상한에서 F1과 F2의 실제 관측 쌍을 선택한다. 동적 계획법을 직접 구현했다. 신호가 끊기면 경로를 나눈다. |
| 실수 FFT | [PFFFT](https://github.com/jkl1337/pffft-ng.wasm) WASM SIMD로 교체했다. | 기본. 크기별 계획과 작업 버퍼를 재사용한다. 미지원 환경 및 일부 정밀·복소 연산에는 fft.js를 유지한다. |
| 실시간 박자 | [Beat This! Live Zero](https://github.com/CPJKU/beat_this_live)를 ONNX로 내보내 마이크 워커에 연결했다. | 기본. 최근 2.54초를 최대 160 ms마다 분석한다. 계산 중인 요청이 있으면 건너뛴다. 전문가 화면에 추정 BPM을 표시하고 재생·녹음 시계는 변경하지 않는다. |
| 음표 경계 | [GAME 1.0.3 Small](https://github.com/openvpi/GAME/releases/tag/v1.0.3)의 ONNX 그래프 5개를 실행한다. | 비상업용 `game` 팩. 20초 단위로 자르고 양끝에 문맥을 둔다. 음표 이동에 예측 피치를 쓰며 측정 통계는 실제 피치로 구한다. 수동 분할·합치기가 우선이다. |
| 가이드와 반주 정렬 | [MrMsDTW](https://www.audiolabs-erlangen.de/content/05_fau/professor/00_mueller/03_publications/2016_PraetzlichDriedgerMueller_MrMsDTW_ICASSP.pdf)의 다중 해상도 경로를 공격음·크로마에 맞게 구현했다. | 기본. 부분 격자를 최대 129 × 129로 제한한다. 단조 경로의 기준점을 기존 시차와 속도 추정에 사용한다. |
| 배속과 키 | [Rubber Band R3](https://breakfastquay.com/rubberband/integration.html)와 [Signalsmith Stretch](https://github.com/Signalsmith-Audio/signalsmith-stretch)의 보컬 포먼트 보정을 적용했다. | 기본. 250 ms 초과 보컬 키 변경은 R3의 2회 처리를 우선한다. 짧은 입력과 R3 실패에는 Signalsmith를 쓴다. 목표 샘플 수를 두 트랙에 동일하게 적용한다. |
| 악보 | [OpenSheetMusicDisplay](https://github.com/opensheetmusicdisplay/opensheetmusicdisplay)와 [Verovio](https://github.com/rism-digital/verovio)를 지연 로드한다. | 기본. 편집은 4마디, 실시간 읽기는 2마디씩 표시한다. 위치만 움직이면 강조 표시만 갱신한다. 렌더링이나 음표 대응에 실패하면 abcjs를 쓴다. |
| 브라우저 추론 | [ONNX Runtime WebGPU EP](https://onnxruntime.ai/docs/tutorials/web/ep-webgpu.html)를 대형 모델에 적용했다. | 기본. 어댑터가 없거나 세션 생성·계산이 실패하면 WASM으로 재실행한다. SwiftF0와 작은 분류기는 호환성을 위해 WASM을 쓴다. |
| Android 음색 | [ONNX Runtime Android](https://onnxruntime.ai/docs/execution-providers/Xnnpack-ExecutionProvider.html) 1.32.0에서 보조 음색 모델을 XNNPACK으로 실행한다. | Android 전용. 별도 추론 스레드를 사용한다. 실패하면 동일 입력을 WASM에서 처리한다. |
| Android 녹음 | [Oboe](https://github.com/google/oboe) 1.11.2의 AAudio 입력을 추가했다. | Android 9 이상에서 선택한 장치와 48 kHz 모노 조건을 확인한다. 열 수 없으면 기존 AudioRecord로 돌아간다. Bluetooth 입력 차단과 출력 경로 설정을 유지한다. |

## 조건부 항목의 날짜와 적용 범위

날짜는 공개 저장소의 UTC 기록을 사용했다. 원본 가중치, 패키지와 변환본의 날짜를 구별했다. 앱에서 직접 구현한 방법은 앱 파일을 편집한 날짜 대신 근거 논문의 최초 공개 연도를 비교했다. 논문과 실행 파일의 공개 시점이 다르면 각각 표시했다. 일자가 확인되지 않은 논문은 일수 차이를 계산하지 않았다.

| 대상 | 현행 → 후보 | 결과 |
|---|---|---|
| 실시간 피치 | [Pitchy 4.1.0](https://registry.npmjs.org/pitchy) 2024-01-04 → [RT-SWIPE](https://github.com/groupmm/real_time_swipe) CMMR 2025, 저장소 생성 2025-09-27 · 632일 | 64 ms 입력에 맞춰 5개 해상도와 소수 배음 커널을 구현했다. 후보 주변은 정규화 자기상관으로 정밀화한다. SwiftF0 보정과 배음 추정은 유지한다. |
| 분리 후 피치 | [RMVPE](https://github.com/Dream-High/RMVPE) 가중치 2023-07-11 → [TorchFCPE 최초 배포](https://pypi.org/project/torchfcpe/0.0.1/) 2023-12-13 · 155일 | 실제 변환은 [0.0.4](https://pypi.org/project/torchfcpe/0.0.4/) 2024-03-06 · 239일. 두 검출기를 선택할 수 있다. |
| 한국어 음성 인식 | [Zipformer](https://huggingface.co/k2-fsa/sherpa-onnx-zipformer-korean-2024-06-24) 2024-06-24 → [Icefall 174M](https://huggingface.co/kangkyu/icefall-asr-ko-streaming-zipformer-174m) 2026-05-08 · 683일 | `ko-stream` 팩. 한국어 발음 변환에서 구간별로 인코더 상태를 유지한다. 마이크 받아쓰기 기능은 제공하지 않는다. |
| 발음 모델 | [Small 500k](https://huggingface.co/anyspeech/zipa-small-crctc-500k/commits/main) → [Small NS 700k](https://huggingface.co/anyspeech/zipa-small-crctc-ns-700k/commits/main), INT8 ONNX 공개일 모두 2026-02-12 · 0일 | 비상업용 `zipa-ns` 팩. NS → Large → Small 순서로 연다. |
| 한국어 정렬 | [ZIPA](https://aclanthology.org/2025.acl-long.961/) ACL 2025년 7월 → [Qwen3-ForcedAligner](https://arxiv.org/abs/2601.21337) 논문 2026-01-29 | ASR 팩과 함께 0.6B 정렬기를 설치한다. 단어 단위 시각을 이용한다. 단어 안의 음절 시각은 추정치다. |
| 입력한 가사 정렬 | ZIPA ONNX 2026-02-12 → [Echora Kara 300M](https://huggingface.co/hcxlabs/echora-kara-300m/commits/main) 최초 모델 2026-11-06 · 267일 | 비상업용 `kara` 팩. 한글 한 음절씩 지정한 구간의 시작점을 찾고 ZIPA로 음소를 맞춘다. 누락·역순·범위 초과가 있으면 원래 시각을 사용한다. |
| 오프라인 박자 | [Beat This! v1.0](https://github.com/CPJKU/beat_this/releases/tag/v1.0) 2024-10-18 → [MD Beat This! v1.0](https://github.com/fosfrancesco/md_beat_this/releases/tag/v1.0) 2026-11-04 · 747일 | 연구용 `md` 팩. 확산 8단계와 고정 시드를 쓴다. 수동 BPM은 우선 적용한다. |
| 곡 구조 | [LinkSeg 7원 분류](https://github.com/morgan76/LinkSeg/commits/main/data/model_7_classes.pt) 2024-10-20 → [SongFormer](https://huggingface.co/ASLP-lab/SongFormer/commits/main) 2025-09-30 · 345일. 웹 변환본도 [2026-07-05](https://github.com/elicwhite/LinkSeg-web/commits/main/hf/linkseg_7c.onnx) → [2026-07-18](https://huggingface.co/akineAItech/CUE-Uttaro-SongFormer-ONNX) · 13일 | 비상업용 `songformer` 팩. 24 kHz 인코더의 25 Hz 출력을 3프레임씩 묶는다. 30초 고정 그래프 때문에 긴 문맥은 15초 이동한 두 번째 창으로 근사한다. 원 논문의 장문맥 추론과 차이가 있다. |
| 추종 반주 | Dixon 2005·Arzt 계열 온라인 DTW → [Nakamura 등의 Outer-Product HMM](https://arxiv.org/abs/1404.2313) 2014 공개, 2016 저널 | 기본. Viterbi의 반복·건너뛰기 전이에 출발과 도착 비용을 분리하는 방법을 적용했다. 소리가 나는 구간 안에서만 후보를 고른다. |
| 비브라토 | [VibE-SVC](https://arxiv.org/abs/2505.20794) 2025-05-27 → [STARS](https://arxiv.org/abs/2507.06670) 2025-07-09 · 43일 | 영어·중국어 가사가 있는 다국어 가이드에서 전문가 화면의 STARS 분석을 실행한다. 지원 범위의 음소별 검출만 교체하고 측정한 초당 변동 수는 보존한다. 한국어와 실시간 분석은 기존 신호 분석을 쓴다. |
| 복수 발성 기법 | VocalSet 2018, [트왱 음향 연구](https://pubmed.ncbi.nlm.nih.gov/38656176/) 2024 → [GTSinger](https://arxiv.org/abs/2409.13832) 2024-09-20 | 한국어 자료로 6개 독립 출력을 재학습했다. 검증 성능이 낮아 `gt` 설치 시 전문가 화면의 연구용 점수로 한정했다. 자료에 트왱·벨팅 정답이 없어 이 출력으로 자동 판정하지 않는다. [트왱 공명 분석](twang-check-20261221.md)은 가창 언어와 무관하게 모든 시점에서 별도로 실행한다. |
| CPP·CPPS | 동일한 [파워 켑스트로그램](https://praat.org/manual/PowerCepstrogram__Get_CPPS___.html)에 두 평활화 조건 사용 | 전문가 화면에서 CPP와 CPPS를 나란히 제공한다. Ngan과 Praat에 같은 시간·퀘프런시 평균 창을 적용했다. |

[voice2mode](https://arxiv.org/abs/2602.13928)는 기존 [Vibrato v2.2](https://huggingface.co/Vibrato-ai/vibrato-v2)의 배포보다 앞서고 발성 모드 분류 체계도 다르다. Media3 Transformer도 현재 영상 경로의 Mediabunny 1.66.7보다 앞서므로 이 두 대안은 교체에서 제외했다. 배포 버전이 새롭다는 사실만으로 가창 분석 정확도의 개선을 가정하지 않았다.

## 설치와 오프라인 사용

기본 빌드는 Node.js 24에서 `npm ci`, `npm run build`, `npm start` 순으로 실행한다. 동봉한 FCPE와 Beat This! Live Zero는 [변환 스크립트](../tools/convert-pitch-beat.py)로 PyTorch와 ONNX Runtime CPU 출력을 비교했다. [체크섬](../MODELS.sha256)을 확인하려면 저장소 루트에서 `sha256sum --check MODELS.sha256`을 실행한다. PFFFT와 모델 목록을 빌드 전에 생성하므로 새 설치에서 독립적으로 TypeScript 검사만 실행할 때에는 먼저 `npm run prepare:audio`를 실행한다.

### 웹 모델

Python 3.11 이상에서 필요한 팩만 지정한다. [배포 파일 목록](../tools/engine-packs.json)의 고정 주소에서 다운로드하고 각 SHA-256이 일치해야 설치한다. `--from-dir 경로`로 팩 이름별 하위 폴더에 원본 파일을 둔 로컬 캐시를 사용할 수도 있다.

```sh
python3 tools/engine-packs.py duality zipa-large ko-stream
npm run build
```

Duality와 174M은 Apache-2.0, ZIPA Large는 CC BY 4.0이다. 174M 배포 전 [한국어 모델 카드](https://huggingface.co/kangkyu/icefall-asr-ko-streaming-zipformer-174m/blob/main/README_ko.md)의 학습 자료와 AI Hub 관련 안내도 확인한다. ZIPA NS와 GAME은 CC BY-NC-SA 4.0, SongFormer 변환본은 [MusicFM·MuQ·SongFormer의 조건](https://huggingface.co/akineAItech/CUE-Uttaro-SongFormer-ONNX/blob/main/NOTICE.md)이 함께 적용되며 비상업용이다.

```sh
python3 tools/engine-packs.py --noncommercial zipa-ns game songformer
npm run build
```

웹 팩은 `public/runtime/engines` 아래에 설치된다. 이 디렉터리가 있는 동안 이후 웹·네이티브 빌드에도 포함된다. 일반 배포본을 만들려면 해당 폴더를 프로젝트 밖에 보관하고 다시 빌드한다. 비상업용 팩을 설치한 빌드는 별도 작업 디렉터리에서 관리한다. 시험한 기본 빌드는 약 572 MiB, 웹 팩 7개를 모두 넣은 빌드는 약 2.2 GiB다. 브라우저의 오프라인 저장 용량과 작업 메모리를 확인한다. 장시간 CPU 분리는 느릴 수 있다.

### Linux의 로컬 분석

Python 3.11 이상과 Git, [uv](https://docs.astral.sh/uv/)를 이용한다. 설치 스크립트는 Python 3.12 환경과 PyTorch CPU를 구성한다. 패키지 설치와 공개 체크포인트 다운로드에 네트워크가 필요하다. 모델 저장 폴더는 공개 웹 루트 밖에 둔다. 선택한 팩은 로컬 서버나 Linux 앱을 시작할 때 같은 환경 변수를 전달하면 검색한다. 서버와 탭을 다시 열면 선택이 갱신된다.

```sh
export STVORHY_ENGINES="$HOME/.local/share/stvorhy/engines"
python3 tools/install-engines.py "$STVORHY_ENGINES" sub qwen qwen17
python3 tools/install-engines.py "$STVORHY_ENGINES" --verify sub qwen qwen17
npm start
```

- SubRoformer는 MIT, [Qwen3-ASR 0.6B](https://huggingface.co/Qwen/Qwen3-ASR-0.6B)·[1.7B](https://huggingface.co/Qwen/Qwen3-ASR-1.7B)·[ForcedAligner](https://huggingface.co/Qwen/Qwen3-ForcedAligner-0.6B)는 Apache-2.0이다. 메모리가 작은 PC에서는 `qwen`만 지정해도 정렬기를 설치한다.
- [MD Beat This!](https://github.com/fosfrancesco/md_beat_this#license)는 연구용 CC BY-NC 4.0이다. [Echora Kara](https://github.com/hcx-labs/echora-kara)는 AGPL-3.0 코드와 CC BY-NC 4.0 가중치를 사용한다. 다국어 음소 변환은 시스템의 eSpeak NG가 필요할 수 있다. [STARS 영·중 가중치](https://huggingface.co/verstar/STARS)는 명시적인 재배포 허가를 확인하지 못해 기본 배포에서 제외했다. 허용 범위에서만 개별 설치한다.
- `gt`는 [GTSinger](https://huggingface.co/datasets/AaronZ345/GTSinger) 한국어 가창 136개와 주석의 해시를 검사하고 [훈련 스크립트](../tools/train_gt.py)를 실행한다. 자료와 파생 모델을 비상업 연구용으로 관리한다. 이 출력만은 웹 팩에 들어가므로 재빌드한다.
- 웹에서는 같은 출처의 localhost 또는 127.0.0.1 요청만 허용한다. Tauri Linux는 고정된 작업 이름과 표준 입출력 파이프를 쓴다. 오디오를 외부 모델 서비스로 보내지 않는다. 가사 정렬은 로컬 임시 파일을 사용한다. 기본 Android 앱과 정적 웹 호스팅은 Python 프로세스를 사용하지 않는다.

```sh
python3 tools/install-engines.py "$STVORHY_ENGINES" --noncommercial md kara gt
python3 tools/install-engines.py "$STVORHY_ENGINES" --local-research stars
npm run build
```

[설치 스크립트](../tools/install-engines.py)는 소스 커밋과 [가중치 해시](../tools/desktop-packs.json)를 지정한다. 직접 열람·복제하거나 재배포할 때에는 [프로그램 배포 안내](../DISTRIBUTION.md)와 각 원본의 이용 조건을 함께 확인한다.

## 검증 기록

- Node.js 테스트 206개와 Rust 테스트 5개, 모델 파일 37개의 SHA-256 검사가 통과했다. 요구사항 대장 95건과 정적 검사 5개 묶음도 대조했다. 이 검사에는 실기기에서의 품질 평가가 포함되지 않는다.
- Chrome의 가이드 330 Hz와 합성 마이크 440 Hz를 녹음하고 트랙을 따로 내보냈다. 두 피치가 구별됐으며 UI 오류가 없었다. 음원 불러오기 실패 응답은 별도의 모의 입력으로 확인했다.
- Android의 ARM64와 x86_64 릴리스 APK에서 모델·화면·오디오 라이브러리 구성과 ZIP·ELF의 16 KiB 정렬을 확인했다. ONNX Runtime이 추가한 통계 수집 시작 구성 요소를 제거하고 [세션 환경의 통계 수집](https://onnxruntime.ai/docs/api/java/ai/onnxruntime/OrtEnvironment.html)도 껐다. APK 검사에서 해당 시작 구성 요소가 다시 들어오면 실패한다.
- Android API 36 x86_64 가상 기기에서 동일한 ONNX Runtime 1.32.0과 `timbre.onnx`로 별도 추론 시험을 했다. 9 × 512 합성 입력에서 CPU와 XNNPACK을 활성화한 세션 모두 0.99997795와 0.001999706을 반환했다. 실제 발성의 판정 정확도나 기기별 처리 속도는 이 시험에서 알 수 없다.
- 같은 가상 기기에서 비행기 모드로 실행하고 Oboe 1.11.2의 AAudio 입력을 확인했다. 녹음 중 48 kHz 모노 세션이 1개였고 중지 3초·7초 뒤에는 0개였다. 통신용 출력 경로는 잡히지 않았다. 에뮬레이터의 가상 마이크에 220 Hz 신호를 보냈지만 앱에는 무음이 들어왔다. 실제 마이크의 음높이와 지연, ARM64 실기기 동작은 확인하지 못했다.
- Android 화면 재생성 중 이미 종료한 내보내기 큐에 정리 작업을 다시 보내던 오류를 수정했다. 마이크·음색 처리와 내보내기 모두 중복 종료를 처리한다. 가상 기기에서 앱이 열린 다음 홈 화면에 갔다가 같은 프로세스로 돌아오는 시험은 두 번 통과했다. CPU 부하가 높은 상태에서 초기 로딩 중 시스템 UI와 앱의 응답 지연이 있었다. `am start -f 0x10008000`으로 실행 중인 작업을 강제로 교체하면 종료 기록은 `EXIT_SELF` 상태 0이며, 네이티브 런타임에 이미 해제된 잠금을 사용했다는 경고가 남았다. 이 상황의 자동 복귀는 확인하지 못했다.
- Chrome의 SwiftShader 소프트웨어 어댑터에서 WebGPU 세션과 WASM 세션에 같은 음색 모델과 합성 입력을 사용했다. 두 출력의 최대 절댓값 차이는 5.97 × 10⁻⁸ 이하였다. 실제 GPU 성능 측정에는 사용할 수 없는 결과다.
- Linux 릴리스 앱을 별도의 홈 디렉터리와 가상 오디오 장치로 실행했다. Tauri의 앱 내 호출을 통해 설치한 분석기 6개를 발견했다. 같은 경로로 SubRoformer에 1초짜리 스테레오 합성음을 보냈다. 응답 길이는 44,100표본이고 모든 값이 유한했으며 무음도 아니었다.
- 일반 웹 ZIP 생성 전 GAME·ZIPA NS·SongFormer·GTSinger 폴더를 각각 감지해 기존 파일을 덮어쓰기 전에 중단하는지 확인했다.
- 7초 공개 한국어 가창을 Chrome에 불러오고 가이드·반주 길이, 음높이 저장, 재열기와 0.75배속·+2반음 변경을 확인했다. 다섯 피치 경로에서 길이와 정렬 검사를 통과했다. 같은 입력에서 선택 빌드는 분석 437프레임 중 355개에 GAME 음표, 413개에 GTSinger 점수를 저장했다. 이 개수는 정답률을 나타내지 않는다.
- Qwen3-ASR 두 크기와 정렬기에서 한국어 가창의 시작점 7개를 얻었다. Echora는 가사 3줄의 시각을 반환했다. SubRoformer에 1초 스테레오를 넣어 유한한 44,100표본을 확인했다. STARS는 영어 가사와 합성 오디오로 실행을 확인했다. 합성음과 다른 텍스트를 맞춘 시험은 인식 정확도 평가에 사용하지 않았다.
- Duality의 두 마스크와 잔차를 임의의 좌우 신호로 검사했다. 브라우저 CPU에서 실제 그래프로 2초 입력 1회를 처리하는 데 Duality 약 51초, SongFormer 약 66초가 걸렸다. 모델 로딩을 포함한다. SongFormer는 30초 이하에서 인코더 중복 실행을 생략하고 2초에 33개 구간을 반환했다. 이 두 팩은 오프라인 파일 분석 전용이다.
- GTSinger는 11,164개 창을 사용했고 가수 3명 중 1명을 매번 제외하고 예측을 합쳐 F1을 구했다. 혼성 0.2394, 가성 0, 브레시 0.0594, 인두 발성 0.1466, 글리산도 0.3036, 비브라토 0.0255였다. 화자 차이와 불균형이 커서 이 모델로 코칭을 자동화하지 않았다.
- Node 24에서 16 kHz, 220 Hz 합성음을 써서 변경 전 커밋 `353a3f4`와 변경 후를 번갈아 실행했다. 1회에 1,200창씩 10회 반복하고 앞의 3회를 제외한 중앙값이다. 한 번의 순·역변환은 1,024점 20.64 → 4.96 µs, 4,096점 95.91 → 20.67 µs였다. 프레임 전체는 64.69 → 66.44 µs였다. RT-SWIPE 첫 구현의 153.36 µs에서 후보 탐색과 자기상관을 최적화했다. 같은 CPU에서도 부하에 따라 달라진다.
- Chrome에서 33개 CFP 블록은 사전 계산과 보조 워커 차단 시 일치했다. 논리 코어를 2개와 8개로 노출한 실행에서 음원·피치·프레임 해시가 같았다. WASM 시작 실패를 유도한 재시도도 일치했다. 실제 WebGPU의 속도와 전력은 측정하지 않았다.
- 390 × 844에서 긴 한글 파일명은 두 줄로 유지됐고 다섯 경로 모두 설명과 불러오기 버튼이 겹치지 않았다. 악보의 음자리표·쉼표·가사와 현재 음표 강조를 확인했다. 한 번의 데스크톱 녹음 시간 초과 후 전체 화면 검사를 재실행했다. 1380 × 910과 390 × 844에서 각각 27개 상태, 나머지 6개 조건에서 각각 4개 상태를 통과했다.
