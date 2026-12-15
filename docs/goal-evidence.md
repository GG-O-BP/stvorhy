# 수업 요구사항 40개와 구현 확인

[조사 원문](vocal-benchmark.md)의 01~40 순서다. [사용자용 체크리스트](vocal-checklist.md)는 연습 동선별로 재구성되어 번호가 다르다. 체크는 해당 동작을 앱에서 실행할 수 있음을 표시한다. 별도 계정 없이 한 기기에서 사용하고, 다른 기기로 보낼 때는 파일을 직접 고른다. 기기 프로필은 개인별 자료를 분류한다.

**제품별 완료 95/95 · 정적 검증 5/5**. [분리한 다섯 항목](vocal-checklist.md)은 실환경 검증 없이 정적 검사로 마무리했다. 아래 표는 수업 동작 40개를 다루며 제품별 집계와 별도다.

각 제품의 적용 범위와 판정 근거는 [100개 사례별 대장](reference-audit.md)과 [0.1.10의 원격 건반·MIDI 검사](keyboard-validation.md), [0.1.9의 마이크·지연 점검](input-validation.md), [0.1.8의 설치본 검사](native-lesson.md), [0.1.7의 수업 검사](lesson-validation.md), 구현 방법과 0.1.6의 추가 검사는 [실험 기록](source-methods-20261215.md)에서 관리한다.

검사 열의 파일은 대응하는 기능 일부를 실행한다. 한 행의 모든 음악적 판단과 실제 수업의 효과를 자동 검사로 증명할 수는 없다. 별도의 준비가 필요한 기능은 [선택 모델](ensemble-models.md), [비교 조건](open-source.md), [재현 방법](../tests/README.md)에 정리했다.

| 확인 | 어디에서 무엇을 하는가 | 구현 | 검사 또는 수동 확인점 |
|---|---|---|---|
| ✓ 01 | 오늘에서 목표와 지난 대표본을 열고 이전 구간을 복구한다. | [오늘](../src/coach/Training.tsx) · [복구](../src/studio.ts) | coach.py, 레슨 재개 시 반복 범위 |
| ✓ 02 | 입력 점검, 3회 신호, 편한 음역 및 지연 확인을 제공한다. | [보정](../src/coach/calibration.ts) | coach.test.ts, coach.py |
| ✓ 03 | 건반으로 시작음을 주고 강사 시범·낭독을 가이드와 분리해 저장한다. | [건반](../src/coach/piano.ts) · [MIDI](../src/coach/midi.ts) · [교대](../src/coach/session.ts) | coach.py, keyboard.py, remote_timing.py, linux_peer.py, android-midi/check.py |
| ✓ 04 | 시범 뒤 준비 박, 내 차례, 다시 듣기와 첫 음만 듣기, 중지·건너뛰기를 제공한다. | [실행](../src/coach/session.ts) · [오디오](../src/studio.ts) | coach.py, pattern.py |
| ✓ 05 | 구절 명칭, 앞뒤 여유, 가사, 속도, 키, 믹스와 준비 박을 보관한다. | [구간](../src/coach/SongPractice.tsx) | coach.py, library.py |
| ✓ 06 | 가이드, 건반, 반주, 무반주로 도움을 바꾼다. | [곡 연습](../src/coach/SongPractice.tsx) · [보관함](../src/library.ts) | browser.py, library.py |
| ✓ 07 | 반복 녹음은 테이크별로 저장한 뒤 다음 회차로 넘어간다. | [녹음](../src/studio.ts) · [저장](../src/history.ts) | coach.py, sequence.py |
| ✓ 08 | 시범·직전·현재의 공통 구간을 듣고 다른 조건을 구분한다. | [복습](../src/coach/Review.tsx) · [조건](../src/coach/book.ts) | coach.py, coach.test.ts |
| ✓ 09 | 유효 목표 수, 비교한 시점, 일치율, 보류 사유를 나눠 표시한다. | [집계](../src/coach/analysis.ts) | coach.test.ts의 100개 중 10개 비교 |
| ✓ 10 | 기술별로 다른 시범과 들을 지점을 제공하고 곡으로 복귀한다. | [훈련](../src/coach/Training.tsx) · [관찰](../src/coach/Review.tsx) | practice.py, extended.py |
| ✓ 11 | 음표 대응, 진입·중간·끝, 길이·강약을 나눠 다시 들을 지점을 정한다. | [대응](../src/coach/performance.ts) | extended.test.ts |
| ✓ 12 | 학생·교사가 구간에 질문, 코멘트와 짧은 음성을 남긴다. | [미디어](../src/coach/MediaNotes.tsx) | coach.py |
| ✓ 13 | 모음·리듬, 원래 가사, 주변 구절, 무가이드 녹음 순으로 같은 연습을 연결한다. | [연결 연습](../src/coach/chain.ts) | sequence.py |
| ✓ 14 | 시범을 포함한 과제, 대표 제출본, 피드백 파일을 원 과제에 연결한다. | [레슨](../src/coach/Lessons.tsx) · [이동](../src/coach/transfer.ts) | coach.py |
| ✓ 15 | 개인 메모·음성·영상·악보와 테이크 선택, 복구 전 검사, 새 프로필 복원을 제공한다. | [백업](../src/coach/transfer.ts) | coach.test.ts, coach.py, lesson.py |
| ✓ 16 | 수업 시간과 순서를 정하고 조건이 맞는 최근 녹음으로 다음 연습을 조절한다. | [루틴](../src/coach/book.ts) · [조절](../src/coach/performance.ts) | extended.test.ts |
| ✓ 17 | 편안한 음역과 자주 부르는 범위, 오래 벗어나는 구절을 살펴 키를 고른다. | [키 제안](../src/coach/analysis.ts) | coach.test.ts |
| ✓ 18 | 음형의 박수·쉼·강세·모음·조 이동을 설정한다. 연습 중 다음 조의 방향을 바꾼다. | [음형](../src/coach/piano.ts) · [실행](../src/coach/session.ts) | pattern.py, key_protocol.test.ts, remote_timing.py |
| ✓ 19 | 강사 녹음과 실제 가수의 표현 대조 자료를 구별하고 유용한 시범을 기억한다. | [시범](../src/coach/Demonstrations.tsx) · [출처](../public/vocalset/NOTICE.txt) | extended.py, imports.py |
| ✓ 20 | 듣기 문제의 정답과 소리로 모사한 결과를 분리한다. | [청음](../src/coach/Training.tsx) · [모사](../src/coach/Groove.tsx) | coach.py |
| ✓ 21 | 세분박·강세·스윙과 의도한 앞뒤 위치를 바꾼다. 자음과 모음 진입을 나눠 본다. | [그루브](../src/coach/groove.ts) · [정렬](../src/audio/articulation.ts) | extended.test.ts, diction.py |
| ✓ 22 | 롱톤의 유지와 끝 변화, 강약 연습의 음량 윤곽을 따로 본다. | [측정](../src/coach/analysis.ts) | coach.test.ts |
| ✓ 23 | 비브라토 속도·폭·시작·기울기와 음정 중심을 구별한다. | [진동](../src/coach/analysis.ts) · [표시](../src/coach/Review.tsx) | coach.test.ts |
| ✓ 24 | 가사에 숨 계획 A와 B를 기록하고 두 번 부른 결과의 계획을 구별한다. | [가사](../src/coach/SongPractice.tsx) · [진행](../src/coach/session.ts) | sequence.py |
| ✓ 25 | 스펙트럼 변화 후보의 전후를 듣는다. 교사·학생·신호의 표시를 구분한다. | [음색 변화](../src/coach/analysis.ts) · [표시](../src/coach/MediaNotes.tsx) | coach.test.ts |
| ✓ 26 | 한국어 원문·발음·뜻·받침·연음, 직접 입력한 경계와 추정 시점을 구분한다. | [한글](../src/audio/articulation.ts) · [음절](../src/lyrics.tsx) | diction.py, extended.test.ts |
| ✓ 27 | 두세 음씩 잘라 감속해 따라 부른다. 통과·재시도를 직접 고르고 결과를 묶는다. | [분해](../src/coach/Chain.tsx) | sequence.py |
| ✓ 28 | 가이드·시범을 바꾼다. 목표음·경계·옥타브·제외를 편집하고 취소한다. | [기준](../src/coach/Review.tsx) · [이력](../src/coach/analysis.ts) | coach.py, coach.test.ts |
| ✓ 29 | 장르별 평가와 증거 구간, 미확인·제외를 저장한다. | [평가](../src/coach/Review.tsx) | coach.py |
| ✓ 30 | 동일 조건의 첫날·지난주·현재, 같은 목표의 무반주 및 다른 곡 적용을 구분한다. | [비교](../src/coach/book.ts) · [기록](../src/coach/Review.tsx) | coach.test.ts, 날짜별 대표 녹음 |
| ✓ 31 | 가사만 보거나 화면을 가린 실전에서 중지는 유지한다. | [실전](../src/coach/Workspace.tsx) | coach.py |
| ✓ 32 | 키 입력형 페달, 큰 글자, 대비, 준비음, 키보드와 좁은 화면의 중지를 제공한다. | [조작](../src/coach/Training.tsx) · [연습실](../src/main.tsx) | practice.py, pattern.py |
| ✓ 33 | 시간 가사, MIDI 0·1, 파트형 MusicXML과 MXL, PDF 위치 표시와 악보 편집을 지원한다. | [변환](../src/coach/score.ts) · [편집](../src/coach/ScoreEditor.tsx) | extended.test.ts, extended.py |
| ✓ 34 | 독립 트랙의 시범·진입·믹스·내 파트 제외 및 단일 합창의 추정 성부를 구분한다. | [화음](../src/coach/Ensemble.tsx) · [합창](../src/audio/choir.worker.ts) | ensemble.py, ensemble_ui.py, extended.py |
| ✓ 35 | 재즈 코드와 팝 리프, 리듬 모사, 즉흥과 재해석에서 평가 기준을 바꾼다. | [리듬](../src/coach/Groove.tsx) · [평가](../src/coach/performance.ts) | extended.test.ts |
| ✓ 36 | 영상 녹화·가져오기와 시선·동작·마이크 거리의 시각별 표시, 영상 제외를 제공한다. | [영상](../src/coach/MediaNotes.tsx) | coach.py의 가상 장치 |
| ✓ 37 | 동일한 축에서 구간 스펙트럼, 배음, 주파수 대역, 모음 궤적과 조건을 확인한다. | [분석](../src/coach/Region.tsx) · [모음](../src/coach/VowelMap.tsx) | extended.test.ts, extended.py |
| ✓ 38 | 16마디, 32마디, 전체와 공연 순서·큐를 참조로 보관한다. | [세트](../src/coach/Lessons.tsx) | coach.py, extended.test.ts |
| ✓ 39 | 악보 템포와 대기 신호, 일반 재생의 정지·재개, 선택 구간의 가창 추종을 지원한다. | [추종](../src/coach/follow.ts) · [설정과 복습](../src/coach/FollowPanel.tsx) | [정적 검증](../tests/reference_paths.mjs) · 과거 검사 follow.test.ts, extended.py |
| ✓ 40 | 대표 녹음 세트와 개인 녹음 없는 음형·과제 양식을 분리해 옮긴다. | [양식](../src/coach/Lessons.tsx) · [검사](../src/coach/transfer.ts) | coach.py |

## 범위와 해석

- 비교한 제품에서 레슨 목적별로 추린 요구사항을 기준으로 삼았다. 상용 제품의 모든 판본, 카탈로그, 전용 하드웨어나 교육 과정과의 일대일 동일성을 시험하지 않았다.
- FFT 구간 관찰은 최대 45초, 모음 궤적은 앞 12초, 선택 합창 분리는 0.5~90초, 추종 녹음은 1~180초다. 숫자는 기기 내 처리 범위다.
- 프로필을 바꾼 뒤에도 공유 기기 자체에 접근할 수 있는 사람은 자료를 열 수 있다. 암호화·인증과 원격 자동 전달 기능은 없다. 마이크 권한과 영상 녹화는 별도로 선택한다.
