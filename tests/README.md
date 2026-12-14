# 테스트 재현

## 자동 테스트

프로젝트 루트에서 `npm ci` 후 `npm test`를 실행합니다. 10개 오디오 테스트와 Rust 빌드 검사를 실행합니다. Rust 측에는 별도의 단위 테스트가 없습니다.

- 44.1 kHz와 48 kHz의 입력에서 55–1,318.5 Hz 정현파 11종, 무음, RMS, 피크를 확인합니다. RMS는 진폭 0.25에서 −15.05 ±0.4 dBFS, 피치는 ±5 ct 조건입니다.
- 같은 두 입력 주파수에서 82.41, 146.83, 220, 440 Hz를 기준으로 왜곡·진폭 변조·잡음이 섞인 신호와 기본음 없이 배음만 남긴 신호를 검사합니다. 각 신호의 90% 이상이 ±50 ct 안에 드는지, 무음·잡음에 직전 피치가 남지 않는지, 낮은 유성 점수와 높은 유성 점수에서 보정 결과가 달라지는지 확인합니다.
- 신경망 보정과 배음 오류 처리, FFT 정규화 및 서브하모닉스, Ngan과 대체 Praat 엔진, 분리 신호 중첩 복원, 템포·키, 비브라토, WAV 포맷, 반주 보정과 클리핑 방지, YouTube 주소 파싱을 검사합니다.

## 브라우저 통합

Python 3.13, Playwright 1.66, 로컬 Chrome으로 확인했습니다. 실제 마이크와 사용자 브라우저 프로필은 사용하지 않습니다. `npm run build`와 `npm start`를 실행하고, 다른 터미널에서 아래 명령을 실행합니다. Chrome 또는 Chromium이 설치되어 있지 않으면 Playwright의 Chromium을 설치하세요.

```sh
python3 -m venv .venv-test
. .venv-test/bin/activate
python -m pip install playwright==1.66.0
python -m playwright install chromium
STVORHY_URL=http://127.0.0.1:1421 python tests/browser.py
python tests/unclean.py
python tests/lesson.py
```

- browser.py는 마이크 440 Hz, 가이드 330 Hz, 별도 반주 107 Hz를 만듭니다. 녹음 후 믹스에서는 440 Hz와 107 Hz가 들리고 가이드 성분은 남지 않는지, 단독 WAV에서는 440 Hz만 들리는지 대조합니다. 기록·노트 복원, FFT 설정, 재분석, 반복과 확대, 훈련, 조옮김 및 화면 너비 320–1,280 px도 확인합니다.
- 같은 테스트에서 YouTube 응답을 각기 다른 테스트 음원으로 대체합니다. 파일 가이드와 YouTube 반주, YouTube 가이드와 YouTube 반주 조합에서 잘못된 주소 차단과 영상 ID 전달을 검사하고, 내보낸 반주 WAV에 선택한 107 Hz 음원만 남는지 확인합니다.
- unclean.py는 1,280 px와 390 px의 Chrome 가상 마이크에 440·660·880 Hz와 잡음을 넣습니다. SwiftF0 로딩을 40프레임 이상 보류한 동안 A3가 표시되는지 확인합니다. 모델이 준비된 뒤 각 보정 시각을 원래 입력과 대조하고 CSV의 신뢰도와 220 Hz 검출을 확인합니다.
- lesson.py는 220 Hz와 330 Hz 파일을 각각 가이드와 수강생으로 가져옵니다. 음향 분석표, 맞춤 예시 저장, 노트, 기록 비교, 프로필 변경 후 분리 상태를 검증합니다.
- imports.py는 오프라인 등록과 재진입, MP4 분석, 자동 반주 분리, 라이브 AI 점수, 네 가지 트랙 재생, 네 가지 WAV 출력을 검사합니다. 아래 명령의 첫 파일에는 실제 노래와 반주가 함께 있는 5초 이상의 파일을 넣습니다. 이번 측정에서는 MIR-1K의 Ani_1_01 양 채널을 평균한 8.8초 파일을 사용했습니다. 두 번째는 4초 길이의 440 Hz MP4입니다. FFmpeg가 있으면 다음처럼 테스트 영상만 생성할 수 있습니다.
- youtube.py는 별도의 네트워크 테스트입니다. 접근 권한이 있는 공개 영상의 11자리 ID를 넣습니다. 외부 플랫폼 응답에 따라 달라질 수 있습니다.

```sh
ffmpeg -f lavfi -i color=black:s=160x120:d=4 -f lavfi -i sine=frequency=440:duration=4 -c:v mpeg4 -c:a aac video.mp4
python tests/imports.py song.wav video.mp4
python tests/youtube.py aqz-KE-bpKQ
```

## 실제 노래 샘플

`npm run dev`로 1420번 서버를 시작하고 별도 터미널에서 `python tests/benchmark.py /path/to/samples`를 실행합니다. 같은 이름의 WAV와 PV 파일 쌍을 하나의 폴더에 둡니다. Playwright가 브라우저 테스트 페이지의 요청에 파일을 공급합니다. 외부로 전송하지 않습니다.

검증한 [데이터 리비전](https://huggingface.co/datasets/AnhP/Mir-1k-use-DJCM-training/tree/d6b7565ab4d85c0fa752eeb3ac63618c94620edd/MIR-1K)에서 Wavfile과 PitchLabel 폴더를 사용했습니다. 정확한 샘플 이름과 측정 결과는 [mir-results.jsonl](mir-results.jsonl)에 있습니다. 원음은 제공하지 않습니다. 같은 11개 파일로 재실행하여 세 경로의 프레임 집계와 분리 SI-SDR가 일치함을 확인했습니다. 처리 시간은 CPU와 다른 프로그램의 부하에 따라 달라집니다.

## 설치본 검증

Linux x86-64 패키지는 격리한 PulseAudio 가상 입력과 WebKitWebDriver로 녹음, 저장, WAV AI 분석, 전문가 분석표 및 공개 링크의 다운로드·디코딩을 확인했습니다. Android API 35 x86-64 에뮬레이터에서 디버그 빌드로 440 Hz 입력, 분리, 대체 Praat 분석, 녹음과 YouTube 오디오 디코딩을 확인했습니다. 서명된 릴리스 APK를 별도로 설치하고 일반·전문가 모드에서 녹음이 두 개의 기록으로 저장되는 것을 확인했습니다. 에뮬레이터 입력은 무음입니다. Android ARM64는 빌드·서명과 패키지 내용까지 확인했습니다. 실물 휴대폰이나 iOS에서의 오디오 지연, 발열, 기기별 권한 동작과 음량 보정은 검증 범위에 포함되지 않습니다.

### Android 릴리스의 YouTube 첫 불러오기

처음 YouTube를 사용할 때 앱이 Python 실행 환경을 압축 해제합니다. 이때 Commons Compress가 리플렉션으로 호출하는 ZIP 클래스 생성자가 R8 최적화 후에도 남아 있는지 검사합니다. [Android 릴리스 빌드](../README.md#빌드와-검증)를 마치고 Android SDK의 `dexdump`가 있는 폴더를 PATH에 추가하세요. 아래 검사는 네트워크나 기기 없이 실행됩니다.

```sh
out=src-tauri/gen/android/app/build/outputs
for abi in arm64 x86_64; do
  python3 tests/android_youtube.py "$out/apk/$abi/release/app-$abi-release-unsigned.apk" \
    "$out/mapping/${abi}Release/mapping.txt" || exit 1
done
```

실제 동작을 확인하려면 서명한 릴리스 APK를 새 에뮬레이터에 설치하세요. 이전에 압축 해제를 마친 기기에서는 초기화 단계가 생략될 수 있습니다. **곡 불러오기 → YouTube**에서 이용 권한이 있는 공개 영상 주소를 붙여넣고 기본 분리 모드로 **불러오기**를 누릅니다. 분리와 분석을 마친 뒤 **YouTube 보컬**이 표시되고 재생 버튼을 누르면 재생 시간이 증가하는지 확인합니다.

## 로컬 웹 실행본 검증

2026년 12월 14일, tools/server.mjs에서 Chrome의 GPU를 비활성화하고 공개 영상 aqz-KE-bpKQ를 입력했습니다. 634.58초 오디오를 내려받고 분리, 피치·음색 분석, 재생 위치의 전진과 전문가 모드의 분리 전 듣기 버튼까지 확인했습니다. 이 영상은 긴 파일의 처리 경로를 확인하는 용도입니다. 노래 피치의 평가에는 위의 MIR-1K를 사용했습니다. 접근이 되지 않는 다른 링크는 HTTP 422와 파일 사용 안내를 확인했습니다.

440 Hz, 진폭 0.25의 가상 마이크는 일반 화면에서 A4, 440.0 Hz, −15.1 dBFS로 표시됐습니다. 별도 반주를 사용한 믹스의 440 Hz와 107 Hz 성분 진폭은 각각 0.2499, 0.0850이었고 330 Hz 가이드 성분은 0.00001 미만입니다. 자동 분리된 반주는 내보낸 믹스와 단독 보컬 + 0.85 × 분리 반주 합의 차이가 16비트 PCM 기준 RMS 0.48 미만이었습니다.
