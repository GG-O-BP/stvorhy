# 0.1.6에서 수업 기능을 고른 근거와 확인 방법

2026년 12월 15일 기준 · [사례별 체크리스트](reference-audit.md) · [기존 가창·발음 모델 비교](open-source.md) · [시각 설계와 초기 검증](coach-methods.md)

선정 기준은 수업 중 대기 시간, 같은 원음으로 결과를 다시 만들 수 있는지, 한국어·가창 조건에서 생기는 오차, 배포 조건, 경계 편집 가능성이다. 선행 연구를 참고한 구현과 실제로 포함한 모델을 구별했다. 모든 최신 논문을 빠짐없이 조사했다거나 실제 수강생에게 가장 좋은 방법이 입증됐다는 뜻은 아니다.

## 박과 구간을 직접 고칠 수 있는 곡 지도

[SheetSage-MSA 연구](https://arxiv.org/abs/2610.26253)는 음향과 가사의 구간 단서를 함께 검토할 근거가 됐다. [Beat This! Live](https://arxiv.org/abs/2611.34277)의 온라인 예측은 미래 소리를 볼 수 없는 라이브 입력에 적합한 후보였다. 반주 파일은 이미 전체가 있어 전후 맥락을 쓸 수 있고, 큰 언어 모델 없이 기기에서 처리할 수 있는 [Beat This!](https://github.com/CPJKU/beat_this)와 [LinkSeg](https://github.com/morgan76/LinkSeg)를 적용했다. 가사 경계와 음향 경계는 별도의 제안으로 남겨 교사가 고른다.

- [구조 워커](../src/audio/structure.worker.ts)는 22,050Hz 모노와 희소 멜 필터를 사용한다. 50Hz 특징을 최대 1,500프레임씩 읽고 1,200프레임 단위로 결과를 취한다. 박이 8개 미만이면 직접 정한 BPM으로 다시 시작할 수 있다.
- [LinkSeg 웹 변환](https://github.com/elicwhite/LinkSeg-web/tree/694d27356082712dc82a3e06dbf9c7d543c9e399)은 학습된 7개 클래스 모델과 멜 뱅크를 제공한다. 박 위치를 기준으로 최대 500개씩 관찰하고 중앙 300개씩 잇는다. 1,800개가 넘는 그리드는 절반씩 줄인다. 긴 곡의 먼 반복과 짧은 전환이 누락될 수 있다.
- [구절 분할](../src/audio/structure.ts)은 가사 문장부호, 교사가 넣은 숨, 유성음이 끊긴 길이를 본다. 숨을 실제로 들이쉬었다고 추정하지 않는다. 제안 이름과 경계·여유를 고쳐 저장한다. 저장하지 않은 변경은 화면을 닫으면 사라질 수 있다.

### 구조 모델 비교 실험

[고정 리비전의 세 파일](https://huggingface.co/nilsbc/beat-this-onnx/tree/0d66b58ee1b3b42ec5e82334949626295f3ed82b)에서 30초짜리 합성 4박 음형을 속도별로 검사했다. 각 칸은 **기준 박을 70ms 이내에서 찾은 수 / 반환한 후보 수**다. 정답 수는 두 번째 열에 별도 표기한다. 측정용 파이썬은 로짓 0 이상, 후보 간격 최소 6프레임을 사용한다. 배포용 워커의 후처리와 실음원 성능은 별도로 봐야 한다.

| BPM | 기준 박 수 | small0 | final0 | 배포 final0 INT8 |
|---:|---:|---:|---:|---:|
| 76 | 37 | 24 / 24 | 33 / 38 | 32 / 36 |
| 107 | 52 | 39 / 59 | 46 / 54 | 47 / 55 |
| 149 | 72 | 41 / 41 | 61 / 61 | 59 / 59 |
| 180 | 87 | 43 / 44 | 71 / 73 | 71 / 73 |
| 합계 | 248 | 147 / 168 | 211 / 226 | 209 / 223 |

final0의 행렬 상수 가중치를 채널별 INT8로 양자화해 83,162,700바이트에서 23,905,595바이트로 줄였다. 적중 두 개를 잃은 대신 원본보다 약 71% 작아졌다. 작은 버전은 빠른 박에서 누락이 많았다. 합성 표본에 맞춰 고른 결과라 독립 평가로 볼 수 없다.

[웹 포트의 시연 음원](https://github.com/elicwhite/LinkSeg-web/tree/694d27356082712dc82a3e06dbf9c7d543c9e399/docs/sample)은 약 149.5초이며 앱과 압축본에 넣지 않았다. [브라우저 검사](../tests/structure.py)에서 375박, 첫 박 후보 107개, 중앙 간격 기준 187 BPM과 인트로·벌스·후렴·간주·벌스·후렴·아웃트로가 제안됐다. 구절 이름 변경, 여러 번 저장해도 중복되지 않는지, 다시 연 범위를 확인했다. 정답 경계가 없어 이 수치를 정확도로 사용하지 않는다.

[재생성 도구](../tools/convert-structure.py)의 첫 인자는 beat_this_final0.onnx, logmel.onnx가 있는 폴더다. beat_this_small0.onnx도 두면 위 실험을 수행한다. 둘째는 위 LinkSeg 웹 저장소의 고정 리비전이다. 결과 파일 세 개를 [배포 해시](../MODELS.sha256)와 대조한다.

```sh
uv run --no-project --with onnx==1.23.2 --with onnxruntime==1.32.0 --with numpy==2.5.5 --with scipy==1.18.1 python tools/convert-structure.py /path/to/beat /path/to/LinkSeg-web /tmp/stvorhy-models
```

## 음색과 음표를 가르치는 데 사용한 방법

| 사례와 연구 | 적용한 동작과 제한 |
|---|---|
| [이중 발성의 조음 합성](https://arxiv.org/abs/2606.04943) · [역합성으로 위상과 주파수 추적](https://arxiv.org/abs/2610.03058) · [diSpeech](https://github.com/Orange-OpenSource/diSpeech/blob/master/tdklatt.py) | 합성 실험은 소스의 위상을 적분하고 F1·F2 봉우리와 고정 상단 공명, 감쇠를 조합해 배음 진폭을 연속 보간한다. 160Hz에서 F1만 300·700·1,000Hz로 바꿔 기본 주파수 차가 1Hz 미만인지 확인했다. 단순화한 대비용 음원이며 특정 가수의 복제, 생리 추정 또는 논문의 모델 재현이 아니다. |
| [장식음의 능동 주석](https://lirias.kuleuven.be/4393179) · [허밍에서 음표 단위 선율 분석](https://link.springer.com/article/10.1186/s13636-026-00482-1) | [표현 후보](../src/coach/acoustics.ts)는 약 0.19초의 가창 곡선과 약 0.7초의 주기 성분을 구별한다. 5Hz 진동 꼬리를 굴림으로 중복 표시하던 오류를 수정했다. 도약과 장식음의 의도는 청취로 판단한다. |
| [WebRTC AEC3의 지연 탐색](https://webrtc.googlesource.com/src/+/refs/heads/main/modules/audio_processing/aec3/matched_filter.cc) | 저장된 가이드·반주와 입력의 짧은 창 7개에서 정규화 상관의 고유한 봉우리가 비슷한 지연으로 3번 이상 나타날 때만 경고한다. 30ms 지연 사본, 독립 잡음, 단일 지속음을 구별했다. 실내 반사와 동시 가창의 영향을 실제로 검증해야 한다. 원음에서 신호를 지우지 않는다. |
| [상관을 반영한 교차 페이드](https://www.dafx.de/paper-archive/2016/dafxpapers/16-DAFx-16_paper_07-PN.pdf) | [테이크 편집](../src/coach/comp.ts)은 원본 ID와 시간만 편집하고 출력할 때 접합부 상관을 반영한다. 잘라 이은 WAV는 연습 성적과 분리한다. [더블링](../src/coach/Double.tsx)은 믹서의 지연 보정을 빼고 원래 시각의 두 트랙을 좌·우로 재생한다. |
| [Praat TextGrid 형식](https://uvafon.hum.uva.nl/praat/manual/TextGrid_file_formats.html) · [praatIO](https://github.com/timmahrt/praatIO/tree/9043a52cb9f1cd5a4c9a92e7711d848c85dbb77c) | [주석](../src/coach/textgrid.ts)은 구간·지점 층과 따옴표를 구분하고 긴 형식과 짧은 형식, UTF-8·16을 다룬다. 직접 내보낸 파일을 Praat 파서로 다시 읽어 0.623초의 한글과 따옴표를 확인했다. |
| [시창 생성 공개 구현](https://github.com/kissishka/ear-training/blob/90f882e8d0c7d311a670b7bac27394bcec0acfb1/src/music/melodyGenerator.ts) · [Cantus 연구](https://aclanthology.org/2026.aacl-long.83/) · [음정 기억 단서](https://github.com/nealmcb/musical-interval-song-examples) | 학습된 생성기 대신 [조성·도약 제한과 종료음 조건](../src/coach/sight.ts)을 적용해 성부·조표·박자·난도 4,992조합을 확인했다. 같은 번호로 재현할 수 있다. 난도 서열이 실제 학습자의 체감과 일치하는지는 별도 평가 대상이다. |
| [음역과 테시투라](https://doi.org/10.1016/j.jvoice.2021.06.019) | [곡 추천](../src/coach/repertoire.ts)은 선택한 편한 음역에 들어오는 비율과 가장 오래 벗어나는 구절을 함께 본다. 저장한 음형은 시작음의 절대값 대신 상대 간격과 진입 간격으로 찾는다. |
| [Tambura 공개 DSP](https://github.com/olilarkin/Tambura/blob/7cc50969b453fa515077ae3a71daa11bf6d64df7/Tambura.dsp) · [DAFx의 탄푸라 연구](https://www.sandormehes.com/dafx16.html) | [직접 구현한 지속음](../src/coach/drone.ts)은 4개 줄에 분수 지연, 저역 통과, 비선형 접촉을 적용한다. 단독 현 6개를 시험했다. 음계와 박 묶음은 입문 예시이며 전통의 세부 장식과 음률을 포괄하지 않는다. |
| [공유 건반 구현](https://github.com/dimamik/live_piano/tree/49dd9e58e39c0edbd2a0ff9fd8acfda546deff7e) | [원격 건반](../src/coach/keys.ts)은 초대·응답 코드를 직접 교환한다. 중계 서버 설정은 없다. 건반·세기 2바이트, 사전에 정한 신호와 BPM 3바이트, 내장 연습의 제안·수락과 번호·시작음·BPM 4바이트를 지원한다. [교대 수업](../src/coach/LiveClass.tsx)은 양쪽에서 수락을 확인하고 각자의 오디오 시계로 두 박, 시범, 두 박, 반주를 재생한다. 통신 지연과 기기별 조율 차이는 남는다. 채널이 닫히면 연주를 해제한다. 연결 가능한 네트워크가 필요하다. |

## 교재 출처와 수업 검증 범위

- [VocalSet](https://zenodo.org/records/1193957)은 가수 5명의 13쌍, 26개 음색 예시를 제공한다. 강사 개인 시범과 데이터셋 녹음을 구분한다.
- [FLEURS](https://huggingface.co/datasets/google/fleurs/tree/70bb2e84b976b7e960aa89f1c648e09c59f894dd)는 [논문](https://arxiv.org/abs/2205.12446)과 [파일별 출처](../public/licenses/FLEURS.txt)에 따라 8개 언어의 낭독을 사용했다. 한국어 풀이와 광의 IPA는 이번 교재용 초안이다. 느린 재생과 강사가 실제로 천천히 읽은 개인 자료를 따로 선택한다. [취리히 음성 자료](https://zhcorpus.org/v1/doc/Terms.pdf)는 용도와 재배포 제약 때문에 포함하지 않았다.
- [United States Navy Band의 Vocal Warm-Up](https://www.youtube.com/watch?v=t4IBN2ABsHY)에서 Robert Kurth가 피아노를 치며 영어로 시범을 보인다. [Wikimedia Commons의 원본과 이용 표시](https://commons.wikimedia.org/wiki/File:Vocal_Warm-Up_-_United_States_Navy_Band.webm)를 확인하고 640×360, 초당 24장으로 줄였다. Opus 음성 스트림을 그대로 옮겼다. [출처와 변경 기록](../public/THIRD-PARTY.txt)과 [배포 해시](../MODELS.sha256)를 확인할 수 있다. 제휴나 인증을 뜻하지 않는다.
- [영상 수업](../src/coach/WorkshopFilm.tsx)은 영상을 아홉 대목 또는 전체로 열 수 있다. 같은 사람이 영어 단어를 말하고 첫 모음을 노래하는 부분을 261.1초부터 267.05초, 267.05초부터 282.8초로 나눴다. 발음 표기는 미국 영어의 광의 전사다. [코스 검사](../tests/workshop.py)는 구간 반복, [발음 검사](../tests/courses.py)는 범위 끝 정지와 다른 구간 열기를 실행한다.
- 실습 과정, 평가 기준, 합성 시범은 앱의 자체 구성이다. 특정 기관 인증 교재, 상용 강의 영상, 개인별 합격 판정은 제공하지 않는다. 전용 성문·압력 계측기의 수치를 마이크에서 추정하지 않는다.

## 반주가 가창 속도를 따라갈 때

[추종기](../src/coach/follow.ts)는 재생 위치 부근의 음높이를 32ms 간격으로 비교한다. 서로 다른 음의 시작 사이에서만 속도를 갱신한다. 모음이 이어지거나 입력 신뢰도가 낮을 때 박자를 새로 추측하지 않는다. 가이드와 반주에 같은 시간 이동을 적용한다. [합성 선율 검사](../tests/follow.test.ts)는 0.86배, 1배, 1.15배 가창과 입력이 없는 조건에서 출력 길이, 두 트랙의 비율과 가사 위치를 확인한다.

[공개 가창 진단](../tests/singer-follow.ts)에는 VocalSet의 네 가수가 부른 음계와 아르페지오 16개를 사용했다. 각 음원에서 추출한 음높이 궤적을 원래 재생 위치의 56%까지 0.87배로 읽다가 1.09배로 바꾸고, 다음 조건에서는 1.13배에서 0.91배로 바꿨다. 첫 0.5초 뒤의 유성 프레임에서 원래 곡 위치와의 절대 차이를 평균했다. 각 조건의 평균 한 개를 표본으로 썼다.

| 32회 위치 오차 | 평균 | 중앙값 | 가장 큰 회차 평균 |
| --- | ---: | ---: | ---: |
| 고정 속도 | 443.5ms | 431.0ms | 732.4ms |
| 추종 | 85.7ms | 81.3ms | 129.1ms |

같은 녹음에서 기준과 입력을 만들었으며 32회 모두 고정 속도보다 오차가 작았다. 다른 사람이 부를 때의 차이, 방의 잔향, 입출력 지연과 발음 차이의 영향은 남아 있다. 이 수치를 실제 마이크에서 소리가 나오기까지 걸리는 지연으로 해석할 수 없다.

## 실제 화면에서 확인한 차이

[세 시안과 선택 근거](coach-methods.md)에 따라 노래 중에는 다음 음과 현재 위치를 한 곳에서 읽고 복습할 때는 같은 시간을 세로로 맞춰 비교한다. 새 기능은 기존 연습 메뉴와 선택한 구절 안에서 연다. 시범과 가창 차례는 텍스트와 재생 커서를 함께 사용한다.

| 수업 동작 | 이번 확인 |
| --- | --- |
| 두 사람의 화음 | [이전](coach/0.1.6/duo-before.png)에는 주파수 숫자만 있고 선이 보이지 않았다. 35ms 간격의 실시간 측정과 16ms 간격의 분석에 서로 다른 연결 기준을 적용했다. [수정 후](coach/0.1.6/duo.png) 두 가상 입력의 A3·E4가 같은 축에서 이어진다. |
| 가수 시범과 내 연습 | [이전](coach/0.1.6/course-before.png)의 긴 둥근 조작부를 [한 줄 재생기](coach/0.1.6/course.png)로 바꿨다. 재생과 구간 탐색, 시간, 기기별 추가 설정을 구분했다. [영어 시범](coach/0.1.6/film.png)에서는 선택한 대목의 길이와 반복 여부가 보인다. |
| 교대 연습 | [88건반](coach/0.1.6/keys.png)으로 직접 눌러 음형을 만든다. [교대 화면](coach/0.1.6/live-class.png)에서 두 기기가 합의한 음형의 다음 음과 시범·응답을 확인한다. 거절과 중지를 지원한다. |
| 곡과 악보 | [곡 구조](coach/0.1.6/structure.png)에서 제안과 수정본을 구별한다. [연습용 PDF](coach/0.1.6/paper.png)에 위치와 필기를 연결하고 [시창](coach/0.1.6/sight.png) 중에 현재 음표를 찾는다. |
| 분석과 재녹음 | [낭독](coach/0.1.6/reading.png)과 [합성 음색](coach/0.1.6/synthesis.png)에서 비교 대상을 고른다. [다층 주석](coach/0.1.6/annotation.png)을 수정하고 [부분 편집](coach/0.1.6/comp.png)에서 원본을 보존한 채 WAV를 만든다. |

화면 예시에는 공개 교재와 시험 입력만 사용했다. 교실 녹음을 사용하지 않았다. 테스트에 쓰인 선택 합창 분리 모델은 실행 묶음에 포함하지 않았다.

### 오프라인과 연결

- 0.1.6의 웹 설치 용량은 약 310 MB다. [설정](../src/offline.ts)은 이미 설치 대기 중인 버전을 즉시 확인한다. 기존 탭이 열려 있는 동안 오디오와 이전 캐시를 유지한다. 실제 브라우저에서 두 버전의 캐시와 설정 재진입, 네트워크 차단 뒤 재실행, 음원 끝으로 이동, 시범 영상 재생을 세 번 확인했다.
- 시범 음원이 6.86초인데도 배포 서버에서 탐색 가능 범위가 0초로 표시됐다. [웹 서버](../tools/server.mjs)와 [오프라인 캐시](../tools/service-worker.js)에 같은 [바이트 범위 처리](../tools/byte-range.mjs)를 적용했다. 파일 끝과 유효하지 않은 위치를 구별한다.
- [입력 장치 시험](../tests/instruments.py)에서 가상 건반의 동시 누름과 해제, 동일한 장치 그룹 거부, 둘째 입력 권한 실패 시 첫 입력 해제, 분리된 220·440 Hz의 검출, 한쪽 장치 종료 후 전체 해제를 확인했다.

## 0.1.6 배포본 확인

2026년 12월 15일에 아래 조건으로 시험했다. [재현 절차](../tests/README.md)와 [사례별 구현과 미확인 범위](reference-audit.md)를 함께 본다. 검사 개수는 모든 기능이 들어갔는지에 대한 점수가 아니다.

| 대상 | 결과 |
| --- | --- |
| 코드와 배포 자산 | TypeScript 검사, 정적 빌드, Node 검사 68개가 통과했다. Rust 테스트 대상은 빌드됐고 Rust 단위 테스트는 0개다. 모델과 교재 해시 25개를 대조했다. |
| 브라우저 | 같은 배포 빌드에서 사용 흐름 19종, 별도의 가상 장치 시험과 오프라인 시험까지 21종을 통과했다. 영상과 음성 입력은 시험용이며 WebRTC는 같은 컴퓨터의 서로 다른 브라우저 컨텍스트 두 개다. |
| 화면 | 320×640, 370×580, 390×844, 844×390, 834×1112, 1280×720, 1380×910에서 일반·전문가 화면을 확인했다. [320px 화면](coach/0.1.6/narrow.png), [훈련 선택](coach/0.1.6/mobile-training.png), [녹음 도중](coach/0.1.6/recording.png), [이전 녹음과 비교](coach/0.1.6/mobile-compare.png)를 원본으로 검토했다. 병렬 실행 때 짧은 구간의 자동 정지가 촬영을 앞선 사례가 있었다. 독립 재실행에서 대표 두 크기 각각 26개 상태와 메뉴 전환, 모션 감소 설정을 확인했다. |
| Linux | [x86-64 실행 화면](coach/0.1.6/linux.png)과 0.1.6 amd64 deb를 만들었다. 격리한 설정과 가상 디스플레이로 실행했다. |
| Android | 로컬 시험 키로 두 APK를 서명했다. 앱 버전과 권한, 화면 코드와 워커·모델·교재·수업 영상, 압축 해제용 생성자 13개를 대조했다. API 36, 720×1600, 280dpi에서 네트워크를 끄고 x86_64 앱의 [가수 시범](coach/0.1.6/qa-android4.png)과 [영상 수업](coach/0.1.6/android-film.png)을 재생했다. [ARM64 앱](coach/0.1.6/android-arm.png)은 같은 에뮬레이터의 ARM 변환 환경에서 앱을 열고 버전과 ABI를 확인했다. |

Android에서 [제스처 방식](coach/0.1.6/qa-android.png)의 WebView 하단은 1558px, 녹음 버튼 하단은 1546px이었다. [버튼 3개 방식](coach/0.1.6/android-three.png)은 각각 1516px와 1504px였다. 두 환경 모두 녹음 버튼과 앱 하단 사이에 12px가 남았다.

실제 ARM 휴대폰과 개별 WebView의 코덱, 물리 MIDI·마이크·블루투스 장치, 교실 연결 상태, 여러 시간 연속 수업, 별도 가창자의 자유로운 템포, 강사 피드백의 교육 효과는 이 시험으로 검증하지 않았다.
