# 테스트 재현

## 설치형 앱의 네이티브 연산

`npm test`는 실행기 요청과 출력 형식, 잘린 블록 거부, 곡 압축·복원, 무음과 부분 구간을 검사합니다. 다음 검사는 네이티브 코드와 기존 워커에 같은 합성 입력을 넣습니다. 라이브러리는 [모델 문서](../MODELS.md#네이티브-onnx-runtime)를 따릅니다.

```sh
cargo build -p stvorhy-compute --example protocol
node --experimental-strip-types tests/native_compute.mjs
cargo test -p stvorhy-compute bundled_graphs -- --ignored --nocapture
# Linux with Rubber Band R3
cargo test -p stvorhy-compute offline_two_pass -- --ignored
```

- 0.1.28에서 Zstd와 DPA 블록은 양방향 복원 후 원본과 바이트 단위로 일치했습니다. 340프레임 CFP의 정규화 후 최대 절대 오차는 약 5.96 × 10⁻⁸이었습니다.
- Linux Iris Xe, ORT 1.24.1, OpenVINO 2025.4.1에서 고정 크기 그래프 3종의 GPU와 CPU 출력을 비교했습니다. Mamba B·MF-TFA B·FCPE의 최대 절대 차이는 각각 2.35 × 10⁻¹⁵, 1.38 × 10⁻⁶, 1.91 × 10⁻⁶ 이내였습니다. 이 표본에서 Beat This!와 일본어 모델은 출력 차이가 컸고 RMVPE는 실행 오류, 한국어 인코더와 ZIPA는 초기화 오류가 발생했습니다. OpenVINO 대상은 세 고정 크기 모델로 제한합니다. 이 검사는 분리 품질이나 처리 속도 벤치마크가 아닙니다.
- Android x86_64 AVD에서 직전 서명의 0.1.27을 설치하고 `adb install -r`로 업데이트했습니다. 44.1 kHz 합성 WAV를 불러와 Neri 분리, RMVPE의 NNAPI 세션, 음색 분류기 3개의 네이티브 CPU 세션과 보관함 저장을 확인했습니다. 에뮬레이터의 NNAPI 참조 장치로 실제 단말의 가속 성능을 판단할 수 없습니다.

## 자유 연습 실시간 반주

`npm test`가 음표 토큰 순서, 마디 경계, 16·44.1·48·96 kHz 입력의 위상과 스테레오 출력을 검사합니다. 기본 웹 빌드를 `npm start`로 실행한 상태에서 별도 터미널을 사용하세요.

```sh
.venv-test/bin/python tests/live_backing.py
.venv-test/bin/python tests/live_backing.py --nano "$PACK_CACHE" --native
```

첫 명령은 합성 마이크와 가상 MRT3 전송 경로로 방향키 조작, 가중치 누락, 마이크 권한 거부, 모델과 악기 선택, 스피커 출력 신호, 음량, 지연 초과, 녹음 유지를 확인합니다. 두 번째 명령의 각 옵션은 독립적입니다. `--nano`는 [설치 도구](../tools/engine-packs.py)의 `--from-dir` 구조와 같은 캐시에서 nano-light·nano-pro 원본을 설치 화면에 공급합니다. 선택 팩이 동봉되지 않은 빌드에서 오프라인 재실행과 실제 모델 출력, 단독 중지, 녹음 결과를 확인합니다. `--native`는 [로컬 엔진](../MODELS.md#자유-연습의-실시간-반주)에 Q4_K_M과 Q8_0을 모두 설치하고 실행한 경우에만 사용합니다. 실제 재생 블록 수와 피크를 기록하며 느린 기기에서 반주만 중지되는 경우도 별도로 확인합니다. 한 블록이 나오는 것만으로 지속 재생 속도를 충족했다고 볼 수 없습니다.

### 휴대폰에서 Light와 녹음 동시 실행

`live_backing.py`는 모바일 화면에서 10초 넘게 모니터링한 뒤 가로 모드의 12 ms 파형과 박자 분석의 시작·종료를 확인합니다. 음성 모델을 띄우지 못할 때 기본 피치 분석과 저장도 검사합니다. `--nano`를 붙이면 Light로 즉시 녹음하고, 피아노 출력과 음색·보정 피치가 있는지, 화음 하나가 800 ms 지연된 뒤에도 다음 음이 들리는지, 반주 워커가 오류를 보고한 뒤에도 마이크만 저장되는지 확인합니다. 테스트용 합성 입력을 쓰며 모델 파일 요청은 로컬 캐시에서 응답합니다.

```sh
.venv-test/bin/python tests/live_backing.py --nano "$PACK_CACHE"
.venv-test/bin/python tests/light_profile.py "$PACK_CACHE" --seconds 14
```

두 번째 명령은 Linux에서 실행합니다. 로컬 Chrome의 렌더러별 `/proc/<pid>/smaps_rollup`과 CPU 시간을 약 200 ms 간격으로 읽습니다. 빌드나 다른 브라우저 검사가 동시에 실행되지 않는 상태에서 비교하세요. [조건과 측정 결과](../docs/live-performance-20261224.ko.md)에 기기별 한계가 있습니다.

[Android 전용 검사](android_light.py)는 `android_trainer.py`와 같은 폐기용 한국어 AVD를 사용합니다. 미리 설치한 앱에서 Light를 사용할 수 있어야 합니다. 호스트 마이크 연결은 끄고 비행기 모드에서 실행하세요. 앱을 다시 열고 두 번 녹음한 뒤 마이크 해제와 프로세스 유지를 검사하고, 녹음 중 화면과 프로세스별 RSS를 남깁니다. 저장된 테스트 녹음은 이 AVD 안에 남습니다.

```sh
.venv-test/bin/python tests/android_light.py "$SERIAL" .dev/android-light --avd "$AVD"
```

## 마이크로 성도 추정하기

`npm run build`와 `npm start` 후 별도 터미널에서 아래 검사를 실행합니다. `tests/tract.py`는 임시 브라우저 프로필과 합성 마이크를 사용합니다. 같은 음높이에서 모음을 바꿔 혀와 입술이 움직이는지, 침묵과 예시 재생 때 기본 모형으로 돌아오는지 확인합니다. 혀와 앞니의 겹침, 혀·입술 터치 확대와 복귀, 순음에서의 추정 억제, 권한 거부 후 재시도, 장시간 모니터링, 탭 전환 중 녹음과 한 번의 저장도 검사합니다. 네 가지 화면 크기에서 마이크와 녹음 시작 위치를 다시 눌러 중지할 수 있는지 확인합니다.

```sh
STVORHY_SHOTS=.dev/tract-shots .venv-test/bin/python tests/tract.py
STVORHY_SHOTS=.dev/personal-shots .venv-test/bin/python tests/tract_personal.py
```

[원본 모델 설치](../MODELS.md#실시간-성도-추정) 후 `STVORHY_ENGINES`를 설정한 서버에서는 `.venv-test/bin/python tests/tract.py --direct`로 원본 모델의 응답이 실제 화면에 반영되는지 확인합니다. `npm test`에는 음량·음높이에 따른 모음 대조와 마이크 입력 선별 검사가 포함됩니다.

Linux에서는 같은 환경 변수를 지정하고 `cargo test -p stvorhy --locked --lib engine::tract_windows -- --ignored`를 실행하면 Tauri의 입력 크기 검사와 두 합성음의 연속 추론을 확인할 수 있습니다.

측면과 상면의 동기화는 성문이 열린 시점과 닫힌 시점, 연구개와 후두의 터치 확대, 진동 정지·한 단계 이동 및 동작 줄이기 설정에서 확인합니다. `tests/tract.test.ts`에서는 성문을 400단계에 걸쳐 적분해 최소·최대 면적 비와 진폭 10%를 넘는 시간 비율을 대조합니다.

개인화 검사는 합성 마이크로 14단계 등록, 도중 취소와 마이크 해제, 새로 고침 후 복원, 다른 수강생과의 분리, 윤곽 겹치기와 삭제, 레슨 녹음 구간 선택 및 원본 보존을 확인합니다. 반복되는 합성 모음은 기능 검사용입니다. 개인 보정의 인체 정확도는 측정하지 않습니다.

### 기기 내 성도 모델 재현

Node와 로컬 성도 팩의 Python이 필요합니다. 루트에서 `npm run prepare:audio`를 실행한 뒤 아래의 첫 검사만 실행해도 같은 음높이의 아·이·우에서 후두 높이, 연구개 모양, 비강 쪽 열림, 성문 틈을 하나씩 바꿔 확인할 수 있습니다.

```sh
PY="$STVORHY_ENGINES/tract/bin/python"
"$PY" -I tests/tract_inversion.py
"$PY" -I tests/tract_inversion.py --sustained  # 650~750 ms의 11개 구간 비교
```

전체 재현에는 JD3 합성음 24,576개와 별도 학습 시간이 필요합니다. 첫 24개 묶음은 검증용입니다. 같은 발성의 다른 구간과 변형본도 학습에서 제외합니다.

```sh
D="$(mktemp -d)"
OPENBLAS_NUM_THREADS=1 "$PY" -I tools/tract_samples.py "$D/samples" --workers 6
OPENBLAS_NUM_THREADS=1 "$PY" -I tools/tract_fit.py "$D/samples" "$D/acoustics.json"
sha256sum src/tract/acoustics.json "$D/acoustics.json"
"$PY" -I tests/tract_inversion.py --held-out "$D/samples"
```

학습 결과는 임시 폴더에 저장됩니다. 마지막 검사는 배포하는 `src/tract/acoustics.json`과 합성기의 기본주파수를 사용합니다. 다른 라이브러리 버전과 연산 환경에서는 해시가 달라질 수 있습니다. [검증 기록](../docs/tract-research.ko.md#합성음-검증)을 참고하세요.

## 앱 연결과 사용법 확인

프로젝트 루트에서 의존성을 설치한 뒤 `npm run audit:references`를 실행합니다. 이 명령은 앱과 브라우저를 띄우거나 기기를 열지 않습니다. 음원 처리, 네트워크 연결, 설치본 빌드도 하지 않습니다.

1. `tsc --noEmit`으로 현재 소스와 검사 코드의 타입을 확인합니다.
2. [정적 검사](reference_paths.mjs)는 프로젝트에 설치된 Rolldown으로 `src/main.tsx`의 로컬 가져오기 경로를 따라갑니다. 다섯 항목의 화면 컴포넌트, 함수 호출, 속성 참조와 대입이 해당 TypeScript 파일의 구문 트리에 있는지 확인합니다. 주석이나 같은 내용을 적은 문자열은 근거로 쓰지 않습니다. 파일이 앱에서 분리되거나 지정한 확인 지점이 사라지면 실패합니다.
3. [도구 목록 검사](audit_catalog.py)는 앱의 도구 이름과 사용법, 곡별 정보, 검색 번호, 확인 순서를 대조합니다. 개발 저장소에서는 과거 검사 기록도 함께 확인합니다.

| 정적 검증 대상   | 코드에서 확인하는 연결                           | 판정에서 제외한 실환경               |
| ---------------- | ------------------------------------------------ | ------------------------------------ |
| R017 원격 건반   | 음형 인코딩·전송·수신, 미리 듣기와 교재 저장     | 서로 다른 교실망에서의 지연과 복구   |
| R076 MIDI        | 입력 선택, 페달, 건반 소리와 분리 시 해제        | 실물 건반과 페달 호환성              |
| R088 입출력 지연 | 측정과 보정 적용, 장치 변경 처리와 박자 판정     | 유선·스피커·블루투스에서의 실제 오차 |
| R096 두 성부     | 두 신호의 상관, 판정 보류와 시차 표시            | 실제 누음과 장기 시차                |
| R098 가창 추종   | 진입 대기, 속도 조절·기록, 자유 박자 처리와 복습 | 실제 가수가 반주에 반응하는 과정     |

검사 결과는 소스의 연결 지점과 기록된 근거를 확인한 범위에 한합니다. 모든 실행 분기, 기기에서의 신호 품질이나 수업 효과는 이 검사로 판단할 수 없습니다. 아래의 실행 검사는 별도 절차입니다.

## 연습 도구 A01~L08

[사용 순서와 번호별 확인 기준](../docs/practice-tools.ko.md)에 따라 검사합니다. `npm test`에는 `practice_tools.test.ts`와 `tool_signals.test.ts`가 포함됩니다.

`npm run build` 후 한 터미널에서 `npm start`를 실행하고 다른 터미널에서 다음 검사를 실행하세요.

```bash
.venv-test/bin/python tests/practice_tools.py
.venv-test/bin/python tests/tool_flows.py
```

첫 검사는 320×640 자유 연습, 390×844 합성 예시, 1380×910 가상 마이크 두 테이크에서 96개 도구의 검색·제목 초점·가로 넘침을 확인합니다. 두 번째 검사는 격리된 브라우저에서 모니터·대기·녹음·복구, 구간 유지, 가린 비교, 전환, 학생별 파일 내용, 영상 동의와 질문, 보호 백업의 새 프로필 복원, 원본 개별 삭제, 새로고침 뒤 화면 잠금을 확인합니다. 복구 검사는 정상 종료 처리를 한 번 막아 저장 도중 중단을 모사합니다. 이어지는 새 테스트 프로필에서 두 번 녹음한 뒤 키 체감과 전환점, 모음, 두 채널 파일, 믹스, 악보와 성부별 ZIP, 발음 사전, 무성 단계, 펀치 녹음과 첫 목소리 기록까지 확인합니다. WAV 신호는 검사 도중에만 합성합니다. 개인 음원이나 실제 마이크·전극을 쓰지 않습니다.

## 일본어 한 소절과 N001~N144

`.venv-test/bin/python tests/coach_sections.py`는 초기 연습실과 트레이닝 설정, 키보드로 세부 항목을 열고 닫는 동작, 목차 이동과 탭 전환 뒤의 입력값 유지를 320·390·1380픽셀에서 확인합니다.

캬라보 가창(CV)은 [음형과 복습 로직](next-character.test.ts)을 `npm test`로 확인합니다. 빌드한 웹 앱을 실행한 뒤 `.venv-test/bin/python tests/next_character.py`로 합성 마이크 낭독과 가창, A/B 순서 가리기, 이전 곡 복귀, 메모와 복습 상태, 마이크 거부, 오프라인 재실행 및 320픽셀 세 언어 화면을 확인합니다.

[캐릭터 집중훈련](../docs/character-focus.ko.md)은 `npm test`의 [목표·음형·신호 검사](next-voice-focus.test.ts)와 `.venv-test/bin/python tests/next_voice_focus.py`로 확인합니다. 같은 웹 서버에서 별도 프로필과 275 Hz 참고 음성, 220 Hz 합성 마이크로 구간 자르기, 목표별 A/B와 파형, 재생 후 녹음, 무반주, 기존 곡의 선택 구간, 메모 저장과 다음 단계 이동, 오프라인 재실행, 삭제, 세 언어의 그림 선택과 키보드 조작, 권한 거부를 검사합니다. 실제 배역 연기의 자연스러움은 별도 평가가 필요합니다.

[도구별 동작과 확인 기준](../docs/next-tools.ko.md)의 각 절 아래에 단위 검사와 브라우저 검사 링크가 있습니다. 이전 96개 도구를 유지하며 N001~N012는 해당 도구와 같은 화면을 엽니다. 일본어 연습은 JP로 찾습니다. [화면 내 사용법](next_help.py)은 JP·CV·A01~L08·N001~N144의 설명 242개와 목록 이동, 읽던 위치와 질문 초안, 재생 유지, 키보드 조작을 확인합니다. 앱 언어를 바꾸면 제목과 설명이 바뀌고 가사의 원문과 사용자가 적은 독음·뜻은 유지됩니다.

1. Node.js 26.15.1와 Rust를 준비한 후 프로젝트 루트에서 `npm ci`, `npm test`, `npm run build`를 실행합니다. [next-index.test.ts](next-index.test.ts)가 번호 순서, 한국어·일본어·영어 제목 검색, 기존 항목 연결, 144개 안내 행과 검사 경로, 그룹 오리지널 12곡의 검색과 출처를 대조합니다. 링크 대조와 실제 동작 확인은 별개의 검사입니다.
2. `npm start`로 로컬 웹 빌드를 실행합니다. N128의 처음부터 오프라인으로 여는 검사에 빌드된 `sw.js`가 필요합니다. 테스트 도중에는 검사 중인 웹 빌드를 바꾸지 마세요.
3. 다른 터미널에서 [브라우저 환경](#브라우저-통합)을 준비합니다. Chrome 또는 Chromium, Python 3.10 이상과 Playwright를 사용합니다. 다중 트랙 영상과 수업 영상 추가 검사는 VP8과 Opus 인코더가 있는 FFmpeg를 PATH에 두거나 실행 파일 경로를 `FFMPEG`로 지정하세요. 아래 첫 명령은 검사 목록만 표시합니다.

```bash
export STVORHY_URL=http://127.0.0.1:1421
.venv-test/bin/python tests/verify-next.py --list
.venv-test/bin/python tests/verify-next.py
```

[실행기](verify-next.py)는 독립된 임시 브라우저에서 순서대로 검사하고, 한 스크립트가 실패해도 나머지를 검사합니다. 출력은 `.dev/verify-next/실행시각/`의 `results.json`, 스크립트별 로그와 화면입니다. 결과에 선택 모델·FFmpeg 사용 설정, 백업 크기와 번호 범위도 남습니다. `--out`으로 새 디렉터리를 지정할 수 있습니다. 실제 학생 자료나 마이크는 필요하지 않습니다. 개인 사진·영상이나 기기 녹음을 검사 입력으로 쓰지 마세요.

- [일본어 트레이너](japanese.py)와 [작은 화면 조작](next_trainer.py)은 스토푸리 12곡, 기기 내 독음 사전, 늦은 응답과 직접 편집, 첫 화면에서 좌표를 직접 누를 수 있는지와 중지 버튼을 확인합니다. 한국어 UI 9개, 영어·일본어 UI 각 6개 화면 크기를 검사합니다. [소절 이어 부르기](next_phrase.py)는 곡명 검색, 다른 곡으로 전환·복귀, 부분 녹음, 질문 시각, 답변 연결, 재시도와 귀로 복습하기를 거칩니다.
- [안내서 연결](next_links.py)에서는 새 탭의 검색 칸에 알려진 번호와 등록된 곡명만 들어갑니다. 링크만으로 마이크를 열지 않으며 녹음 중 주소 변경, 잠금 상태, 한 번 연 뒤 새로 고침, 없는 곡 번호에서 검색으로 전환하지 않는지 검사합니다.
- [큰 입력 표시](next_meter.py)는 330 Hz 신호의 진폭을 0.75초마다 바꿔 JP를 녹음합니다. 320, 390, 411, 640, 1380픽셀 너비에서 평소와 경고 때의 이름, 음량 막대의 폭, 수치와 dBFS의 한 줄 표시, 모라·그래프의 위치를 비교합니다.
- [녹음 권한](next_permission.py)은 320×568, 568×320, 390×844, 640×320에서 권한을 거부하고 곡·선택·메모 유지와 즉시 누를 수 있는 버튼을 확인합니다. 그 뒤 같은 프로필에서 권한을 허용합니다. 저장된 녹음이 하나이고 메모가 옮겨졌는지 검사합니다. [저장 직후](next_result.py)에는 세 언어 각각 다섯 번 녹음합니다. 알림이 사라진 뒤 같은 좌표로 다시 부릅니다.
- [소리로 고르기](next_originals.py)는 해당 모라가 들어 있는 곡만 남는지, 건반 듣기와 두 번 듣기의 무음 구간 및 선택 위치, 네 가지 표시 설정을 검사합니다. [내 녹음 파일](next_takefile.py)은 가이드 없이 시작해 타인과의 점수 비교를 보류하고 레슨 기록으로만 저장하는 과정을 확인합니다.
- [도구 찾기](next_discovery.py)는 320픽셀에서 ‘내 목소리를 분석하고 싶어요’로 음정·박자·음색을 고르고, 2곡에 걸친 발음과 한글·가나·로마자 일부를 찾아봅니다. ‘바로 녹음’ 후 녹음 버튼에 초점만 가는지, 기록을 열 때까지 마이크를 요청하지 않는지도 확인합니다. [검색 순서](next-index.test.ts)는 세 언어의 일반 검색어 222개와 모든 도구의 정확한 제목을 검사합니다. 세 화면에서 222개씩 직접 입력하는 [추가 검사](search_phrases.py)는 빌드한 웹 실행본을 켠 뒤 `.venv-test/bin/python tests/search_phrases.py`로 실행하세요.
- [도구 열기](next_tools.py)는 320×640 빈 연습, 390×844 일본어 소절, 1380×910 녹음 두 번에서 144개씩 총 432번 검색해 엽니다. 제목으로 초점이 옮겨 가는지, 조작부가 화면 양옆을 벗어나는지, 잘못된 숫자가 나타나는지, 외부 주소를 요청하는지 검사합니다. 전체 동작은 각 절에 연결한 시나리오로 확인합니다. [기존 도구 검사](practice_tools.py)와 [연습 흐름 검사](tool_flows.py)도 함께 실행합니다.
- [분할 백업](next_backup.py)은 기본 700MB의 가상 첨부 파일을 만들고 한 조각이 없을 때의 중단과 새 프로필의 선택 복원을 검사합니다. 여유 공간이 작은 환경에서 `STVORHY_TEST_MB=90`으로 줄여 볼 수 있습니다. 대용량 검사와 구분해 기록합니다.
- [반주 분리](next_soundstage.py)는 기본 방식과 잘못된 모델의 거절을 확인합니다. 선택 모델까지 검사하려면 [N094에서 안내하는 파일](../docs/next-tools.ko.md#화음과-반주-준비)의 로컬 경로를 `STVORHY_DEMUCS`로 지정합니다. 실행기는 모델을 다운로드하지 않습니다. [영상 자르기](next_clips.py)와 [짧은 수업](next_minilesson.py)의 추가 FFmpeg 검사는 실행 파일이 없으면 건너뜁니다.

개별 스크립트 이름을 공백으로 구분해 실행할 수 있습니다. `STVORHY_CASES`는 `next_tools`에만 적용됩니다.

```bash
.venv-test/bin/python tests/verify-next.py japanese next_trainer next_phrase next_diction
STVORHY_CASES=1-12,33-42,123-124 .venv-test/bin/python tests/verify-next.py next_tools
.venv-test/bin/python tests/verify-next.py next_clips next_attachments next_backup next_offline
```

### 오프라인 사용 안내서

Node.js 26.15.1에서 프로젝트 루트의 [안내서 생성기](../tools/training-guide.ts)를 실행합니다. 새 파일에만 씁니다. 기본판에는 앱과 똑같은 사용 순서와 발음별 곡 찾기, 고민별 연습 순서, 검증 기록과 도구별 검사 파일이 있습니다. 전체 브라우저 검사 결과를 함께 지정하면 항목마다 통과 여부를 표시합니다.

```bash
node --experimental-strip-types tools/training-guide.ts .dev/Stvorhy-JP.html
.venv-test/bin/python tests/training_guide.py .dev/Stvorhy-JP.html
# 선택 사항. 위 검사에서 나온 results.json 경로를 지정합니다.
node --experimental-strip-types tools/training-guide.ts .dev/Stvorhy-JP-full.html "$results"
.venv-test/bin/python tests/training_guide.py .dev/Stvorhy-JP-full.html
```

안내서의 **도구**와 **검증**에서 **144개 기능 확인표 저장 · CSV**를 누릅니다. UTF-8 BOM을 붙인 파일에 번호당 한 행을 씁니다. 조회 중인 분류나 검색어와 무관하게 N001~N144의 사용법, 관련 도구, 확인 기준과 검사 파일을 담습니다. 결과를 첨부하지 않으면 ‘결과 미첨부’로 표시합니다. 일부 번호만 실행한 경우, 오류·중복·미완료 항목이 있거나 현재 저장소의 필수 검사가 빠지면 결과 첨부를 중단합니다. 표에서 ‘통과’는 연결된 브라우저 검사에 한합니다.

`.venv-test/bin/python tests/jp_phrase_audio.py`로 [첫 소절의 녹음과 복습](jp_phrase_audio.py)을 따로 확인할 수 있습니다. 11모라 중 っ은 쉬고 열 음을 넣습니다. 두 번째 녹음에서는 한 음을 비우고 다른 한 음만 두 반음 높입니다. 두 경우 모두 입력 지연을 측정하지 않으므로 리듬 판정을 보류해야 합니다. 새 녹음에서는 L02의 앱 버전과 N065 CSV의 엔진 정보가 설치본과 일치하는지, 이전 버전으로 표시해 다시 연 시험 녹음에서는 원래 값이 남는지 확인합니다.

`.venv-test/bin/python tests/jp_keyboard.py`는 [키보드만으로 한 소절을 연습](jp_keyboard.py)합니다. 320픽셀 한국어·일본어·영어 화면에서 검색 직후 Tab 순서, 바로가기의 가시성, 모라 사이 방향키와 Home·End를 확인합니다. 390·320·1380픽셀에서 버튼에 마우스를 대거나 코드로 초점을 옮기지 않고 녹음, 모라 선택, 질문과 복귀까지 진행합니다.

[입력 상태 검사](jp_input_quality.py)는 외부 입력을 사용하지 않고 320픽셀 한국어·일본어·영어 화면에서 각각 무음과 입력 과다를 녹음합니다. JP와 N131에서 구간 전체 보류, 이유, 미확인 개수와 저장된 녹음 수를 확인합니다. [소절 재시도 검사](next_phrase.py)에서는 선택한 구간의 분석 시점을 따로 읽어 두 화면에 보이는 수를 확인합니다.

[열두 곡의 녹음 검사](jp_all_phrases.py)는 연습용 음형과 속도를 기기 안에서 따로 만들고 새 프로필의 가상 마이크로 녹음합니다. 기본 실행에서는 한 모라의 40%만큼 최대 86밀리초를 쉬고 음정 대상 103개와 촉음의 쉼을 확인합니다. `--compact-rest`는 37%, `--short`는 23.8%, `--staccato`는 44%만큼 최대 86밀리초를 쉬며 미확인 수를 따로 기록합니다. `--slower`를 쓰면 앱의 속도 조절에서 120 BPM보다 빠른 소절만 120 BPM으로 낮춥니다. `--slower --staccato`는 느리게 했을 때 모든 목표가 확인되는지 검사합니다. 빠른 소절에서는 같은 합성음을 써도 표본 수에 따라 보류가 달라집니다. 미확인 표시 수와 유효 표본 비율을 함께 기록합니다. 미확인 모라를 순서대로 눌러 각 사유와 저속 연습 버튼을 확인하고 마지막 모라에서 처음으로 돌아오는지 확인합니다. 선택한 소절의 녹음을 모두 마친 뒤, 기본 검사에서 확인하지 못한 음이 있으면 해당 곡 번호와 음 개수를 남기고 실패합니다. 전체 보류는 정확히 표시돼도 한 음 이상 확인하는 민감도 검사에서 실패로 남깁니다. [표본 수 검사](next-japanese.test.ts)는 한 음의 4·5개 표본과 소절 전체의 64·65개 표본을 따로 시험합니다. 곡 번호는 목록 순서입니다.

```sh
.venv-test/bin/python tests/jp_input_quality.py
.venv-test/bin/python tests/jp_all_phrases.py
.venv-test/bin/python tests/jp_all_phrases.py --compact-rest 7 11
.venv-test/bin/python tests/jp_all_phrases.py --short 7 11
.venv-test/bin/python tests/jp_all_phrases.py --on-cue
.venv-test/bin/python tests/jp_all_phrases.py --on-cue --short 7 11
.venv-test/bin/python tests/jp_all_phrases.py --on-cue --staccato 11
.venv-test/bin/python tests/jp_all_phrases.py --on-cue 7 11
.venv-test/bin/python tests/jp_all_phrases.py --slower --short 7 11
.venv-test/bin/python tests/jp_all_phrases.py --slower 7 11
.venv-test/bin/python tests/jp_all_phrases.py --on-cue --slower
.venv-test/bin/python tests/jp_all_phrases.py --on-cue --slower --staccato 7 11
.venv-test/bin/python tests/next_phrase.py
.venv-test/bin/python tests/jp_phrase_audio.py --on-cue
```

기본 실행에서는 브라우저가 입력 장치를 여는 순간부터 시험 파일을 읽습니다. 큰 빌드나 영상 캡처를 동시에 돌리면 건반이 시작되기 전에 첫 음이 지나갈 수 있습니다. 녹음이 시작된 뒤부터 확인하려면 `--on-cue`도 실행하세요. 이 모드에서는 시험 페이지 안에서 별도의 Web Audio 입력을 만듭니다. 똑같은 합성 WAV를 첫 건반이 시작할 때부터 재생합니다. 가이드의 음이나 녹음 결과를 읽어서 소리를 바꾸지 않습니다. 장치에서 들어온 시간은 기본 실행으로 따로 점검하세요.

`--short`는 같은 높이의 음이 이어지는 경우를 살피는 진단입니다. 음 사이의 쉼을 줄여도 가이드의 목표 개수와 모라별 녹음 프레임의 주파수를 확인합니다. 기기와 시작 시각에 따라 녹음에서 경계를 찾지 못할 수 있습니다. 이 경우 미확인 표시와 음 개수를 대조하고, 확인된 개수만 출력합니다.

첫 소절의 실제 버튼을 바꾼 경우에는 로컬 실행본에서 `.venv-test/bin/python tests/guide_steps.py .dev/jp-screen-check`로 [일곱 조작 화면](guide_steps.py)을 새 폴더에 만듭니다. 이 시험은 390×844의 임시 프로필과 연습용 건반 음형에 맞춘 합성음을 사용합니다. 시작, 소리로 찾기, 건반, 녹음, 비교, 부분 재시도와 시각 질문이 끝나면 っ으로 돌아옵니다. 이름과 내용이 맞는지 보고 [안내서용 그림](../docs/practice/jp-steps)을 갱신하세요. 개인 자료는 사용하지 않습니다.

로컬 웹 실행본을 켠 상태에서는 `.venv-test/bin/python tests/guide_app.py .dev/Stvorhy-JP.html`로 [안내서와 웹 앱의 연결](guide_app.py)까지 확인합니다. 320픽셀 너비에서 피치-볼륨, 스펙트로그램-파형, 통합을 각각 선택하고 트레이닝에서 트레이너를 엽니다. 12곡과 번호 6개를 새 탭으로 각각 열어 검색 결과에서 Enter를 누르고 소절·도구를 확인합니다. 시험 중 마이크와 외부 요청은 차단하며, 시도 자체도 실패로 기록합니다.

`.venv-test/bin/python tests/guide_offline.py .dev/Stvorhy-JP.html`로 [오프라인 연습과 재실행](guide_offline.py)을 확인합니다. 웹 실행본은 기본 포트 1421에서 시작하세요. 임시 프로필에서 첫 실행으로 캐시를 채우고 앱 탭을 모두 닫은 뒤 브라우저의 네트워크를 끕니다. 안내서로 열한 번째 곡을 열고 두 속도로 녹음한 뒤 처음 모라로 복귀해 질문을 남깁니다. 모든 탭을 닫고 다시 열어 녹음·분석·질문의 보존 여부를 검사합니다.

[안내서 검사](training_guide.py)는 네트워크를 끈 Chrome 다섯 크기에서 일곱 단계 이동·그림 확대·닫기와 초점 복귀, 인쇄용 화면에서 일곱 단계 표시와 읽던 단계 복귀, 곡 필터, 검색 결과 1,198건의 순서, 번호·고민 검색, 분류와 초점·스크롤 복귀, 클립보드를 쓸 수 없을 때의 직접 복사, 좁은 표의 줄바꿈과 외부 요청 유무를 확인합니다. 출처 링크를 직접 누르면 새 창에서 원문을 요청합니다.

### 배포 자료 범위

웹과 소스 압축 파일의 첫 폴더에 `일본어-가창-안내서.html`을 넣으려면 웹 빌드와 위의 안내서 생성이 끝난 뒤 `python3 tools/package.py --training-guide .dev/Stvorhy-JP.html --output .dev/packages-jp`를 실행합니다. 저장할 폴더에는 같은 이름으로 만든 기존 ZIP이 없는지 먼저 확인하세요. 안내서에서 **웹에서 찾기**를 쓰려면 같은 컴퓨터에서 웹 실행본을 켜세요. 앱이 이미 열려 있으면 곡명 또는 번호를 복사해 Ctrl+K로 찾을 수 있습니다.

`python3 tests/package_scope.py`는 임시 폴더에 가짜 문서와 녹음, 키, 심볼릭 링크를 만들고 [패키지 도구](../tools/package.py)를 실행합니다. 웹과 소스 ZIP에 지정된 안내서와 시연 자료만 들어가는지 확인합니다. 이전 양식이나 다른 자료를 섞은 HTML이 거부되면 현재 버전에서 안내서를 다시 만듭니다. 웹 실행본은 소프트웨어 고지를 `dist` 안의 실제 위치로 연결하고, 개발 파일의 위치는 본문에 표시합니다. 소스에서는 원래 링크를 유지합니다. 이 검사는 사용자의 작업 폴더를 압축하지 않습니다.

### Android 일본어 트레이너

[전용 에뮬레이터 검사](android_trainer.py)는 설치한 앱의 가상 입력과 [오디오 경로 검사](android_audio.py)를 사용합니다. Android 16(API 36, x86_64) 또는 Android 15(API 35, ARM64 명령어 변환 지원) 시험용 AVD에서 호스트 마이크와 카메라를 끄고 네트워크를 해제하세요. 한국어 앱, 기본 연습 프로필, 화면 720×1600, 280 dpi, 글자 배율 1.0, 회전 잠금 해제 상태에서 진행합니다. 권한 검사를 생략할 때는 앱을 한 번 실행해 녹음 권한을 허용하고 수동 중지하세요. 서명된 시험 APK를 쓰고 학생 자료나 실제 계정이 없는 에뮬레이터에서만 실행합니다.

아래 예에서 `serial`은 `adb devices`의 시험 기기 번호로, `test_avd`는 그 기기에 지정한 AVD 이름으로 바꿉니다. `adb -s "$serial" emu avd name`으로 이름을 확인합니다. 검사 도구는 기기 번호와 AVD 이름, 비행기 모드, Wi-Fi 꺼짐과 초기 화면 설정을 확인한 뒤 시작합니다.

```sh
serial=emulator-5582
test_avd=StvorhyJPTest
# 선택 사항. 이 명령은 지정한 시험 AVD의 앱 녹음 권한을 초기화하고 거부한 뒤 다시 허용합니다.
STVORHY_RESET_TEST_MIC="$test_avd" python3 tests/android_permission.py "$serial" .dev/lesson-android/permission --avd "$test_avd"
python3 tests/android_trainer.py "$serial" .dev/lesson-android/phrase --avd "$test_avd"
python3 tests/android_search.py "$serial" .dev/lesson-android/search --avd "$test_avd"
python3 tests/android_monitor.py "$serial" .dev/lesson-android/monitor --avd "$test_avd"
```

일반판은 `package=com.ggobp.stvorhy`입니다. `package=com.ggobp.stvorhy.jp20261222`인 별도 JP 시험본은 위 네 명령 끝에 `--trial-jp`를 추가하세요. 두 앱이 동시에 설치된 경우에도 지정한 앱의 입력만 셉니다. 기존 앱과 시험본의 출력 폴더를 각각 다르게 지정하세요.

### Android 시작·복귀와 렌더러 비교

위 전용 시험 환경에서 동일한 APK로 API 36 x86_64 AVD 두 개를 하나씩 실행합니다. `-cores 2 -memory 4096 -no-snapshot`과 화면 설정은 같게 두고 한쪽은 `-gpu host`, 다른 쪽은 `-gpu swiftshader`를 지정합니다. 각 AVD에서 `serial`과 `test_avd`를 다시 확인한 뒤 일반판은 다음과 같이 측정합니다. 강제 종료가 포함되므로 녹음·편집 중인 앱에는 실행하지 마세요.

```bash
python3 tests/android_idle.py "$serial" ".dev/lesson-android/idle-$test_avd" --avd "$test_avd"
```

[시작 검사](android_idle.py)는 앱을 세 번 새로 시작하고 매번 9초 뒤 앱 PSS를 조회합니다. 홈으로 이동한 뒤 1초 후 앱에 복귀해 4초 뒤 초점을 확인합니다. LaunchState가 COLD와 HOT으로 구분되는지 확인하고 각 TotalTime과 PSS를 idle.json에 남깁니다. 다음 실행은 6초 뒤 gfxinfo를 초기화하고 22초간 수집한 값을 frames.txt에 저장합니다. 3초 간격으로 두 장의 PNG를 남깁니다. 상태 표시줄과 시계가 바뀔 수 있으므로 연습 화면의 마이크 주변 영역을 비교합니다. 기기와 빌드마다 새 출력 폴더를 지정합니다.

이후 권한·트레이너·검색·모니터 검사를 같은 순서로 실행합니다. 권한 검사가 중단되면 이 전용 AVD에서만 마이크 권한을 허용한 뒤 나머지 항목을 별도로 검사합니다. 실행 중 `adb -s "$serial" shell dumpsys gfxinfo com.ggobp.stvorhy`로 프레임 누락과 지연을, 종료 후 `adb -s "$serial" shell dumpsys activity lastanr`로 응답 없음 이력을 확인합니다. 앱 프로세스가 새로 시작되면 프레임 통계의 관측 구간도 바뀝니다. Android가 늦은 프레임에만 남기는 HWUI 로그와 전체 프레임의 백분위를 구분합니다.

Android의 그리기 지연 판정은 가상 기기 없이도 검사할 수 있습니다. Tauri에서 Android 프로젝트를 한 번 준비한 뒤 프로젝트 루트에서 실행합니다. 순수 Kotlin 단위 검사에 한해 네이티브 빌드 단계를 제외합니다.

```bash
(cd src-tauri/gen/android && ./gradlew :app:testX86_64DebugUnitTest \
  --tests com.ggobp.stvorhy.DrawSampleTest -x :app:rustBuildX86_64Debug)
```

#### 조작별 확인 항목

[권한 확인](android_permission.py)은 지정된 전용 에뮬레이터의 한국어 앱에서 첫 곡을 열고 시스템 권한 창의 거부와 허용을 차례로 누릅니다. 같은 곡에서 안내를 확인하고 앱 입력 수가 0 → 1 → 0인지 봅니다. 개인 기기나 실제 수강생이 있는 환경에서는 실행하지 마세요.

[도구 찾기 확인](android_search.py)은 비행기 모드에서 도구 찾기를 열고 `record now`를 입력합니다. **녹음 버튼으로 이동**을 눌러 연습실에 돌아온 뒤 **녹음 시작**이 보이고 앱의 활성 입력이 0개인지 확인합니다. 다시 검색을 열고 `motto`로 첫 곡을 고른 뒤 건반 미리보기와 시작 버튼이 보일 때도 입력이 꺼져 있는지 확인합니다. 화면에 표시되는 위치를 읽어서 누르므로 시험 기기의 앱 언어를 `ko-KR`로 지정하세요.

[모니터 중지 검사](android_monitor.py)는 실제 마이크를 끈 시험 AVD에서 입력과 중지를 세 번 반복합니다. 중지 버튼은 한 번만 누릅니다. 기기 시각으로 탭 명령의 시작과 끝, 녹음 종료 이벤트를 남기고 컴퓨터에서 여러 번 읽은 `dumpsys audio` 원문도 저장합니다. 0.8초 무렵의 상태도 따로 보세요. 검사가 끝나기 전에 입력이 해제됐더라도 늦게 멈춘 경우를 확인할 수 있습니다. 검사 파일에는 기기 정보가 있을 수 있어 전용 시험 환경에서만 사용하세요.

[소절 확인](android_trainer.py)은 앱을 다시 열고 두 번째 곡을 선택합니다. 건반 재생 중 원래 좌표를 0.78초 동안 눌러 글자 선택 메뉴가 열리지 않는지 확인합니다. 길게 누르기를 운영체제가 처리했다면 같은 좌표를 짧게 눌러 소절을 시작합니다. 화면 배율·글자 크기 변경과 가로 회전 뒤 같은 소절을 녹음하고, 녹음 종료 후 다시 부르기, 홈 이동과 앱 복귀 때 입력 세션 수를 확인합니다. 화면과 오디오 상태는 지정한 새 폴더에만 남습니다. 시험용 프로필에는 가상 녹음이 남습니다. 이 절차는 실제 단말의 지연·음질을 평가하지 않습니다.

ARM64 빌드를 x86_64 에뮬레이터에서 실행할 때는 음색 모델도 확인합니다. 기기에서 선호하는 64비트 ABI와 앱의 라이브러리 폴더가 일치할 때만 Android 음색 엔진을 불러옵니다. 다른 경우에는 분석 워커가 같은 모델을 WebAssembly로 실행합니다. 입력과 시계는 이 선택과 별개입니다. [경로 선택 검사](android_timbre.kt)는 JVM에서, [전환 검사](android_timbre.py)는 빌드한 웹 앱에서 실행합니다. 두 검사 모두 실제 마이크를 열지 않습니다.

```sh
# Kotlin/JVM과 JDK를 준비합니다.
mkdir -p .dev/lesson-android
kt=src-tauri/gen/android/app/src/main/java/com/ggobp/stvorhy
kotlinc "$kt/TimbreRuntime.kt" tests/android_timbre.kt -include-runtime -d .dev/lesson-android/routing.jar
java -jar .dev/lesson-android/routing.jar
# npm run build 후 로컬 웹 실행본을 켠 상태에서 실행합니다.
.venv-test/bin/python tests/android_timbre.py
```

전환 검사에서는 첫 응답을 거절한 뒤에는 같은 분석 워커가 다시 요청하지 않는지 확인합니다. 첫 소리와 다음 소리에서 얻은 음색 보조값 각각이 처음부터 웹에서 처리한 값과 0.000001 이내로 일치해야 합니다. 정상 응답을 두 번 보내는 경우도 확인합니다. ARM64 명령어 변환 기기에서는 소절 연습 뒤 `adb -s "$serial" logcat -d -s StvorhyTimbre:I`에서 로컬 모델 선택을 확인할 수 있습니다. 입력값이나 녹음 내용은 이 메시지에 남지 않습니다.

### 일본어 모라 두 가지 평가

[일본어 가창 자료 준비](../docs/import-methods.md#다시-측정하기)의 ENUNU 공개 녹음으로만 실행합니다. 아래 테스트와 모델 출력은 앱에 넣지 않습니다. ZIP·원음·음소 주석·특징값은 기기 밖에 내보내지 않습니다. Python의 NumPy, ONNX Runtime, SoundFile과 Node 24를 사용합니다.

```bash
db=/path/to/enunu_kodoku_database_20220807-2.zip
python tests/singing-inputs.py "$db" .dev/singing
python tests/singing-inputs.py "$db" .dev/remaining --remaining
for split in dev validation remaining; do
  cache=.dev/singing
  if [ "$split" = remaining ]; then cache=.dev/remaining; fi
  node --experimental-strip-types tests/singing-score.ts "$cache" "$split"
  node --experimental-strip-types tests/mora-reference.ts "$cache" "$split"
done
```

- [모라 추정](singing-score.ts)의 `mora` 행은 가사와 시각을 알려 주지 않고 RomajiASR와 ZIPA로 추정한 결과입니다. 화면에서 한글 한 글자로 합쳐지더라도 っ·ん을 각각 세고, 모라별 실제 저장 시각을 읽습니다. 전체를 순서대로 대응한 뒤 `mora-cl`, `mora-N`에서 해당 소리만 다시 집계합니다. `timing`은 예전 한글 조립 기준을, `timing-with-closure`는 기준 표기에도 독립 っ을 허용하는 방식을 씁니다.
- [자음 뒤 모음 시작 추정](mora-reference.ts)은 모라와 자음 시작을 알려 주고 ZIPA로 모음 시작을 찾습니다. 혼자 시작하는 모음은 문맥에만 쓰고, 시작 추정의 근거가 0.15 미만이면 미확인에 포함합니다. 전체 기준 시각을 60 ms 앞당기거나 늦춘 두 조건도 다시 측정합니다. [집계와 해석](../docs/next-verification.ko.md)에 분모와 한계를 적었습니다.

### N063과 N066의 참조값 재현

[실제 노래 샘플](#실제-노래-샘플)에 설명한 MIR-1K의 같은 WAV·PV 19쌍을 한 폴더에 준비합니다. `MIR_DIR`에 그 경로를 지정하세요. 원본과 레이블은 앱에 묶지 않습니다. 두 번째 검사는 배포본에 있던 VocalSet 자료와 합성 신호를 사용합니다.

```bash
mkdir -p .dev/reference
node --experimental-strip-types tests/detector-reference.ts "$MIR_DIR" > .dev/reference/bench.json
node --experimental-strip-types tests/sustained-reference.ts .dev/reference/sustained.json
python3 - <<'PY'
import json, pathlib
for name in ("bench.json", "sustained.json"):
    result = json.loads((pathlib.Path(".dev/reference") / name).read_text())
    saved = json.loads((pathlib.Path("src/coach/next") / name).read_text())
    assert result == saved, name
PY
```

[검출기 비교](detector-reference.ts)는 같은 구간의 독창 채널과 두 채널의 평균을 각각 처리합니다. [지속음 비교](sustained-reference.ts)는 분석기 버전을 확인합니다. 표본과 설정이 같을 때만 같은 결과를 기대할 수 있습니다. 이 수치로 학생의 가창 능력이나 일본어 발음 정확도를 판단할 수 없습니다.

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
- 해시 대조는 프로젝트 루트에서 `sha256sum -c MODELS.sha256`으로 실행합니다. Rust 검사에서는 건반 연결에 미디어 트랙이 추가되거나 학생이 영상·음성 전송을 제안하는 경우를 거부하는지 확인합니다.

### Android 백그라운드 처리

브라우저에서 분리 흐름을 검사할 때는 먼저 `python3 tools/separation-models.py`과 `cargo build -p stvorhy-separation --example compare`를 실행합니다. [테스트용 브리지](native_separation.py)가 로컬 Rust 실행 파일로 PCM을 전달합니다. APK 검사는 Neri 가중치의 해시와 압축 여부, JNI 함수도 확인합니다.

`.venv-test/bin/python tests/fission_import.py`는 로컬 서버에서 데스크톱과 모바일의 키 저장·재사용·삭제, 듀엣 전환과 새로고침 후 GPU 선택 유지, Runpod 생성 요청의 GPU와 클라우드, 분석 코드 전송과 해시, 요청 트랙, 분리 전 피치와 분리 후 SwiftF0, 발음 및 보관함 저장을 확인합니다. Large의 UNMIXX 듀엣, 백보컬과 리버브 분리 조합, 두 보컬의 개별 표시, 유니슨 구간에서 두 실선의 연속성과 각 보컬의 피치선에 표시되는 강약, 독립적인 믹서 설정, 별도 반주 사용 여부에 따른 결과 구성, 음량 복원과 백보컬 포함 반주 다운로드도 검사합니다. 외부 요청은 가로채고 모의 Pod에 합성 신호를 사용합니다. [로컬 Small 팩](../MODELS.md#stem-fission)을 설치한 환경에서 서버를 실행하고 `STVORHY_TEST_FISSION_LOCAL=1`을 붙이면 실제 분리와 SwiftF0를 검사합니다. 발음을 켠 경우에만 Pod 삭제 요청 후 기기에서 ZIPA와 RomajiASR을 실행하는지 검사합니다.

`tests/fission_import.py`의 모바일 듀엣 검사는 음원 전송 전의 GPU 준비 표시와 보컬 분리 중 구간 수·백분율을 확인합니다. 모의 Pod는 각 단계가 화면에 표시될 때까지 같은 상태를 반환합니다.

`tests/runpod.test.ts`는 128 KiB를 넘는 이미지 로그 뒤의 컨테이너 시작 실패, 연결 복구, 같은 로그의 재전송, 로그 권한 거부, 느리지만 진행 중인 이미지 준비를 가상 시계로 재현합니다. 실패 이력으로 배정 후보가 좁아지지 않는지, 재고 대기 2분 제한과 동일 Pod 재시작, 기존 프로세스 응답 무시, 추가 생성 금지를 확인합니다. 취소, 삭제 미확인, 키 오류와 추론 오류 시 재배정 금지, 멱등 키 유지, 전송 중 응답 손실과 잘린 조각 복구도 검사합니다.

`npm test`에는 [Pod 수명 주기 테스트](runpod.test.ts)와 [분석 코드 테스트](pod-analysis.test.ts)가 포함됩니다. 후자는 실제 배포용 분석 코드에 모의 ONNX 출력을 입력해 일시적 다운로드 오류 재시도, 손상된 모델 거부, 피치·음색 결과와 발음 모델 제외를 검사합니다. `python3 tests/fission_host.py`는 장치 선택, 분리와 피치 검출 순서, 백보컬·리버브·반주 조합에 따른 최종 가이드 입력과 CPU 재시도를 검사합니다.

`python3 tests/fission_host.py`는 끊어진 가중치 다운로드의 이어받기와 검증, 순서가 바뀌거나 중복된 음원 조각, 동시 연결과 단 한 번의 분석, ONNX CUDA 설치 지연, 듀엣 GPU 피치 재시도, 커널과 일치하는 드라이버로 새 프로세스에서 GPU 재검사, UVM 입출력 오류와 드라이버가 보고한 재부팅·재설정·권고 없음의 구별, 루프백에서 설치 전 상태 조회, 인증 실패, 설치 중 업로드 거부, 설치·추론 오류의 코드 변환을 확인합니다. `tests/runpod.test.ts`는 시작 로그 수신, Pod 조기 종료, 삭제 전 기록, 삭제 재시도 실패 시 원인 보존, 취소와 최근 5건 제한을 확인합니다. `tests/fission_import.py`는 CUDA 999 또는 컨테이너 시작 오류 이후 자동 재배정에서 같은 GPU와 클라우드의 대체 CUDA 버전을 선택하는지, 오류 2건의 기록 표시·재실행·삭제와 API 키 보존도 확인합니다. 모두 모의 환경을 사용합니다.

**유료 실기 검사**는 `npm test`에 포함되지 않습니다. `npm run build` 후 `npm start`로 본인이 빌드한 앱을 127.0.0.1:1421에서 실행합니다. 별도 터미널에서 `RUNPOD_API_KEY`를 환경 변수로 제공하고 전송이 허용된 두 곡만 지정하세요. [runpod_live.py](runpod_live.py)는 새 Chrome 프로필의 곡 불러오기 창에서 RTX 4090 Community, v1-Large Highest, RMVPE, 듀엣·백보컬·리버브 분리를 선택합니다. 두 파일을 번갈아 총 5회 불러오고, 매회 두 보컬의 피치·반주·백보컬·잔향을 저장소에서 확인한 뒤 앱에서 삭제합니다. 마지막 곡도 지우며 원본 파일은 유지합니다. 실패하면 그 자리에서 멈춥니다. 강제 중단 시 Runpod 콘솔에서 테스트 Pod의 삭제 상태를 확인하세요.

```bash
.venv-test/bin/python tests/runpod_live.py --live ../stvorhy-sample/*.webm
```

빌드한 웹 앱을 로컬에서 실행한 뒤 `STVORHY_URL=http://127.0.0.1:1421 .venv-test/bin/python tests/background.py`를 실행합니다. 일회용 브라우저 프로필에 Android 브리지와 화면 표시 상태를 모의합니다. 합성 WAV를 실제로 디코딩하고 분석해 IndexedDB에 저장합니다. 알림 취소와 재시도, 이전 작업의 늦은 취소, 저장 중 취소 차단, 완료된 곡의 1회 복원, 프로필 분리, 저장 창 대기와 서비스 시작 거부 시 화면 내 처리를 확인합니다. 모의 YouTube 응답은 오디오 뒤에 제목을 전달합니다. 한글과 이모지가 포함된 제목, 제목이 없을 때 영상 ID로 저장되는 경우를 검사합니다.

같은 테스트에서 별도 프레임에 실제 `processing.html`을 열고 연습실로 가는 메시지를 보류합니다. 연습실이 응답을 받기 전에 곡 저장 또는 영상 파일 마무리까지 끝나야 합니다. 통합 영상은 쓰기 위치에 맞춰 재조립한 뒤 끝부분으로 이동해 재생 가능 여부를 검사합니다.

원곡과 별도 반주에 서로 다른 YouTube 응답을 주는 검사에는 일본어 예제와 합성 반주를 사용합니다. **분리 후 · FCPE**에서 분리 워커가 끝난 뒤 피치를 검출하는지, 정렬용 반주의 소유권이 워커로 넘어가는지, ZIPA와 RomajiASR이 종료된 뒤 별도 반주를 디코딩하는지 확인합니다. 저장된 피치와 한글 발음, 반주 길이, 정렬 기준도 대조합니다. `STVORHY_SERIAL=1`로 같은 검사를 실행하면 절전 모드의 단일 스레드 경로를 확인할 수 있습니다.

같은 환경에서 `STVORHY_ORIGINAL=1 .venv-test/bin/python tests/background.py`를 실행하면 지연이 330 ms인 합성 반주와 일본어 예제를 섞어 검사합니다. 여섯 선택지에서 **원곡과 동일한 반주**를 켜면 **분리 후 · SwiftF0**로 고정되고 체크를 풀면 이전 선택이 복원되어야 합니다. 관련 없는 반주로 먼저 시도해 모델 호출과 저장 전에 중단하고 입력을 유지하는지 확인합니다. 올바른 반주로 재시도하면 분리 모델 요청과 안내 없이 반주 정렬, 상쇄, SwiftF0 피치 검출을 순서대로 진행해야 합니다. 선택과 실제 검출기, 보정값, 발음을 보관함에서 확인합니다. `tests/original-backing.test.ts`는 시간차와 클록 드리프트, 상쇄 정확도, 정렬 실패, 분리 프로세스 재시도와 반복 실패를 검사합니다.

Android 릴리스 빌드 직후 `tests/android_assets.py`는 APK에 들어간 대형 ONNX 모델의 4 MiB 조각을 검사하고 순서대로 이어 붙인 데이터의 해시를 `MODELS.sha256`과 대조합니다. 메모리 회귀 검사는 Java 힙 상한이 80 MiB인 일회용 AVD에서 일본어 음성 파일과 **가이드에 한글 발음 표시 → 일본어**를 선택해 실행합니다. 0.1.20에서는 RomajiASR을 불러올 때 `Rust.handleRequest`에서 `OutOfMemoryError`가 발생했습니다. 분석 전후 앱 프로세스 번호가 같고 보관된 곡에 한글 발음이 남는지 확인합니다.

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
- `node --experimental-strip-types tests/backing-mir.ts /path/to/fixtures`에 선별한 MIR-1K의 WAV 19개가 있는 로컬 폴더를 지정하면 [측정 결과](backing-results-2026-12-17.jsonl)를 재현할 수 있습니다. [입력 조건과 한계](../docs/backing-sync.md)도 함께 읽어 주세요.

### 녹음 영상과 트랙 믹서

`npm run build` 후 `npm start`로 로컬 앱을 실행하고 다른 터미널에서 `STVORHY_URL=http://127.0.0.1:1421 .venv-test/bin/python tests/recording_exports.py`를 실행합니다. WebCodecs를 지원하는 Chrome 또는 Chromium과 가상 마이크를 사용합니다. 440 Hz 마이크, 330 Hz 가이드, 107 Hz 반주를 합성하고 다음을 확인합니다.

- 일반 데스크톱에서 녹음 중 두 영상의 인코더가 프레임을 출력하는지 확인합니다. `STVORHY_MOBILE=1 .venv-test/bin/python tests/recording_exports.py`로 메모리 2 GB 조건을 모의해 녹음 중에는 인코딩이 없고 내보낼 때 일곱 영상이 모두 완성되는지 확인합니다.
- 단일 파일과 여덟 형식의 ZIP을 저장합니다. 오디오와 일곱 영상을 디코딩해 길이, 주파수별 크기, 피치·볼륨, 스펙트로그램과 파형, 수치표와 배음 레벨의 색과 위치를 비교합니다. 네 분석 영상이 한 번 계산한 14개 지표를 공유하는지, 기준 F0와 스펙트럼의 봉우리가 합성 가이드와 마이크의 주파수에 맞는지, H1~H12와 H1−H2가 일치하는지 확인합니다.
- 녹음 전후의 음량 변경, 가이드 음소거 후에도 남는 음정선, 취소 후 선택 유지와 레슨 기록에서의 영상 재생성을 검사합니다.

같은 서버에서 `STVORHY_URL=http://127.0.0.1:1421 .venv-test/bin/python tests/views.py`로 세 탭과 꽉 찬 화면을 확인합니다. 합성 한글 구절이 두 피치 그래프에만 그려지는지, 음절과 파형에서 해당 시각으로 이동하는지, 9개 화면 크기에서 통합 그래프와 녹음 버튼이 스크롤 없이 보이는지 검사합니다. 시작점이 0초가 아닌 녹음에서 각 영상의 네 지점을 디코딩해 하단 자막을 확인합니다. `STVORHY_SHOTS`에 출력 디렉터리를 지정하면 화면, 영상과 ZIP을 보관합니다.

- `.venv-test/bin/python tests/field.py`는 현의 등장·호흡, 건반을 누를 때 이웃 현의 지연, 크기 변경 후 다시 그리기, 동작 줄이기 설정과 터치·키보드·드래그로 만든 멜로디의 탭 전환, 합성 마이크로 두 지점을 표시한 뒤 다시 열어 듣기, 화면 너비 390·1380픽셀에서 FFT 감도·범위와 두 트랙의 정렬을 확인합니다.
- `.venv-test/bin/python tests/direct_listen.py`는 가사와 보컬 선을 각각 눌러 듣습니다. 같은 음절의 시작점으로 돌아오고 반복 구간과 네 가지 음량 표시 간 전환 시점이 유지되는지 확인합니다.
- `.venv-test/bin/python tests/shape_lesson.py`는 휴대폰 세로·가로와 데스크톱에서 강약·음높이 조절, 두 소리를 모두 들은 후의 선택, 내려받은 HTML 문제, 세 번 따라 부르기와 원곡 복귀를 확인합니다.
- `.venv-test/bin/python tests/pitch_mobile.py`는 네 가지 휴대폰 크기에서 멜로디 높이를 측정합니다. 두 손가락 확대와 세로 이동, 음정 편차·볼륨의 개별 표시와 높이 조절, 가로 구간 선택, 꽉 찬 화면 복원과 녹음 저장을 검사합니다.
- `.venv-test/bin/python tests/playback_layout.py`는 보관함과 레슨 기록에서 합성 곡을 다시 열고 재생·일시정지·재개를 반복합니다. 오디오 준비 중이거나 음색과 입력 과다 경고가 바뀔 때 세 화면의 그래프와 눈금, 재생 버튼이 위아래로 움직이는지 프레임마다 확인합니다.
- [음정과 강약 비교](dynamics.test.ts)는 마이크 감도, 음정 차이, 발성 공백, 확대와 재생 위치 변경을 검사합니다. [피치선 그리기](pitch-range.test.ts)는 축소해도 짧은 음과 쉼표가 보존되는지 확인합니다.
- `.venv-test/bin/python tests/dynamics_live.py`는 편차와 볼륨 그래프를 끈 상태에서 음정과 강약을 따로 바꾸거나 함께 바꿔 피치선의 위치와 폭, 재생선의 수치를 대조합니다. 현재 음 위에 다른 표시가 겹치거나 세로선이 흐려지지 않는지도 확인합니다. 합성 마이크로 녹음하면서 현재 음과 지나간 구간 모두 검사합니다. 듀엣에서는 녹음 도중 A와 B를 바꿔 기준음, 편차, 재생 위치와 녹음 저장을 확인합니다.
- [느린 영상 저장](next_movie.py)은 WebCodecs를 끄고 3.28초 분량에서 0.85초 뒤 영상 공급을 끊습니다. 실제 녹화기의 WebM을 열고 소리와 1080×1920 프레임 27장, 뒷부분 자막과 끝에서 0.05초 앞의 재생 위치를 검사합니다. [WebP 프레임 검사](next-webp.test.ts)에서는 잘린 입력과 해상도가 다른 입력을 거부합니다.
- `.venv-test/bin/python tests/movie_aspects.py`는 같은 합성 녹음을 가로 16:9, 세로 4:5와 9:16, 정사각형 1:1로 내보냅니다. 각 비율에서 주파수 스펙트럼과 배음 레벨이 있는 두 형식을 포함한 일곱 영상을 ZIP으로 받은 뒤 영상 28개의 해상도, 발음 자막, 오디오·영상 길이와 끝부분의 프레임 시각을 확인합니다. WebCodecs 영상 인코더를 끈 상태에서도 세로 9:16 통합 영상을 수치표·주파수 스펙트럼·배음 레벨과 함께 내장 녹화기로 저장해 같은 검사를 합니다. 두 검사 모두 `STVORHY_URL`과 `STVORHY_SHOTS`를 지원합니다.
- `npm test`에 포함된 `movie-layout.test.ts`는 기본 크기를 포함해 가이드와 발음 자막이 있거나 없는 조합에서 멜로디와 각 그래프가 차지하는 영역을 검사합니다.

### 음표 분석과 복습

- `node --experimental-strip-types tests/note-voice.ts`로 동봉한 VocalSet 16개 녹음에서 기준음 192개의 검출과 음표 선택 메뉴를 비교한다. 기준 시각의 허용 폭은 ±144 ms다. 나머지 10개 지속음 녹음은 파일별 전체 분석 후보·전체 메뉴 후보·1초 이상인 분석 후보·1초 이상인 메뉴 후보 수를 출력한다. 처리 범위와 통계 계산은 [음표 검사 코드](note-voice.ts)에서 확인할 수 있다.
- `node --experimental-strip-types tests/pitch-live.ts /path/to/fixtures`는 아래 실제 노래 샘플의 MIR-1K 원본 WAV와 같은 이름의 .pv 파일이 한 폴더에 있을 때 사용한다. 16 kHz 스테레오 PCM 원본에서 독창과 양 채널 평균을 따로 비교한다.
- 빌드한 로컬 앱을 실행하고 `.venv-test/bin/python tests/note_review.py`로 한 음을 짚고, 앞뒤 시도와 비교하고, 판정과 메모를 저장하고, 경계 수정을 취소하고 다시 부르는 경로를 검사한다. 합성 입력과 별도 브라우저 프로필을 사용한다.

### 95개 과업의 검사 범위

[확인표](../docs/next-tools.ko.md)에는 연습실에서 따라 할 경로와 측정 기준이 있습니다. 개발 저장소의 `npm run audit:references`는 95개 과업의 분류와 검사 파일 경로도 대조합니다. 파일이 존재한다는 사실만으로 동작 검사까지 통과한 것으로 집계하지 않습니다.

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
python -m pip install -r tests/requirements.txt
python -m playwright install chromium
STVORHY_URL=http://127.0.0.1:1421 python tests/browser.py
python tests/i18n.py
python tests/unclean.py
python tests/lesson.py
python tests/library.py
python tests/original_tracks.py
python tests/song_file.py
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
- `sight.py`는 시창 악보를, `extended.py`는 PDF 필기와 구간 이동을 검사합니다. `annotations.py`는 다층 TextGrid 주석과 곡 찾기, `exchange.py`는 과제·제출·회신에서 직접 선택한 미디어의 보존과 제출본 없이 새 과제 만들기를 확인합니다.
- `STVORHY_SONG=/path/to/song.wav python tests/structure.py`로 [여러 구간이 있는 데모](https://github.com/elicwhite/LinkSeg-web/tree/694d27356082712dc82a3e06dbf9c7d543c9e399/docs/sample)를 로컬에서 엽니다. 파일을 반주로 불러와 추론하고 구간을 수정·저장·복원합니다. 입력 음원은 배포하지 않습니다.
- [일본어 녹음의 업데이트 검사](offline_jp_upgrade.py)는 서로 다른 웹 빌드 두 개를 준비해 실행합니다. 예를 들어 이전 JP 빌드에 기록되는 분석 버전이 0.1.0이면 `.venv-test/bin/python tests/offline_jp_upgrade.py /path/to/previous/dist 0.1.0`을 실행하세요. 이전 빌드에서도 첫 연습곡과 L02, N065가 열려야 합니다. 현재 빌드는 `dist`에서 열며 `--current`로 바꿀 수 있습니다. 실제 프로필을 건드리지 않고 임시 브라우저에서 합성음을 녹음합니다. 녹음 중 새 빌드 설치를 시작하고 기존 탭의 녹음이 유지되는지, 이후 서버를 끄고 같은 프로필로 돌아와 첫 녹음과 새 녹음이 함께 남는지 확인합니다.
- `offline.py`는 `dist`를 임시 루프백 서버에서 열어 표시한 저장 크기와 업데이트 절차를 확인합니다. 서버 응답에서만 교재 한 파일을 한 비트 바꾸고 다운로드를 한 번 실패시킵니다. 재시도에서 변경된 교재만 다시 받고 기존 연습 탭은 닫을 때까지 이전 음원을 읽는지 확인합니다. 설정의 업데이트 안내, 오프라인 재실행 후 새 음원의 해시와 이전 캐시 정리, 가수 음원의 끝으로 이동과 수업 영상 재생도 검사합니다.
- extended.py는 별도 계정과 외부 요청 없이 구간 필터 청취, CSV·WAV 저장, 로컬 PDF, 다성부 MusicXML·MIDI 왕복, 가창 추종, 파트 믹스, 코드 진행, VocalSet 시범 원음과 모음 궤적까지 실행합니다.
- pattern.py는 320px 화면에서 상행 도중 하행으로 바꾸고 C4, B3에 대응한 두 녹음과 중지 버튼을 확인합니다.
- sequence.py는 두 음의 첫 시도와 재시도, 원곡으로 연결, 앞뒤 구절, 무가이드 테이크를 한 묶음으로 복구할 수 있는지 확인합니다. 같은 구절에 숨 계획 A와 B를 연속 녹음합니다.
- 확장 음향 검사는 공개 가창과 한국어 낭독으로 진행합니다. 개발 서버에서 compare-pitch.py, diction.py, ensemble.py를 실행합니다. 개인 녹음이나 계정이 필요하지 않습니다. 공개 자료의 출처와 변환에 필요한 [모델 조건](../docs/ensemble-models.md)을 확인하세요.
- 별도 변환한 비상업용 모델이 있으면 빌드 서버에서 `python tests/ensemble_ui.py /path/to/ensemble.zip`을 실행합니다. 공개 예시 둘을 합쳐 수강생 파일로 불러온 뒤 모델 설치, 분리, 혼합 녹음의 개인 점수 보류, WAV·피치 내보내기와 모델 제거를 검사합니다.

- coach.py는 가상 마이크와 카메라를 이용해 입력 점검, 시범·교대 녹음, 취소 가능한 기준 수정, 음성·영상 첨부, 평가표, 과제·제출 파일과 개인 메모 제외, 새 프로필 복원, 회차별 속도 조정, 화면 숨김과 중지를 검사합니다. coach.test.ts는 검출 공백, 키 추천, 진동, 시간축, 지연 신호, 음형 생성, 백업 무결성을 확인합니다.
- practice.py는 392 Hz 합성 입력으로 C4 목표와 G4의 차이, 녹음 도중 모드 변경, 작은 창의 중지 버튼과 키보드 초점 복귀를 확인합니다. 기본 속도의 첫 음을 반복하고 자동 정지와 되감기를 확인합니다. 반복을 해제하고 새로 녹음하면서 그래프를 두 번 바꾼 뒤 직접 중지합니다. 별도 브라우저 프로필의 롱톤에 모음 표시를 넣고 음절 탐색과 한 번 녹음, 긴 발음의 표시 범위를 확인합니다. STVORHY_SHOTS에 폴더 경로를 지정하면 화면도 남깁니다.
- browser.py는 마이크 440 Hz, 가이드 330 Hz, 별도 반주 107 Hz를 만듭니다. 녹음 후 믹스에서는 440 Hz와 107 Hz가 들리고 가이드 성분은 남지 않는지, 단독 WAV에서는 440 Hz만 들리는지 대조합니다. 기록·노트 복원, FFT 설정, 재분석, 반복과 확대, 훈련, 조옮김 및 화면 너비 320–1,280 px도 확인합니다.
- 같은 테스트에서 YouTube 응답을 제목과 음원이 서로 다른 두 영상으로 대체합니다. 원곡 파일명 또는 영상 제목이 보관함과 다시 연 곡에 표시되고 별도 반주 제목은 믹서에 표시되는지 확인합니다. 파일 가이드와 YouTube 반주, YouTube 가이드와 YouTube 반주 조합에서 잘못된 주소 차단과 영상 ID 전달을 검사합니다. 곡 보관함에서 다시 열 때 추가 다운로드가 없는지, 내보낸 반주 WAV에 선택한 107 Hz 음원만 남는지 확인합니다. 두 다운로드를 보류해 각각의 진행 상태가 표시되는지, 취소 및 반주 오류 후 주소가 유지되는지도 확인합니다.
- unclean.py는 1,280 px와 390 px의 Chrome 가상 마이크에 440·660·880 Hz와 잡음을 넣습니다. SwiftF0 로딩을 40프레임 이상 보류한 동안 A3가 표시되는지 확인합니다. 미리보기가 먼저 시작돼도 독립적으로 시작하는 음정 모델의 요청이 한 번만 오는지 기다려 검사합니다. 보정 전에는 2 px, 보정 후에는 3 px 실선인지 검사합니다. 모델이 준비된 뒤 연습 중 최신 입력과 보정 시각의 차이가 350 ms 이내로 줄어드는지, 준비 중 들어온 프레임도 보정되는지 확인합니다. 보정 시각을 원래 입력과 대조하고 CSV의 신뢰도와 220 Hz 검출을 확인합니다.
- [song_file.py](song_file.py)는 데스크톱 → 모바일 화면 → 데스크톱 순서로 별도 Chrome 프로필에서 곡 파일을 교환합니다. 한 곡과 전체 저장, 레슨과 배경의 선택 제외, 배경 이미지의 해시와 복원 실패 시 정리, 반주 전용 곡, 가사와 보컬 분석, 원본과 편집된 녹음의 바이트, 과제·댓글 연결, 같은 이름의 사본, 파일 손상·저장 실패 후 원상 복구, AI 재실행 여부를 확인합니다. [song-file.test.ts](song-file.test.ts)는 4 MiB 경계와 중복 제거, IEEE 754 특수값을 포함한 비트 보존, 압축 크기와 잘못된 블록 거절을 검사합니다.
- [original_tracks.py](original_tracks.py)는 데스크톱과 320px·390px 모바일 화면에서 가이드, 리버브 포함 가이드, 반주 원본 WAV를 각각 저장합니다. 보정 전 32비트 부동소수점 샘플과 바이트 단위로 비교하며, 트랙이 하나인 경우와 최대 진폭을 초과하는 값도 확인합니다.
- library.py는 데스크톱과 모바일 크기의 Chrome을 각각 별도 프로필로 시작합니다. 330 Hz 가이드와 107 Hz 별도 반주를 불러온 뒤 발음을 추가하고 반주를 160 Hz로 교체합니다. 원곡 파일명에서 마지막 확장자만 빠졌는지, 이름 입력칸의 너비와 자동 선택, 빈 이름 차단, Esc 취소와 포커스 복귀, 작은 화면에서 터치 저장과 데스크톱에서 Enter 저장을 검사합니다. 배속·키·시작 보정·음량을 변경하고 녹음 없이 브라우저를 종료합니다. 원본 WAV를 지운 상태로 브라우저를 다시 실행해 보관된 가이드·반주의 WAV가 이전과 바이트 단위로 일치하고, 발음과 시각이 유지되며 재분석이 일어나지 않는지 확인합니다. 0.75배속·+2반음에서 1.5배속·−1반음으로 바꾼 뒤 두 WAV의 실제 주파수와 길이, 가이드 음이름과 발음 시각을 확인합니다. 반주만 불러온 곡의 키 변경, 원래 배속과 키로 복구, 이름 변경, 수강생 분리, 삭제, 저장 공간 부족 시 부분 저장 방지와 재시도도 확인합니다.
- lesson.py는 220 Hz와 330 Hz 파일을 각각 가이드와 수강생으로 가져옵니다. 음향 분석표, 맞춤 예시 저장, 노트, 기록 비교, 프로필 변경 후 분리 상태를 검증합니다.
- 빌드 서버에서 `python tests/pitch_video.py`를 실행합니다. Chrome에서 오디오가 0.5초 늦게 시작하는 WebM과 무음 MP4를 합성해 화면 전환, 밝기, 탐색, 반복, 배속, 동작 줄이기, 보관함 복원과 녹음을 검사합니다. 전체 화면 전환 전후에 영상 요소와 URL이 유지되는지, 별도 프로필에서 곡 파일을 열었을 때 배경 원본 해시와 시작 시각이 일치하는지도 확인합니다. 보관함의 곡에 영상·이미지 추가, 교체, 삭제 전후의 오디오 해시와 믹서를 비교합니다. YouTube 응답은 로컬에서 대체하며 영상만 실패할 때도 오디오가 재생되는지 확인합니다. `STVORHY_SHOTS`에 폴더를 지정하면 화면을 남깁니다.
- 개발 서버에서 `python tests/playback.py`를 실행하면 44.1 kHz와 48 kHz에서 반복 재생 시 가이드·반주·녹음 버퍼의 재사용을 검사합니다. 녹음 교체, 같은 길이의 다른 구간으로 이동, 정지 후 재생을 거쳐 녹음 출력이 새로 재생한 결과와 샘플 단위로 일치하는지 확인합니다. 각 트랙의 버퍼 준비에 18ms씩 걸리는 상황에서 보컬 A·B, 리버브, 백보컬, 반주의 임펄스가 한 시점에 합쳐지는지 확인하고, 긴 곡의 구간 경계와 배경 전환 후 출력을 연속 재생과 대조합니다.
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

검증한 [데이터 리비전](https://huggingface.co/datasets/AnhP/Mir-1k-use-DJCM-training/tree/d6b7565ab4d85c0fa752eeb3ac63618c94620edd/MIR-1K)에서 Wavfile과 PitchLabel 폴더를 사용했습니다. 정확한 샘플 이름과 측정 결과는 [mir-results.jsonl](mir-results.jsonl)에 있습니다. 원음은 제공하지 않습니다. 기록된 수치는 교체 전 모델의 결과입니다. 현재 benchmark.js는 원곡에서 먼저 음정을 검출한 후 Neri Ultra v5로 분리합니다. 처리 시간은 CPU와 다른 프로그램의 부하에 따라 달라집니다.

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

검사는 현재 통화 경로, 모드 및 녹음 세션을 봅니다. 이력에 남은 예전 호출은 제외합니다. 에뮬레이터의 기존 0.1.1에서는 녹음 종료 뒤에도 앱의 CommunicationRouteClient가 남았습니다. 같은 키로 서명한 0.1.2로 업데이트한 뒤에는 녹음 중 통화용 출력 지정이 없고 정지 후 활성 입력이 사라졌습니다. 실제 블루투스 기기에서는 같은 음원을 앱 실행 전, 녹음 중, 녹음 종료 후에 재생해 다른 앱의 음량과 음질도 그대로 유지되는지 들으세요. 에뮬레이터 검사는 실물 기기의 코덱과 청취 음질을 측정할 수 없습니다.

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

처음 YouTube를 사용할 때 앱이 Python 실행 환경을 압축 해제합니다. 이때 Commons Compress가 리플렉션으로 호출하는 ZIP 클래스 생성자가 R8 최적화 후에도 남아 있는지 검사합니다. [Android 릴리스 빌드](../README.ko.md#빌드와-검증)를 마치고 Android SDK의 `dexdump`가 있는 폴더를 PATH에 추가하세요. 아래 검사는 네트워크나 기기 없이 실행됩니다.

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

이전 검사에서는 브라우저, Linux, Android 검증을 나눠 기록했습니다. Chrome용 통합 스크립트 21종에는 선택 모델을 사용하는 ensemble_ui.py와 테스트용 로컬 노래·영상 파일을 읽는 imports.py도 포함합니다. Android는 APK별로 버전과 서명, 권한, 앱 코드, 모델, 영상과 시범 음원을 검사했습니다. API 36 에뮬레이터에서 x86_64 설치 후 오프라인 시범과 수업 영상을 재생하고 제스처·버튼형 내비게이션 모두에서 녹음 버튼의 경계를 확인했습니다. ARM64 실행은 같은 에뮬레이터의 ARM 변환 기능을 사용했습니다. 기존 버전의 실험 결과는 현재 버전의 실기기 측정과 구별하세요.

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
- 추종 비교에서 입력 파일과 악보의 대응, 음절 표기 해상도 및 시험 한계는 검증 기록에 있습니다.

## 0.1.8 건반과 원격 수업 재현

[기기별 검사와 한계](../docs/next-verification.ko.md)

- `midi.test.ts`는 채널·포트별 음 유지, 페달, 장치 분리를 검사합니다. `webm.test.ts`는 잘린 VP8 키프레임 거부, 크기와 시각, 가변 길이 경계를 점검합니다. `offline-status.test.ts`는 설치 상태와 등록 정보가 서로 다른 순서로 갱신될 때 화면 알림을 검사합니다.
- `loop_stop.py`는 1380×910과 390×844에서 4.5초 구간의 수동 중지·자동 저장을 한 번씩 실행하고 새로고침 후 두 기록을 확인합니다. 화면 캡처를 중간에 넣으면 구간이 먼저 끝날 수 있어 저장 검사를 따로 둡니다.
- `instruments.py`와 `keyboard.py`는 MIDI 입력 해제와 두 브라우저의 수업 신호를 다룹니다. `classroom.py`는 합성 미디어로 강사 한 명과 두 학생을 확인합니다. `offline.py`는 실제 로컬 캐시의 두 버전을 교체합니다.

### Linux 설치본과 Chrome

실제 MIDI 장치가 없는 시험 환경에서 실행하세요. ALSA 시퀀서, libasound, PulseAudio와 유틸리티, Xvfb, xauth, Bubblewrap, dbus-run-session, tauri-driver, WebKitWebDriver, Chrome과 Playwright를 사용합니다. Linux 빌드에는 C 컴파일러, Linux UAPI의 sound/asequencer.h, OpenSSL 3 개발 파일, pkg-config가 필요합니다. 웹은 빌드한 dist를 제공하는 `node tools/server.mjs`로 먼저 시작합니다.

```sh
export STVORHY_URL=http://127.0.0.1:1421
STVORHY_SHOTS="$PWD/.dev/lesson-linux" bash tests/linux_peer.sh target/release/stvorhy
STVORHY_SHOTS="$PWD/.dev/lesson-jp" bash tests/linux_peer.sh target/release/stvorhy trainer
STVORHY_SHOTS="$PWD/.dev/lesson-jp-keys" bash tests/linux_peer.sh target/release/stvorhy trainer keys
bash tests/linux_peer.sh target/release/stvorhy pitch-video
STVORHY_CLASS_SECONDS=90 bash tests/linux_peer.sh target/release/stvorhy class receive
bash tests/linux_ports.sh
STVORHY_SHOTS="$PWD/.dev/stage-sinks" bash tests/linux_outputs.sh
STVORHY_TEST_LOST_EVENT=1 bash tests/linux_outputs.sh
```

`pitch-video`는 외부 통신 없이 Chrome에서 합성한 분할 MP4를 Linux 앱의 기존 곡에 붙입니다. 처음 재생하고 보관함에서 다시 열어 5초 앞뒤 이동, 프레임 표시, 음소거와 재생 위치를 검사합니다. 이 검사에는 웹 서버가 필요 없습니다.

`trainer keys`는 외부 통신과 실제 입력을 차단한 Linux 앱에서 키보드만으로 JP를 찾고, っ을 골라 녹음합니다. K04에 질문을 남긴 뒤 바로 Enter로 원래 모라에 돌아오는지 확인합니다.

`class receive`는 브라우저 강사의 움직이는 시험 화면과 소리를 Linux에서 받습니다. 재생 시각과 별도로 0.1초 간격으로 화면 변화가 있는지 살피고, 움직임 사이의 가장 긴 시간과 마지막 변화 시각을 기록합니다. `STVORHY_CLASS_SECONDS`는 10~300초이고 기본값은 10초입니다. 화면이 3초 이상 그대로거나 마지막 구간에 변화가 없으면 검사가 실패합니다.

`linux_peer.sh`와 `linux_outputs.sh`는 임시 음성 서버를 각각 별도 D-Bus 세션에서 시작합니다. 데스크톱이나 다른 검사의 가상 장치와 이름이 겹치지 않습니다. `linux_outputs.sh`는 Bubblewrap으로 네트워크와 실제 장치를 격리합니다. `npm run build`로 생성한 `dist`와 Node, curl, pgrep, pactl, parec를 사용합니다. 격리된 로컬 웹 서버와 별도 PulseAudio 서버에서 공연 출력 두 개와 시험 입력을 만듭니다. 브라우저의 시험음 두 개를 양쪽에서 동시에 녹음해 주파수와 반대쪽의 누설을 확인합니다. 실제 세트 재생 중에는 반주와 박자 소리의 비율을 비교한 뒤 가상 이어폰을 제거하고 재생 중지와 개인 큐 해제를 확인합니다. 도구를 나갈 때 출력 확인 프로세스가 종료되는지도 확인합니다. 두 번째 실행은 확인 신호를 차단해 양쪽의 무음을 검사한 다음 연결을 복구합니다. 이어서 브라우저의 장치 변경 이벤트를 막은 채 시스템 기본 출력만 바꾸어 재생 중단을 확인합니다. 녹음 파일은 종료할 때 지웁니다.

각 명령을 차례대로 실행합니다. `trainer`는 외부 네트워크와 호스트의 MIDI·음성 장치를 분리합니다. 한국어 UI에서 상단의 트레이닝 메뉴로 일본어 가창 트레이너를 열고 열두 곡, 선택한 곡과 출처, 가이드 듣기와 440 Hz 시험 입력, 앞뒤 모라 재녹음과 K04의 시간 지정 질문을 확인합니다. `linux_peer.sh`는 임시 프로필·출력·마이크와 분리한 /dev, /run, D-Bus 세션을 사용합니다. 시퀀서 외에 실제 카메라나 음성 장치를 공유하지 않습니다. 격리를 제공할 수 없으면 중단합니다. `linux_peer.py`를 직접 호출하지 마세요. 시험 전용 영상 트랙이 미리보기에 붙었는지 확인한 뒤 같은 컴퓨터의 테스트용 Chrome과 양쪽 역할을 바꿉니다. 음성만 다시 켜기, 수업 종료와 10초 이후의 영상 시계, 소리 켜기 전과 다시 음소거한 뒤의 출력도 확인합니다.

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

앱과 외부 기기 사이의 물리적 지연을 측정하는 절차는 별도입니다. 이 검사는 실제 마이크나 수강생 파일을 열지 않습니다.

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

Android 연결 변경은 카메라·호스트 음성을 비활성화한 API 36 시험 에뮬레이터에서 확인했습니다. [Bumble](https://google.github.io/bumble/platforms/android.html)을 같은 에뮬레이터의 가상 컨트롤러에 연결하고 A2DP 테스트 출력을 페어링합니다. 앱의 **오늘 → 입력 점검**에서 보정을 확인한 뒤 가상 장치를 종료합니다. `adb -s "$serial" shell dumpsys media.audio_policy`의 사용 가능한 출력 목록에서 A2DP가 사라지고 확인 표시가 해제되는지 봅니다. 스피커를 향한 시험 신호가 전혀 없는 조건에서는 지연 측정 결과가 보류돼야 합니다. 설치본 화면과 한계

## 0.1.10 원격 건반과 MIDI

빌드 후 한 터미널에서 `npm start`를 실행합니다. 다른 터미널에서 다음 명령을 실행합니다.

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

## 2026-12-23 엔진 비교

[결과·제약과 버전별 변경](../docs/engine-upgrade-20261223.md), [버전 대장](../docs/versions-20261223.csv), [파일 해시](../docs/weights-20261223.csv), [반복 측정](../docs/performance-20261223.csv), [모델별 측정](../docs/inference-20261223.csv)을 함께 확인합니다. 작업 디렉터리는 저장소 루트입니다. 음원과 출력은 로컬에만 보관합니다.

### 두 빌드와 합성 마이크

변경 전 파일을 보관한 별도 작업 디렉터리를 BEFORE로 지정합니다. 두 쪽에서 각 버전에 맞는 Node로 npm ci와 npm run build를 마치세요. 실행 순서는 매번 반대로 합니다. 기준본에 벤치마크가 없으면 동일한 엔진 측정 파일만 복사합니다. 기준본에 앱 코드 변경을 섞지 않습니다. 비교할 때 다른 컴파일과 영상 처리 작업을 멈추고 전원 모드·화면 크기·브라우저 버전을 기록합니다.

```bash
mkdir -p .dev/bench
cp tests/engine-bench.mjs "$BEFORE/tests/engine-bench.mjs"
node tests/cepstrum.mjs "$BEFORE" > .dev/bench/voice.jsonl
node tests/bundle_assets.mjs
sha256sum -c MODELS.sha256
npm test
npm run audit:references
python3 tests/package_scope.py
node tools/server.mjs
```

다른 터미널에서 기준본 전용 루프백 서버의 포트를 바꿉니다. 포트 외에는 같은 코드와 출처 격리 헤더를 씁니다.

```bash
sed 's/const port = 1421/const port = 1426/' "$BEFORE/tools/server.mjs" > "$BEFORE/tools/bench-server.mjs"
node "$BEFORE/tools/bench-server.mjs"
```

두 서버가 실행 중인 동안 벤치마크를 실행합니다. 아래는 두 엔진 모두 같은 Node를 사용하는 예입니다. 첫 측정에서는 이전 Node와 새 Node를 각각 사용했습니다.

```bash
set -e
run_dir=$(mktemp -d .dev/bench/run-XXXXXX)
for round in 1 2 3 4 5 6; do
  order="before after"
  if ((round % 2 == 0)); then order="after before"; fi
  for name in $order; do
    root=$PWD
    if [ "$name" = before ]; then root=$BEFORE; fi
    node "$root/tests/engine-bench.mjs" 6 >> "$run_dir/$name.jsonl"
  done
done
.venv-test/bin/python tests/latency_bench.py 6 1426 1421 > "$run_dir/web.jsonl"
python3 tests/bench_summary.py "$run_dir/before.jsonl" "$run_dir/after.jsonl" \
  --web "$run_dir/web.jsonl" --label "동일 Node" > "$run_dir/comparison.csv"
.venv-test/bin/python tests/vowel_workers.py --port 1421 --runs 6 --seconds 6
STVORHY_LONG_MONITOR=120 .venv-test/bin/python tests/latency_bench.py 1 1426 1421 > "$run_dir/monitor.jsonl"
```

- 실시간 표시는 48kHz 합성 A4를 처음 요청한 시점과 첫 패킷 수신 시점에서 각각 잽니다. 첫 화면의 준비 시각은 마이크 버튼을 누를 수 있게 된 첫 프레임입니다. FCP는 브라우저의 첫 콘텐츠 페인트입니다. 2.1초 동안 requestAnimationFrame 간격과 오디오 패킷 간격을 측정합니다. 실제 AD 변환과 스피커 출력은 제외합니다.
- 장시간 모드에서는 별도 Chromium 인스턴스의 CDP 프로세스 목록에서 CPU 시간 차이와 Linux PSS를 5초마다 수집합니다. 100%는 논리 코어 한 개입니다. 종료한 자식 프로세스의 마지막 구간은 누락될 수 있습니다. 브라우저와 측정용 배열의 비용이 포함됩니다. CDP나 /proc 접근이 불가능한 장치에서 이 수치를 대체하지 않습니다.
- 모음 검사는 같은 신호의 직렬·병렬·워커 장애 시점별 출력을 해시로 비교하고 Ngan을 차단해 Praat 대체 실행도 확인합니다. streaming.test.ts는 공유 링 버퍼 포화, 다음 녹음 초기화, 실시간 피치 주기, 원음·효과음, PCM16, WAV 역압, Opus 패킷 길이, Beat This! 반사·겹침을 확인합니다.

### 모델과 실제 가창

모델 비교에는 NumPy, SciPy, SoundFile이 필요합니다. MIR은 같은 이름의 wav와 pv가 쌍을 이루는 MIR-1K 평가 폴더입니다. Neri의 전체 불러오기 시간과 SI-SDR을 측정합니다. `--cpu`를 붙이면 CPU로만 실행합니다.

```bash
python3 tools/separation-models.py
cargo build --release -p stvorhy-separation --example compare
```

```bash
.venv-test/bin/python tests/ort_bench.py --port 1421 --providers 1,4,webgpu --runs 3
.venv-test/bin/python tests/ort_bench.py --providers 1 --opt disabled timbre swift-f0 beat-live fcpe
.venv-test/bin/python tests/ort_bench.py --providers webgpu --swiftshader timbre swift-f0 fcpe
python tests/precision_bench.py --runs 5
node tests/pitch-live.ts "$MIR" --compare
OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 python tests/separation_bench.py "$MIR" --count 6
python tools/convert-pitch-beat.py "$CHECKPOINT" --dest "$run_dir/onnx" --compare public/models
python tools/install-engines.py "$STVORHY_ENGINES" sub md qwen qwen17 stars gt kara --verify
```

마지막 두 명령에는 변환용 가중치와 설치가 끝난 선택 팩이 필요합니다. 설치하지 않은 팩은 인수에서 빼세요. 설치별 사용 조건은 [모델 문서](../MODELS.md)를 따릅니다. 갱신 전후 앱의 비교에는 같은 원본과 참조 피치를 사용하고 다른 가중치를 적용한 대안 비교를 분리합니다. imports.py의 첫 파일에는 독창과 반주가 모두 있어야 합니다. 마이크·녹음 테스트 중 그래프를 내보내면 녹음이 정해진 길이에서 자동으로 멈출 수 있으므로 사례별로 독립 실행합니다.

### 빌드 시간 측정

이전·현재 작업 사본에 각 잠금 파일대로 npm ci를 마치고 두 사본의 서버를 종료한 뒤 실행합니다. 이 도구는 두 사본의 dist를 다시 생성합니다. OLD_NODE와 NEW_NODE는 각 버전 node 실행 파일의 절대 경로입니다. 같은 브라우저 측정을 반복할 때는 다시 생성한 dist가 측정 대상과 같은지 확인합니다.

```bash
python3 tests/build_bench.py "$BEFORE" "$AFTER" --old-node "$OLD_NODE" --new-node "$NEW_NODE" --pairs 4 > "$run_dir/builds.jsonl"
python3 tests/bench_summary.py "$run_dir/before.jsonl" "$run_dir/after.jsonl" \
  --web "$run_dir/web.jsonl" --builds "$run_dir/builds.jsonl" --monitor "$run_dir/monitor.jsonl" \
  --label "동일 Node" > "$run_dir/full.csv"
```

### 패키지 확인

```bash
python3 tests/profile_cache.py
npm run tauri -- build --bundles deb
bash tests/linux_peer.sh target/release/stvorhy trainer
cargo check --locked --target x86_64-pc-windows-gnu
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export NDK_HOME="$ANDROID_HOME/ndk/30.0.16248370"
export PATH="$ANDROID_HOME/build-tools/37.0.0:$ANDROID_HOME/platform-tools:$PATH"
npm run tauri -- android build --apk --split-per-abi -t aarch64
npm run tauri -- android build --apk --split-per-abi -t x86_64
out=src-tauri/gen/android/app/build/outputs
python3 tests/android_assets.py "$out"/apk/{arm64,x86_64}/release/app-*-release-unsigned.apk
for abi in arm64 x86_64; do
  python3 tests/android_youtube.py "$out/apk/$abi/release/app-$abi-release-unsigned.apk" \
    "$out/mapping/${abi}Release/mapping.txt"
done
```

Android 빌드에는 Java 21, Rust Android 대상, SDK Platform 37.2, Build Tools 37.0.0, NDK 30.0.16248370과 CMake 4.4.5가 필요합니다. 환경 변수를 바꾼 경우 같은 SDK의 aapt와 zipalign을 사용하세요. assets 검증에는 Python Brotli가 필요합니다. Linux 교차 검사는 MinGW가 필요하며 Windows 실행 검사는 별도입니다. profile_cache.py의 LTO 비교는 검증 함수 전용의 작은 Rust 빌드입니다. 인접 빌드의 압축 캐시를 재사용하려면 STVORHY_MODEL_CACHE에 실제 tauri-codegen-assets 폴더의 절대 경로를 지정합니다. 잘린 압축 스트림과 파일명의 해시가 맞지 않는 이진 파일은 재사용하지 않습니다.

Linux에서 APK만 빌드할 때는 `bash tools/android-apk.sh aarch64`와 `bash tools/android-apk.sh x86_64`를 차례로 실행할 수 있습니다. 실행 중에만 임시 경로에서 프로젝트와 대상이 일치하는 Tauri의 Cargo 빌드를 `cargo rustc --crate-type cdylib`로 바꿉니다. AAB·데스크톱·디버그와 다른 패키지는 기존 명령을 이용합니다. 같은 검증 절차로 모델·실행 코드·16KiB 정렬과 매핑을 확인합니다.

## 2026-12-23 후속 검증

[인계 시점과 후속 빌드의 비교](../docs/engine-followup-20261223.md)에서 같은 날 앞서 진행한 변경을 구분합니다. 위에 설명한 별도 기준본을 `BEFORE`로 지정하고 기준본은 1426, 수정본은 1421에서 실행합니다. 두 빌드 모두 선택 모델을 포함하지 않는 기본 빌드를 씁니다. `FFMPEG`는 로컬의 VP8·Opus·lavfi 지원 FFmpeg 실행 파일입니다. 아래 명령은 Linux Bash에서 프로젝트 루트를 기준으로 실행합니다.

```bash
set -e
mkdir -p .dev/followup
OUT="$PWD/.dev/followup"
PY="$PWD/.venv-test/bin/python"
node tests/refresh-bench.mjs "$BEFORE" 23 > "$OUT/raster"
"$PY" tests/clip_bench.py --pairs 8 > "$OUT/clips"
"$PY" tests/fcpe_bench.py "$BEFORE" --pairs 3 > "$OUT/fcpe"
(cd "$BEFORE" && "$PY" tests/vowel_workers.py --port 1426 --runs 9 --seconds 12) > "$OUT/vowel-old"
"$PY" tests/vowel_workers.py --runs 9 --seconds 12 > "$OUT/vowel-new"
"$PY" tests/vowel_workers.py --pair --seconds 12
"$PY" tests/vowel_workers.py --before "$BEFORE" --rounds 6 --runs 5 --seconds 12 > "$OUT/paired"
"$PY" tests/startup_bench.py 10 1426 1421 > "$OUT/startup"
"$PY" tests/latency_bench.py 8 1426 1421 > "$OUT/web"
STVORHY_LONG_MONITOR=90 "$PY" tests/latency_bench.py 1 1426 1421 > "$OUT/monitor"
"$PY" tests/background.py
STVORHY_SERIAL=1 "$PY" tests/background.py
python3 tests/pack_integrity.py
node tests/bundle_assets.mjs
```

`refresh-bench.mjs`는 같은 음원의 FFT와 기준 주파수만 바꾸고 세 가지 스펙트로그램 설정으로 픽셀을 대조합니다. 실제 화면 합성 시간은 포함하지 않습니다. `fcpe_bench.py`는 새 워커 두 개를 통해 분리, 피치 및 음색 처리를 마치고 보컬·반주·F0·신뢰도·프레임을 비교합니다. 마지막에는 FCPE 파일을 처음 읽을 때만 실패시켜 분리 결과를 유지한 채 단일 스레드로 재시도하는지 확인합니다. `clip_bench.py`는 12초짜리 합성 영상을 매번 같은 구간으로 자릅니다. 프리뷰 두 장, WAV와 WebM 다운로드 준비까지의 조작 시간을 재고 디코딩한 WAV 표본을 대조합니다. wavDom과 webmDom은 브라우저에서 버튼 클릭 이벤트부터 확인 전 다운로드 버튼이 DOM에 생성되기까지의 경과 시간입니다. 자동화 도구의 대기 간격을 포함하는 값과 구분합니다. 저장 변경 후에는 clip_bench.py를 12쌍, startup_bench.py와 latency_bench.py를 각각 20쌍으로 다시 실행했습니다. 이때 시작과 마이크 검사는 수정본부터 시작해 두 서버 순서를 뒤집었습니다.

모음 교차 검사는 같은 Chrome에서 빌드별로 새 페이지와 워커를 만들며 첫 실행을 별도 집계합니다. 실행 순서를 회차마다 바꿔 직렬과 병렬을 각각 비교합니다. 이전 버전은 요청마다 새 워커 3개를 만들고 이 버전은 같은 3개를 재사용하는지 확인합니다. 강제 실패와 Praat 대체는 빌드당 한 번씩 별도로 실행합니다.

```bash
"$PY" tests/ort_bench.py > "$OUT/ort"
"$PY" tests/ort_bench.py --providers 1 --opt disabled timbre swift-f0 beat-live fcpe > "$OUT/disabled"
"$PY" tests/ort_bench.py --providers webgpu --swiftshader timbre swift-f0 > "$OUT/software"
"$STVORHY_ENGINES/py/bin/python" tests/precision_bench.py --runs 5 > "$OUT/precision.jsonl"
python3 tests/inference_summary.py "$OUT/ort" "$OUT/precision.jsonl" \
  --disabled "$OUT/disabled" --software "$OUT/software" > "$OUT/inference.csv"
```

중간 정밀도를 바꾼 모델은 임시 디렉터리에만 생성합니다. 보유한 선택 모델의 파일별 무결성과 Qwen의 변환 정확도는 아래처럼 설치·다운로드와 별개로 검사합니다. `PACK_CACHE` 아래에는 `zipa-large`, `zipa-ns`, `ko-stream`, `duality`, `songformer`, `game` 이름의 폴더가 있어야 합니다. 가지고 있는 팩 이름만 나열할 수 있습니다.

```bash
python3 tools/engine-packs.py --verify --from-dir "$PACK_CACHE" zipa-large zipa-ns ko-stream duality songformer game
python3 tools/install-engines.py "$STVORHY_ENGINES" sub md qwen qwen17 stars gt kara --verify
"$STVORHY_ENGINES/qpy/bin/python" tests/stream_asr.py
"$STVORHY_ENGINES/qpy/bin/python" tests/asr_bench.py "$BEFORE" > "$OUT/asr"
PYTHONPATH="$BEAT_THIS_LIVE" "$STVORHY_ENGINES/py/bin/python" tools/convert-pitch-beat.py \
  "$LIVE_CKPT" --dest "$OUT/converted" --compare public/models
```

변환 환경은 위의 PyTorch·ONNX 버전에 `torchfcpe==0.0.4`와 [Beat This! Live 소스](https://github.com/CPJKU/beat_this_live/commit/353065f154b50442b1bddfa5c020a40f0e64c564)를 사용합니다. BEAT_THIS_LIVE는 이 저장소 경로이고 LIVE_CKPT는 Zero 체크포인트입니다. Qwen 검사는 내장 한국어 낭독의 단어와 시각이 바뀌면 실패합니다. 창 경계와 손상된 입력을 검증하는 `stream_asr.py`는 추론기 대신 입력을 검사합니다.

서버 기반 측정을 끝낸 뒤 빌드 시간도 같은 Node로 비교합니다. 출력 파일은 새 실험 폴더에서 만듭니다. 실제 수집한 측정 항목만 집계 명령에 넘기세요.

```bash
: > "$OUT/engine-old"
: > "$OUT/engine-new"
for name in old new new old old new new old; do
  path="$PWD"
  if [ "$name" = old ]; then path="$BEFORE"; fi
  (cd "$path" && node tests/engine-bench.mjs 6) >> "$OUT/engine-$name"
done
python3 tests/build_bench.py "$BEFORE" "$PWD" --pairs 4 \
  --old-node "$(command -v node)" --new-node "$(command -v node)" > "$OUT/builds"
python3 tests/bench_summary.py "$OUT/engine-old" "$OUT/engine-new" --exact \
  --web "$OUT/web" --startup "$OUT/startup" --monitor "$OUT/monitor" --builds "$OUT/builds" \
  --raster "$OUT/raster" --clips "$OUT/clips" --asr "$OUT/asr" --fcpe "$OUT/fcpe" \
  --vowels "$OUT/vowel-old" "$OUT/vowel-new" > "$OUT/performance.csv"
python3 tests/bench_summary.py "$OUT/engine-old" "$OUT/engine-new" --exact \
  --paired-vowels "$OUT/paired" --label 교차 > "$OUT/paired.csv"
```

### Android 네이티브 모델 비교

[Android 추론 검사](android_ort.py)는 Android SDK 37.2와 Build Tools 37.0.0, JDK 21, 앱이 사용하는 ORT AAR이 필요합니다. 위에서 만든 일회용 64비트 AVD의 비행기 모드를 켜고 Wi-Fi를 끕니다. 기기 이름과 일련번호, 가상 기기 및 네트워크 상태를 확인한 뒤에만 실행합니다. 공개 내장 모델 한 개씩과 임시 DEX 및 런타임을 해당 AVD에 복사합니다. 앱 설치와 기존 계정 데이터, 마이크 권한은 변경하지 않습니다. 종료 시 이 검사가 생성한 임시 경로를 정리합니다.

```bash
AAR=$(find "${GRADLE_USER_HOME:-$HOME/.gradle}/caches/modules-2/files-2.1/com.microsoft.onnxruntime/onnxruntime-android/1.32.0" -name 'onnxruntime-android-1.32.0.aar' -print -quit)
python3 tests/android_ort.py "$serial" --avd "$test_avd" --aar "$AAR" --runs 3 > "$OUT/android"
python3 tests/inference_summary.py "$OUT/ort" "$OUT/precision.jsonl" \
  --disabled "$OUT/disabled" --software "$OUT/software" --android "$OUT/android" > "$OUT/inference.csv"
```

기본값은 브라우저 검사와 같은 크기의 합성 입력으로 CPU 1스레드, XNNPACK 1스레드와 CPU 2스레드를 비교합니다. 모델마다 순서를 회전하고 한 프로세스의 공급자별 첫 추론과 반복을 나눕니다. 내장 그래프 중 일부만 실행하려면 `--models timbre fcpe`처럼 이름을 나열합니다. [Java 검사기](AndroidOrt.java)는 입력 생성과 출력 검증 시간을 추론에서 빼며 첫 실행과 마지막 실행의 출력별 해시와 유한성을 확인합니다. CSV는 브라우저에서 WASM 1스레드, Android에서 네이티브 CPU 1스레드의 출력과 비교합니다. XNNPACK에 일부 연산만 배정될 수 있습니다. 가상 기기의 시간으로 ARM 실기기나 브리지의 성능을 추정하지 않습니다.

### 발성 결과의 변경 전후 대조

12월 16일 기준표를 쓰는 `tests/techniques.py --check`는 그 이후 12월 21일의 공명 판정 변경까지 차이로 기록합니다. 위 검사와 종료 코드는 그대로 유지합니다. 같은 Chrome과 음원으로 두 소스를 별도 개발 서버에서 열고, 기록을 아래처럼 비교합니다. 해당 빌드에 선택 모델이 섞이지 않았는지 먼저 확인합니다. 기준본에서 `npm run dev -- --port=1423 --strictPort`, 후속 버전에서 `npm run dev -- --port=1420 --strictPort`를 실행합니다.

```bash
"$PY" tests/techniques.py --port 1423 --check public/vocalset/*.wav > "$OUT/techniques-before"
"$PY" tests/techniques.py --port 1420 --check public/vocalset/*.wav > "$OUT/techniques-after"
python3 tests/technique_comparison.py "$OUT/techniques-before" "$OUT/techniques-after"
```

위 명령은 하나씩 실행합니다. 앞의 두 명령에서 과거 표와 다른 경우 각각 종료 코드 1과 차이 목록을 기록합니다. 마지막 검사는 26개 전체의 SHA-256, 조건, 모든 발성별 카운트, 검출 여부, 과거 표 대비 차이 목록과 합계가 두 버전에서 하나라도 다르면 실패합니다. [12월 21일 기록](../docs/twang-results-20261221.csv)의 유효 시점·공명 시도·공명 성공·트왱·트왱과 벨팅 동시 검출·누락 벨팅도 개별 파일별로 다시 확인합니다. 수동 가창 평가와 다른 검사입니다.

### 스펙트로그램 및 전문가 분석 보충 측정

```bash
node tests/refresh-bench.mjs "$BEFORE" 23 > "$OUT/raster"
for input in tone voice noise; do
  node tests/refresh-bench.mjs "$BEFORE" 20 --cpu "--$input" > "$OUT/raster-$input"
  python3 tests/bench_summary.py "$OUT/engine-old" "$OUT/engine-new" --exact \
    --raster "$OUT/raster-$input" --label "CPU-$input" > "$OUT/cpu-$input.csv"
done
```

첫 줄은 벽시계 경과 시간을 기록합니다. `--cpu`는 Node 프로세스 전체의 사용자·시스템 CPU 시간을 합산합니다. 최초 묶음 뒤의 결과를 반복값으로 사용하며, 매 쌍에서 측정 순서를 바꿉니다. tone은 합성 배음, voice는 VocalSet의 m2_long_straight_i 첫 9초, noise는 정해진 난수열입니다. 새 화면과 스크롤 후의 RGBA 버퍼, 같은 구간의 음향 분석 결과가 다르면 실패합니다. WebView 합성과 실제 화면 표시 지연은 포함하지 않습니다.

### Linux의 실제 WebGPU 경로

기본 Headless Chrome에서 어댑터가 없고 로컬에 Vulkan 드라이버가 있는 경우에만 별도 프로필에서 비교합니다. `--vulkan`은 이 시험용 브라우저에 Vulkan과 ANGLE을 지정합니다. 사용자 설정과 앱 배포 설정은 바꾸지 않습니다. 소프트웨어 대체 어댑터는 거부합니다.

```bash
"$PY" tests/ort_bench.py --vulkan --providers webgpu --runs 3 > "$OUT/igpu"
for level in basic disabled; do
  "$PY" tests/ort_bench.py --vulkan --providers webgpu --runs 3 --opt "$level" rmvpe swift-f0 >> "$OUT/igpu"
done
"$PY" tests/fcpe_bench.py "$BEFORE" --vulkan --pairs 3 > "$OUT/fcpe-vulkan"
python3 tests/inference_summary.py "$OUT/ort" "$OUT/precision.jsonl" \
  --disabled "$OUT/disabled" --software "$OUT/software" --hardware "$OUT/igpu" \
  --android "$OUT/android" > "$OUT/inference.csv"
```

그래프 생성 실패는 실패로 남깁니다. WebGPU와 WASM이 섞여 실행될 수 있어 측정 시간은 전체 세션 기준입니다. FCPE 검사는 배포 워커에서 WebGPU 런타임을 불러오는지도 확인합니다. 마지막에는 첫 분석 워커의 GPU와 WASM 양쪽 모델 요청을 실패시켜 이미 분리한 트랙으로 재시도하는지 검사합니다.

### 실행 직후와 HTTP 캐시 준비 후의 재검사

앱이 아닌 시험 프로세스에만 같은 종류의 논리 코어를 지정했습니다. 이 호스트에서는 4–9가 같은 최대 클럭의 효율 코어입니다. 다른 호스트에서는 `lscpu -e=CPU,CORE,MAXMHZ`로 확인하고 범위를 조정하거나 `taskset`을 빼세요. 두 서버도 같은 코어 범위에서 실행합니다. 두 서버는 별도 폴더의 같은 서버 코드를 쓰고 포트만 다릅니다. `--warm`은 한 번씩 연 뒤 같은 격리 브라우저 프로필을 유지합니다. 서비스 워커는 두 조건 모두 차단합니다.

```bash
taskset -c 4-9 "$PY" tests/startup_bench.py 24 1426 1421 > "$OUT/cold"
taskset -c 4-9 "$PY" tests/startup_bench.py --warm 24 1426 1421 > "$OUT/warm"
taskset -c 4-9 "$PY" tests/latency_bench.py 12 1426 1421 > "$OUT/latency"
for state in cold warm; do
  python3 tests/bench_summary.py "$OUT/engine-old" "$OUT/engine-new" --exact \
    --label "$state" --startup "$OUT/$state" > "$OUT/$state.csv"
done
taskset -c 2 node tests/refresh-bench.mjs "$BEFORE" 32 --cpu --noise > "$OUT/pinned-noise"
```

측정 서버를 다른 포트로 실행한 경우 집계기에 `--ports 이전포트 새포트`를 전달합니다. 단일 코어 잡음 대조는 2번 논리 코어에서 한 쌍을 워밍업으로 쓰고 31쌍의 CPU 시간을 집계했습니다.

### 합성 녹음의 로컬 화면 확인

작업 트리에 vocal-design 검사기가 있으면 아래 명령으로 확인합니다. 첫 명령은 시안별 입력과 상태 선택을 검사합니다. 나머지는 기존 `dist/`를 사용해 자유 연습, 반주 설정, 도구 검색과 분석 화면을 여러 크기로 열어 봅니다. `--full`은 합성 마이크로 녹음, 저장, 비교 등도 검사합니다. 별도 서버는 필요 없습니다.

```bash
PY=.venv-test/bin/python
"$PY" .agents/skills/vocal-design/scripts/test_review.py
"$PY" .agents/skills/vocal-design/scripts/review.py
"$PY" .agents/skills/vocal-design/scripts/review.py --full --video
```

시안 비교에는 `--ideas`와 `--states`로 과제에 필요한 화면만 지정할 수 있습니다. 사용 예와 결과 해석은 저장소의 `.agents/skills/vocal-design/references/review.md`에 있습니다.

대용량 WASM과 모델 파일을 Playwright가 직접 전달하는 동안 12.5초의 반복 범위를 넘기는 환경에서는 다른 터미널에서 `node tools/server.mjs`를 실행하고 아래처럼 같은 빌드의 두 경로만 루프백 파일 서버로 보냅니다. 모델 다운로드를 모의하거나 녹음 시계를 조절하지 않습니다. 8초의 동작 대기, 저장 및 비교 검사와 외부 URL 차단 조건은 유지합니다.

```bash
"$PY" - --full --video <<'PY'
import sys
from urllib.parse import unquote, urlsplit
sys.path.insert(0, ".agents/skills/vocal-design/scripts")
import review

original = review.local_route
def local(route, prototype, errors):
    u = urlsplit(route.request.url)
    name = unquote(u.path)
    file = (review.DIST / name.lstrip("/")).resolve()
    if (not prototype and route.request.method == "GET"
            and f"{u.scheme}://{u.netloc}" == review.ORIGIN
            and name.startswith(("/models/", "/runtime/"))
            and file.is_relative_to(review.DIST.resolve()) and file.is_file()):
        return route.continue_()
    return original(route, prototype, errors)

review.local_route = local
review.main()
PY
"$PY" tests/loop_stop.py
"$PY" tests/score.py
```

`score.py`는 그래프 아이콘의 방향키 이동과 초점 복귀, 상단 트레이닝 메뉴의 훈련 음역, 자유 연습과 곡 화면의 가로 폭, 훈련 전후 재생 위치를 검사합니다. 분야별 도구와 전체 검색 결과도 대조합니다. 합성 녹음으로 열기·비교·저장 아이콘과 삭제 확인, 음절에 표시된 검출 공백과 아홉 크기의 터치 영역을 살핍니다. 한 음절을 듣고 반복 구간과 위치를 유지한 채 여섯 분석 항목으로 이동합니다.

전환 프레임에는 PNG 출력이 가능한 FFmpeg가 필요합니다. PATH에 ffmpeg가 없으면 검사기가 Playwright의 로컬 ffmpeg를 찾습니다. 실제 기반 자료 없이 합성한 녹음만 사용합니다.

### TypeScript 증분 검사

`tsc --noEmit`과 빌드 시 프로젝트 내부의 `node_modules/.cache/stvorhy.tsbuildinfo`에 프로젝트 그래프를 보존합니다. npm ci로 의존성을 새로 설치하면 첫 검사에서 캐시를 다시 만듭니다. 기존 캐시를 쓰지 않는 전체 검사와 의존 파일 변경 검사를 별도로 실행할 수 있습니다.

```bash
node_modules/.bin/tsc --noEmit --incremental false
python3 tests/type_cache.py
node_modules/.bin/tsc --noEmit
python3 tests/build_bench.py "$BEFORE" "$PWD" --pairs 6 \
  --old-node "$(command -v node)" --new-node "$(command -v node)" > "$OUT/ts-builds"
python3 tests/bench_summary.py "$OUT/engine-old" "$OUT/engine-new" --exact \
  --builds "$OUT/ts-builds" --label 증분 > "$OUT/ts-builds.csv"
```

캐시 검사는 임시 프로젝트에서 가져오는 파일의 숫자를 문자열로 바꿔 소비자 쪽의 TS2322를 두 번 확인합니다. 수정 후 진단이 사라지고 JS를 출력하지 않는지도 검사합니다. 기준본과 수정본을 번갈아 빌드할 때 두 디렉터리의 dist는 매번 다시 생성됩니다.
