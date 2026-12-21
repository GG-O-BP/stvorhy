# 테스트 재현

## 레퍼런스 완료 판정

프로젝트 루트에서 의존성을 설치한 뒤 `npm run audit:references`를 실행합니다. 이 명령은 앱과 브라우저를 띄우거나 기기를 열지 않습니다. 음원 처리, 네트워크 연결, 설치본 빌드도 하지 않습니다.

1. `tsc --noEmit`으로 현재 소스와 검사 코드의 타입을 확인합니다.
2. [정적 검사](reference_paths.mjs)는 프로젝트에 설치된 Rolldown으로 `src/main.tsx`의 로컬 가져오기 경로를 따라갑니다. 다섯 항목의 화면 컴포넌트, 함수 호출, 속성 참조와 대입이 해당 TypeScript 파일의 구문 트리에 있는지 확인합니다. 주석이나 같은 내용을 적은 문자열은 근거로 쓰지 않습니다. 파일이 앱에서 분리되거나 지정한 확인 지점이 사라지면 실패합니다.
3. [대장 대조](audit_references.py)는 [조사 원문](../docs/vocal-benchmark.md)과 [대장](../docs/reference-audit.md)의 순서·제품명·기능·수업 동작 및 구현·검사 경로를 비교합니다. **완료 95/95 · 정적 검증 5/5**의 분류를 확인하고 [체크리스트](../docs/vocal-checklist.md)와 대조합니다. 원문과 대장만 비교하려면 `python3 tests/audit_references.py`를 실행합니다.

| 정적 검증 대상 | 코드에서 확인하는 연결 | 판정에서 제외한 실환경 |
|---|---|---|
| [R017](../docs/reference-audit.md#r017) 원격 건반 | 음형 인코딩·전송·수신, 미리 듣기와 교재 저장 | 서로 다른 교실망에서의 지연과 복구 |
| [R076](../docs/reference-audit.md#r076) MIDI | 입력 선택, 페달, 건반 소리와 분리 시 해제 | 실물 건반과 페달 호환성 |
| [R088](../docs/reference-audit.md#r088) 입출력 지연 | 측정과 보정 적용, 장치 변경 처리와 박자 판정 | 유선·스피커·블루투스에서의 실제 오차 |
| [R096](../docs/reference-audit.md#r096) 두 성부 | 두 신호의 상관, 판정 보류와 시차 표시 | 실제 누음과 장기 시차 |
| [R098](../docs/reference-audit.md#r098) 가창 추종 | 진입 대기, 속도 조절·기록, 자유 박자 처리와 복습 | 실제 가수가 반주에 반응하는 과정 |

다섯 건은 완료 집계의 분자와 분모에서 모두 제외합니다. 검사 결과는 소스의 연결 지점과 기록된 근거를 확인한 범위에 한합니다. 모든 실행 분기, 기기에서의 신호 품질이나 수업 효과는 이 검사로 판단할 수 없습니다. 아래의 실행 검사는 별도 절차입니다.

## 자동 테스트

프로젝트 루트에서 `npm ci` 후 `npm test`를 실행합니다. TypeScript 단위 검사와 현재 운영체제에 해당하는 Rust 검사를 실행합니다.

- `io.test.ts`는 Windows 예약 파일명 처리와 다운로드 시작 직후의 취소를 검사합니다. 데스크톱용 Rust 검사는 Node.js를 다운로드 도구 대신 실행해 오디오와 진행률·제목의 분리, 원곡과 반주의 독립적인 취소를 확인합니다. 외부 영상에 접속하지 않습니다.
- Windows에서는 Tauri가 실제로 읽은 기본 창 설정에서 HTML 파일 끌어놓기와 HTTPS가 유지되는지 검사합니다. 탐색기에서 실제 파일을 놓는 동작은 WebView2가 설치된 Windows에서 따로 확인합니다. Linux에서는 수업 연결 단위 검사 3개도 실행합니다.

- 44.1 kHz와 48 kHz의 입력에서 55–1,318.5 Hz 정현파 11종, 무음, RMS, 피크를 확인합니다. RMS는 진폭 0.25에서 −15.05 ±0.4 dBFS, 피치는 ±5 ct 조건입니다.
- 같은 두 입력 주파수에서 82.41, 146.83, 220, 440 Hz를 기준으로 왜곡·진폭 변조·잡음이 섞인 신호와 기본음 없이 배음만 남긴 신호를 검사합니다. 각 신호의 90% 이상이 ±50 ct 안에 드는지, 무음·잡음에 직전 피치가 남지 않는지, 낮은 유성 점수와 높은 유성 점수에서 보정 결과가 달라지는지 확인합니다.
- 실시간 보정이 늦어졌을 때 최근 입력을 먼저 처리하고, 이후에 앞부분도 중복이나 누락 없이 처리하는지 확인합니다. 입력이 176 ms 더 들어오기 전에는 보정을 시작하지 않습니다.
- `audio.test.ts`에서 짧은 녹음, 자유 연습, 입력 버퍼 확장, 예상 길이 초과와 수동 중지를 검사합니다. 크기 조절이 가능한 버퍼와 일반 버퍼 모두 패킷 경계의 샘플을 보존하고, 녹음한 길이만큼만 저장하는지 대조합니다.
- 신경망 보정과 배음 오류 처리, FFT 정규화 및 서브하모닉스, Ngan과 대체 Praat 엔진, 분리 신호 중첩 복원, 템포·키, 비브라토, WAV 포맷, 반주 보정과 클리핑 방지, YouTube 주소 파싱을 검사합니다.
- 일본어 촉음·장음·비음·무성화, 영어 발음, 분석 구간 경계와 무음 구간의 음절 결합, 한국어 음절의 시작 시점, 모델 입력 로그 멜 특성의 크기와 주파수 응답을 확인합니다.
- `guide.test.ts`는 기준 CFP 값과 스테레오 리샘플링, 확률 결합과 미세 음정, 무보컬 판정, 배속·키 변경을 확인합니다. 왼쪽 채널만 통과시키는 테스트로 16 kHz를 포함하는 스테레오 신호의 복소 스펙트럼과 겹치는 구간, 끝부분의 복원을 검사합니다.
- `guide.test.ts`와 `import-methods.test.ts`에서 한 비트만 달라진 입력, 좌우 채널 차이, 반복 구간의 교차 페이드, RMVPE 앞뒤 문맥과 진행률을 대조합니다.
- `structure.test.ts`는 Beat This!와 LinkSeg가 마지막 예측을 한 번만 실행해도 구간별 문맥이 같은지 확인합니다. 음원 양끝과 한 샘플씩 어긋난 박자를 포함해 전체 패딩 방식과 주파수 특성이 일치하는지 검사합니다.
- `pitch-range.test.ts`는 곡 전체의 짧은 최고·최저음, 가창 추종 구간, 고정 음역과 말소리 범위를 검사합니다. 실시간 음역 확장 중에는 짧은 검출 공백, 한 옥타브 오검출, 뒤늦은 보정, 동작 줄이기, 반복 구간 재진입을 확인합니다.
- `pitch-range.test.ts`와 `views.py`에서 가이드 대비 오차와 화면의 숫자가 같은 입력 시각을 쓰는지 확인합니다. 음역과 가로 배율을 바꿔도 0 ct 눈금과 오차의 거리가 유지되고, 검출 공백에서 보컬 표시가 사라지는지 검사합니다. `phrase.test.ts`와 `practice.py`에서는 높이가 작은 그래프에서도 긴 가사 다음의 음절을 선택할 수 있는지 확인합니다.
- `waveform.test.ts`에서 비대칭 진폭과 에너지, 표본 경계, 녹음 중 입력 범위, 진폭 축과 영상의 시간 정렬을 확인합니다. 3분 30초 영상의 5,040프레임을 따라가며 표시 구간이 이동해도 같은 확대 배율에서 스펙트로그램 너비가 바뀌지 않는지 검사합니다.
- `stretch.test.ts`는 1배속 원키, 무음, 잘못된 입력, 0.5–1.5배속과 ±12반음의 조합을 검사합니다. 두 트랙의 출력 길이와 세 지점의 피치 오차(3센트 이내), 클리핑과 원본 보존을 확인합니다. 10 ms 길이의 합성 파열음이 한 번씩 남는지, 지속 잡음에서 20–90 ms 전의 파형이 반복되는지도 확인합니다.

- `reference.test.ts`에서 초견 시창 4,992조합의 음역·시작·종료·길이, 박과 구간 경계, TextGrid, 두 녹음 편집과 건반 통신을 검증합니다. `range.test.ts`는 파일 중간·끝과 범위 바깥을 요청하는 경우를 검사합니다.
- [제품별 대장](../docs/reference-audit.md)과 [모델 재현 및 화면 기록](../docs/source-methods-20261215.md)을 함께 보세요. 해시 대조는 프로젝트 루트에서 `sha256sum -c MODELS.sha256`으로 실행합니다. Rust 검사에서는 건반 연결에 미디어 트랙이 추가되거나 학생이 영상·음성 전송을 제안하는 경우를 거부하는지 확인합니다.

### Android 백그라운드 처리

빌드한 웹 앱을 로컬에서 실행한 뒤 `STVORHY_URL=http://127.0.0.1:1421 .venv-test/bin/python tests/background.py`를 실행합니다. 일회용 브라우저 프로필에 Android 브리지와 화면 표시 상태를 모의합니다. 합성 WAV를 실제로 디코딩하고 분석해 IndexedDB에 저장합니다. 알림 취소와 재시도, 이전 작업의 늦은 취소, 저장 중 취소 차단, 완료된 곡의 1회 복원, 프로필 분리, 저장 창 대기와 서비스 시작 거부 시 화면 내 처리를 확인합니다. 모의 YouTube 응답은 오디오 뒤에 제목을 전달합니다. 한글과 이모지가 포함된 제목, 제목이 없을 때 영상 ID로 저장되는 경우를 검사합니다.

같은 테스트에서 별도 프레임에 실제 `processing.html`을 열고 연습실로 가는 메시지를 보류합니다. 연습실이 응답을 받기 전에 곡 저장 또는 영상 파일 마무리까지 끝나야 합니다. 통합 영상은 쓰기 위치에 맞춰 재조립한 뒤 끝부분으로 이동해 재생 가능 여부를 검사합니다.

Android의 실행 유지 및 알림 동작은 별도로 확인합니다. 격리된 에뮬레이터 또는 시험 기기에 이번 소스로 빌드한 APK를 설치하고 다른 테스트와 구분되는 이름의 합성 WAV를 사용하세요.

1. 알림 권한을 주지 않은 상태에서 **곡 불러오기 → 분리 전**으로 분석을 시작합니다. 백그라운드 실행 안내를 확인하고 홈으로 이동합니다.
2. 앱으로 돌아오기 전에 `adb shell dumpsys activity services com.ggobp.stvorhy`에서 `ProcessingService`와 `isForeground=true`를 확인합니다. `adb shell dumpsys power`의 현재 잠금 목록에서 `Stvorhy:Processing`을 확인합니다. 완료 후 두 항목이 사라지면 앱을 열고 곡명, **보관됨**과 가이드 그래프를 확인합니다.
3. 다른 파일을 불러오면서 **진행 알림 켜기**를 허용하고 홈에서 알림의 **취소**를 누릅니다. 이전 곡과 재시도용 파일 선택이 남아 있어야 합니다. 재시도한 뒤 화면을 잠급니다. 디버거를 분리하고 5분이 지난 뒤에도 `adb shell dumpsys notification --noredact`에서 시험용 앱의 단계와 수치가 바뀌는지 확인합니다. 완료 알림이 뜨면 알림을 눌러 곡이 적용됐는지 확인합니다.
4. 앱이 새로 시작되는 경우에는 다른 곡으로 반복하고 **저장이 끝난 뒤** 시험 기기에서 프로세스를 종료합니다. 같은 프로필에서 다시 열면 곡이 즉시 복원되고 그다음 실행에서는 자동으로 열리지 않아야 합니다. 처리 중인 앱을 강제 종료한 뒤 이어서 분석하는 동작은 검사 대상이 아닙니다.

3분 30초 길이의 합성 곡을 연 뒤 앱에서 끝까지 녹음합니다. **내보내기 → 통합 영상**만 선택하고 홈으로 이동합니다. 생성 중에는 다운로드 폴더에 파일이 생기지 않아야 합니다. 앱으로 돌아가서 저장을 한 번 취소하고 재시도합니다. 속도를 비교할 때는 같은 기기와 녹음, 그래프 배율에서 다운로드를 누른 뒤 저장 위치 선택 알림이 뜨기까지 걸린 시간을 잽니다. 저장 창에서 기다린 시간과 최종 복사 시간은 따로 기록합니다.

기기에서 최종 저장한 WebM을 가져와 [통합 영상 검사](combined_movie.py)를 실행합니다. PATH에 `ffprobe`와 `ffmpeg`가 필요합니다. 960×1080 영상의 5,040프레임이 24 fps 간격으로 이어지는지, Opus 소리가 끊김 없이 약 210초까지 나오는지 확인합니다. 두 트랙을 처음부터 끝까지 디코딩한 뒤 마지막 0.25초로 이동해 영상 한 장을 다시 읽습니다.

```sh
python3 tests/combined_movie.py combined.webm
```

**2026년 12월 17일 실행 기록**

Android 16 x86_64 에뮬레이터(WebView 133, SwiftShader, 4코어, RAM 4 GB)에서 210초 합성 WAV를 틀고 호스트 마이크를 끈 채 앱으로 끝까지 녹음했습니다. 수정한 디버그 APK에서 레슨 기록을 다시 열어 통합 영상을 내보내고 홈으로 이동했습니다. 처리 서비스가 `Stvorhy:Processing` 잠금을 보유한 시간은 278.8초였습니다. 이전 빌드의 같은 길이 합성곡 기록은 963.1초였습니다. 실행 시점과 컴퓨터 부하가 달라 실제 휴대폰에서의 소요 시간은 별도로 측정해야 합니다.

- 저장 전 앱 내부 파일과 다운로드 폴더의 WebM은 모두 88,044,582바이트이고 SHA-256이 일치했습니다. 5,040프레임과 소리 210.013초의 시각 검사, 전체 디코딩 및 끝부분 이동을 통과했습니다.
- 같은 에뮬레이터에서 가이드와 보컬을 각각 330 Hz와 349 Hz 중심으로 합성해 수정 전후 영상 워커에 넣었습니다. 7초 표시 배율에서 0·8·16초부터 각각 48프레임씩 처리하는 데 총 50.8초와 21.2초가 걸렸습니다. 이 비교는 영상 그리기와 VP8 압축까지만 포함합니다.
- 저장 창 취소와 재시도는 7.42초 합성 예시로 확인했습니다. 취소 후 임시 파일이 삭제되고 통합 영상 선택이 유지됐습니다. 재시도한 WebM은 `--seconds 7.42`로 179프레임과 소리를 검사했습니다.
- 같은 에뮬레이터의 ARM 변환 환경에서 이전 0.1.18 ARM64 시험판 위에 새 ARM64 APK를 설치했습니다. 7.42초 합성 예시를 다시 내보내 전체 디코딩과 끝부분 이동을 확인했습니다. VP8과 Opus 패킷의 SHA-256은 x86_64에서 저장한 예시와 같았습니다.

### 반주 맞춤

- `node --experimental-strip-types --test tests/backing.test.ts`로 서로 다른 악기와 옥타브, 속도와 조율, 디지털 무음, 반복 신호 보류, 두 지점 고정, 미리 듣기와 내보내기, 극단적인 배속 조합을 검사합니다.
- `npm run build`와 `npm start` 후 `STVORHY_URL=http://127.0.0.1:1421 .venv-test/bin/python tests/backing.py`로 합성 음원의 자동·수동 맞춤, 두 위치의 파형 조작, 적용 전 비교와 취소, 보관함 재진입, 연습 배속 변경, 원본 복구, 녹음 보존과 반주 교체를 검사합니다.
- `node --experimental-strip-types tests/backing-mir.ts /path/to/fixtures`에 [선별한 MIR-1K](../docs/open-source.md)의 WAV 19개가 있는 로컬 폴더를 지정하면 [측정 결과](backing-results-2026-12-17.jsonl)를 재현할 수 있습니다. [입력 조건과 한계](../docs/backing-sync.md)도 함께 읽어 주세요.

### 녹음 영상과 트랙 믹서

`npm run build` 후 `npm start`로 로컬 앱을 실행하고 다른 터미널에서 `STVORHY_URL=http://127.0.0.1:1421 .venv-test/bin/python tests/recording_exports.py`를 실행합니다. WebCodecs를 지원하는 Chrome 또는 Chromium과 가상 마이크를 사용합니다. 440 Hz 마이크, 330 Hz 가이드, 107 Hz 반주를 합성하고 다음을 확인합니다.

- 녹음 중 화면에는 현재 모드만 보이며 두 영상의 인코더가 모두 프레임을 출력하는지 확인합니다.
- 단일 파일과 네 형식의 ZIP을 저장합니다. 오디오와 세 영상을 디코딩해 길이, 주파수별 크기, 피치·볼륨, 스펙트로그램과 파형 각각의 색과 위치를 비교합니다.
- 녹음 전후의 음량 변경, 가이드 음소거 후에도 남는 음정선, 취소 후 선택 유지와 레슨 기록에서의 영상 재생성을 검사합니다.

같은 서버에서 `STVORHY_URL=http://127.0.0.1:1421 .venv-test/bin/python tests/views.py`로 세 탭과 꽉 찬 화면을 확인합니다. 합성 한글 구절이 두 피치 그래프에만 그려지는지, 음절과 파형에서 해당 시각으로 이동하는지, 9개 화면 크기에서 통합 그래프와 녹음 버튼이 스크롤 없이 보이는지 검사합니다. 시작점이 0초가 아닌 녹음에서 각 영상의 네 지점을 디코딩해 하단 자막을 확인합니다. `STVORHY_SHOTS`에 출력 디렉터리를 지정하면 화면, 영상과 ZIP을 보관합니다.

- `.venv-test/bin/python tests/pitch_mobile.py`는 네 가지 휴대폰 크기에서 멜로디 높이를 측정합니다. 두 손가락 확대와 세로 이동, 음정 편차·볼륨의 개별 표시와 높이 조절, 가로 구간 선택, 꽉 찬 화면 복원과 녹음 저장을 검사합니다.
- `.venv-test/bin/python tests/movie_aspects.py`는 같은 합성 녹음을 가로 16:9, 세로 4:5와 9:16, 정사각형 1:1로 내보냅니다. 각 비율에서 세 종류의 그래프를 ZIP으로 받은 뒤 영상 12개의 해상도, 발음 자막, 오디오·영상 길이와 끝부분의 프레임 시각을 확인합니다. WebCodecs 영상 인코더를 끈 상태에서도 세로 9:16 통합 영상을 내장 녹화기로 저장해 같은 검사를 합니다. 두 검사 모두 `STVORHY_URL`과 `STVORHY_SHOTS`를 지원합니다.
- `npm test`에 포함된 `movie-layout.test.ts`는 기본 크기를 포함해 가이드와 발음 자막이 있거나 없는 조합에서 멜로디와 각 그래프가 차지하는 영역을 검사합니다.

### 음표 분석과 복습

- `node --experimental-strip-types tests/note-voice.ts`로 동봉한 VocalSet 16개 녹음에서 기준음 192개의 검출과 음표 선택 메뉴를 비교한다. 기준 시각의 허용 폭은 ±144 ms다. 나머지 10개 지속음 녹음은 파일별 전체 분석 후보·전체 메뉴 후보·1초 이상인 분석 후보·1초 이상인 메뉴 후보 수를 출력한다. 자세한 범위는 [품질 점검](../docs/training-quality.md)에 기록했다.
- `node --experimental-strip-types tests/pitch-live.ts /path/to/fixtures`는 아래 실제 노래 샘플의 MIR-1K 원본 WAV와 같은 이름의 .pv 파일이 한 폴더에 있을 때 사용한다. 16 kHz 스테레오 PCM 원본에서 독창과 양 채널 평균을 따로 비교한다.
- 빌드한 로컬 앱을 실행하고 `.venv-test/bin/python tests/note_review.py`로 한 음을 짚고, 앞뒤 시도와 비교하고, 판정과 메모를 저장하고, 경계 수정을 취소하고 다시 부르는 경로를 검사한다. 합성 입력과 별도 브라우저 프로필을 사용한다.

### 95개 과업의 검사 범위

[품질 점검표](../docs/training-quality.md)에는 연습실에서 따라 할 경로와 측정 기준이 있습니다. `npm run audit:references`는 95개 과업의 분류와 검사 파일 경로도 대조합니다. 파일이 존재한다는 사실만으로 동작 검사까지 통과한 것으로 집계하지 않습니다.

```sh
node --experimental-strip-types --test --test-skip-pattern='^(latency sweep|lesson peers)' tests/{audio,stretch,coach,reference,extended,phrase,range,guide,lyrics,offline-status,voices,ear,rehearsal,submissions,note-review,pitch-window}.test.ts
export STVORHY_URL=http://127.0.0.1:1421
for name in coach extended keyboard director; do
  STVORHY_TRAINING_ONLY=1 .venv-test/bin/python "tests/$name.py" || exit 1
done
for name in note_review lesson_delivery exchange rehearsal ear sight voices workshop; do
  .venv-test/bin/python "tests/$name.py" || exit 1
done
```

위 묶음의 셸은 Bash이며, 브라우저 검사에는 아래 안내에 따라 설치한 Python 환경과 이미 실행 중인 로컬 빌드를 사용합니다. 선택 변수는 네 스크립트에서 4초 측정, 가창 추종, 원격 건반 연결과 두 실시간 성부 검사를 각각 건너뜁니다. Node의 이름 필터는 지연 측정용 합성 신호와 원격 건반 메시지 검사도 제외합니다. 악보 MIDI 파일의 읽기·쓰기는 장비 연결과 별도로 확인합니다.

- `rehearsal.py`는 가상 마이크의 입력 전달을 68ms 늦추고 회차별 구간, 가이드 감쇠, 건너뛰기, 곡 길이보다 긴 마디 수 경고와 무대 이동을 확인합니다.
- `ear.py`와 `sight.py`는 틀린 음정과 정답의 재생, 조를 옮긴 재시도, 미리 본 악보와 다른 악보로 시작한 녹음 조건을 확인합니다.
- `voices.py`는 합성 성부 3개로 반주와 테너를 끈 1.5초 WAV에서 세 주파수의 진폭을 각각 확인합니다. `workshop.py`에는 숨긴 음색 X의 정답 공개와 재생 검사가 포함됩니다.

### 공개 가창의 추종 진단

`node --experimental-strip-types tests/singer-follow.ts`를 실행하면 동봉한 VocalSet의 음계·아르페지오 16개에서 프레임을 구하고 서로 다른 두 시간 변형을 적용합니다. 각 행에는 두 조건에서 추종·고정 속도의 평균 절대 위치 오차(ms)가 차례로 나옵니다. 합성 변형을 사용한 회귀 진단입니다.

## 다국어 표시

`src/i18n/messages.ts`는 한국어 원문을 키로 쓰고 영어와 일본어 번역을 한 쌍으로 관리합니다. 문구는 `ui`, 인수는 `format`, 나중에 표시할 알림은 `notice`로 만듭니다. 기존 파일의 선택값과 통신 코드는 유지하고 정해진 항목을 출력할 때만 `term`으로 바꿉니다. 수강생이 붙인 제목, 메모, 발음 원문은 번역하지 않습니다.

`npm test`의 `i18n.test.ts`는 언어 우선순위, 번역 누락과 인수 개수, 동명 곡과 내장 훈련의 구분, 영상 범례와 CSV 호환성을 검사합니다. 아래 절차로 `tests/i18n.py`를 실행하면 세 언어에서 합성 입력으로 녹음을 시작하고 언어를 바꿉니다. 수동·자동 종료 후 저장 수와 복원, 다른 탭으로의 설정 전파, 입력 중인 노트와 분석 언어, 그래프와 큰 글자 모드의 가로 넘침, 메뉴와 CSV·TXT를 확인합니다. `tests/offline.py`는 캐시 갱신 뒤 네트워크를 차단하고 새 탭에서 세 언어와 설치 정보를 확인합니다.

설치본은 별도 테스트 프로필과 합성 입력으로 확인합니다.

1. 네트워크를 끊고 한국어로 자유 연습을 녹음합니다. 환경 설정에서 일본어를 선택하고 설정을 닫습니다. 녹음 시간이 계속 늘고 정지 버튼이 그대로 있어야 합니다. 종료한 다음 새 기록이 한 건인지 확인합니다.
2. 앱을 다시 열어 일본어 표시와 녹음을 확인하고, 영어로 바꿔 같은 녹음을 불러옵니다. 이전 버전의 기록과 혼합 언어 메모도 확인합니다. Linux에서는 창 제목, Android에서는 세로·가로 화면의 메뉴와 하단 조작부를 봅니다.
3. Android 13 이상에서는 기기의 앱별 언어 설정도 바꾸고 앱으로 돌아옵니다. 앱에서 녹음 중에 언어를 바꿀 때는 화면에 즉시 적용하고 녹음을 마친 뒤 시스템 설정과 동기화합니다. 알림을 허용하고 로컬 파일 분석 중에 알림 제목, 진행 상태, 취소 동작을 확인합니다.

## 브라우저 통합

Python 3.13, Playwright 1.66, 로컬 Chrome으로 확인했습니다. 실제 마이크와 사용자 브라우저 프로필은 사용하지 않습니다. `npm run build`와 `npm start`를 실행하고, 다른 터미널에서 아래 명령을 실행합니다. Chrome 또는 Chromium이 설치되어 있지 않으면 Playwright의 Chromium을 설치하세요.

```sh
python3 -m venv .venv-test
. .venv-test/bin/activate
python -m pip install playwright==1.66.0
python -m playwright install chromium
STVORHY_URL=http://127.0.0.1:1421 python tests/browser.py
python tests/i18n.py
python tests/unclean.py
python tests/lesson.py
python tests/library.py
python tests/practice.py
python tests/coach.py
python tests/extended.py
python tests/pattern.py
python tests/sequence.py
python tests/workshop.py
python tests/courses.py
python tests/annotations.py
python tests/keyboard.py
python tests/loop_stop.py
python tests/director.py
python tests/instruments.py
python tests/sight.py
python tests/exchange.py
python tests/lesson_delivery.py
python tests/offline.py
```

- `workshop.py`는 단계 편집, 원음 재생·위치 이동, 영상 시범 구간 반복, 수업 시간 분류와 합성 음색, 낭독 지표, 앞 여유와 실제 채집 시각을 확인합니다. `courses.py`는 8개 언어 원속도와 느린 재생, 발음 영상의 대목별 중지, 교사 파일, 녹음과 지속음을 확인합니다.
- `keyboard.py`는 Chrome과 Chromium의 별도 프로세스에서 초대·응답 코드만 교환합니다. 88건반과 수업 제안·수락, 시범·반주 전환, 중지·거절과 연결 해제, 구간 예비박 건너뛰기, 원본을 보존한 편집 WAV와 폴더를 확인합니다. `instruments.py`는 가상 MIDI 이벤트, 중복 입력·두 번째 권한 거절, 220 Hz와 440 Hz 두 입력의 분리와 중단 시 해제를 확인합니다.
- `director.py`는 저장한 지휘와 늘임표를 확인합니다. 좌우에 따로 합성한 두 음의 주파수와 두 성부 궤적, 종료 후 트랙 해제, 변박과 박 맞추기를 시험합니다. 외장 하드웨어 시험은 남아 있습니다.
- `lesson_delivery.py`는 합성 녹음 3개로 제출 전 미리 듣기, 선택 변경과 되돌리기, 같은 녹음의 다른 질문, 늦게 받은 답변과 중복 수신, 한 개만 백업·복원, 마감일 순서와 단계 이동을 확인합니다. `exchange.py`는 첨부가 있는 제출본을 받을 때 저장 실패를 일으켜 복구·재시도도 확인합니다. `node --experimental-strip-types --test tests/submissions.test.ts`로 답변 연결과 과제 우선순위를 따로 검사합니다.
- `sight.py`는 시창 악보를, `extended.py`는 PDF 필기와 구간 이동을 검사합니다. `annotations.py`는 다층 Praat 주석과 곡 찾기, `exchange.py`는 과제·제출·회신에서 직접 선택한 미디어의 보존과 제출본 없이 새 과제 만들기를 확인합니다.
- `STVORHY_SONG=/path/to/song.wav python tests/structure.py`로 [여러 구간이 있는 데모](https://github.com/elicwhite/LinkSeg-web/tree/694d27356082712dc82a3e06dbf9c7d543c9e399/docs/sample)를 로컬에서 엽니다. 파일을 반주로 불러와 추론하고 구간을 수정·저장·복원합니다. 입력 음원은 배포하지 않습니다.
- `offline.py`는 `dist`를 임시 루프백 서버에서 열어 표시한 저장 크기와 업데이트 절차를 확인합니다. 서버 응답에서만 교재 한 파일을 한 비트 바꾸고 다운로드를 한 번 실패시킵니다. 재시도에서 변경된 교재만 다시 받고 기존 연습 탭은 닫을 때까지 이전 음원을 읽는지 확인합니다. 설정의 업데이트 안내, 오프라인 재실행 후 새 음원의 해시와 이전 캐시 정리, 가수 음원의 끝으로 이동과 수업 영상 재생도 검사합니다.
- extended.py는 별도 계정과 외부 요청 없이 구간 필터 청취, CSV·WAV 저장, 로컬 PDF, 다성부 MusicXML·MIDI 왕복, 가창 추종, 파트 믹스, 코드 진행, VocalSet 시범 원음과 모음 궤적까지 실행합니다.
- pattern.py는 320px 화면에서 상행 도중 하행으로 바꾸고 C4, B3에 대응한 두 녹음과 중지 버튼을 확인합니다.
- sequence.py는 두 음의 첫 시도와 재시도, 원곡으로 연결, 앞뒤 구절, 무가이드 테이크를 한 묶음으로 복구할 수 있는지 확인합니다. 같은 구절에 숨 계획 A와 B를 연속 녹음합니다.
- [확장 음향 검사](../docs/open-source.md)는 공개 가창과 한국어 낭독으로 진행합니다. 개발 서버에서 compare-pitch.py, diction.py, ensemble.py를 실행합니다. 개인 녹음이나 계정이 필요하지 않습니다. 공개 자료의 출처와 변환에 필요한 [모델 조건](../docs/ensemble-models.md)을 확인하세요.
- 별도 변환한 비상업용 모델이 있으면 빌드 서버에서 `python tests/ensemble_ui.py /path/to/ensemble.zip`을 실행합니다. 공개 예시 둘을 합쳐 수강생 파일로 불러온 뒤 모델 설치, 분리, 혼합 녹음의 개인 점수 보류, WAV·피치 내보내기와 모델 제거를 검사합니다.

- coach.py는 가상 마이크와 카메라를 이용해 입력 점검, 시범·교대 녹음, 취소 가능한 기준 수정, 음성·영상 첨부, 평가표, 과제·제출 파일과 개인 메모 제외, 새 프로필 복원, 회차별 속도 조정, 화면 숨김과 중지를 검사합니다. coach.test.ts는 검출 공백, 키 추천, 진동, 시간축, 지연 신호, 음형 생성, 백업 무결성을 확인합니다.
- practice.py는 392 Hz 합성 입력으로 C4 목표와 G4의 차이, 녹음 도중 모드 변경, 작은 창의 중지 버튼과 키보드 초점 복귀를 확인합니다. 별도 브라우저 프로필의 롱톤에 시험용 한글 음절을 넣고 음절 탐색과 한 번 녹음, 긴 발음의 표시 범위를 확인합니다. STVORHY_SHOTS에 폴더 경로를 지정하면 화면도 남깁니다.
- browser.py는 마이크 440 Hz, 가이드 330 Hz, 별도 반주 107 Hz를 만듭니다. 녹음 후 믹스에서는 440 Hz와 107 Hz가 들리고 가이드 성분은 남지 않는지, 단독 WAV에서는 440 Hz만 들리는지 대조합니다. 기록·노트 복원, FFT 설정, 재분석, 반복과 확대, 훈련, 조옮김 및 화면 너비 320–1,280 px도 확인합니다.
- 같은 테스트에서 YouTube 응답을 제목과 음원이 서로 다른 두 영상으로 대체합니다. 원곡 파일명 또는 영상 제목이 보관함과 다시 연 곡에 표시되고 별도 반주 제목은 믹서에 표시되는지 확인합니다. 파일 가이드와 YouTube 반주, YouTube 가이드와 YouTube 반주 조합에서 잘못된 주소 차단과 영상 ID 전달을 검사합니다. 곡 보관함에서 다시 열 때 추가 다운로드가 없는지, 내보낸 반주 WAV에 선택한 107 Hz 음원만 남는지 확인합니다. 두 다운로드를 보류해 각각의 진행 상태가 표시되는지, 취소 및 반주 오류 후 주소가 유지되는지도 확인합니다.
- unclean.py는 1,280 px와 390 px의 Chrome 가상 마이크에 440·660·880 Hz와 잡음을 넣습니다. SwiftF0 로딩을 40프레임 이상 보류한 동안 A3가 표시되는지 확인합니다. 보정 전에는 2 px, 보정 후에는 3 px 실선인지 검사합니다. 모델이 준비된 뒤 연습 중 최신 입력과 보정 시각의 차이가 350 ms 이내로 줄어드는지, 준비 중 들어온 프레임도 보정되는지 확인합니다. 보정 시각을 원래 입력과 대조하고 CSV의 신뢰도와 220 Hz 검출을 확인합니다.
- library.py는 데스크톱과 모바일 크기의 Chrome을 각각 별도 프로필로 시작합니다. 330 Hz 가이드와 107 Hz 별도 반주를 불러온 뒤 발음을 추가하고 반주를 160 Hz로 교체합니다. 원곡 파일명에서 마지막 확장자만 빠졌는지, 이름 입력칸의 너비와 자동 선택, 빈 이름 차단, Esc 취소와 포커스 복귀, 작은 화면에서 터치 저장과 데스크톱에서 Enter 저장을 검사합니다. 배속·키·시작 보정·음량을 변경하고 녹음 없이 브라우저를 종료합니다. 원본 WAV를 지운 상태로 브라우저를 다시 실행해 보관된 가이드·반주의 WAV가 이전과 바이트 단위로 일치하고, 발음과 시각이 유지되며 재분석이 일어나지 않는지 확인합니다. 0.75배속·+2반음에서 1.5배속·−1반음으로 바꾼 뒤 두 WAV의 실제 주파수와 길이, 가이드 음이름과 발음 시각을 확인합니다. 반주만 불러온 곡의 키 변경, 원래 배속과 키로 복구, 이름 변경, 수강생 분리, 삭제, 저장 공간 부족 시 부분 저장 방지와 재시도도 확인합니다.
- lesson.py는 220 Hz와 330 Hz 파일을 각각 가이드와 수강생으로 가져옵니다. 음향 분석표, 맞춤 예시 저장, 노트, 기록 비교, 프로필 변경 후 분리 상태를 검증합니다.
- 개발 서버에서 `python tests/playback.py`를 실행하면 44.1 kHz와 48 kHz에서 반복 재생 시 가이드·반주·녹음 버퍼의 재사용을 검사합니다. 녹음 교체, 같은 길이의 다른 구간으로 이동, 정지 후 재생을 거쳐 녹음 출력이 새로 재생한 결과와 샘플 단위로 일치하는지 확인합니다.
- 개발 서버에서 `python tests/analysis_threads.py`를 실행하면 동봉한 VocalSet 음원으로 좌우가 서로 다른 2.5초 입력을 만듭니다. Chrome에서 논리 프로세서 수를 2개와 8개로 설정해 두 피치 검출 방식의 가이드·반주, 피치와 프레임이 일치하는지 확인합니다. 원곡 피치 분석 입력 33개 블록은 순차 계산, 다음 구간 미리 계산, 보조 워커 차단 조건에서 해시를 대조합니다. WASM 초기화를 한 번 차단해 단일 스레드 재시도도 검사합니다. 출력하는 소요 시간은 기기 부하에 따라 달라집니다.
- `python tests/import_methods.py 일본어보컬.wav`는 같은 음원을 다섯 경로에 넣어 모델 요청 순서, 분리 생략, 보컬·반주 저장, 보관함 복원, RMVPE 피치에 배속·키를 적용한 결과를 확인합니다. 6.4초를 넘고 목소리가 뚜렷한 WAV 파일을 사용하세요. 실행 예시에는 MIR-1K의 `amy_15_13.wav`도 쓸 수 있습니다. `STVORHY_SHOTS`에 기존 폴더를 지정하면 선택 화면을 저장합니다.
- [일본어 발음과 분리 후 음정 비교](../docs/import-methods.md)는 공개 가창 109개와 MIR-1K 구간 19개의 준비, 실행 방법, 집계 기준을 설명합니다. 단위 검사로는 `node --experimental-strip-types --test tests/{guide,import-methods,lyrics}.test.ts`를 사용합니다.
- `python tests/lyrics.py 일본어보컬.wav`는 가이드에 실제 모델로 한글을 붙입니다. [PJS 일본어 가창 자료](https://sites.google.com/site/shinnosuketakamichi/research-topics/pjs_corpus)처럼 여러 음절이 있는 보컬 단독 파일을 사용하세요. 두 그래프에 표시되는 글자, 가이드와 발음 표시 전환, 편집, 0.75배속 시간 보정, 곡 보관함에서 모든 발음과 시작 시각 복원, 레슨 기록 복원, ZIPA와 RomajiASR가 차례로 요청되는지, 각 모델을 불러올 수 없을 때 기존 발음 유지와 수동 추가가 가능한지 확인합니다. 가사 정확도 점수는 산출하지 않습니다.
- imports.py는 오프라인 등록과 재진입, 오프라인 시범 재생, MP4 분석, 원곡 피치 검출과 분리 순서, 저장된 10 ms 피치와 키·속도 변경 후 그래프의 일치, 자동 분리한 가이드와 반주를 오프라인에서 곡 보관함으로 다시 열기, 라이브 AI 점수, 네 가지 트랙 재생, 네 가지 WAV 출력을 검사합니다. 아래 명령의 첫 파일에는 실제 노래와 반주가 함께 있는 5초 이상의 파일을 넣습니다. 이번 측정에서는 MIR-1K의 Ani_1_01 양 채널을 평균한 8.8초 파일을 사용했습니다. 두 번째는 4초 길이의 440 Hz MP4입니다. FFmpeg가 있으면 다음처럼 테스트 영상만 생성할 수 있습니다.
- youtube.py는 별도의 네트워크 테스트입니다. 접근 권한이 있는 공개 영상의 11자리 ID를 넣습니다. 외부 플랫폼 응답에 따라 달라질 수 있습니다.

```sh
ffmpeg -f lavfi -i color=black:s=160x120:d=4 -f lavfi -i sine=frequency=440:duration=4 -c:v mpeg4 -c:a aac video.mp4
python tests/imports.py song.wav video.mp4
python tests/youtube.py aqz-KE-bpKQ
```

### 배속 및 키 변경 확인

- `library.py`는 반주를 −1반음으로 바꾼 뒤 가이드를 +2반음으로 바꿉니다. 매 단계에서 해당 트랙의 주파수를 측정하고 다른 트랙의 WAV가 바이트 단위로 동일한지 확인합니다. 재시작 후 두 키의 복원, 연동 범위와 취소, 함께 한 반음 올린 +3과 0에서의 배속·발음 시각·반주 시작 보정, 초기화 후 원본 복원까지 검사합니다.
- `imports.py`는 분리한 곡을 오프라인에서 다시 열고 0.75배·+2반음, 1.5배·−3반음, 1배·+5반음과 원키 순으로 바꿉니다. 최초 검출한 원곡 음정과 신뢰도 배열이 그대로인지 확인합니다. 모든 그래프 프레임을 원곡의 해당 시각과 대조해 음정 오차 0.001 Hz 미만, 신뢰도 일치, 무보컬 구간 유지를 검사합니다.
- `browser.py`는 내장 롱톤을 1초 위치에서 두 반음 올려 화면 표시가 C4에서 D4로 바뀌는지 확인합니다.
- 설치본에서는 연습실의 **속도와 키**를 누르고 0.5배·+2반음과 1.5배·−3반음을 차례로 적용합니다. 선택값과 곡 길이, 가이드 그래프를 확인한 뒤 **초기화 → 적용하기**로 복귀합니다.

### 설치한 앱의 곡 보관함 확인

Linux x86-64와 Android API 36 에뮬레이터에서 앱 데이터를 지우지 않고 0.1.3으로 업데이트해 확인했습니다. Android는 x86-64용과 ARM64용 APK를 차례로 설치했습니다. ARM64 검사는 에뮬레이터의 명령어 변환 기능을 사용합니다.

1. 이전 버전에서 330 Hz 가이드와 107 Hz 반주를 함께 불러온 후 0.40초에 한글 발음을 넣고, 440 Hz 수강생 녹음을 추가해 레슨을 저장합니다.
2. 업데이트 후 **레슨 기록 → 열기**에서 기존 발음을 확인합니다. **곡 보관함 → 현재 곡 저장**으로 옮기면 가이드·반주·한글 발음이 모두 표시됩니다.
3. 같은 가이드와 반주를 새 이름으로 불러오고 발음을 입력합니다. 수강생 음성은 추가하지 않습니다. **트랙 믹서**에서 반주 시작 보정을 0.15초, 가이드 음량을 50%로 설정하고 **완료**를 누릅니다.
4. **보관됨**이 표시되면 앱을 완전히 종료하고 다시 실행합니다. **곡 보관함**에서 새 곡을 열어 발음, 시각, 믹서 값, 재생에 전달되는 두 신호의 주파수를 확인합니다.

## 실제 노래 샘플

`npm run dev`로 1420번 서버를 시작하고 별도 터미널에서 `python tests/benchmark.py /path/to/samples`를 실행합니다. 같은 이름의 WAV와 PV 파일 쌍을 하나의 폴더에 둡니다. Playwright가 브라우저 테스트 페이지의 요청에 파일을 공급합니다. 외부로 전송하지 않습니다.

검증한 [데이터 리비전](https://huggingface.co/datasets/AnhP/Mir-1k-use-DJCM-training/tree/d6b7565ab4d85c0fa752eeb3ac63618c94620edd/MIR-1K)에서 Wavfile과 PitchLabel 폴더를 사용했습니다. 정확한 샘플 이름과 측정 결과는 [mir-results.jsonl](mir-results.jsonl)에 있습니다. 원음은 제공하지 않습니다. 기록된 수치는 교체 전 모델의 결과입니다. 현재 benchmark.js는 원곡에서 먼저 음정을 검출한 후 SC-Former로 분리합니다. 처리 시간은 CPU와 다른 프로그램의 부하에 따라 달라집니다.

## 모델 교체 전 설치본 검증

Linux x86-64 패키지는 격리한 PulseAudio 가상 입력과 WebKitWebDriver로 녹음, 저장, WAV AI 분석, 전문가 분석표 및 공개 링크의 다운로드·디코딩을 확인했습니다. Android API 35 x86-64 에뮬레이터에서 디버그 빌드로 440 Hz 입력, 분리, 대체 Praat 분석, 녹음과 YouTube 오디오 디코딩을 확인했습니다. 서명된 릴리스 APK를 별도로 설치하고 일반·전문가 모드에서 녹음이 두 개의 기록으로 저장되는 것을 확인했습니다. 에뮬레이터 입력은 무음입니다. Android ARM64는 빌드·서명과 패키지 내용까지 확인했습니다. 실물 휴대폰이나 iOS에서의 오디오 지연, 발열, 기기별 권한 동작과 음량 보정은 검증 범위에 포함되지 않습니다.

Android API 36 x86-64 에뮬레이터에 서명된 릴리스 APK를 설치하고 WebView에서 220 Hz에 비브라토를 넣은 가상 마이크로 모니터링했습니다. 연습 중 보정 시각이 최신 입력을 따라오는지와 가는 실선과 굵은 실선이 함께 그려지는지 확인했습니다. 서로 다른 YouTube 주소를 원곡과 별도 반주로 불러와 두 다운로드의 진행 표시, 취소 후 주소 유지, 가이드 보컬 분리, 두 트랙의 개별 재생도 확인했습니다.

### Android 녹음과 블루투스 출력

API 36에서 통화나 다른 앱의 녹음이 없는 상태로 앱을 실행합니다. 첫 마이크 권한 요청을 허용한 직후 연습이 계속되는지 확인합니다. 녹음 도중과 정지 3초 뒤, 앱을 켜 둔 채 7초 뒤에 각각 다음 순서로 상태를 수집합니다. 마지막 파일은 앱을 홈 화면으로 보낸 뒤의 상태로 대체할 수도 있습니다.

```sh
adb shell dumpsys audio > during.txt
# 앱에서 녹음을 멈춥니다.
sleep 3
adb shell dumpsys audio > after.txt
sleep 4
adb shell dumpsys audio > later.txt
python3 tests/android_audio.py during.txt after.txt later.txt
```

검사는 현재 통화 경로, 모드 및 녹음 세션을 봅니다. 이력에 남은 예전 호출은 제외합니다. 에뮬레이터의 기존 0.1.1에서는 녹음 종료 뒤에도 앱의 CommunicationRouteClient가 남았습니다. 같은 키로 서명한 0.1.2로 업데이트한 뒤에는 녹음 중 통화용 출력 지정이 없고 정지 후 활성 입력이 사라졌습니다. 실제 블루투스 기기에서는 같은 음원을 앱 실행 전, 녹음 중, 녹음 종료 후에 재생해 다른 앱의 소리도 따로 비교하세요. 에뮬레이터 검사는 실물 기기의 코덱과 청취 음질을 측정할 수 없습니다.

[Bumble](https://google.github.io/bumble/platforms/android.html)로 A2DP와 HFP를 제공하는 가상 헤드셋을 API 36 에뮬레이터에 연결해 별도 테스트 앱에서 44.1 kHz 스테레오 신호를 반복 재생했습니다. 0.1.1과 0.1.2 모두 외부 앱의 A2DP 패킷이 전달됐고, 0.1.1에서만 녹음·정지 후에 앱이 지정한 통화용 출력 장치가 남았습니다. 가상 장치에서 사용자가 들은 음질 저하 자체는 재현되지 않았습니다.

### Android 릴리스의 분석 파일

Tauri가 파일 압축 도중 중단되면 다음 빌드에서 미완성 출력이 재사용될 수 있습니다. 이 경우 Android의 WebView가 WASM 요청에 첫 화면 HTML을 반환해 `expected magic word 00 61 73 6d, found 3c 21 64 6f` 오류가 발생합니다. 릴리스 빌드에서는 각 대상의 압축 캐시를 검사하고 압축이 풀리지 않는 파일을 다시 생성합니다.

Android API 36 에뮬레이터의 ARM64 변환 기능으로 휴대폰용 APK도 별도로 확인했습니다. 0.1.0의 손상된 설치본에서 440 Hz WAV의 보컬 분리 오류를 재현한 후 0.1.1로 업데이트했습니다. 같은 경로에서 `application/wasm` 응답과 `WebAssembly.validate` 성공을 확인하고 같은 WAV를 분리했습니다. 이 환경에서는 ARM64용 Python 라이브러리를 x86-64 변환기가 읽지 못하므로 YouTube 주소를 직접 불러오는 검사는 x86-64 APK에서 진행합니다.

[Android 16 KB 페이지 가이드](https://developer.android.com/guide/practices/page-sizes)에 따라 NDK r27에서도 Android용 공유 라이브러리를 16 KiB에 맞춰 링크합니다. [빌드 스크립트](../src-tauri/build.rs)의 [Cargo 옵션](https://doc.rust-lang.org/cargo/reference/build-scripts.html#rustc-link-arg-cdylib)은 Android의 `cdylib`에만 적용합니다. APK의 ZIP 정렬이 맞아도 라이브러리 안의 로드 위치가 어긋날 수 있습니다. 패키지 안의 ELF64 파일마다 `PT_LOAD`의 정렬 값과 파일 오프셋·가상 주소의 나머지를 검사합니다. Python 표준 라이브러리인 `libpython.zip.so`는 ZIP 헤더도 확인해 구별합니다. 이 검사는 16 KB 기기에서의 설치·실행을 포함하지 않습니다.

Android SDK의 `aapt`와 `zipalign`이 있는 빌드 도구 디렉터리를 PATH에 추가하세요. 아래 검사는 APK 버전과 녹음·카메라 권한, 시스템 오디오 설정 변경 권한이 빠졌는지 확인합니다. 화면 코드와 스타일, 녹음 영상 워커와 다운로드 코드, 분석 워커, 배속 변환 코드 및 Signalsmith WASM을 현재 웹 빌드와 대조하고 런타임과 모델, PDF·악보·합창 워커 및 실제 가수 예시 26개의 체크섬도 검사합니다. 빌드 직후 `dist`와 Cargo의 빌드 디렉터리를 정리하기 전에 프로젝트 루트에서 실행하세요. 커스텀 경로를 쓰면 `CARGO_TARGET_DIR`을 지정합니다. 서명한 APK를 배포할 때는 실제 배포 파일 경로로도 검사하세요.

```sh
python -m pip install brotli
python tests/android_assets.py src-tauri/gen/android/app/build/outputs/apk/*/release/app-*-release-unsigned.apk
```

### Android 릴리스의 YouTube 첫 불러오기

처음 YouTube를 사용할 때 앱이 Python 실행 환경을 압축 해제합니다. 이때 Commons Compress가 리플렉션으로 호출하는 ZIP 클래스 생성자가 R8 최적화 후에도 남아 있는지 검사합니다. [Android 릴리스 빌드](../README.md#빌드와-검증)를 마치고 Android SDK의 `dexdump`가 있는 폴더를 PATH에 추가하세요. 아래 검사는 네트워크나 기기 없이 실행됩니다.

```sh
out=src-tauri/gen/android/app/build/outputs
for abi in arm64 x86_64; do
  python3 tests/android_youtube.py "$out/apk/$abi/release/app-$abi-release-unsigned.apk" \
    "$out/mapping/${abi}Release/mapping.txt" || exit 1
done
```

실제 동작을 확인하려면 서명한 릴리스 APK를 새 에뮬레이터에 설치하세요. 이전에 압축 해제를 마친 기기에서는 초기화 단계가 생략될 수 있습니다. **곡 불러오기 → YouTube**에서 이용 권한이 있는 공개 영상 주소를 붙여넣고 기본 분리 모드로 **불러오기**를 누릅니다. 분리와 분석을 마친 뒤 연습실과 곡 보관함에 원본 영상 제목이 표시되는지 확인합니다. 보관함에서 다시 열어 재생 버튼을 누르면 재생 시간이 증가해야 합니다.

## 모델 교체 전 로컬 웹 실행본 검증

2026년 12월 14일, tools/server.mjs에서 Chrome의 GPU를 비활성화하고 공개 영상 aqz-KE-bpKQ를 입력했습니다. 634.58초 오디오를 내려받고 분리, 피치·음색 분석, 재생 위치의 전진과 전문가 모드의 분리 전 듣기 버튼까지 확인했습니다. 이 영상은 긴 파일의 처리 경로를 확인하는 용도입니다. 노래 피치의 평가에는 위의 MIR-1K를 사용했습니다. 접근이 되지 않는 다른 링크는 HTTP 422와 파일 사용 안내를 확인했습니다.

440 Hz, 진폭 0.25의 가상 마이크는 일반 화면에서 A4, 440.0 Hz, −15.1 dBFS로 표시됐습니다. 별도 반주를 사용한 믹스의 440 Hz와 107 Hz 성분 진폭은 각각 0.2499, 0.0850이었고 330 Hz 가이드 성분은 0.00001 미만입니다. 자동 분리된 반주는 내보낸 믹스와 단독 보컬 + 0.85 × 분리 반주 합의 차이가 16비트 PCM 기준 RMS 0.48 미만이었습니다.

## 0.1.6에서 재검사한 범위

[최종 화면과 조건](../docs/source-methods-20261215.md)에 브라우저, Linux, Android 검증을 나눠 기록했습니다. Chrome용 통합 스크립트 21종에는 선택 모델을 사용하는 ensemble_ui.py와 테스트용 로컬 노래·영상 파일을 읽는 imports.py도 포함합니다. Android는 APK별로 버전과 서명, 권한, 앱 코드, 모델, 영상과 시범 음원을 검사했습니다. API 36 에뮬레이터에서 x86_64 설치 후 오프라인 시범과 수업 영상을 재생하고 제스처·버튼형 내비게이션 모두에서 녹음 버튼의 경계를 확인했습니다. ARM64 실행은 같은 에뮬레이터의 ARM 변환 기능을 사용했습니다. 기존 버전의 실험 결과는 현재 버전의 실기기 측정과 구별하세요.

## 0.1.7 수업 경로 재현

아래 명령은 저장소 루트와 임시 브라우저 프로필에서 실행합니다. 브라우저 스크립트에는 `node tools/server.mjs`로 연 로컬 빌드를 사용합니다. 실제 학생 자료를 지정할 필요가 없습니다.

```sh
npm run build
npm test
node --experimental-strip-types tests/score-singers.ts
node --experimental-strip-types tests/score-singers.ts --scales
node --experimental-strip-types tests/singer-follow.ts
.venv-test/bin/python tests/classroom.py
.venv-test/bin/python tests/art_songs.py
.venv-test/bin/python tests/keyboard.py
.venv-test/bin/python tests/instruments.py
.venv-test/bin/python tests/offline.py
```

- `classroom.py`는 카메라와 마이크를 가상으로 제공한 강사 한 명, 권한을 주지 않은 학생 두 명으로 송수신 방향을 검사합니다. 미리보기와 송출의 분리, 수신 바이트, 개인·전체 중지와 녹화 파일의 수명도 확인합니다. 시작 시각은 Web Audio에 넘긴 예약 시각입니다.
- `art_songs.py`는 8개 확인 문제와 책갈피·메모를 점검합니다. 기본 백업과 선택 백업의 바이트 및 복원 전 표시를 검사하고 두 언어의 낭독·노래, 구절 반주와 전체 악보를 엽니다. 외부 강사 링크는 자동으로 열지 않습니다.
- `offline.py`는 한국어 첫 화면에서 번역표와 스펙트로그램 도구를 요청하지 않는지 검사합니다. 메뉴나 번역표 요청을 차단한 뒤 다시 시도하고, 시스템 언어가 한국어일 때도 자동 선택과 한국어 지정을 구별하는지 확인합니다.
- 설치·업데이트·캐시 전환 뒤에는 네트워크를 끈 새 탭에서 세 언어의 설정, 스펙트로그램, 수업 영상, 낭독, 연주와 MXL 악보를 엽니다. 별도 서버를 생성하므로 다른 탭의 데이터는 건드리지 않습니다.
- Linux에서 격리된 장치 검사에는 Chrome, ALSA 시퀀서, PulseAudio와 유틸리티, `aconnect`가 필요합니다. 실제 MIDI 기기와 다른 연주 앱을 분리한 시험 환경에서 `STVORHY_URL=http://127.0.0.1:1421 bash tests/linux_ports.sh`를 실행합니다. 임시 소켓, 가상 입출력과 개인 프로필만 사용합니다. 실제 녹음 대신 패키지의 VocalSet 아르페지오를 가상 마이크로 재생합니다. 입력별 실제 하드웨어의 성능은 별도로 측정해야 합니다.
- 추종 비교에서 입력 파일과 악보의 대응, 음절 표기 해상도 및 시험 한계는 [검증 기록](../docs/lesson-validation.md)에 있습니다.

## 0.1.8 건반과 원격 수업 재현

[보고서와 검증 경계](../docs/native-lesson.md) · [원문 대조](audit_references.py)

- `midi.test.ts`는 채널·포트별 음 유지, 페달, 장치 분리를 검사합니다. `webm.test.ts`는 잘린 VP8 키프레임 거부, 크기와 시각, 가변 길이 경계를 점검합니다. `offline-status.test.ts`는 설치 상태와 등록 정보가 서로 다른 순서로 갱신될 때 화면 알림을 검사합니다.
- `loop_stop.py`는 1380×910과 390×844에서 4.5초 구간의 수동 중지·자동 저장을 한 번씩 실행하고 새로고침 후 두 기록을 확인합니다. 화면 캡처를 중간에 넣으면 구간이 먼저 끝날 수 있어 저장 검사를 따로 둡니다.
- `instruments.py`와 `keyboard.py`는 MIDI 입력 해제와 두 브라우저의 수업 신호를 다룹니다. `classroom.py`는 합성 미디어로 강사 한 명과 두 학생을 확인합니다. `offline.py`는 실제 로컬 캐시의 두 버전을 교체합니다.

### Linux 설치본과 Chrome

실제 MIDI 장치가 없는 시험 환경에서 실행하세요. ALSA 시퀀서, libasound, PulseAudio와 유틸리티, Xvfb, xauth, Bubblewrap, dbus-run-session, tauri-driver, WebKitWebDriver, Chrome과 Playwright를 사용합니다. Linux 빌드에는 C 컴파일러, Linux UAPI의 sound/asequencer.h, OpenSSL 3 개발 파일, pkg-config가 필요합니다. 웹은 빌드한 dist를 제공하는 `node tools/server.mjs`로 먼저 시작합니다.

```sh
export STVORHY_URL=http://127.0.0.1:1421
STVORHY_SHOTS="$PWD/.dev/lesson-linux" bash tests/linux_peer.sh target/release/stvorhy
bash tests/linux_ports.sh
```

두 검사는 차례대로 실행합니다. `linux_peer.sh`는 임시 프로필·출력·마이크와 분리한 /dev, /run, D-Bus 세션을 사용합니다. 시퀀서 외에 실제 카메라나 음성 장치를 공유하지 않습니다. 격리를 제공할 수 없으면 중단합니다. `linux_peer.py`를 직접 호출하지 마세요. 시험 전용 영상 트랙이 미리보기에 붙었는지 확인한 뒤 같은 컴퓨터의 테스트용 Chrome과 양쪽 역할을 바꿉니다. 음성만 다시 켜기, 수업 종료와 10초 이후의 영상 시계, 소리 켜기 전과 다시 음소거한 뒤의 출력도 확인합니다.

### Android 설치본과 가상 건반

학생 자료가 없는 전용 에뮬레이터에서 실행합니다. Android SDK 36과 Build Tools 36.0.0, JDK 21, adb가 필요합니다. 시험 앱은 권한을 요구하지 않고 기기 안에서 MIDI 출력 포트 하나를 만듭니다. 제품 서명 키와 무관한 일회용 키로 서명하며 제품 APK에 넣지 않습니다. 아래의 emulator-5582는 시험용 에뮬레이터의 예입니다.

```sh
mkdir -p .dev/lesson-android
serial=emulator-5582
adb -s "$serial" shell wm size 720x1600
adb -s "$serial" shell wm density 280
adb -s "$serial" install --no-incremental -r release/0.1.8-20261215/Stvorhy-x86_64.apk
bash tests/android-midi/build.sh .dev/lesson-android/keys.apk
python3 tests/android-midi/check.py "$serial" .dev/lesson-android/keys.apk .dev/lesson-android
```

앱이 시작될 때 첫 프로필의 기본 음형과 영문 음 이름을 사용합니다. `check.py`는 시험 악기를 설치하고 연습 앱을 다시 시작합니다. 가상 악기가 페달을 밟은 채 C4와 G4를 여러 번 연주합니다. 입력 한 개, 7반음, 두 음이 모두 들어간 음형, 페달 해제와 소리가 남은 음의 표시가 사라지는지 확인합니다. 실행 중 설치한 시험 악기만 제거한 뒤 입력 수가 0으로 바뀌는지 검사합니다. 실물 USB 권한 처리나 외부 오디오 지연 확인은 별도로 필요합니다.

## 0.1.9 지연과 두 입력

[입력 화면과 결과](../docs/input-validation.md)를 함께 봅니다. 앱과 외부 기기 사이의 물리적 지연을 측정하는 절차는 별도입니다. 이 검사는 실제 마이크나 수강생 파일을 열지 않습니다.

```sh
node --experimental-strip-types --test tests/input_timing.test.ts
node --experimental-strip-types tests/input_singers.ts
python3 tests/input_rooms.py /path/to/rirs_noises.zip
```

- 단위 검사는 반사음, 위상 반전, 이전 보정값, 클리핑, 경계값, 무음, 장치 목록 변경, 주기음, 양방향 시차와 선형 변화를 다룹니다.
- 가창 대조는 저장소의 VocalSet 26개 파일을 씁니다. 4,096표본씩 겹치지 않게 잘라 음량이 충분한 구간을 비교합니다. 한 파일을 복제한 대조군과 과제 이름이 같은 서로 다른 가수의 대조군을 구분합니다.
- 별도 실내 응답 검사는 NumPy와 SciPy가 있는 Python 환경, [OpenSLR 28의 전체 원본 ZIP](https://www.openslr.org/28)이 필요합니다. ZIP에서 AIR 107개만 읽고 시험한 신호는 임시 디렉터리에서 삭제합니다. 앱 배포본에는 이 외부 자료가 들어 있지 않습니다.

`npm run build` 후 별도 터미널에서 `npm start`로 실행한 로컬 서버를 대상으로 검사합니다.

```sh
mkdir -p .dev/input-shots
STVORHY_SHOTS=.dev/input-shots .venv-test/bin/python tests/input_timing.py
.venv-test/bin/python tests/loop_stop.py
.venv-test/bin/python tests/instruments.py
.venv-test/bin/python tests/director.py
```

`input_timing.py`는 4초 신호를 가상 지연선 두 개로 보내 80 ms와 112 ms를 만든 뒤 80 ms를 제안하는지, 오디오 장치와 카메라 변경을 구분하는지 봅니다. 이어서 두 사인파, 주기음의 지연 복제, 공통의 광대역 신호를 순서대로 넣습니다. 작은 화면의 두 입력과 큰 화면의 시차 표시, 종료 시 모든 입력 해제도 확인합니다. `loop_stop.py`는 4.5초 구간에서 수동 중지와 자연 종료 시 한 번씩만 저장되고 다시 열리는지 검사합니다.

Android 연결 변경은 카메라·호스트 음성을 비활성화한 API 36 시험 에뮬레이터에서 확인했습니다. [Bumble](https://google.github.io/bumble/platforms/android.html)을 같은 에뮬레이터의 가상 컨트롤러에 연결하고 A2DP 테스트 출력을 페어링합니다. 앱의 **오늘 → 입력 점검**에서 보정을 확인한 뒤 가상 장치를 종료합니다. `adb -s "$serial" shell dumpsys media.audio_policy`의 사용 가능한 출력 목록에서 A2DP가 사라지고 확인 표시가 해제되는지 봅니다. 스피커를 향한 시험 신호가 전혀 없는 조건에서는 지연 측정 결과가 보류돼야 합니다. [설치본 화면과 한계](../docs/input-validation.md#설치본과-화면-확인)

## 0.1.10 원격 건반과 MIDI

[검사 조건과 수신 화면](../docs/keyboard-validation.md)을 함께 봅니다. 빌드 후 한 터미널에서 `npm start`를 실행합니다. 다른 터미널에서 다음 명령을 실행합니다.

```sh
node --experimental-strip-types --test tests/key_protocol.test.ts tests/midi.test.ts
.venv-test/bin/python tests/remote_timing.py
.venv-test/bin/python tests/keyboard.py
.venv-test/bin/python tests/instruments.py
.venv-test/bin/python tests/input_timing.py
.venv-test/bin/python tests/loop_stop.py
```

- `remote_timing.py`는 서로 다른 두 브라우저 프로세스를 연결하고 WebRTC 메시지 전송 직전에 수락 지연과 건반 해제 지연을 넣습니다. 첫 준비 박의 오디오 예약 시각 차이가 80ms 미만인지, 늦은 수락을 중지하는지, 120 BPM에서 250ms 연주를 반 박으로 기록하는지 검사합니다. 실제 스피커의 발음 시차나 원격 인터넷 지연은 측정하지 않습니다.
- 응답을 차단한 동안 상대의 음만 정리하는지, 같은 연결 재개·시간 초과·새 초대·이전 형식 연결이 가능한지 확인합니다. 연달아 온 악보를 순서대로 보고 연결이 닫힌 뒤 저장한 자료를 재시작해서 확인합니다. 포트·채널 선택, 반대 극성 페달, 장치 분리를 Web MIDI 대역으로 시험합니다.
- `input_timing.py`는 화면이 작아지거나 가로로 바뀔 때 화음 측정 중지 버튼이 탭에 가려지지 않는지 확인합니다. `loop_stop.py`는 4.5초 구간의 수동 중지와 자동 종료를 나눠 저장 횟수까지 확인합니다.
- Linux 격리 검사 `linux_peer.sh`는 두 앱에서 각각 음형을 보낸 뒤 실제 수신 악보와 회신을 기다립니다. Android 가상 건반 검사 `android-midi/check.py`에서 입력 건반, MIDI 채널, 페달 극성 반전과 소리 끄기 조작을 추가로 확인합니다. 장치 준비 절차와 제약은 위의 설치본 검사와 같습니다.

### 격리된 두 네트워크에서 원격 건반 검사

Linux에서 사용자·네트워크 네임스페이스, veth, `netem`, `ip`, `tc`, `nsenter`, `unshare`가 필요합니다. 빌드한 저장소의 루트에서 일반 사용자로 실행합니다.

```sh
bash tests/keyboard_network.sh
```

[실행 스크립트](keyboard_network.sh)는 별도 사용자·PID·네트워크 공간을 만들고 가상 선 한 쌍으로 연결한 두 네트워크에 각각 루프백 서버와 새 브라우저를 엽니다. 호스트의 통신 인터페이스와 기본 경로는 사용하지 않습니다. [브라우저 시나리오](keyboard_network.py)는 양쪽에 각각 45ms 지연과 4ms 변동을 추가합니다. 화상이나 음성 캡처 없이 악보를 전달하고, 교대 연습을 수락·중지하고, 한쪽의 모든 패킷을 차단해 눌려 있는 음이 해제되는지 봅니다. 연결 복구, 새 초대와 교재 저장까지 진행합니다. 실제 교실의 방화벽·공유기와 공용 인터넷을 거치지 않습니다.

## 발성 동시 검출

[트왱 회귀 검사](twang.test.ts)는 공명 주파수를 지정한 합성 모음으로 F1·F2·F3를 확인합니다. 고역이 강한 시점, 약한 시점, 입력 음량 기준 아래, 무음도 검사합니다. [파일 분석 검사](techniques.js)는 음량에 관계없이 모든 시점에 세 주파수 또는 측정 불가(`null`)가 있는지 확인합니다. `resonanceAttempts`는 전체 시점 수, `resolved`는 세 주파수를 구한 시점 수, `frames`는 음량 기준을 넘긴 시점 수입니다. [2026년 12월 21일 비교](../docs/twang-check-20261221.md)는 별도 기록입니다.

`npm test`의 [techniques.test.ts](techniques.test.ts)는 클린·언클린·미정과 나머지 네 특징의 유무를 조합한 48가지 경우, 맞춤 예시, 무성음, 피치 변화와 입력 간격, 보조 모델과 기본 점수의 조합, 실시간 피치 보정과 음색 결과의 도착 순서를 검사합니다. 실제 파일 분석은 `npm run dev`를 실행한 뒤 다른 터미널에서 수행합니다.

```sh
.venv-test/bin/python tests/techniques.py --target 트왱 public/vocalset/*.wav
.venv-test/bin/python tests/techniques.py --target 브레시 public/vocalset/*breathy*.wav
.venv-test/bin/python tests/techniques.py --target 비브라토 public/vocalset/*vibrato*.wav
.venv-test/bin/python tests/techniques.py --target 브레시 --modulate public/vocalset/*breathy*.wav
.venv-test/bin/python tests/techniques.py --check public/vocalset/*.wav
```

로컬 WAV, MP3 또는 오디오가 있는 MP4 파일을 지정합니다. `--target 트왱 --target 벨팅`처럼 여러 번 지정하면 두 이름이 한 시점에 함께 표시돼야 합니다. `--modulate`는 메모리에서 5.5 Hz, 약 ±50센트 변조를 추가하고 비브라토도 요구합니다. `--sweep`은 약 ±55센트로 속도를 4.5 Hz에서 6.5 Hz까지 올립니다. `--resonance`는 2.8 kHz에 +6 dB 피킹 필터(Q 1.4)를 적용하고 원래 채널 RMS로 맞춥니다. 이 경우에도 지정한 발성만 요구합니다. 세 가지 변형 중 하나만 지정합니다. 보조 모델이나 기본 모델 결과가 없으면 검사가 실패합니다. 결과는 파일별 JSON 한 줄과 마지막 합계입니다. `frames`는 −55 dBFS 이상인 시점 수, `hits`는 요청한 이름이 모두 표시된 시점 수이고, `detected`는 그 비율이 절반 이상인지 나타냅니다. `overlap`은 트왱 표시와 벨팅 점수 55% 초과가 겹친 시점 수, `dropped`는 그중 벨팅이 빠진 횟수입니다. `counts`에는 개별 이름 외에 트왱·벨팅, 트왱·벨팅·비브라토를 함께 표시한 시점 수도 포함됩니다.

`--target` 대신 `--check`를 사용하면 [기준표](../docs/technique-results.csv)에서 같은 SHA-256과 변조 조건을 찾아 비교합니다. 원본, `--modulate`, `--sweep`, `--resonance`는 각각 따로 실행합니다. 유효 시점 수, 목표가 있는 경우의 검출 시점 수, 각 이름과 두 가지 조합의 시점 수, 트왱이 뜨면서 벨팅 점수가 높은 시점과 그중 벨팅이 빠진 시점 수를 대조합니다. `differences`에는 차이가 있는 항목만 [기준값, 측정값] 순서로 기록합니다. 차이가 있으면 종료 코드 1, 기준표에 입력이 없으면 2입니다. 브라우저와 디코더에 따라 시점 수가 달라질 수 있습니다. 파일별 과제와 해석은 [발성 검출 점검](../docs/technique-check.ko.md)에 정리했습니다.


## 2026-12-21 엔진 교체 검사

- `npm test`에 포함된 `engine-upgrade.test.ts`는 실수 FFT의 DC·나이퀴스트·위상, FCPE의 경계값, Duality 복소 마스크의 합, 긴 무음의 정렬, GAME 수동 병합과 STARS 구간을 검사합니다.
- `tests/import_methods.py`는 기본 배포본에서 실행합니다. 선택 팩이 있으면 요청 모델이 달라집니다. [실험 조건과 적용 목록](../docs/engine-upgrade-20261221.md)을 참고하세요.
- `tests/android_assets.py`는 두 ABI의 새 마이크와 추론 라이브러리, 보조 음색 모델, 악보와 실시간 박자 워커 및 16 KiB 메모리 페이지 호환성을 확인합니다.
