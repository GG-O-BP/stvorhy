# 분석 방식과 검증 기록

2026년 12월 14일에 확인한 버전과 이 프로젝트에서 직접 측정한 결과입니다. 파일별 해시는 [MODELS.sha256](MODELS.sha256)에 있습니다. 원본 데이터의 권리와 표시 사항은 [제3자 고지](public/THIRD-PARTY.txt)에 정리했습니다.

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

- **클린·언클린**. Tailleur, Pinquier, Millot, Vogel, Lagrange의 [EMVD](https://zenodo.org/records/17813678)와 [Parquet 변환본](https://huggingface.co/datasets/davanstrien/EMVD)을 사용했습니다. 원 논문은 [CBMI 2024](https://doi.org/10.1109/CBMI62980.2024.10859205)입니다. Technique 녹음 중 ClearVoice와 나머지 클래스를 나눠 16 kHz 모노, 250 ms 비중첩 창으로 학습했습니다. 21,776개 훈련 창과 가수 ID 5, 10, 15, 20, 25에 속하는 별도 4,832개 평가 창을 사용했습니다. 손실 함수는 가중 이진 교차 엔트로피입니다.
- **벨팅·브레시**. [Vibrato v2.2](https://huggingface.co/Vibrato-ai/vibrato-v2)의 PyTorch 가중치에서 발성·모음·음질 헤드를 ONNX로 변환했습니다. 학습 자료는 Wilkins 외 [VocalSet](https://zenodo.org/records/1203819)입니다. belt, vibrato, straight, breathy 로짓에만 소프트맥스를 적용합니다. 벨팅과 브레시 표시 임계값은 55%입니다. 모음은 다섯 후보 중 하나를 선택합니다. 가성·비성 등 지원이 약한 분류를 임의로 단정하지 않습니다.
- **비브라토**. 최근 최대 64개 피치 프레임 중 연속된 유성부에서 3.75–8.5 Hz 반복 변동을 찾습니다. 음이 크게 이동하거나 주기성이 약하면 판정을 보류합니다.
- **트왱**. [CVT 음원 예시](https://cvtresearch.com/description-of-twang/)를 참고한 관찰용 규칙입니다. 2–4 kHz 에너지 비중 16% 초과, 4–8 kHz 비중 16% 미만, 주기성 74% 초과, 파워 중심 1,050 Hz 초과를 함께 요구합니다. 에너지 비중의 분모는 약 47 Hz–8 kHz의 합입니다. 이 규칙은 모음, 벨팅, 마이크 응답의 영향을 받습니다. 별도 학습된 트왱 확률은 없습니다.
- **맞춤 추정**. 프로필에 두 종류 이상 예시를 넣으면 주기성, 두 대역 비중의 제곱근, 중심 주파수, 왜곡·기식·밝기 점수를 사용해 최근접 예시를 찾습니다. 거리가 0.28 미만이고 다른 범주와 거리가 0.05보다 더 벌어지면 그 예시를 우선 표시합니다. 원음과 트레이너의 주석은 구분하여 보관됩니다.

## 분리·재생

[Deezer Spleeter](https://github.com/deezer/spleeter)의 [sherpa-onnx 2-stem FP16 변환본](https://k2-fsa.github.io/sherpa/onnx/source-separation/models.html)을 사용했습니다. 입력·출력 시간축을 128프레임으로 조정하고 노드 순서를 정리했습니다. 4,096 포인트, 1,024 샘플 홉, 양끝 16프레임을 문맥으로 남기는 방식입니다. 양 채널에서 보컬과 반주의 제곱 마스크로 보컬을 복원한 뒤 모노 원곡에서 뺀 잔차를 반주로 사용합니다. 원곡의 스테레오 이미지가 보존되지 않으며 코러스나 악기가 섞여 남을 수 있습니다. [SoundTouchJS](https://github.com/cutterbl/SoundTouchJS)의 Stretch 모듈로 템포를 바꾸고 피치 변경 시 리샘플링합니다. [Mediabunny 1.66.7](https://mediabunny.dev/guide/media-sinks)을 영상 오디오 트랙 읽기에 사용합니다.

## 가이드 한글 발음

보컬 단독 또는 분리된 가이드만 16 kHz로 변환해 25 ms 창, 10 ms 간격의 80차원 로그 멜 특성을 계산합니다. 별도 워커가 12초씩 양끝 1초의 문맥을 포함해 처리하고 중앙 구간의 시각을 원래 곡 기준으로 모읍니다. 재생 속도를 바꾸면 기존 발음 시각에도 같은 배율을 적용합니다.

- 일본어와 다국어는 [ZIPA small CR-CTC](https://huggingface.co/anyspeech/zipa-small-crctc-500k)의 20 ms 간격 소릿값을 CTC로 해석하고, 인접한 자음·모음과 반모음을 한글 음절로 조립합니다. 일본어 설정은 촉음·장음·무성화된 모음과 비음에 별도 규칙을 적용합니다. 언어를 자동 판별하거나 뜻을 번역하는 기능은 없습니다.
- 한국어는 [한국어 Zipformer](https://huggingface.co/k2-fsa/sherpa-onnx-zipformer-korean-2024-06-24)의 40 ms 간격 인코더 결과를 순차적으로 디코딩합니다. 한 조각에 들어 있는 한글은 다음 조각까지의 시간에 나눠 배치하며 음절 간격의 상한은 220 ms입니다.
- 두 모델은 노래에서 틀리거나 음절 경계를 놓칠 수 있습니다. 가이드에 남은 악기음, 화음, 발음 변화와 고음에서는 직접 수정이 필요할 수 있습니다. 분석을 켜면 해당 언어의 모델만 메모리에 불러옵니다.

## 측정 결과와 한계

[평가용 MIR-1K 자료](https://huggingface.co/datasets/AnhP/Mir-1k-use-DJCM-training)의 파일 목록에서 처음부터 95개 간격으로 11개를 골랐습니다. 왼쪽은 반주, 오른쪽은 보컬입니다. 두 채널의 산술평균을 분리 입력으로 사용했습니다. 주석은 20 ms 간격, 첫 점 20 ms이며 해당 시각에 가장 가까운 추정치와 대조했습니다.

| 방식 | 유성 주석 시점 | ±50 ct 이내 | 비율 | 무성 주석에서 피치가 나온 횟수 |
| --- | ---: | ---: | ---: | ---: |
| 보컬 단독, Pitchy와 배음 추정 초기값 | 3,058 | 2,903 | 94.9% | 161 |
| 보컬 단독, SwiftF0 보정 | 3,058 | 2,857 | 93.4% | 116 |
| 혼합 후 자동 분리 및 보정 | 3,058 | 2,320 | 75.9% | 70 |

피치를 놓친 유성 시점도 분모에 포함합니다. 평균 SI-SDR은 원곡 대비 보컬 −0.01 dB에서 분리 후 9.47 dB였고, 분리된 반주와 실제 반주의 평균은 9.63 dB였습니다. 약 95초 분량의 작은 표본이며 사전 학습 자료와의 독립성도 보장되지 않습니다. 사용자나 기기 전체의 정답률로 해석할 수 없습니다.

배음 추정 추가 전 보컬 단독 초기값은 2,834개가 ±50 ct 이내였고 무성 구간 검출은 126개였습니다. 초기값에서 유성·무성 검출이 함께 늘었습니다. 보컬 단독 보정 후 두 수치는 변경 전과 같고, 자동 분리 후 무성 구간 검출은 68개에서 70개로 늘었습니다.

EMVD 첫 번째 파일에서 가수 4와 5의 Technique 중 모음 a인 녹음을 골라 44.1 kHz 모노로 변환하고 브라우저 분석 워커로 16 ms마다 비교했습니다. 아래는 −55 dBFS 이상인 시점 중 **피치가 표시된 횟수**입니다. 이 녹음에는 정답 F0 주석이 없어 음정 정확도나 옥타브 오류는 평가할 수 없습니다. 일부 자료는 규칙 개발과 음색 모델 학습에도 사용했습니다.

| 발성 | 파일 | 입력 기준 이상 | 초기값 변경 전 → 후 | 보정 후 변경 전 → 후 |
| --- | ---: | ---: | ---: | ---: |
| HardcoreScream | 4 | 1,330 | 21 → 640 | 804 → 928 |
| DeathGrowl | 5 | 1,436 | 22 → 447 | 308 → 493 |
| BlackShriek | 4 | 1,236 | 63 → 145 | 398 → 406 |
| GrindInhale | 1 | 307 | 15 → 146 | 13 → 124 |
| ClearVoice | 6 | 1,871 | 1,826 → 1,843 | 1,847 → 1,847 |

EMVD 평가 창의 왜곡 점수 0.5 기준 혼동행렬은 실제 클린 1,640개 정분류와 14개 오분류, 실제 왜곡 3,152개 정분류와 26개 오분류입니다. 약 99.2%는 해당 데이터셋의 이진 분류 실험에만 해당합니다. 실제 앱의 대표 음색 표시는 왜곡 점수 70% 초과와 주기성 88% 미만 조건을 함께 사용합니다. CVT의 트왱 예시 8개를 확인했을 때 6개에서 트왱이 가장 자주 표시됐고, 2개는 벨팅이 더 잦았습니다. 규칙 개발에 참고한 소수의 양성 예시라 정확도나 특이도를 추정할 수 없습니다. 모든 점수는 레슨 참고용입니다.

## 모델 다시 만들기

프로젝트와 별개의 작업 폴더에서 다음 원본을 준비합니다. 실행에는 동봉 파일만 있으면 됩니다.

1. [SwiftF0 0.3.0 패키지](https://pypi.org/project/swift-f0/0.3.0/)의 swift_f0/model.onnx를 public/models/swift-f0.onnx로 복사합니다.
2. [Vibrato 체크포인트와 model.py](https://huggingface.co/Vibrato-ai/vibrato-v2/tree/7ff6155159c75215f1bd6d2bccf09f940c9b5445) 및 [Spleeter 압축 파일](https://github.com/k2-fsa/sherpa-onnx/releases/download/source-separation-models/sherpa-onnx-spleeter-2stems-fp16.tar.bz2)을 가져옵니다. 압축을 푼 폴더와 vibrato-v2_2.pt, model.py가 함께 있는 경로에서 프로젝트의 tools/convert.py를 실행합니다.
3. EMVD 변환본의 3개 훈련 파일을 순서대로 0.parquet, 1.parquet, 2.parquet로 두고 그 폴더에서 프로젝트의 tools/train.py를 실행합니다. 사용한 환경은 Python 3.13, CPU PyTorch 2.15.0, ONNX 1.23.2, NumPy 2.5.5, SciPy 1.18.1, PyArrow 26.0.1, SoundFile 0.14.0입니다. 라이브러리와 하드웨어에 따라 다시 만든 가중치와 수치가 달라질 수 있습니다.
4. YouTube는 [yt-dlp 2026.12.12](https://github.com/yt-dlp/yt-dlp/releases/tag/2026.12.12)의 Unix zipapp을 vendor/yt-dlp로 포함합니다. Android는 [youtubedl-android](https://github.com/yausername/youtubedl-android)의 런타임을 사용합니다. 교체할 때 원본 해시를 확인하고 데스크톱 캐시의 버전 이름도 함께 수정합니다.
5. [ZIPA 배포본](https://huggingface.co/anyspeech/zipa-small-crctc-500k/tree/dfe87c97662606fa6db90ad06f627d4363314744)의 model.int8.onnx와 tokens.txt를 public/models/zipa.onnx와 zipa.txt로 복사합니다.
6. [한국어 Zipformer 배포본](https://huggingface.co/k2-fsa/sherpa-onnx-zipformer-korean-2024-06-24/tree/4eecf29bd7799383116985ee57ec79239dbab8b4)의 encoder, decoder, joiner로 시작하는 *-epoch-99-avg-1.int8.onnx 세 파일과 tokens.txt를 public/models의 ko-encoder.onnx, ko-decoder.onnx, ko-joiner.onnx와 ko.txt로 복사합니다.

소스와 라이선스 파일을 보존하세요. 외부 재배포 전에는 GPL 등 각 구성요소의 소스 제공 조건과 음원 이용 조건을 검토하세요.
