<h1 align="center"><img src="docs/showcase/stvorhy.svg" width="100%" alt="스토보리 · Stvorhy · すとぼり"></h1>

<p align="center">
  <b>한국어</b>　 /　 <a href="README.ja.md">日本語</a>　 /　 <a href="README.en.md">English</a>
</p>

<p align="center">
  <strong>어느 음절에서 흔들렸을까?</strong><br>
  가이드와 내 목소리를 겹쳐 보고, 한 음절씩 다시 불러 보세요.
</p>

<p align="center">
  <a href="#첫-녹음">첫&nbsp;녹음</a> · <a href="#빌드와-검증">실행</a> · <a href="docs/guide.ko.md">사용법</a> · <a href="#라이선스">라이선스</a>
</p>

## [スキスキ星人](https://www.youtube.com/watch?v=FmG1Sbb2n0A) · すとぷり

「**좋아좋아성인**」의 후렴에서 두 번째 ‘스’를 짚었습니다. 흰색 재생선을 따라 내려가면 **F4**에 닿은 순간의 음량과 배음, 파형을 차례로 볼 수 있습니다.

[![Linux 데스크톱 통합 보기. 3.59초의 ‘스’에 맞춘 피치, 볼륨, 스펙트로그램, 파형](docs/showcase/desktop-combined.png)](docs/showcase/desktop-combined.png)

<p align="center">
  <b>Linux</b>　 /　 <a href="docs/showcase/desktop-pitch.png">피치</a> · <a href="docs/showcase/desktop-spectrum.png">파형</a> · <a href="docs/showcase/desktop-download.png">내보내기</a>
</p>

연보라색은 공개 미리듣기에서 분리해 분석한 가이드이고, 연두색은 비교용 합성 보컬입니다. 일본어 발음은 한글로 적고 일부 음절과 시작 시점을 보정했습니다.

### Android에서 같은 순간 보기

<p align="center">
  <a href="docs/showcase/android-pitch.png"><img width="32%" src="docs/showcase/android-pitch.png" alt="피치와 볼륨. 음절별로 가이드와 보컬 비교"></a>
  <a href="docs/showcase/android-spectrum.png"><img width="32%" src="docs/showcase/android-spectrum.png" alt="스펙트로그램과 파형. 두 소리의 배음과 세기 비교"></a>
  <a href="docs/showcase/android-combined.png"><img width="32%" src="docs/showcase/android-combined.png" alt="통합 보기. 네 그래프와 녹음 버튼을 한 화면에 표시"></a>
</p>

왼쪽부터 **피치-볼륨**, **스펙트로그램-파형**, **통합**입니다. 발음은 피치선 위에만 표시합니다. [꽉 찬 화면](docs/showcase/android-full.png)에서도 녹음을 바로 시작하거나 멈출 수 있습니다.

### 한 소절을 따라가는 두 화면

<p align="center">
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/desktop.mp4"><img src="docs/showcase/desktop.gif" width="72%" alt="Linux 앱에서 후렴을 따라 세 탭을 거쳐 꽉 찬 화면으로"></a>
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/android.mp4"><img src="docs/showcase/android.gif" width="21%" alt="Android 앱에서 같은 구절을 따라가는 무음 시연"></a>
</p>

<p align="center">
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/desktop.mp4"><b>↓&nbsp;Linux&nbsp;MP4</b></a>　 ·　 <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/android.mp4"><b>↓&nbsp;Android&nbsp;MP4</b></a>
</p>

Linux 앱과 Android 15 에뮬레이터에서 재생 위치를 옮겨 가며 캡처한 화면을 천천히 이어 붙였습니다. 미리보기를 누르면 무음 MP4를 내려받습니다. 원곡은 [すとぷり 공식 뮤직비디오](https://www.youtube.com/watch?v=FmG1Sbb2n0A)에서 감상하세요.

## 첫 녹음

1. **마이크를 켜세요.** [데스크톱](docs/showcase/desktop-start.png)과 [Android](docs/showcase/android-start.png) 모두 빈 자유 연습 화면에서 시작합니다. 모니터로 입력을 확인하고 녹음을 누르세요. 마이크 없이 둘러보려면 **트레이닝 → 합성 예시 열기**를 선택하세요.
2. **한 음절을 다시 불러 보세요.** 곡 불러오기에서 사용 권한이 있는 음원을 열고 발음을 표시하세요. 음절을 누르면 그 위치로 이동합니다. 그래프를 드래그하면 선택한 구간을 반복할 수 있습니다.
3. **두 녹음을 비교하세요.** 레슨 기록에서 같은 대목을 겹쳐 듣고 노트를 남기세요. WAV와 세 가지 그래프 영상으로 저장할 수 있습니다. 영상에서는 발음이 [그래프 아래 자막](docs/showcase/captions.png)으로 이동합니다.

음원 분석과 AI 추론은 기기 안에서 이루어집니다. 녹음과 곡은 자동으로 동기화되지 않으니 앱이나 브라우저 데이터를 지우기 전에 백업하세요.

## 빌드와 검증

<details>
<summary><b>브라우저에서 실행하기</b>　·　Node.js 24</summary>

기본 모델이 저장소에 포함되어 있습니다. 루트에서 아래 명령을 실행하고 [로컬 앱](http://127.0.0.1:1421)을 여세요.

```sh
npm ci
sha256sum --check MODELS.sha256
npm run build
npm start
```

개발 서버는 `npm run dev`로 실행합니다. 웹에서는 **환경 설정 → 오프라인 사용 준비**로 모델과 교재를 보관할 수 있습니다. 로컬 웹과 Linux의 YouTube 가져오기에는 Python 3.10 이상과 인터넷 연결이 필요합니다.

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
