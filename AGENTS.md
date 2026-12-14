# Stvorhy 작업 지침

한국어 보컬 연습 앱이다. 브라우저와 Tauri의 Linux·Android 환경에서 동작한다.

- 화면을 새로 설계하거나 UI 품질을 평가할 때는 `$vocal-design`을 사용한다. 목록에 없으면 [작업 절차](.agents/skills/vocal-design/SKILL.md)를 직접 읽는다. 설정·조사·평가만 요청받으면 앱과 빌드 결과물을 그대로 둔다.
- 디자인 작업에는 기기 내 도구와 기존 의존성을 우선한다. 추가 과금이 가능한 API·생성 서비스·유료 자산을 연결하지 않는다. 수강생 자료와 음원을 외부에 보내지 않는다.
- UI 변경 시 `src/studio.ts`의 오디오 시계와 녹음 상태, 가이드·반주·내 보컬의 정렬, 기기 내 저장 및 오프라인 사용을 보존한다. 실시간 추정과 보정 결과, 예시와 실제 녹음을 구별한다.
- 빌드와 테스트는 `README.md`와 `tests/README.md`를 따른다. 이 환경에서 Node가 PATH에 없으면 `export PATH="$HOME/.local/share/fnm/node-versions/v24.22.0/installation/bin:$PATH"`로 설치된 Node 24를 쓸 수 있다. 브라우저 검사용 Python은 `.venv-test/bin/python`이다.
