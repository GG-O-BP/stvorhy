# 분석 방식과 검증 기록

2026년 12월 15일 추가한 [음악 구조 분석과 교재의 검증 기록](docs/source-methods-20261215.md)은 Beat This!와 LinkSeg의 변환·비교 실험, 양자화 전후의 차이, 적용 범위를 다룹니다. [구현 대장](docs/reference-audit.md)과 [모델 변환 도구](tools/convert-structure.py)에서 사용 위치와 재현 절차를 확인할 수 있습니다.

아래는 2026년 12월 14일에 확인한 버전과 이 프로젝트에서 직접 측정한 결과입니다. 파일별 해시는 [MODELS.sha256](MODELS.sha256)에 있습니다. 원본 데이터의 권리와 표시 사항은 [제3자 고지](public/THIRD-PARTY.txt)에 정리했습니다.

## 실시간 분석

1. 웹과 Linux에서는 Web Audio가 마이크의 자동 이득 조절, 잡음 억제, 반향 제거를 해제하도록 요청합니다. 기기에 따라 무시될 수 있습니다. AudioWorklet에서 1,024샘플씩 받고 미지원 환경에서 ScriptProcessor를 사용합니다. Android 앱은 아래의 네이티브 입력을 씁니다. 모든 환경에서 원본 구간을 44.1 kHz 모노로 기록합니다. 입력이 끝나면 마이크 트랙을 해제합니다.
2. [Pitchy 4.1.0](https://github.com/ianprime0509/pitchy)의 McLeod 추정기로 우선 피치와 주기성을 얻습니다. RMS와 피크는 피치용 16 kHz 변환 전 50 ms 창에서 측정합니다. 64 ms 창에서 주기성이 0.8 미만이거나 피치가 범위를 벗어나면 아래의 배음 추정을 시도합니다.
3. [SwiftF0 0.3.0](https://pypi.org/project/swift-f0/0.3.0/)의 ONNX 신경망이 16 kHz PCM을 16 ms 간격으로 처리합니다. 범위는 46.875–2,093.75 Hz입니다. 유성 점수가 0.5 이상이면 신경망 값을 사용하되, Pitchy 주기성이 0.91 이상이고 차이가 35 ct 이내면 정밀한 초기 값을 유지합니다. 초기 피치는 가는 초록 실선으로 표시합니다. 이후 176 ms의 음성과 처리 시간이 확보되면 같은 시점의 음높이를 보정하고 굵은 실선으로 표시합니다. 실시간 초기 피치, SwiftF0 보정, 음색 분석은 별도 워커에서 실행합니다. 보정을 기다리는 최대 256개 프레임 중 최근 구간부터 최대 320 ms씩 묶어 녹음 원본을 분석합니다. 모델별로 한 번에 하나의 요청만 보내고 여유가 생길 때 이전 구간도 처리합니다. 입력 감지 기준을 넘겼다면 초기 피치가 없어도 보정합니다.
4. [ONNX Runtime Web](https://onnxruntime.ai/docs/tutorials/web/deploy.html) 1.31.1을 별도 워커의 WASM 실행 제공자로만 호출합니다. 세션은 단일 스레드이며 WebGPU, WebGL, CUDA, 클라우드 추론을 사용하지 않습니다. 운영체제의 화면 합성은 별개입니다.
5. 주파수 분석은 [fft.js](https://github.com/indutny/fft.js)와 Hann 창을 사용합니다. [Ngan 0.3.0](https://github.com/wrinh/ngan) 또는 지원되지 않는 WebView에서 [praat-wasm 6.4.6200](https://github.com/reynoldsnlp/praat.github.io)을 로드합니다. 양쪽 엔진 수치에는 차이가 있을 수 있으므로 재평가는 같은 엔진에서 권장합니다.

### Android 마이크와 출력 경로

WebView의 녹음이 끝난 뒤에도 통화용 출력 장치 지정이 남는 현상을 줄이기 위해 Android 앱의 녹음·모니터링에는 별도의 AudioRecord를 사용합니다. 녹음기에서만 [입력 장치를 선택](https://developer.android.com/reference/android/media/AudioRecord#setPreferredDevice(android.media.AudioDeviceInfo))합니다. 블루투스 마이크는 선택 대상에서 제외하고 실제 녹음 경로가 Bluetooth SCO 또는 BLE 헤드셋으로 바뀌면 입력을 종료합니다. 앱은 시스템 통화 모드나 블루투스 SCO를 설정하지 않으며 MODIFY_AUDIO_SETTINGS 권한을 요청하지 않습니다.

지원 기기에서는 UNPROCESSED, 나머지는 VOICE_RECOGNITION 소스로 48 kHz 모노 PCM16을 받습니다. 20 ms 단위로 전달하고 첫 패킷 이후에는 누적 샘플 수로 시간을 정합니다. 입력 루프는 정지와 앱 전환 시, 오류 발생 시에도 녹음기를 해제합니다. 기기별 처리나 블루투스 전송 지연은 다를 수 있습니다.

### 언클린 보컬과 배음 추정

기본 입력 감지 기준이 −55 dBFS일 때 배음 추정은 −40 dBFS부터 시도합니다. 감지 기준을 낮추면 이 기준도 함께 내려갑니다. 감지 기준을 높였을 때도 배음 추정은 −40 dBFS와 입력 감지 기준 중 더 큰 쪽에서 작동합니다. 1,024점 FFT 피크를 보간해 여러 배음의 간격이 맞는지 살펴보고 해당 주기만큼 떨어진 파형의 상관을 확인합니다. 직전 후보와 일치하거나 한 창에서 배음과 반복성이 충분히 뚜렷한 경우에만 표시합니다. 이전 음을 무음까지 연장하지 않습니다.

SwiftF0 점수가 0.5 미만이면 원칙적으로 피치를 비웁니다. 배음 추정치가 있고 왜곡 점수가 0.7을 넘으면, 해당 주기에서 파형 상관이 0.35 이상이거나 SwiftF0 점수가 0.25 이상이면서 두 추정치의 차이가 100 ct 미만인 경우에 한해 배음 추정치를 유지합니다. 음색 모델이 아직 준비되지 않았을 때는 두 추정치가 일치하는 조건만 씁니다. 이는 앱에서 정한 경험적 기준입니다. 전문가 화면과 CSV의 SwiftF0 신뢰도는 모델이 출력한 원래 값입니다.

## 전문가 지표

| 지표 | 이 앱의 계산과 해석 |
| --- | --- |
| 포먼트 | [Burg 방법](https://praat.org/manual/Sound__To_Formant__burg____.html), 최대 5개, 상한 5.5 kHz. 소리가 작거나 F0가 높으면 부정확해질 수 있습니다. |
| HNR | [교차상관 조화도](https://praat.org/manual/Harmonicity.html), 하한 60 Hz의 중앙 시점 값입니다. |
| CPP | [파워 켑스트로그램](https://praat.org/manual/PowerCepstrogram__Get_CPPS___.html)의 시간·퀘프런시 평활화를 모두 0으로 설정합니다. 60–1,000 Hz 검색 범위의 평활화 전 돌출도를 200 ms 창에서 요약합니다. 기관별 표준 CPPS와 값이 다를 수 있습니다. |
| 배음과 서브하모닉스 | 선택한 FFT에서 F0의 정수배와 1/2, 1/3, 1/4 주파수 부근 피크를 찾습니다. H1−H2는 포먼트 보정 전 값입니다. 작은 FFT에서 서로 같은 빈에 걸릴 수 있습니다. |
| 스펙트럴 틸트 | 125 Hz부터 약 5 kHz까지 ⅓옥타브 대역별 평균 파워의 dB 값을 로그 주파수에 회귀한 기울기입니다. |
| 음정 일치율 | 가이드와 보컬 모두 피치가 있는 시점 중 ±50 ct 안의 비율입니다. 누락된 음이나 리듬 정확도를 별도 채점하지 않습니다. |

## 음색 추정

- **클린·언클린**. Tailleur, Pinquier, Millot, Vogel, Lagrange의 [EMVD](https://zenodo.org/records/17813678)와 [Parquet 변환본](https://huggingface.co/datasets/davanstrien/EMVD)을 사용했습니다. 원 논문은 [CBMI 2024](https://doi.org/10.1109/CBMI62980.2024.10859205)입니다. Technique 녹음 중 ClearVoice와 나머지 클래스를 나눠 16 kHz 모노, 250 ms 비중첩 창으로 학습했습니다. 21,776개 훈련 창과 가수 ID 5, 10, 15, 20, 25에 속하는 별도 4,832개 평가 창을 사용했습니다. 손실 함수는 가중 이진 교차 엔트로피입니다. 왜곡 점수가 70%를 넘고 주기성이 88% 미만이면 언클린입니다. 왜곡 점수가 95%를 넘으면 주기성 기준을 96% 미만으로 넓힙니다. 클린은 주기성 78% 초과와 왜곡 점수 55% 미만을 사용합니다. 다른 특징과 클린을 함께 표시하려면 왜곡 점수가 30% 미만이어야 합니다. AI가 준비되지 않은 동안에는 주기성만으로 클린을 단독 표시할 수 있습니다.
- **벨팅·브레시**. [Vibrato v2.2](https://huggingface.co/Vibrato-ai/vibrato-v2)의 PyTorch 가중치에서 발성·모음·음질 헤드를 ONNX로 변환했습니다. 학습 자료는 Wilkins 외 [VocalSet](https://zenodo.org/records/1203819)입니다. belt, vibrato, straight, breathy 로짓에만 소프트맥스를 적용합니다. 벨팅과 브레시는 각각 55% 초과가 기본입니다. 브레시는 기식성이 60%를 넘고 브레시 점수가 ⅓, 벨팅 점수, straight 점수의 60%보다 모두 높을 때도 표시합니다. 둘의 점수가 각각 30%와 straight 점수를 모두 넘고 밝기가 60%, 기식성이 55%를 넘으면 두 이름을 함께 표시합니다. 이 보조 규칙은 혼합 발성을 별도로 학습한 모델이 아닙니다. 모음은 다섯 후보 중 하나를 선택합니다. 가성·비성 등 지원이 약한 분류를 임의로 단정하지 않습니다.
- **비브라토**. 최근 0.40–0.62초의 연속된 유성부에서 약 64 ms 간격의 음높이 변화량을 구하고 평균을 뺍니다. 3–9.25 Hz를 0.25 Hz 간격으로 비교하고, 3.75–8.5 Hz 범위에서 두 주기 이상 반복되며 진폭과 주기성이 충분한 성분만 표시합니다. 휴지, 급격한 점프, 계단식 변화에서는 판정을 보류합니다. 파일 분석은 48 ms마다, 실시간 미리보기는 입력 패킷마다 갱신합니다. 음 하나의 폭과 시작점을 구하는 정밀 회귀 분석과는 용도가 다릅니다.
- **트왱**. [CVT 음원 예시](https://cvtresearch.com/description-of-twang/)를 참고한 관찰용 규칙입니다. 주기성 74% 초과와 파워 중심 1,050 Hz 초과를 요구합니다. 2–4 kHz 비중이 16%를 넘고 4–8 kHz 비중이 16% 미만이면 표시합니다. 밝기 90% 초과와 기식성 50% 미만이 함께 확인되면 각 대역의 기준을 12% 초과와 50% 미만으로 넓힙니다. 에너지 비중의 분모는 약 47 Hz–8 kHz의 합입니다. 이 규칙은 모음, 벨팅, 마이크 응답의 영향을 받습니다. 별도 학습된 트왱 확률은 없습니다.
- **맞춤 추정**. 프로필에 두 종류 이상 예시를 넣으면 주기성, 두 대역 비중의 제곱근, 중심 주파수, 왜곡·기식·밝기 점수를 사용해 최근접 예시를 찾습니다. 거리가 0.28 미만이고 다른 범주와 거리가 0.05보다 더 벌어지면 해당 이름에 맞춤 표시를 붙입니다. 클린과 언클린은 맞춤 쪽이 우선하며 다른 종류의 검출 결과는 유지됩니다. 원음과 트레이너의 주석은 구분하여 보관됩니다.

## 불러온 가이드의 피치

**곡 불러오기**는 세 가지 검출 경로를 제공합니다. 새 가이드에 검출 방식과 음정·점수를 함께 저장합니다. 수강생 파일과 마이크, 녹음 재분석은 기존 SwiftF0 경로를 사용합니다. 비교 조건과 한계는 [가창 실험](docs/import-methods.md)에 있습니다.

### 분리 전 · Mamba B + MF-TFA B

기본값입니다. [OhMyMelody 모델 두 개](https://github.com/Fan2me/OhMyMelody/tree/73f2b95ec0b539b1be7e97c55e160cfa6085b6ca/packages/core/models)로 먼저 피치를 구합니다. 검출이 끝나면 SC-Former에 원래 좌우 채널을 전달합니다.

1. 좌우 평균을 44.1 kHz에서 8 kHz로 저역 통과 필터링해 변환합니다. [CFP 전처리](https://github.com/Fan2me/OhMyMelody/blob/73f2b95ec0b539b1be7e97c55e160cfa6085b6ca/packages/core/cfp.py)와 같은 768샘플 Blackman–Harris 창, 4,000점 DFT, 80샘플 홉을 사용합니다. 스펙트럼, 주파수 및 주기 특성을 최대 20.48초씩 채널별로 정규화합니다.
2. 입력은 `[1, 3, 360, 128]`이며 출력은 361개 클래스의 확률입니다. 두 모델 출력을 시점별로 산술평균합니다. 0번이 가장 높으면 비워 둡니다. 그 외에는 최고점 좌우 두 칸까지 로그 주파수 축에서 가중평균합니다. 1번은 C1, 226번은 440 Hz이며 한 칸은 20센트입니다. 검출 점수는 1에서 0번 확률을 뺀 값입니다.
3. 10 ms 간격의 음정을 보관하며 분리된 신호의 레벨이나 피치로 덮어쓰지 않습니다.

### 분리 후 · RMVPE

SC-Former가 분리한 가이드만 16 kHz 모노로 바꾸고 [RMVPE](https://github.com/Dream-High/RMVPE)의 내장 스펙트럼 변환을 사용합니다. 6.4초마다 양끝에 최대 0.96초의 문맥을 붙입니다. 합성곱의 32프레임 격자를 맞춰 중앙 구간만 취하고 마지막 부분도 보존합니다. 10 ms마다 360칸 중 최고 점수가 0.5를 넘으면 최고점 좌우 네 칸까지 가중평균한 칸 번호를 구합니다. 0번은 10 Hz 기준 1997.3794센트이고 한 칸은 20센트입니다. 점수는 해당 프레임의 최댓값입니다.

### 분리 없이 · SwiftF0

보컬과 반주를 분리하지 않습니다. 원본의 좌우 평균에 SwiftF0와 파형·배음 보정을 적용합니다. 마이크의 게이트 설정과 독립적으로 −55 dBFS에서 분석하며 16 ms 간격으로 저장합니다.

### 보관함과 키·배속 변경

원본의 `재생 시각 × 배속`에 가장 가까운 피치를 읽고 주파수에 `2^(반음 수/12)`를 곱합니다. 그래프는 16 ms 간격입니다. 음량과 음색은 변환된 소리에서 다시 구합니다. 보컬 단독의 깨끗한 단일음은 주기성이 0.99를 넘고 원본 검출이 비었거나 35센트 이내로 일치하면 파형 추정치를 유지할 수 있습니다. 원본 피치가 없는 이전 곡과 내장 연습은 기존 그래프를 재사용합니다. 레슨 기록은 녹음 당시의 오디오와 그래프를 함께 보관합니다.

## 추가 분석

[한국어 음절 정렬과 추종 반주](docs/open-source.md)는 기존 ZIPA 출력과 실시간 피치 데이터를 이용합니다. [다중 F0와 성부별 분리](docs/ensemble-models.md)는 별도 설치한 비상업용 M0TET과 VESPA가 있을 때만 실행됩니다. 가중치나 개별 녹음이 외부로 전송되지 않습니다.

## 분리·재생

원곡 전체의 피치 추론을 마치고 세션을 해제한 후 [SC-Former Small, MUSDB18HQ + MoisesDB](https://github.com/ZFTurbo/Music-Source-Separation-Training/releases/tag/v1.0.24)의 [보컬 전용 FP16 ONNX](https://huggingface.co/diarizeapp/scnet-roformer-vocal-onnx/blob/1316cb80ce97ca715805a8566919b5b98da0db9f/scnet_xl_b128f.fp16.onnx)를 실행합니다. 스테레오 복소 스펙트럼을 좌 실수·좌 허수·우 실수·우 허수 순서로 넣습니다. 4,096점 FFT, 1,024샘플 홉, 2,048개 주파수 빈과 학습 시의 Hann 창을 사용합니다. 128프레임 중 125홉에 해당하는 출력을 복원하고 이웃 블록은 16홉 동안 교차 페이드합니다. 마지막 블록의 패딩은 제거합니다.

가이드는 복원한 좌우 보컬의 평균이며 반주는 모노 원곡에서 가이드를 뺀 잔차입니다. 코러스나 악기가 남을 수 있습니다. 모델은 기기에서 순서대로 실행하며 추가 다운로드가 필요 없습니다. 곡 길이가 짧아도 추론용 메모리가 필요합니다. 데스크톱 Node.js 단일 스레드 WASM에서 4초 혼합 음원을 검출·분리한 프로세스의 최대 상주 메모리는 약 1.24 GiB였습니다. 휴대폰의 메모리 사용량과 처리 시간은 다를 수 있습니다.

[Mediabunny 1.66.7](https://mediabunny.dev/guide/media-sinks)을 영상 오디오 트랙 읽기에 사용합니다.

### 배속과 키

0.1.4부터 가이드와 반주에 [Signalsmith Stretch](https://github.com/Signalsmith-Audio/signalsmith-stretch) 1.3.2를 사용합니다. [signalsmith-stretch-js](https://www.npmjs.com/package/signalsmith-stretch-js) 0.2.0의 WebAssembly 모듈을 앱에 포함하며 각 트랙을 워커에서 4,096샘플씩 처리합니다. 1배속 원키는 원본을 그대로 사용합니다.

- 키를 바꿀 때 Hann 창을 적용한 sinc 필터로 먼저 리샘플링합니다. 음정 배율을 배속으로 나눈 값이 시간 신축 비율입니다. 이 값이 0.5 미만 또는 2 초과면 두 단계로 나눕니다. 각 단계의 지연을 보정하고 두 트랙 모두 원본 샘플 수를 배속으로 나눠 반올림한 길이에 맞춥니다.
- 배속 변경 시 가이드의 자음과 호흡에 [Noise Morphing for Audio Time Stretching](https://arxiv.org/abs/2312.14586)의 잡음 합성 원리를 응용했습니다. 앱에서는 1,024점 FFT와 256샘플 홉으로 고역 에너지 비중과 주파수 분포를 구합니다. 넓은 대역에 퍼진 무성음으로 추정되는 구간의 고역에 원음의 주파수별 에너지 분포를 따른 잡음을 섞습니다. 반주에는 이 처리를 적용하지 않습니다.
- 두 트랙 모두 앞뒤가 조용한 짧은 광대역 소리를 찾으면 새 시각에 한 번만 놓고 가장자리를 부드럽게 연결합니다. 원음이 완전히 무음인 구간에는 변환 후 남는 잔향을 줄입니다. 긴 호흡과 모음이 겹치거나 여러 악기가 동시에 소리를 내면 보정 효과가 달라질 수 있습니다. 큰 키 변경에서는 목소리의 음색도 달라질 수 있습니다.

## 가이드 한글 발음

원본 단독 보컬 또는 분리된 가이드를 16 kHz로 변환합니다. ZIPA와 한국어 모델에는 25 ms 창, 10 ms 간격의 80차원 로그 멜 특성을 전달합니다. 별도 워커가 12초씩 양끝 1초의 문맥을 포함해 처리하고 중앙 구간의 시각을 원래 곡 기준으로 모읍니다. 재생 속도를 바꾸면 기존 발음 시각에도 같은 배율을 적용합니다.

- 일본어의 발음은 [RomajiASR v1.0.0](https://github.com/Xiantaidu/RomajiASR/releases/tag/v1.0.0)의 16 kHz PCM 입력과 161개 기호의 CTC 출력으로 구합니다. [ZIPA small CR-CTC](https://huggingface.co/anyspeech/zipa-small-crctc-500k)로 음소의 시작 시각 후보를 먼저 모으고 워커를 종료한 뒤 RomajiASR를 실행합니다. 두 출력은 20 ms 간격입니다. [한글 조립과 시간 정렬](src/audio/japanese.ts)은 음소 종류, 시간 차이와 순서를 고려해 각 후보를 한 번씩만 사용합니다. 두 시각을 각각 보정한 뒤 RomajiASR 75%, ZIPA 25%로 결합합니다. 대응하는 음소가 없으면 보정한 RomajiASR 시각을 사용합니다. 일본어 촉음과 비음은 앞 음절의 받침으로 조립하고 짧은 휴지 뒤의 반복음은 따로 둡니다.
- 다국어는 ZIPA의 소릿값을 CTC로 해석하고 인접한 자음·모음과 반모음을 한글로 조립합니다. 언어를 자동 판별하거나 뜻을 번역하는 기능은 없습니다.
- 한국어는 [한국어 Zipformer](https://huggingface.co/k2-fsa/sherpa-onnx-zipformer-korean-2024-06-24)의 40 ms 간격 인코더 결과를 순차적으로 디코딩합니다. 한 조각에 들어 있는 한글은 다음 조각까지의 시간에 나눠 배치하며 음절 간격의 상한은 220 ms입니다.
- 각 모델은 노래에서 틀리거나 음절 경계를 놓칠 수 있습니다. 가이드에 남은 악기음, 화음, 발음 변화와 고음에서는 직접 수정이 필요할 수 있습니다. 분석을 켜면 해당 언어의 모델만 메모리에 불러옵니다.

## 측정 결과와 한계

새 가이드 경로는 4초짜리 혼합 음원에서 Python CFP 및 ONNX Runtime과 TypeScript 및 WASM의 결과를 비교했습니다. 양쪽 모두 400개 시점 중 206개에서 보컬을 검출했습니다. 함께 검출한 시점의 피치 차이는 최대 0.011센트 미만이었습니다. 이 비교는 구현의 일치 여부를 확인한 것으로 정답 음정에 대한 정확도를 나타내지 않습니다.

### 이전 버전의 가이드 평가

다음 MIR-1K 표는 교체 전 Spleeter와 SwiftF0를 사용한 기록입니다. 현재 모델에는 적용되지 않습니다.

[평가용 MIR-1K 자료](https://huggingface.co/datasets/AnhP/Mir-1k-use-DJCM-training)의 파일 목록에서 처음부터 95개 간격으로 11개를 골랐습니다. 왼쪽은 반주, 오른쪽은 보컬입니다. 두 채널의 산술평균을 분리 입력으로 사용했습니다. 주석은 20 ms 간격, 첫 점 20 ms이며 해당 시각에 가장 가까운 추정치와 대조했습니다.

| 방식 | 유성 주석 시점 | ±50 ct 이내 | 비율 | 무성 주석에서 피치가 나온 횟수 |
| --- | ---: | ---: | ---: | ---: |
| 보컬 단독, Pitchy와 배음 추정 초기값 | 3,058 | 2,903 | 94.9% | 161 |
| 보컬 단독, SwiftF0 보정 | 3,058 | 2,857 | 93.4% | 116 |
| 혼합 후 자동 분리 및 보정 | 3,058 | 2,320 | 75.9% | 70 |

피치를 놓친 유성 시점도 분모에 포함합니다. 평균 SI-SDR은 원곡 대비 보컬 −0.01 dB에서 분리 후 9.47 dB였고, 분리된 반주와 실제 반주의 평균은 9.63 dB였습니다. 약 95초 분량의 작은 표본이며 사전 학습 자료와의 독립성도 보장되지 않습니다. 사용자나 기기 전체의 정답률로 해석할 수 없습니다.

배음 추정 추가 전 보컬 단독 초기값은 2,834개가 ±50 ct 이내였고 무성 구간 검출은 126개였습니다. 초기값에서 유성·무성 검출이 함께 늘었습니다. 보컬 단독 보정 후 두 수치는 변경 전과 같고, 자동 분리 후 무성 구간 검출은 68개에서 70개로 늘었습니다.

### 수강생 발성 분석

EMVD 첫 번째 파일에서 가수 4와 5의 Technique 중 모음 a인 녹음을 골라 44.1 kHz 모노로 변환하고 브라우저 분석 워커로 16 ms마다 비교했습니다. 아래는 −55 dBFS 이상인 시점 중 **피치가 표시된 횟수**입니다. 이 녹음에는 정답 F0 주석이 없어 음정 정확도나 옥타브 오류는 평가할 수 없습니다. 일부 자료는 규칙 개발과 음색 모델 학습에도 사용했습니다.

| 발성 | 파일 | 입력 기준 이상 | 초기값 변경 전 → 후 | 보정 후 변경 전 → 후 |
| --- | ---: | ---: | ---: | ---: |
| HardcoreScream | 4 | 1,330 | 21 → 640 | 804 → 928 |
| DeathGrowl | 5 | 1,436 | 22 → 447 | 308 → 493 |
| BlackShriek | 4 | 1,236 | 63 → 145 | 398 → 406 |
| GrindInhale | 1 | 307 | 15 → 146 | 13 → 124 |
| ClearVoice | 6 | 1,871 | 1,826 → 1,843 | 1,847 → 1,847 |

EMVD 평가 창의 왜곡 점수 0.5 기준 혼동행렬은 실제 클린 1,640개 정분류와 14개 오분류, 실제 왜곡 3,152개 정분류와 26개 오분류입니다. 약 99.2%는 해당 데이터셋의 이진 분류 실험에만 해당합니다. 앱은 음량, 주기성과 피치 상태도 사용합니다. [기본 여섯 발성과 동시 검출 점검](docs/technique-check.ko.md)에 앱 기준의 전후 비교와 한계를 정리했습니다. 모든 점수는 레슨 참고용입니다.

## 모델 다시 만들기

프로젝트와 별개의 작업 폴더에서 다음 원본을 준비합니다. 실행에는 동봉 파일만 있으면 됩니다.

1. [SwiftF0 0.3.0 패키지](https://pypi.org/project/swift-f0/0.3.0/)의 swift_f0/model.onnx를 public/models/swift-f0.onnx로 복사합니다.
2. [Vibrato 체크포인트와 model.py](https://huggingface.co/Vibrato-ai/vibrato-v2/tree/7ff6155159c75215f1bd6d2bccf09f940c9b5445)를 가져옵니다. vibrato-v2_2.pt, model.py가 함께 있는 경로에서 프로젝트의 tools/convert.py를 실행합니다.
3. EMVD 변환본의 3개 훈련 파일을 순서대로 0.parquet, 1.parquet, 2.parquet로 두고 그 폴더에서 프로젝트의 tools/train.py를 실행합니다. 사용한 환경은 Python 3.13, CPU PyTorch 2.15.0, ONNX 1.23.2, NumPy 2.5.5, SciPy 1.18.1, PyArrow 26.0.1, SoundFile 0.14.0입니다. 라이브러리와 하드웨어에 따라 다시 만든 가중치와 수치가 달라질 수 있습니다.
4. YouTube는 [yt-dlp 2026.12.12](https://github.com/yt-dlp/yt-dlp/releases/tag/2026.12.12)의 Unix zipapp을 vendor/yt-dlp로 포함합니다. Android는 [youtubedl-android](https://github.com/yausername/youtubedl-android)의 런타임을 사용합니다. 교체할 때 원본 해시를 확인하고 데스크톱 캐시의 버전 이름도 함께 수정합니다.
5. [ZIPA 배포본](https://huggingface.co/anyspeech/zipa-small-crctc-500k/tree/dfe87c97662606fa6db90ad06f627d4363314744)의 model.int8.onnx와 tokens.txt를 public/models/zipa.onnx와 zipa.txt로 복사합니다.
6. [한국어 Zipformer 배포본](https://huggingface.co/k2-fsa/sherpa-onnx-zipformer-korean-2024-06-24/tree/4eecf29bd7799383116985ee57ec79239dbab8b4)의 encoder, decoder, joiner로 시작하는 *-epoch-99-avg-1.int8.onnx 세 파일과 tokens.txt를 public/models의 ko-encoder.onnx, ko-decoder.onnx, ko-joiner.onnx와 ko.txt로 복사합니다.
7. [OhMyMelody](https://github.com/Fan2me/OhMyMelody/tree/73f2b95ec0b539b1be7e97c55e160cfa6085b6ca/packages/core/models)의 mamba_b.onnx와 mftfa_b.onnx를 public/models에 같은 이름으로 복사합니다.
8. [SC-Former 보컬 출력 모델](https://huggingface.co/diarizeapp/scnet-roformer-vocal-onnx/blob/1316cb80ce97ca715805a8566919b5b98da0db9f/scnet_xl_b128f.fp16.onnx)을 public/models/sc-former.onnx로 복사합니다.
9. 원본 폴더에 [RMVPE ONNX](https://huggingface.co/Scicom-intl/rmvpe-onnx/resolve/df25b8a1296f183d0bd8ddabeb616f0dcbf26d54/rmvpe.onnx)를 `rmvpe.onnx`로, [RomajiASR ONNX](https://github.com/Xiantaidu/RomajiASR/releases/download/v1.0.0/model_onnx.zip)를 `model_onnx.zip`으로 둡니다. 프로젝트 루트에서 Python 3.13, NumPy 2.5.5, ONNX 1.23.2로 `python tools/convert-import.py 원본폴더`를 실행합니다. 원본 해시를 확인한 뒤 큰 가중치에 채널별 INT8 양자화를 적용합니다. RomajiASR는 행렬 곱에 동적 양자화를 쓰고 최종 ArgMax 앞의 값을 반환합니다. 어휘표도 기호 번호순으로 저장합니다. 다른 폴더에서 비교하려면 `--dest 경로`를 추가합니다.

프로젝트 루트에서 `sha256sum -c MODELS.sha256`으로 동봉된 파일을 확인합니다.

소스와 라이선스 파일을 보존하세요. 외부 재배포 전에는 GPL 등 각 구성요소의 소스 제공 조건과 음원 이용 조건을 검토하세요.
