<h1 align="center"><img src="docs/showcase/stvorhy.svg" width="100%" alt="스토보리 · Stvorhy · すとぼり"></h1>

<p align="center">
  <b>한국어</b>　 /　 <a href="README.ja.md">日本語</a>　 /　 <a href="README.en.md">English</a>
</p>

<p align="center">
  <strong>스토보리 · 보컬 연습과 레슨을 위한 녹음·분석 앱</strong><br>
  노래할 때는 가이드와 내 음정을 실시간으로 보고, 녹음한 뒤에는 같은 박에서 두 테이크를 바꿔 들어 보세요.
</p>

<p align="center">
  <a href="#첫-녹음">첫&nbsp;녹음</a> · <a href="#빌드와-검증">실행</a> · <a href="docs/guide.ko.md">사용법</a> · <a href="docs/next-tools.ko.md">일본어 가창과 144개 항목</a> · <a href="docs/practice-tools.ko.md">기존 도구 96개</a> · <a href="#라이선스">라이선스</a>
</p>

<p align="center">
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/desktop.mp4"><img width="72%" src="docs/showcase/desktop.gif" alt="데스크톱에서 합성 구절을 재생하고 ‘에’를 짚어 들은 뒤 세 그래프를 오가며 강약을 바꾸는 모습"></a>
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/android.mp4"><img width="22%" src="docs/showcase/android.gif" alt="Android 앱에서 멜로디 워밍업을 열고 보기를 바꾼 뒤 전체 화면으로 재생하는 모습"></a>
</p>

<p align="center">
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/desktop.mp4"><b>Linux · Chrome ↗ MP4</b></a>　 /　 <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/android.mp4"><b>Android 16 ↗ MP4</b></a><br>
  합성 예시로 촬영한 무음 영상입니다. 왼쪽은 Linux의 Chrome, 오른쪽은 Android 16 가상 기기입니다.
</p>

## ‘에’ 한 음절이 얼마나 낮았을까?

‘바람결에 실어 보낸 노래’의 **2.28초**에 재생선을 놓았습니다. 흰색 가이드는 G4(392.0 Hz), 연두색 보컬은 383.4 Hz입니다. 두 소리 모두 G4로 표시되지만, 보컬이 목표보다 **38센트 낮습니다**.

[![2.28초의 ‘에’에서 음정과 음량, 두 소리의 스펙트로그램과 파형을 한 줄의 재생선으로 비교하는 통합 보기](docs/showcase/desktop-combined.png)](docs/showcase/desktop-combined.png)

<p align="center">
  <a href="docs/showcase/desktop-pitch.png">피치와 강약</a> · <a href="docs/showcase/desktop-spectrum.png">파형과 주파수</a> · <a href="docs/showcase/desktop-download.png">내보내기 설정</a> · <a href="docs/showcase/captions.png">영상에 담긴 ‘에’ 자막</a>
</p>

그래프의 **가사**를 누르면 가이드가, 재생을 멈추고 **연두색 선**을 누르면 내 보컬이 들립니다. 선의 높이는 음정을, 주변의 빛은 소리의 크기를 나타냅니다. dBFS 옆 파동 버튼으로 강약 표시를 번짐·폭·입자·선 중에서 고를 수 있습니다.

### 한 음만 바꿔 듣고 다시 부르기

<p align="center">
  <a href="docs/showcase/studio-syllable.png"><img width="32%" src="docs/showcase/studio-syllable.png" alt="휴대폰 너비의 브라우저에서 선택한 ‘에’와 목표 음정의 차이"></a>
  <a href="docs/showcase/studio-dynamics.png"><img width="32%" src="docs/showcase/studio-dynamics.png" alt="멜로디 워밍업의 G4 구간을 5 dB 낮춰 원래 소리와 비교"></a>
  <a href="docs/showcase/studio-reprise.png"><img width="32%" src="docs/showcase/studio-reprise.png" alt="멜로디 워밍업의 첫 음 C4를 세 번 따라 부르는 연습"></a>
</p>

1. **음절을 고릅니다.** 왼쪽은 ‘에’를 선택한 화면입니다. 가운데와 오른쪽은 앱에 내장된 ‘멜로디 워밍업’으로 해 볼 수 있는 연습입니다.
2. **차이를 들어 봅니다.** 귀 모양 버튼을 열어 G4의 한 부분만 5 dB 낮춰 보세요. **가려 듣기**로 원래 소리와 바꾼 소리의 순서를 섞어 들어도 차이가 들리나요?
3. **따라 부릅니다.** 첫 음 C4에서 **따라 부르기**를 누르면 같은 소리를 세 번 들려줍니다. 왼쪽의 되돌리기 화살표를 누르면 원래 곡과 반복 구간으로 돌아옵니다.

원본 녹음은 그대로 남습니다. 내려받은 듣기 문제에는 두 소리가 모두 들어 있으니 공유 전에 확인하세요.

### Android에서 직접 해 보기

**자유 연습 → 눈 모양 버튼(예시로 보기)**을 누르세요. 마이크 없이 ‘멜로디 워밍업’이 열립니다. **3.20초**에서 재생을 멈추고 상단의 세 탭을 바꿔 보세요. 예시 보컬이 A4보다 20센트 높은 지점을 세 화면에서 찾을 수 있습니다.

<p align="center">
  <a href="docs/showcase/android-pitch.png"><img width="32%" src="docs/showcase/android-pitch.png" alt="피치 보기에서 A4보다 20센트 높은 예시 보컬"></a>
  <a href="docs/showcase/android-spectrum.png"><img width="32%" src="docs/showcase/android-spectrum.png" alt="같은 3.20초에서 가이드와 예시 보컬의 스펙트로그램과 파형 비교"></a>
  <a href="docs/showcase/android-combined.png"><img width="32%" src="docs/showcase/android-combined.png" alt="피치와 음량, 스펙트로그램과 파형을 함께 보여 주는 통합 보기"></a>
</p>

왼쪽부터 **피치와 음량**, **스펙트로그램과 파형**, **통합 보기**입니다. [전체 화면](docs/showcase/android-full.png)에서도 녹음을 시작하거나 멈출 수 있습니다.

## 주요 기능

**트레이닝 → 캬라보 가창** 또는 **Ctrl+K → CV**에서 [キャラボ歌唱 9단계](docs/character-voice.ko.md)를 시작하세요. 같은 대사를 두 역할로 말하고 노래한 뒤 녹음 순서를 가려 들어 보세요. ‘복습과 메모’에서 다음에 살릴 말투를 기록하세요. 단계별 연습법과 일본 출처는 위의 수업 문서에 정리했습니다.

**일본어 한 소절부터** 연습하려면 **트레이닝 → 일본어 가창 트레이너**를 누르세요. 자유 연습의 여덟 가지 기본 훈련 아래에서도 바로 열 수 있습니다. 곡을 고르고 **건반 듣기 → 이 소절로 시작 → 소절 녹음**으로 진행합니다. 모라를 눌러 주변만 다시 부르거나, 두 번 녹음한 뒤 비교할 수 있습니다. [스토푸리 그룹 오리지널 12곡](docs/next-tools.ko.md#스토푸리-오리지널-연습곡-12곡)의 짧은 가사 발췌에 독립적으로 만든 연습용 선율을 붙였습니다.

**오늘 → 도구 찾기** 또는 **Ctrl+K / ⌘K**에서 곡명, ‘촉음’, ‘가사 까먹음’, ‘박자 밀림’ 같은 고민이나 번호를 검색하세요. [기존 96개 도구](docs/practice-tools.ko.md)와 [N001~N144의 사용 순서와 확인 방법](docs/next-tools.ko.md)을 함께 볼 수 있습니다. 처음 12개는 기존 도구를 개선한 항목이라 같은 화면과 기록을 공유합니다. 도구 이름 옆 **사용법**을 열면 구간을 떠나지 않고 순서를 읽을 수 있습니다.

[오프라인 안내서 만들기](tests/README.md#오프라인-사용-안내서)로 검색 가능한 HTML 한 파일에 사용법을 보관할 수 있습니다. **한 소절 따라 하기**에서 합성음으로 확인한 실제 화면 일곱 개를 보세요. **도구** 또는 **검증**에서 **144개 기능 확인표 저장 · CSV**를 누르면 각 기능의 사용법과 확인 기준을 한 행씩 볼 수 있습니다. [검증 결과와 한계](docs/next-verification.ko.md)에서 일본어 모라 인식과 녹음·오프라인 검사 조건을 확인할 수 있습니다.

| 연습 과정 | 스토보리에서 할 수 있는 일 |
| --- | --- |
| 발성 훈련 | 시작음과 템포를 정해 스케일, 옥타브, 롱톤을 연습합니다. 건반으로 기준음을 듣고 내 목소리로 따라 부를 수 있습니다. |
| 곡 준비 | 음원에서 보컬과 반주를 분리하거나 별도 반주를 불러옵니다. [트랙 믹서에서 반주 시작·속도·키·미세 음정을 가이드에 맞추고](docs/backing-sync.md) 두 소리를 비교합니다. 음역에 맞춰 키를 바꾸고 빠른 구절은 속도를 낮춰 연습합니다. |
| 구간 녹음 | 그래프에서 프레이즈 앞뒤로 여유를 두고 구간을 선택합니다. 반주 음량은 유지하면서 가이드만 조금씩 줄여 가며 녹음할 수 있습니다. |
| 테이크 비교 | 같은 구간의 두 녹음을 겹쳐 보고, 첫 소리가 박자에 들어오는 시점과 끝음의 길이, 강약의 변화를 비교합니다. |
| 레슨과 복습 | 수강생마다 녹음을 보관하고 원하는 시점에 메모를 남깁니다. 과제와 피드백을 주고받고 연습 결과를 WAV나 그래프 영상으로 내보냅니다. |

## 첫 녹음

음원 없이 시작하려면 [일본어 가창 트레이너](docs/next-tools.ko.md)에서 곡명이나 한글 별칭을 찾아보세요. 가지고 있는 가이드와 반주를 쓰려면 다음 순서로 녹음하세요.

[데스크톱](docs/showcase/desktop-start.png)과 [Android](docs/showcase/android-start.png) 모두 자유 연습 화면에서 시작합니다. 아래쪽 **마이크 버튼**으로 녹음 없이 목소리를 확인하세요.

- **자유 연습 → 실시간 반주**에서 **NanoMaestro RT Light** 또는 **Pro**를 고르고 처음 한 번 **모델 설치**를 누르세요. 템포와 음량을 맞춘 뒤 **반주와 연습**을 누르면 저장 없이 피아노 반주에 맞춰 부를 수 있습니다. 비상업용 모델입니다. 마이크 소리를 따라 연주하는 **MRT3 Q4_K_M·Q8_0**은 [데스크톱에서 로컬 엔진을 실행](MODELS.md#자유-연습의-실시간-반주)하고 악기 구성을 고르세요.
- **반주와 녹음**은 반주를 들으며 마이크 입력을 녹음합니다. 이어폰을 쓰면 반주가 마이크에 다시 들어가는 걸 줄일 수 있습니다. 연습 중에는 하단 음표 버튼에서 음량을 조절하거나 모델을 바꿀 수 있습니다. **반주만 중지**를 누르면 마이크와 녹음은 계속됩니다. **중지**로 연습을 끝내면 반주도 꺼집니다.
- [Light 반주와 녹음 동시 실행 시험](docs/live-performance-20261224.ko.md)에 Android 가상 기기와 브라우저에서 측정한 메모리 사용량과 녹음 복구 결과를 정리했습니다.
- **멜로디**에서 음을 누르거나 이어서 쓸어 보세요. **따라 부르기**를 누르면 입력한 순서대로 한 음에 한 박씩 연주합니다. 최대 32음까지 만들 수 있습니다.
- **녹음** 중에는 **여기 표시** 또는 **M**으로 방금 부른 부분을 표시하세요. 지나간 음절을 직접 눌러도 됩니다. 녹음을 멈춘 뒤 **표시한 곳 듣기**에서 시각을 누르면 그 앞뒤의 내 목소리를 반복해서 들을 수 있습니다. 표시는 녹음과 함께 저장되고 레슨 노트에서 지울 수 있습니다.

1. **끝음을 길게 끄는 구절을 고르세요.** ‘곡 불러오기’에서 사용 권한이 있는 음원을 여세요. 첫 소리 전에 숨을 들이쉴 여유를 두고, 끝음을 놓은 뒤까지 그래프를 드래그해 구간을 잡습니다.
2. **같은 프레이즈를 두 번 녹음하세요.** 처음에는 끝음의 크기를 일정하게 유지합니다. 두 번째는 같은 높이와 길이를 목표로 하되, 끝음의 후반부에서 소리를 서서히 줄여 보세요.
3. **반주와 함께 번갈아 들어 보세요.** 어느 쪽이 가사의 여운을 더 잘 살리나요? **레슨 기록 → 비교**에서 첫 녹음을 겹쳐 보고, 소리를 줄이기 시작한 지점부터 음높이가 어떻게 달라졌는지 확인하세요.

**레슨 노트**에 다음 녹음에서 바꿔 볼 점을 남기세요. 녹음은 WAV나 세 가지 그래프 영상으로 내보낼 수 있습니다. 발음이 있는 곡은 [그래프 아래에 자막](docs/showcase/captions.png)이 표시됩니다.

Android에서 곡 분석이나 영상 내보내기를 시작하면 다른 앱으로 전환하거나 화면을 꺼도 작업이 계속됩니다. 알림을 허용하면 진행률을 확인하고 작업을 취소할 수 있습니다. 분석한 곡은 보관함에 저장됩니다. 영상은 기기 안에서 파일을 완성한 뒤 앱으로 돌아왔을 때 저장 위치를 묻습니다. Android가 백그라운드 실행을 제한한다는 안내가 나오면 작업이 끝날 때까지 앱을 열어 두세요.

음원 분석과 AI 추론은 기기 안에서 이루어집니다. 녹음과 곡은 자동으로 동기화되지 않으니 앱이나 브라우저 데이터를 지우기 전에 백업하세요.

## 표시 언어

**환경 설정 → 표시 언어**에서 한국어, 日本語, English를 고릅니다. 기본값은 **시스템 설정 따르기**입니다. 기기의 언어 목록에서 지원하는 첫 언어를 쓰고, 지원하는 언어가 없으면 한국어로 표시합니다. 선택은 이 기기에 저장됩니다.

녹음 중에도 화면을 새로고침하지 않고 바꿀 수 있습니다. 가이드 분석 언어와 한글 발음, 음이름 표기, 직접 쓴 메모는 그대로 유지됩니다. 번역은 앱에 포함되어 오프라인에서도 이용할 수 있습니다. 기존 분석 도구를 쓰려면 **내보내기 → 모든 CSV에 기존 분석용 열 이름 사용**을 켜세요.

## 빌드와 검증

원곡을 불러오면 기본으로 보컬을 분리한 뒤 RMVPE로 피치를 구합니다. 분리 후 FCPE, 분리 전 MF-TFA B 단독 또는 Mamba B와의 합산, 무반주 SwiftF0도 선택할 수 있습니다. [엔진별 적용 범위와 설치 방법](docs/engine-upgrade-20261221.md)에 기본 구성과 별도 설치 모델, 비상업 연구용 가중치의 조건을 정리했습니다.

<details>
<summary><b>브라우저에서 실행하기</b>　·　Node.js 26.15.1</summary>

기본 모델이 저장소에 포함되어 있습니다. 루트에서 아래 명령을 실행하고 [로컬 앱](http://127.0.0.1:1421)을 여세요.

```sh
npm ci
sha256sum --check MODELS.sha256
npm run build
npm start
```

개발 서버는 `npm run dev`로 실행합니다. 웹에서는 **환경 설정 → 오프라인 사용 준비**로 모델과 교재를 보관할 수 있습니다. 로컬 웹과 데스크톱 앱의 YouTube 가져오기에는 Python 3.10 이상과 인터넷 연결이 필요합니다.

</details>

<details>
<summary><b>Windows 실행 파일 빌드</b>　·　Rust / Tauri</summary>

Node.js 26.15.1과 [Windows용 Tauri 개발 환경](https://v2.tauri.app/start/prerequisites/)을 준비하세요. Microsoft C++ Build Tools, WebView2, Rust의 MSVC 도구 모음과 Tauri CLI 2.13.1이 필요합니다. 프로젝트 루트에서 다음 명령을 실행하면 설치 패키지를 만들지 않고 실행 파일을 빌드합니다.

```cmd
npm ci
npm run tauri -- build --no-bundle
```

YouTube에서 곡을 가져오려면 `python --version`과 `node --version`으로 두 명령을 실행할 수 있는지 확인하세요.

</details>

<details>
<summary><b>Linux와 Android 앱 빌드 및 테스트</b>　·　Rust / Tauri</summary>

`npm ci` 후 [Tauri 개발 환경](https://v2.tauri.app/start/prerequisites/)과 Rust 1.100.1을 준비하세요. 프로젝트의 Tauri CLI 2.13.1이 함께 설치됩니다. Linux는 GTK 3와 WebKitGTK 4.1, Android는 SDK 37.2, Build Tools 37.0.0, NDK 30.0.16248370, CMake 4.4.5, Java 21과 대상별 Rust 도구가 필요합니다. 두 APK는 차례로 빌드하고 배포용 APK에는 본인의 키로 서명하세요.

```sh
npm run tauri -- build --bundles deb
npm run tauri -- android build --apk --split-per-abi -t aarch64
npm run tauri -- android build --apk --split-per-abi -t x86_64
npm test
npm run audit:references
```

Android에서 사용하지 않는 정적·Rust 라이브러리 생성 비용을 줄이려면 Linux에서 `bash tools/android-apk.sh aarch64` 또는 `bash tools/android-apk.sh x86_64`로 해당 APK를 빌드하세요. 같은 Tauri와 Gradle 설정으로 JNI 공유 라이브러리만 생성합니다. 자세한 조건은 [빌드 실험](docs/engine-upgrade-20261223.md)을 참고하세요.

[인계 후 성능·호환성 검증](docs/engine-followup-20261223.md) · [236개 성능 비교](docs/followup-performance-20261223.csv) · [패키지 829개 대장](docs/verified-20261223.csv) · [엔진 갱신과 측정값](docs/engine-upgrade-20261223.md) · [모델과 분석의 한계](MODELS.md) · [검사 방법](tests/README.md) · [배포 전 확인 사항](DISTRIBUTION.md)

</details>

## 이름에 담긴 이야기

제작자는 **すとぷり(스토푸리)** 팬입니다. 그룹 이름에서 영감을 받아 Stvorhy라는 이름을 지었습니다. 한국어로는 **스토보리**, 일본어로는 **すとぼり**라고 씁니다. 팬이 독립적으로 만든 프로젝트입니다.

[딸기 로고](public/mark.svg)는 가이드·이전 녹음·지금 녹음이 같은 박에서 만나는 모습을 세 겹으로 그렸습니다. 재생 버튼 모양의 씨앗에는 한 음절을 짚어 듣는 동작을 담았습니다. 앱 안에서는 건반과 그래프에 맞춰 [연두색 로고](src/berry.svg)를 씁니다.

## 라이선스

스토보리 자체 소스에는 [MPL 2.0](LICENSE)을 적용합니다. Ngan과 Praat WASM, Android의 youtubedl-android를 포함한 결합 프로그램은 [GPLv3](public/licenses/GPL-3) 조건으로 배포하며, 해당 자체 파일은 MPL 2.0으로도 재사용할 수 있습니다. 실행 파일을 배포할 때는 해당 버전의 완전한 대응 소스를 제공해야 합니다.

외부 코드와 모델, 글꼴, 음악 등은 각 권리자의 조건을 따릅니다. [적용 범위](public/NOTICE.txt) · [제3자 고지](public/THIRD-PARTY.txt) · [배포 안내](DISTRIBUTION.md)
