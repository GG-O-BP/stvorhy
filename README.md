<h1 align="center"><img src="docs/showcase/stvorhy.svg" width="100%" alt="스토보리 · Stvorhy · すとぼり"></h1>

<p align="center">
  <b>한국어</b>　 /　 <a href="README.ja.md">日本語</a>　 /　 <a href="README.en.md">English</a>
</p>

<p align="center">
  <strong>스토보리 · 보컬 연습과 레슨을 위한 녹음·분석 앱</strong><br>
  노래하면서 가이드와 내 목소리의 음정을 실시간으로 비교하고, 같은 구절을 다르게 부른 녹음을 번갈아 들어 보세요.
</p>

<p align="center">
  <a href="#첫-녹음">첫&nbsp;녹음</a> · <a href="#빌드와-검증">실행</a> · <a href="docs/guide.ko.md">사용법</a> · <a href="#라이선스">라이선스</a>
</p>

## 주요 기능

| 연습 과정 | 스토보리에서 할 수 있는 일 |
| --- | --- |
| 발성 훈련 | 시작음과 템포를 정해 스케일, 옥타브, 롱톤을 연습합니다. 건반으로 기준음을 듣고 내 목소리로 따라 부를 수 있습니다. |
| 곡 준비 | 음원에서 보컬과 반주를 분리하거나 별도 반주를 불러옵니다. [트랙 믹서에서 반주 시작·속도·키·미세 음정을 가이드에 맞추고](docs/backing-sync.md) 두 소리를 비교합니다. 음역에 맞춰 키를 바꾸고 빠른 구절은 속도를 낮춰 연습합니다. |
| 구간 녹음 | 그래프에서 프레이즈 앞뒤로 여유를 두고 구간을 선택합니다. 반주 음량은 유지하면서 가이드만 조금씩 줄여 가며 녹음할 수 있습니다. |
| 테이크 비교 | 같은 구간의 두 녹음을 겹쳐 보고, 첫 소리가 박자에 들어오는 시점과 끝음의 길이, 강약의 변화를 비교합니다. |
| 레슨과 복습 | 수강생마다 녹음을 보관하고 원하는 시점에 메모를 남깁니다. 과제와 피드백을 주고받고 연습 결과를 WAV나 그래프 영상으로 내보냅니다. |

## 가이드와 내 목소리 비교하기

**통합** 화면에서는 음높이, 음량, 스펙트로그램, 파형이 같은 시간축을 공유합니다. 음이 바뀌는 곳에 재생선을 놓으면 가이드와 내 목소리가 다음 음에 도달하는 시점과 그때의 음량을 함께 확인할 수 있습니다.

[![Linux 통합 보기에서 재생선에 맞춰 정렬된 피치, 볼륨, 스펙트로그램, 파형](docs/showcase/desktop-combined.png)](docs/showcase/desktop-combined.png)

<p align="center">
  <b>Linux</b>　 /　 <a href="docs/showcase/desktop-pitch.png">피치</a> · <a href="docs/showcase/desktop-spectrum.png">파형</a> · <a href="docs/showcase/desktop-download.png">내보내기</a>
</p>

이 화면의 연보라색 띠는 공개 미리듣기에서 분리한 가이드, 연두색 선은 비교용 합성 보컬입니다. 가이드의 일본어 발음은 한글로 표시하고 일부 발음과 시작 시점을 직접 보정했습니다.

### Android에서 그래프 전환하기

<p align="center">
  <a href="docs/showcase/android-pitch.png"><img width="32%" src="docs/showcase/android-pitch.png" alt="피치와 볼륨. 후렴에서 가이드와 합성 보컬의 음높이와 음량 변화"></a>
  <a href="docs/showcase/android-spectrum.png"><img width="32%" src="docs/showcase/android-spectrum.png" alt="스펙트로그램과 파형. 두 소리의 배음과 세기 비교"></a>
  <a href="docs/showcase/android-combined.png"><img width="32%" src="docs/showcase/android-combined.png" alt="통합 보기. 네 그래프와 녹음 버튼을 한 화면에 표시"></a>
</p>

왼쪽부터 **피치-볼륨**, **스펙트로그램-파형**, **통합**입니다. 발음은 피치선 위에만 표시합니다. [꽉 찬 화면](docs/showcase/android-full.png)에서도 녹음을 바로 시작하거나 멈출 수 있습니다.

### 데스크톱과 모바일 조작 영상

<p align="center">
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/desktop.mp4"><img src="docs/showcase/desktop.gif" width="72%" alt="Linux 앱에서 후렴을 따라 세 탭을 거쳐 꽉 찬 화면으로"></a>
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/android.mp4"><img src="docs/showcase/android.gif" width="21%" alt="Android 앱에서 같은 구절을 따라가는 무음 시연"></a>
</p>

<p align="center">
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/desktop.mp4"><b>↓&nbsp;Linux&nbsp;MP4</b></a>　 ·　 <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/android.mp4"><b>↓&nbsp;Android&nbsp;MP4</b></a>
</p>

Linux 앱과 Android 15 에뮬레이터에서 재생 위치를 옮겨 가며 캡처한 화면을 천천히 이어 붙였습니다. 미리보기를 누르면 무음 MP4를 내려받습니다. 원곡은 [すとぷり 공식 뮤직비디오](https://www.youtube.com/watch?v=FmG1Sbb2n0A)에서 감상하세요.

## 첫 녹음

[데스크톱](docs/showcase/desktop-start.png)과 [Android](docs/showcase/android-start.png) 모두 자유 연습 화면에서 시작합니다. **모니터**로 마이크 입력을 확인하세요. 마이크 없이 둘러보려면 **트레이닝 → 합성 예시 열기**를 선택하세요.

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
<summary><b>브라우저에서 실행하기</b>　·　Node.js 24</summary>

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

Node.js 24와 [Windows용 Tauri 개발 환경](https://v2.tauri.app/start/prerequisites/)을 준비하세요. Microsoft C++ Build Tools, WebView2, Rust의 MSVC 도구 모음과 Tauri CLI 2가 필요합니다. 프로젝트 루트에서 다음 명령을 실행하면 설치 패키지를 만들지 않고 실행 파일을 빌드합니다.

```cmd
npm ci
cargo tauri build --no-bundle
```

YouTube에서 곡을 가져오려면 `python --version`과 `node --version`으로 두 명령을 실행할 수 있는지 확인하세요.

</details>

<details>
<summary><b>Linux와 Android 앱 빌드 및 테스트</b>　·　Rust / Tauri</summary>

`npm ci` 후 [Tauri 개발 환경](https://v2.tauri.app/start/prerequisites/)과 Rust, Tauri CLI 2를 준비하세요. Linux는 GTK 3와 WebKitGTK 4.1, Android는 SDK 37, NDK 27.3, Java 21과 대상별 Rust 도구가 필요합니다. 두 APK는 차례로 빌드하고 배포용 APK에는 본인의 키로 서명하세요.

```sh
cargo tauri build --bundles deb
cargo tauri android build --apk --split-per-abi -t aarch64
cargo tauri android build --apk --split-per-abi -t x86_64
npm test
npm run audit:references
```

[모델과 분석의 한계](MODELS.md) · [검사 방법](tests/README.md) · [배포 전 확인 사항](DISTRIBUTION.md)

</details>

## 이름에 담긴 이야기

제작자는 **すとぷり(스토푸리)** 팬입니다. 그룹 이름에서 영감을 받아 Stvorhy라는 이름을 지었습니다. 한국어로는 **스토보리**, 일본어로는 **すとぼり**라고 씁니다. 팬이 독립적으로 만든 프로젝트입니다.

시연곡 [「スキスキ星人」](https://www.youtube.com/watch?v=FmG1Sbb2n0A)은 すとぷり가 부르고 ナユタン星人이 작사·작곡했습니다. 원곡 음원과 뮤직비디오는 저장소에 포함하지 않습니다.

## 라이선스

스토보리 자체 소스에는 [MPL 2.0](LICENSE)을 적용합니다. Ngan과 Praat WASM, Android의 youtubedl-android를 포함한 결합 프로그램은 [GPLv3](public/licenses/GPL-3) 조건으로 배포하며, 해당 자체 파일은 MPL 2.0으로도 재사용할 수 있습니다. 실행 파일을 배포할 때는 해당 버전의 완전한 대응 소스를 제공해야 합니다.

외부 코드와 모델, 글꼴, 음악 등은 각 권리자의 조건을 따릅니다. [적용 범위](public/NOTICE.txt) · [제3자 고지](public/THIRD-PARTY.txt) · [배포 안내](DISTRIBUTION.md)
