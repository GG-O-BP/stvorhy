# 수업 자료와 기기 검증

2026년 12월 15일 · Stvorhy 0.1.7 · [제품별 체크리스트](reference-audit.md) · [원문과 강사 사례](vocal-benchmark.md) · [음향 모델과 이전 비교](source-methods-20261215.md) · [검사 재현](../tests/README.md)

이 문서는 0.1.7 당시의 결과다. 이후 Linux 설치본의 통신과 외부 건반, Android MIDI 및 오프라인 업데이트는 [0.1.8의 검증 기록](native-lesson.md)을 본다.

## 무엇이 달라졌나

| 수업 동작 | 직접 확인하는 방법 | 경계 |
| --- | --- | --- |
| 강사 시범을 보고 한 가지 차이를 기록 | 오늘 → 시범과 확인 문제에서 입술 떨기를 선택한다. 원문과 내장 시범을 구별하고 답을 확인한 다음 관찰과 책갈피를 남긴다. | 주제 8개와 확인 문제는 앱에서 만들었다. 개념 이해와 가창 성적은 별개다. |
| 같은 시구를 말하고 노래하기 | 구간·반복 → 가곡의 말과 노래에서 낭독과 연주를 차례로 듣는다. 악보 음절을 누르면 기준음이 들린다. 첫 구절과 반주 또는 전체 악보를 연다. | 전문 강사 자료는 원문 링크다. 내장 음성에는 별도의 낭독자와 성악가가 참여했다. |
| 여러 사람에게 시범 보이기 | 과제·레슨 → 실시간 그룹 수업에서 강사가 학생별 초대와 응답을 교환한다. 학생이 준비한 뒤 시작한다. | 강사만 시범을 송출한다. 학생은 서로를 볼 수 없고 소리를 전송하지 않는다. 실시간 합창을 믹싱하는 기능은 없다. |

### 발성 교재

[Estill Exercises](https://estillvoice.com/estill-exercises-app/)의 짧은 시범, 확인 문제와 진행 기록을 기준으로 삼았다. [Trish Delaney-Brown의 입문 수업](https://www.youtube.com/watch?v=Na30brdz7ag)은 Estill Voice International이 공개한 자료다. Aaron Matthew Lim의 [입술 떨기](https://www.youtube.com/watch?v=dg6u4eqNojc)와 [사이렌](https://www.youtube.com/watch?v=qI4cNNW7zJk)은 Intune Music의 2020년 공개 영상이다. [자격 발표](https://estillvoice.com/2025/10/alimemci/)는 2025년이다. 이 시점을 앱 안에도 표시한다.

[시범과 확인 문제](../src/coach/Study.tsx)는 사용자가 원문을 열 때만 외부로 이동한다. 브라우저는 고정된 URL을 새 탭에서 열고 Tauri는 브라우저에서 쓸 주소를 제공한다. 인터넷이 없어도 [별도로 내장한 Robert Kurth의 워밍업](https://commons.wikimedia.org/wiki/File:Vocal_Warm-Up_-_United_States_Navy_Band.webm), 확인 문제와 음형 연습을 이용할 수 있다. 인증 강의의 유료 자료를 배포하거나 자격을 부여하지 않는다.

### 독일어와 프랑스어

[Diction Police의 예술가곡](https://www.dictionpolice.com/Browse/Genre/ArtSong)에서 원문·발음·노래를 분리해 듣는 방법을 참조했다. 독일어는 [Anna의 Schubert 발음 수업](https://www.youtube.com/watch?v=-BX6Bk8pW8U), 프랑스어는 [SingersBabel의 같은 시 안내](https://www.youtube.com/watch?v=oAd4dsve1g4)에 연결했다. 프랑스어 발음 안내는 포레의 곡을 다루며 내장 연주와 악보는 드뷔시 판이다.

| 작품 | 내장 낭독 | 내장 연주 | 첫 구절의 악보 |
| --- | --- | --- | --- |
| Goethe · Schubert, Erlkönig | [Gesine, LibriVox](https://commons.wikimedia.org/wiki/File:LibriVox_-_Goethe_Der_Erlk%C3%B6nig.ogg) | [Ernestine Schumann-Heink, 1913](https://commons.wikimedia.org/wiki/File:Schubert_-_Schumann-Heink_-_Erlk%C3%B6nig.ogg) | 15–19마디, 성악부 9음 |
| Verlaine · Debussy, Il pleure dans mon cœur | [Laura Dussard, Thalie Envolée](https://commons.wikimedia.org/wiki/File:Paul_Verlaine_-_Il_pleure_dans_mon_c%C5%93ur_-_Thalie_Envol%C3%A9e.wav) | [Xiaobo Su와 Giorgi Latsabidze, 2010](https://commons.wikimedia.org/wiki/File:Giorgi_Latsabidze_Ariettes_Oubli%C3%A9es2.ogg) | 4–7마디, 성악부 6음 |

발췌한 네 음원에는 앞뒤 여유를 두고 음량·형식을 조정했다. 첫 소절의 경계는 근사값이다. [저작자·발췌 범위와 이용 조건](../public/THIRD-PARTY.txt)을 따르며 프랑스어 발췌본은 각각 CC BY-SA 4.0과 3.0이다. [OpenScore Lieder](https://github.com/OpenScore/Lieder/tree/38c5db510224d9facdc4b08d741fc788cfb58ea8)의 CC0 MusicXML 두 편은 원본을 그대로 넣었다. [첫 구절 선택](../src/coach/poems.ts)에서 앞마디의 쉼과 성악부가 끝나는 시점까지의 피아노를 보존한다. 실제 연주에서 기악 소리를 목소리로 오인하지 않도록 [악보 렌더러](../src/coach/score.ts)로 연습 기준을 분리했다. IPA는 표준 발음을 참고한 수업 예시다. 원어민 성악 코치의 직접 감수는 아직 없다.

### 실시간 그룹 수업

[The Sing Space의 Vocal Gym](https://thesingspace.com/10-day-vocal-gym-challenge)에서 강사가 시범을 보이고 참여자가 각자 연습하며 나중에 다시 보는 수업을 참고했다. [WebRTC 샘플](https://github.com/webrtc/samples/blob/6bd116932df29815b39ebcbba3415366a6202662/src/content/peerconnection/multiple/js/main.js)의 복수 연결 방식을 대조했다. 강사와 각 학생의 연결을 분리하고 [단방향 트랜시버](https://developer.mozilla.org/en-US/docs/Web/API/RTCPeerConnection/addTransceiver)를 예약한다. 강사가 송출을 누르면 [replaceTrack](https://developer.mozilla.org/en-US/docs/Web/API/RTCRtpSender/replaceTrack)으로 그때 입장한 학생에게만 트랙을 전달한다. 중지와 시작을 순서대로 처리하고 미디어 교체가 실패한 좌석의 연결을 닫는다.

[IRCAM sync의 클라이언트 코드](https://github.com/ircam-ismm/sync/blob/45ef35072dfcc5bc006742b695c2d2d1165d5e11/src/client/index.js)에서 짧은 왕복 구간과 두 시계의 중점 비교를 살폈다. [수업 코드](../src/coach/classLink.ts)는 최근 10개 이하, 14초 안의 표본 가운데 왕복 시간이 가장 짧은 표본을 사용한다. 음형과 시작 시각을 주고받아 각자 기기에서 소리를 예약한다. 늦게 도착한 지시는 건너뛴다. 장치 사이의 실제 음향 지연까지 일치한다는 보장은 없다.

- [강사석](coach/0.1.7/group-host.png)에서는 질문을 보낸 좌석과 송출 상태가 같이 보인다. [학생 화면](coach/0.1.7/group-view.png)의 소리는 학생이 직접 켠다. 녹색 화면은 Chrome의 가상 시험 카메라다.
- [이전 320px 화면](coach/0.1.7/group-guide-before.png)에서는 포인터를 버튼 위에 놓으면 중지 문자가 배경에 묻혔다. [수정 화면](coach/0.1.7/group-guide.png)은 중지를 진한 적색으로 유지하고 수강석과 연결 상태를 구분한다.
- [기호만 보이던 화면](coach/0.1.7/art-0-before.png)에서 [원문과 IPA를 수직으로 맞춘 화면](coach/0.1.7/art-0.png)으로 바꿨다. [데스크톱](coach/0.1.7/art-1.png)에서는 음절과 첫 구절 재생 동작이 한 화면에 보인다. [별도 줄에 떨어지던 링크 아이콘](coach/0.1.7/study-before.png)도 [링크 옆](coach/0.1.7/study.png)으로 옮겼다.

[브라우저 검사](../tests/classroom.py)에서 강사 1명과 학생 2명이 입장했다. 송출 전에는 강사 트랙을 전송하지 않았다. 송출 뒤에는 학생 양쪽의 수신 통계에 오디오·영상 바이트가 모두 잡혔다. 학생 측 미디어 요청과 송신 트랙은 0건이었다. 준비·개별 중지·전체 중지·연결 해제와 녹화 후 재시작·재생·파일 저장·삭제까지 검사했다. 이 조건은 한 컴퓨터의 세 브라우저 컨텍스트다. 연결 주소가 포함된 코드는 수업 상대와 직접 교환해야 한다. 중계 서버가 없어 네트워크에 따라 연결되지 않을 수 있다. 학생이 늘수록 강사의 송신량도 늘어난다.

## 반주 추종 실험

[브라우저에서의 Online Time Warping](https://www.mit.edu/~mcaren/papers/Online_Score_Following___WAC_2024.pdf), [ACCompanion의 실시간 반주 연구](https://www.ijcai.org/proceedings/2023/641)와 [템포 모델 구현](https://github.com/CPJKU/accompanion), [ISMIR 2026의 인과적 리듬·화성 추종](https://ismir2026program.ismir.net/lbd_643.html)을 대조했다. 피아노 데이터나 생성 반주의 성과를 단선율 가창에 그대로 적용할 수 없다. 보컬 연습에서는 특정 위치의 음절로 돌아가야 하고 강사가 준비한 반주가 바뀌면 안 된다. [현재 구현](../src/coach/follow.ts)은 들린 위치 주변만 온라인 정렬하고, 다른 음으로 진입할 때 간격과 신뢰도에 따라 속도 추정을 갱신한다. 가이드와 반주에 한 번의 WSOLA 탐색을 공유한다.

**관찰한 문제**는 앞 음에서 박을 맞추려고 순간적으로 바꾼 속도가 다음 긴 음에도 지속되는 현상이었다. 악보와 건반 음형에서는 목표 높이가 약 288ms 동안 일정하게 이어지면 직전 박에서 추정한 속도 쪽으로 단계적으로 복귀한다. 입력이 불확실하면 추종을 보류한다. 녹음 가이드는 한 음 안의 변화가 정렬 단서가 될 수 있어서 기존 방식으로 둔다.

[음원과 독립된 악보 실험](../tests/score-singers.ts)에 [VocalSet](https://zenodo.org/records/1442513) 가수 4명의 아르페지오 8개와 음계 8개를 사용했다. 음의 시작은 144ms 간격으로 추정해 수동 표시했다. 첫음과 마지막 음의 시작을 이용해 평균 박을 구한 뒤 악보의 박 길이를 0.88·1·1.12배로 바꿨다. 각 진입 시점의 악보 위치 오차 절댓값을 파일별로 평균한 값이다. 고정 박은 같은 악보와 같은 시작점을 사용한다. 반주 재생기의 지연을 포함하지 않은 개발 비교다.

| 입력과 조건 | 일정 속도 | 수정 전 추종 | 수정 후 추종 | 수정 후 고정 박보다 오차가 작은 조건 |
| --- | ---: | ---: | ---: | ---: |
| 아르페지오 24조건 | 302ms | 162ms | 129ms | 19/24 |
| 음계 24조건 | 419ms | 107ms | 104ms | 20/24 |
| 아르페지오 중 평균 속도가 맞는 8조건 | 92ms | 131ms | 98ms | 3/8 |
| 음계 중 평균 속도가 맞는 8조건 | 109ms | 102ms | 98ms | 4/8 |

오차의 절대값과 작은 차이는 근사 표시의 해상도보다 작을 수 있다. 특히 아르페지오에 맞춰 보정을 조정했으므로 새 가수의 일반화 성능을 입증하지 않는다. 안정적인 박자 훈련에는 고정 반주가 적합하다. 템포가 다른 악보에 대한 적응이 필요한 경우 추종을 선택할 수 있다.

[별도 32조건](../tests/singer-follow.ts)은 같은 녹음의 진행 시각을 바꿔 정답 궤적을 만든 시험이다. 전체 평균은 고정 443ms, 가이드 추종 86ms였다. 모든 녹음에 악보용 복귀 처리를 적용한 실험에서는 약 101ms로 오차가 커졌다. 이 차이가 악보와 녹음에 다른 처리를 적용한 이유다. 실시간 입력 지연, 교실 소음과 사람의 적응 효과는 포함하지 않았다.

## 실제 장치로 추가 확인할 다섯 가지

| 번호 | 이 환경에서 통과한 검사 | 실제 교실에서 남은 확인 |
| --- | --- | --- |
| R017 원격 건반 | 서로 다른 Chrome과 Chromium 프로세스로 코드 교환, 연주, 응답, 시작과 해제 | 다른 네트워크의 기기 두 대, 재연결과 소리 지연 |
| R076 MIDI | 운영체제 ALSA의 별도 포트에서 Web MIDI로 화음과 두 종류의 해제 신호 전달, 가상 장치 제거 시 남은 음 해제 | USB 건반의 동시 입력과 케이블 분리 |
| R088 지연 | 비공개 PulseAudio 루프에 세 신호를 보내고 54ms 제안 확인. 앞선 별도 실행은 64ms로 나왔고 불안정할 때는 제안을 보류했다. | 실제 스피커·마이크의 거리, 유선·블루투스 출력별 측정 반복 |
| R096 두 사람 | 두 가상 입력을 동시에 열어 A3 220Hz와 A4 440Hz를 분리 | 실물 입력 두 대의 누설·드리프트·권한 회수 |
| R098 추종 | 가상 마이크에 실제 가수 녹음을 재생해 브라우저에서 추종 속도 72~96%와 녹음 종료를 확인 | 실제 가창자의 숨·멈춤·재진입과 반주 듣기 편의 |

[운영체제 입력 검사](../tests/linux_ports.py)는 브라우저의 미디어 장치나 MIDI 함수를 교체하지 않고 격리된 서버를 사용한다. 지연 측정값을 다른 기기에 그대로 적용하지 않는다. [설치본](coach/0.1.7/linux.png)이 사용하는 이 컴퓨터의 WebKitGTK 2.54.3에서는 Web MIDI와 WebRTC가 노출되지 않았다. [WebKitGTK 2.54 공지](https://webkitgtk.org/2026/09/16/webkitgtk-2.54-highlights.html)도 이 안정판에서 WebRTC가 비활성화됐음을 밝힌다. 두 기능은 Linux에서 웹 실행본을 Chrome으로 열어 사용한다.

## 배포본과 화면

- Chrome에서 22개 통합 경로를 실행했다. 백업 문구 수정 후에는 교재·수업·교환·전체 레슨 네 경로를 배포용 빌드에서 다시 실행했다. Linux 가상 입출력과 서비스 워커 전환 시험은 별도다.
- 녹음 중지 검사에서 한 번 구간이 먼저 끝나 자동 저장되었다. 재실행하여 [데스크톱](coach/0.1.7/desktop.png)과 [모바일](coach/0.1.7/mobile.png)에서 수동 중지·저장과 이전 기록 비교를 확인했다. 320×640, 370×580, 390×844, 844×390, 834×1112, 1280×720, 1380×910에서 일반·전문가 화면을 검사했다. 상세 경로는 1380×910과 390×844에서 각 26상태를 검사했다. 동작 감소·권한 거부도 별도로 실행했다.
- 모바일 트레이닝 메뉴를 열기 [직전](coach/0.1.7/menu-13.png)과 [전환 중](coach/0.1.7/menu-18.png), [열린 뒤](coach/0.1.7/menu-22.png)를 비교했다. 선택한 음형의 이름과 선율이 먼저 보이고 뒤에 나머지 항목이 채워진다. 연습 중에는 아래쪽 고정 중지 동작을 유지한다.
- 오프라인 캐시 설치 용량은 약 311MB다. 업데이트가 대기 상태에 들어간 뒤 5초 내 안내 문구가 보이지 않은 실행이 한 번 있었다. 같은 빌드로 세 번 더 실행해 설치, 이전 탭 보존, 업데이트 안내, 오프라인 새 탭에서 가곡과 영상 열기를 확인했다. 원인은 확정하지 못했다.

### 설치본에서 확인한 동작

- Linux x86-64 설치본과 같은 실행 파일을 임시 프로필에서 실행했다. [레슨 화면의 호환성 안내](coach/0.1.7/linux-entry.png), [가곡 비교](coach/0.1.7/linux-phrase.png)와 [마왕의 성악부와 반주](coach/0.1.7/linux-part.png)를 확인했다. 이 검사에서는 오디오 장치를 연결하지 않았다.
- Android API 36 에뮬레이터에서 네트워크를 끄고 두 테스트 APK를 순서대로 설치했다. x86-64에서 [제스처](coach/0.1.7/qa-android.png)와 [3버튼](coach/0.1.7/android-three.png) 방식을 바꿨을 때 녹음 버튼 아래로 각각 12px의 여유가 있었다. [ARM64 시작 화면](coach/0.1.7/android-arm.png)은 명령어 변환을 거쳤다.
- Android x86-64에서 [내장 수업 영상 재생](coach/0.1.7/android-film.png)을 확인했다. 도구 목록을 스크롤해 [가곡 비교 화면](coach/0.1.7/android-art.png)으로 이동한 뒤 [첫 구절과 반주](coach/0.1.7/android-score.png)를 열었다. [레슨](coach/0.1.7/android-class-entry.png)에서 [강사석의 초대 버튼](coach/0.1.7/android-class.png)까지 확인했다. Android 실기기에서의 권한과 송수신은 아직 검증하지 않았다.
- 웹의 TypeScript 검사 71건이 통과했다. Rust 테스트 대상은 빌드하고 실행했으며 등록된 Rust 단위 검사는 0건이다. [두 APK의 파일 검사](../tests/android_assets.py)에서 배포용 UI와 모델, 음원, 악보, 영상이 일치했다. 두 파일은 이전 0.1.6과 같은 로컬 시험 키로 서명했다.
