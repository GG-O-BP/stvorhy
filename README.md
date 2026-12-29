<h1 align="center"><img src="docs/showcase/stvorhy.svg" width="100%" alt="스토보리 · Stvorhy · すとぼり"></h1>

<p align="center">
  <b>한국어</b>　 /　 <a href="README.ja.md">日本語</a>　 /　 <a href="README.en.md">English</a>
</p>

<p align="center">
  <strong>스토보리 · 개인 연습과 레슨을 위한 보컬 녹음·분석 앱</strong><br>
  웹과 데스크톱, Android에서 반주에 맞춰 노래하고, 여러 녹음의 음정과 강약, 음색을 비교할 수 있습니다.
</p>

<p align="center">
  <a href="#주요-기능">주요 기능</a> · <a href="#빠른-시작">빠른 시작</a> · <a href="docs/guide.ko.md">사용 안내서</a> · <a href="#빌드와-검증">빌드와 검증</a> · <a href="#라이선스">라이선스</a>
</p>

<p align="center">
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/desktop.mp4"><img width="72%" src="docs/showcase/desktop.gif" alt="데스크톱에서 スキスキ星人을 재생하며 분석 그래프와 트랙 믹서를 여는 모습"></a>
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/android.mp4"><img width="22%" src="docs/showcase/android.gif" alt="Android 앱에서 スキスキ星人을 재생하며 그래프를 바꾸고 전체 화면으로 전환하는 모습"></a>
</p>

<p align="center">
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/desktop.mp4">Linux · Chrome (MP4)</a>　·　<a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/android.mp4">Android 16 (MP4)</a>
</p>

시연곡은 すとぷり의 [「スキスキ星人」](https://www.youtube.com/watch?v=81f_GjSAT2w)입니다. ナユタン星人이 작사·작곡했습니다. [공개 미리듣기](https://music.apple.com/jp/album/スキスキ星人/1517740264?i=1517740836)에서 분리한 가이드와 합성 보컬을 비교하는 화면을 Linux의 Chrome과 Android 16 가상 기기에서 무음으로 촬영했습니다.

<details>
<summary><b>스크린샷 보기</b></summary>

[![スキスキ星人의 가이드와 합성 보컬을 나란히 분석하는 데스크톱 통합 보기](docs/showcase/desktop-combined.png)](docs/showcase/desktop-combined.png)

<p align="center">
  <a href="docs/showcase/android-pitch.png"><img width="32%" src="docs/showcase/android-pitch.png" alt="합성 보컬이 가이드보다 높고 약하게 부른 구간을 보여 주는 Android 피치 그래프"></a>
  <a href="docs/showcase/android-spectrum.png"><img width="32%" src="docs/showcase/android-spectrum.png" alt="Android에서 본 가이드와 보컬의 스펙트로그램과 파형"></a>
  <a href="docs/showcase/android-mixer.png"><img width="32%" src="docs/showcase/android-mixer.png" alt="Android에서 각 트랙의 음량과 반주 위치를 맞추는 믹서"></a>
</p>

**데스크톱**　[피치와 음량](docs/showcase/desktop-pitch.png) · [스펙트로그램과 파형](docs/showcase/desktop-spectrum.png) · [통합 보기](docs/showcase/desktop-combined.png) · [트랙 믹서](docs/showcase/desktop-mixer.png) · [내보내기 설정](docs/showcase/desktop-download.png) · [영상 자막](docs/showcase/captions.png)

**Android**　[피치와 음량](docs/showcase/android-pitch.png) · [스펙트로그램과 파형](docs/showcase/android-spectrum.png) · [통합 보기](docs/showcase/android-combined.png) · [트랙 믹서](docs/showcase/android-mixer.png) · [전체 화면](docs/showcase/android-full.png)

</details>

## 주요 기능

| 분야 | 할 수 있는 일 |
| --- | --- |
| 자유 연습과 발성 | 건반으로 음역을 확인하고 스케일, 롱톤, 비브라토 등을 연습합니다. 목소리를 따라 연주하는 [실시간 피아노 반주](MODELS.md#자유-연습의-실시간-반주)도 사용할 수 있습니다. |
| [성도 추정](MODELS.md#실시간-성도-추정) | 옆얼굴 탭에서 마이크를 켜고 모음을 바꿔 보세요. 성도 단면과 입술 정면, 위에서 본 성대 모형을 함께 볼 수 있습니다. 각 그림을 누르면 확대됩니다. [개인 발성 기준](docs/guide.ko.md#그래프-보기)을 등록하면 수강생별 모음과 음역에 맞추고 이전 윤곽을 겹쳐 볼 수 있습니다. [추정 범위와 연구 자료](docs/tract-research.ko.md)를 참고하세요. |
| 곡 연습 | 음원에서 보컬과 반주를 분리하거나 [별도 반주를 가이드에 맞춥니다](docs/backing-sync.md). 키와 속도를 바꾸고 원하는 구간을 반복합니다. |
| 녹음과 분석 | 노래하면서 가이드와 내 목소리의 음정과 강약을 피치선에서 비교합니다. 녹음 후에는 두 테이크를 번갈아 들으며 파형, 배음, 음색 변화를 비교합니다. |
| 가창 훈련 | [일본어 가창 트레이너](docs/next-tools.ko.md)로 발음과 리듬을 익히고, [캬라보 가창](docs/character-voice.ko.md)의 [캐릭터 집중훈련](docs/character-focus.ko.md)에서 원하는 목소리로 대사부터 내 곡 한 소절까지 연습합니다. |
| 수업과 복습 | 수강생별로 녹음, 과제, 피드백을 관리합니다. [그룹 수업](docs/guide.ko.md#그룹-수업과-가곡-연습)에서는 건반과 시범을 공유할 수 있습니다. |
| 기기 간 이동 | [곡 보관함](docs/guide.ko.md#다른-기기로-곡-옮기기)에서 한 곡 또는 전체 곡의 가이드·반주·발음·분석 결과와 연결된 레슨 기록을 무손실 압축 파일(.stvs)로 옮깁니다. |
| 내보내기 | 녹음을 WAV로 저장하고 분석 결과를 그래프 영상이나 CSV로 내보냅니다. 가사 정보가 있으면 영상에 자막을 넣을 수 있습니다. |

## 빠른 시작

소스에서 웹 앱을 실행하려면 Node.js 26.15.1을 준비하고 저장소 루트에서 다음 명령을 실행하세요. 기본 분석 모델은 저장소에 들어 있습니다.

```sh
npm ci
sha256sum --check MODELS.sha256
npm run build
npm start
```

브라우저에서 [연습실](http://127.0.0.1:1421)을 열면 **자유 연습** 화면이 나옵니다. 개발 서버는 `npm run dev`로 실행합니다.

- **둘러보기**　눈 모양 버튼 **예시로 보기**를 누르면 마이크 없이 내장 워밍업을 재생할 수 있습니다.
- **녹음하기**　자유 연습에서 바로 녹음하거나 **곡 불러오기**로 사용할 권한이 있는 음원을 여세요. 빨간 녹음 버튼을 눌러 시작하고 중지하면 **레슨 기록**에 저장됩니다.
- **도구 찾기**　돋보기 버튼이나 `Ctrl+K` / `⌘K`로 연습 도구를 검색하세요.

### 언어와 데이터

**환경 설정 → 표시 언어**에서 한국어, 일본어, 영어를 선택할 수 있습니다. 기본 설정에서 음원은 기기에서 분석하며 곡과 녹음은 자동으로 동기화되지 않습니다. 앱이나 브라우저 데이터를 지우기 전에 [백업](docs/guide.ko.md#수업-시작하기)하세요.

웹에서는 **환경 설정 → 오프라인 사용 준비**를 마치면 인터넷 없이 연습할 수 있습니다. Runpod 사용, 추가 모델 설치, YouTube 가져오기에는 인터넷이 필요합니다. 데스크톱과 로컬 웹에서 YouTube를 사용하려면 Python 3.10 이상도 설치하세요.

## 빌드와 검증

웹 의존성을 설치한 뒤 [Tauri 개발 환경](https://v2.tauri.app/start/prerequisites/)을 준비하세요. 이 저장소에서 확인한 버전은 Rust 1.100.1과 Tauri CLI 2.13.1입니다.

**보컬 분리**의 기본값은 Tauri 앱에 포함된 비상업용 Neri Ultra v5입니다. 최초 빌드 시 Python 3.10 이상으로 [가중치를 준비](tools/separation-models.py)합니다. [Stem Fission v1-Small과 v1-Large](MODELS.md#stem-fission)는 데스크톱에서 설치 후 오프라인으로 사용할 수 있습니다. 데스크톱과 모바일에서 Runpod를 선택하면 원곡과 분석 설정을 본인 계정의 유료 GPU Pod로 보내고, 결과를 받은 뒤 Pod를 삭제합니다.

**기기 내 분석**은 내장 모델 16개에 네이티브 ONNX Runtime을 우선 사용합니다. Android는 APK의 런타임을 사용하고, 데스크톱은 호환되는 공유 라이브러리를 찾아 사용합니다. [기기별 실행 경로와 대체 처리](MODELS.md#설치형-앱의-연산-경로)를 확인하세요.

<details>
<summary><b>Windows · Linux · Android 빌드</b></summary>

| 대상 | 준비 사항 | 명령 |
| --- | --- | --- |
| Windows | Microsoft C++ Build Tools, WebView2, Rust MSVC | `npm run tauri -- build --no-bundle` |
| Linux | GTK 3, WebKitGTK 4.1 | `npm run tauri -- build --bundles deb` |
| Android ARM64 | Android SDK와 Rust 대상 | `npm run tauri -- android build --apk --split-per-abi -t aarch64` |
| Android x86-64 | Android SDK와 Rust 대상 | `npm run tauri -- android build --apk --split-per-abi -t x86_64` |

Android는 SDK 37.2, Build Tools 37.0.0, NDK 30.0.16248370, CMake 4.4.5와 Java 21을 사용합니다. APK는 하나씩 빌드하고 배포 전에 본인의 키로 서명하세요. Linux에서는 [JNI 라이브러리만 빌드하는 방법](docs/engine-upgrade-20261223.md)도 지원합니다.

</details>

```sh
npm test
npm run audit:references
```

### 관련 문서

- [테스트 절차](tests/README.md) · [모델별 설치 방법과 분석 한계](MODELS.md) · [모바일 반주와 녹음 성능](docs/live-performance-20261224.ko.md)
- [연습 도구 안내](docs/practice-tools.ko.md) · [가창 도구와 수업 자료](docs/next-tools.ko.md) · [오프라인 안내서 만들기](tests/README.md#오프라인-사용-안내서)

## 프로젝트 소개

Stvorhy(스토보리·すとぼり)는 すとぷり(스토푸리)에서 이름을 따온 독립 팬 프로젝트입니다.

## 라이선스

스토보리 자체 소스에는 [MPL 2.0](LICENSE)을 적용합니다. Ngan과 Praat WASM, Android의 youtubedl-android를 포함한 결합 프로그램은 [GPLv3](public/licenses/GPL-3) 조건으로 배포하며, 해당 자체 파일은 MPL 2.0으로도 재사용할 수 있습니다. 실행 파일을 배포할 때는 해당 버전의 완전한 대응 소스를 제공해야 합니다.

외부 코드와 모델, 글꼴, 음악 등은 각 권리자의 조건을 따릅니다. [적용 범위](public/NOTICE.txt) · [제3자 고지](public/THIRD-PARTY.txt) · [배포 안내](DISTRIBUTION.md)
