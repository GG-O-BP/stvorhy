# 스토보리 배포 안내

[English](README.md) · [한국어](README.ko.md) · [日本語](README.ja.md)

## 저장소와 결합 빌드

저작권자가 별도로 표시한 경우를 제외하고 스토보리 기여자가 만든 코드와 문서, 아이콘, 자체 합성 시연 자료에는 [MPL 2.0](LICENSE)을 적용합니다. 적용 범위와 원문 고지는 [NOTICE.txt](public/NOTICE.txt)에 있습니다. 이 저장소는 소스 배포용입니다. 앱에서 쓰는 GPL 분석 엔진과 Android 라이브러리는 각각 npm과 Gradle로 가져옵니다.

| 구분 | 적용 조건 |
| --- | --- |
| 자체 작성 파일 | MPL 2.0. 해당 파일을 수정해 배포할 때도 소스와 고지를 제공합니다. |
| 웹에서 브라우저로 전달하는 JS·WASM, Linux 앱, Android 앱 | GPL 구성요소와 결합해 배포할 때에는 프로그램 전체에 [GPLv3](public/licenses/GPL-3)를 적용합니다. 해당 MPL 파일은 MPL 제3.3조에 따라 MPL과 GPLv3 양쪽 조건으로 함께 제공합니다. 원래 고지를 보존하고 수령자가 해당 파일을 어느 쪽으로든 재배포할 수 있게 합니다. |
| 외부 코드, 모델, 글꼴, 악보, 녹음, 영상 | 저작물별 표시와 조건을 유지합니다. [THIRD-PARTY.txt](public/THIRD-PARTY.txt)와 [라이선스 원문](public/licenses/), [VocalSet 출처](public/vocalset/NOTICE.txt)를 확인하세요. |

MPL의 2차 라이선스와의 호환을 막는 별도 선언을 적용하지 않습니다. MPL 전문에 실린 Exhibit B는 선언 양식입니다. GPL 전용 코드에는 MPL로 재배포할 권리를 부여하지 않습니다. [Mozilla의 결합 안내](https://www.mozilla.org/en-US/MPL/2.0/combining-mpl-and-gpl/)와 [MPL 제3조](https://www.mozilla.org/en-US/MPL/2.0/)도 참조하세요.

## 구성요소별 소스 위치

아래 리비전은 프로젝트가 고정한 패키지의 소스 확인을 위한 출발점입니다. 바이너리를 배포할 때는 실제 포함 버전과 빌드 옵션, 원본과의 차이를 확인하세요.

| 구성요소 | 소스와 용도 |
| --- | --- |
| @wrinh/ngan 0.4.0 | [분석 엔진과 JS 바인딩](https://github.com/wrinh/ngan/tree/60bf8b7f02c1eefa33f2cf0b087c47926a1df45e) · GPL-3.0-or-later |
| praat-wasm 6.4.6200 | [Praat과 WASM 빌드](https://github.com/reynoldsnlp/praat.github.io/tree/f2da7c33e1ae99cb134251cbd90b5e5fecf2e4cc) · GPL-3.0-or-later |
| Mediabunny 1.66.8 | [미디어 처리](https://github.com/Vanilagy/mediabunny/tree/4a470008c6ec73c0ae614d7446e84374f78770ac) · MPL-2.0 |
| Android 다운로드 | [youtubedl-android 0.18.1](https://github.com/yausername/youtubedl-android/tree/0.18.1) library 및 common · GPL-3.0 |
| Android의 Python 패키지 | [CPython](https://github.com/python/cpython), [Mutagen](https://github.com/quodlibet/mutagen/tree/release-1.47.0), [GNU Readline 및 History](https://ftp.gnu.org/gnu/readline/), [GDBM](https://ftp.gnu.org/gnu/gdbm/)과 해당 Android 빌드 스크립트 및 패치 확인 |
| 저장소에 포함한 도구 | [yt-dlp Unix zipimport](https://github.com/yt-dlp/yt-dlp/releases/tag/2026.12.12) 및 [EJS 라이선스](public/licenses/yt-dlp-ejs.txt), [Gradle Wrapper](https://github.com/gradle/gradle) |
| 추가 의존성 | [npm 잠금 파일](package-lock.json), [Rust 잠금 파일](Cargo.lock), [Android 의존성](src-tauri/gen/android/app/build.gradle.kts) |

## 실행 파일과 웹 앱을 외부에 배포할 때

1. 배포본에 해당하는 커밋과 빌드에 실제 사용한 의존성 버전을 기록합니다. [빌드 절차](README.ko.md#빌드와-검증), 설정, 패치, 원본 소스, 빌드·설치에 필요한 스크립트를 보존합니다.
2. 배포본의 내용물을 확인합니다. 웹과 Linux에는 두 분석 엔진과 JS 바인딩이 들어갑니다. Android는 APK 안의 Python 압축 파일과 네이티브 라이브러리까지 확인합니다. 사용하지 않는 선택 모듈도 동봉했다면 재배포 조건을 적용합니다.
3. 온라인 배포에서는 [GPLv3 제6조 (d)](https://opensource.org/license/gpl-3.0)에 따라 바이너리 옆에 해당 버전의 완전한 대응 소스를 추가 비용 없이 내려받는 경로를 명시합니다. 다른 서버에 두는 경우에도 같은 수준의 접근성을 유지합니다. MPL 제3.2조에 따른 소스 접근 방법과 제3자 저작권 표시, 변경 사항 및 적용되는 경우 설치 정보도 제공합니다.
4. 안내 문서는 패키지 목록에 명시한 파일과 `docs/coach`, `docs/practice`, `docs/quality`, `docs/showcase`의 시연 이미지·영상만 포함합니다. 이 네 폴더와 소스·테스트·도구·공개 자산 폴더에는 개인 자료를 넣지 마세요. [범위 검사](tests/package_scope.py)를 실행하고 최종 파일 목록도 확인하세요.
5. 일본어 가창용 HTML은 [오프라인 안내서 생성·검사](tests/README.md#오프라인-사용-안내서) 후 `--training-guide`로 지정한 파일만 넣습니다. 수강생 자료와 개인 연습 기록을 넣지 마세요. 가사 인용은 그룹의 녹음과 선율을 포함하지 않으며 [곡별 작사·인용 출처](docs/next-tools.ko.md#스토푸리-오리지널-연습곡-12곡)를 유지합니다. 외부에 공개하기 전에는 인용 부분과 독음·뜻의 사용 범위를 별도로 확인하세요.
6. [패키징 도구](tools/package.py)는 앱 자체의 소스와 웹 파일을 묶습니다. 생성된 Source ZIP과 이 문서의 링크만으로 외부 엔진의 완전한 대응 소스 제공을 갈음할 수 없습니다. 별도 소스 묶음과 다시 빌드하는 절차를 확인한 뒤 실행 파일을 공개하세요. 서명용 개인 키와 수강생 데이터는 소스 묶음에 넣지 않습니다.

## 모델과 수업 자료

- README의 [스크린샷과 무음 영상](docs/showcase/)에는 곡 보관함에 저장한 すとぷり의 [「スキスキ星人」](https://www.youtube.com/watch?v=81f_GjSAT2w)을 사용했습니다. 작사·작곡은 ナユタン星人입니다. 가이드의 음정과 강약을 바꿔 가상 마이크로 녹음하고 성도 추정에는 합성 모음을 사용했습니다. 앱에서 내보낸 WebM 영상은 공개용으로 오디오 트랙을 제거한 뒤 MP4로 변환했습니다. 원곡 음원, 뮤직비디오와 수강생 녹음은 포함하지 않았습니다. 곡과 가사에 대한 권리는 각 권리자에게 있습니다.
- 일본어 트레이너의 [연습곡 12곡](docs/next-tools.ko.md#스토푸리-오리지널-연습곡-12곡)은 すとぷり 그룹 오리지널에서 발음 연습용으로 짧게 인용했습니다. [작사자와 인용 출처](public/THIRD-PARTY.txt)를 표시합니다. 연습용 건반 패턴은 따로 만들었습니다. 외부 배포 전에는 각 가사 발췌와 독음·번역의 이용 조건을 별도로 확인하세요.
- Tauri 앱에 포함한 [Neri Ultra v5](public/licenses/neri-ultra-v5.txt)는 비상업용 CC BY-NC-SA 4.0이며 원래 Apache 2.0 구성요소의 고지를 함께 보존합니다. [변환 도구](tools/separation-models.py)는 원본과 재구성한 가중치의 SHA-256을 검증합니다. 웹과 소스 ZIP에서 이 가중치를 제외합니다.
- 선택 설치하는 [Stem Fission](https://github.com/facebookresearch/stem-fission)과 [가중치](https://huggingface.co/facebook/stem-fission)는 배포 파일에 포함하지 않습니다. 별도 배포하는 경우 원본 MIT 고지와 LICENSE_PupuM2D를 보존하세요.
- [Gabox Karaoke HY](https://huggingface.co/GaboxR67/Mel_Band_Roformer_Karaoke_Inst_HY)와 [gilliaan DeEffect](https://huggingface.co/gilliaan/Stem-Separation-Models/tree/main/DeEffect/BandSplitRoformer) 가중치는 선택 설치하며 배포 파일에는 포함하지 않습니다.
- [M0TET과 VESPA](docs/ensemble-models.md)의 선택형 비상업용 가중치는 포함하지 않습니다. 외부 모델을 추가할 때는 해당 가중치의 조건을 별도로 검토하세요.
- CC BY 녹음은 출처와 변경 내역을 보존합니다. 프랑스어 낭독과 노래 발췌본은 각각 CC BY-SA 4.0과 3.0으로 유지합니다. 음원과 영상을 새롭게 결합할 때는 해당 개작 조건을 확인하세요. 미국 해군 교육 영상에 표시된 [미국 내 퍼블릭 도메인](https://commons.wikimedia.org/wiki/File:Vocal_Warm-Up_-_United_States_Navy_Band.webm)의 적용 범위는 배포 지역에 따라 확인하세요.

## 2026-12-23 후속 검사

[실제 잠금 버전과 호환 조건](docs/verified-20261223.csv), [검사 기록](docs/engine-followup-20261223.md)과 [고지](public/THIRD-PARTY.txt)를 확인합니다. 웹 번들의 PFFFT와 ONNX Runtime 모듈은 앱과 워커가 같은 출처에서 불러옵니다. `dist/assets`와 `dist/runtime`을 함께 유지하고 `node tests/bundle_assets.mjs`로 중복과 누락을 확인합니다. `sha256sum -c MODELS.sha256`로 원본 파일을 검증합니다. FFmpeg와 비교용 SCNet 가중치, 선택 모델 환경, 실험용 정밀도 변환본과 에뮬레이터용 키는 배포 대상에서 제외합니다.

## 2026-12-21과 12-23 추가 구성요소

[12월 21일 기록](docs/engine-upgrade-20261221.md), [12월 23일 변경 및 검증](docs/engine-upgrade-20261223.md), [버전 대장](docs/versions-20261223.csv)과 [고지](public/THIRD-PARTY.txt)를 함께 제공한다. [Rubber Band 원본](https://breakfastquay.com/rubberband/license.html)은 GPL 2 이상을 허용한다. [rubberband-wasm](https://github.com/Daninet/rubberband-wasm)의 npm 메타데이터는 GPLv2로 표기되어 있다. 결합 바이너리를 외부 배포하기 전 래퍼의 GPLv3 호환 여부와 해당 버전의 대응 소스 제공 범위를 확인한다. Verovio는 LGPL 3.0이며 패키지를 교체하고 다시 빌드할 수 있도록 소스와 빌드 절차를 제공한다.

기본 빌드에는 선택 모델을 넣지 않는다. 배포 전 `public/runtime/engines`와 `dist/runtime/engines`에 남아 있는 개인용·비상업용 체크포인트를 확인한다. 별도 설치한 모델 코드는 각 프로젝트의 라이선스와 고지 의무를 따른다. Android 패키지의 Oboe, ONNX Runtime Android, XNNPACK과 추가 라이선스 파일도 확인한다.

`tools/package.py`는 NanoMaestro RT·GAME·ZIPA NS·SongFormer·GTSinger가 포함된 웹 빌드를 감지하면 기존 ZIP을 덮어쓰기 전에 중단한다. 허용된 개인 연구용 사본만 `--local-research`와 별도 출력 폴더로 보관한다. 외부 배포 시에는 해당 모델을 제외하고 다시 빌드한다.
