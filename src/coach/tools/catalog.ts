import { activityById } from '../next/registry.ts'
import { locale } from '../../i18n/index.ts'
export const tr = (ko: string, en: string, ja: string) => (locale === 'ko' ? ko : locale === 'en' ? en : ja)
export const groups = [
  '판정 근거|Assessment|判定根拠',
  '다음 연습|Next practice|次の練習',
  '비교 듣기|Compare|聴き比べ',
  '음역과 키|Range & key|音域とキー',
  '음색 연구|Voice lab|声質分析',
  '발음과 가사|Diction|発音と歌詞',
  '청음과 리듬|Musicianship|聴音とリズム',
  '곡 준비|Arrangement|曲の準備',
  '함께 부르기·공연|Performance|本番と合唱',
  '몸풀기와 기록|Routine|準備と記録',
  '수업 관리|Teaching|レッスン管理',
  '녹음과 기기|Recording|録音と機器',
]
export const label = (s: string) => s.split('|')[locale === 'ko' ? 0 : locale === 'en' ? 1 : 2]
const rows = `녹음 조건 대조|Recording conditions|録音条件|반주 키 정렬
속도 추천 근거|Tempo advice|速度の理由|지연 진급
과제별 평가|Drill evidence|課題別評価|강약 롱톤 도약 비브라토
허용 폭과 음정 방향|Tolerances & pitch bias|許容幅と傾向|높음 낮음 리듬
표현 구간 지정|Expressive windows|表現区間|끌어올림 흘림 꾸밈
음표별 보류 이유|Note diagnostics|音符ごとの保留|누음 포화 지연
달라진 추정값|Analysis revisions|解析履歴|옥타브 정밀 보정
검출기 교차 확인|Pitch cross-check|検出器を比較|피치 후보
반복해서 놓친 음절|Recurring slips|繰り返すずれ|약점
잘한 점과 다음 한 번|Keep & try|良い点と次の一歩|연습 추천
며칠 뒤 혼자 부르기|Spaced recall|後日の復習|복습 무가이드
구간별 자동 조절|Adaptive repeats|区間の自動調整|속도 가이드
다른 가사에 적용|Transfer to another song|別の歌詞で試す|비슷한 음형
목소리 첫 기록|Voice baseline|声の初回記録|말소리 지속음
결과 전 자기평가|Predict first|先に自己評価|예측 선호
런 끝에서부터 연결|Build runs backwards|ランを後ろから|누락 추가 리프
블라인드 A/B|Blind A/B|ブラインド比較|음량
같은 박에서 바꿔 듣기|Switch in sync|同期切替|즉시 전환
비교에서 빠진 녹음|Other takes|条件が違う録音|제외 조건
후렴끼리 비교|Compare choruses|サビを比較|반복
전후 소리와 질문|Before & after|前後の音と質問|레슨 공유
침묵 건너뛰기|Skip silence|無音スキップ|공백
한 줄 펀치 녹음|Punch in|パンチイン|조합
가상 보정 듣기|Correction preview|補正試聴|음정 진입
음높이와 크기 지도|Range grid|音域と音量|VRP 음역
키별 고음 체류|Time at pitch|高音の長さ|테시투라
편했던 키 기억|Key diary|キーの記録|공연 추천
옆 키와 비교|Try nearby keys|隣のキー|높은 낮은
음별 경향|Pitch trends|音別の傾向|처짐
모음별 편한 범위|Vowel ranges|母音と音域|지속시간
성구 전환 표시|Register notes|換声の記録|글라이드
내 음역 겹쳐 보기|Preview range|音域を重ねる|키 가이드
개인 모음 지도|Vowel history|母音マップ|포먼트 F1 F2
비브라토 변화|Vibrato cycles|ビブラートの変化|주기 폭
기법 예시와 반례|Technique examples|技法の例|트왱 벨팅 브레시
지표 소리 사전|Hear the metrics|指標を聴く|CPP H1 H2 기울기
공명과 배음 거리|Harmonic distance|共鳴と倍音|F1 F2
여러 회차 일괄 분석|Batch analysis|一括解析|연구
지속 모음 미세 변동|Cycle stability|周期変動|jitter shimmer H1*
외부 EGG 파형|External EGG|外部EGG|전기성문
촉음·ん과 다음 모음|Closure to vowel|促音・撥音と次の母音|모라 발음 っ ん
가사 잠금·다시 분석|Lock & realign|歌詞の固定と再解析|인식 경계
모라로 외우기|Mora recall|モーラで覚える|암기 빈칸
모라 진입과 박자|Mora timing|モーラのタイミング|모음 진입
발음 사전|Pronunciation dictionary|発音辞書|외래어
두 발음 구분|Minimal pairs|発音の聞き分け|비슷한 자음
한 글자에 여러 음|Melisma|メリスマ|런 장음
빠진 말과 덧붙인 말|Lyric differences|歌詞の違い|절 누락 추가
코드 구성음 연결|Chord tones|コードトーン|화음
도수 듣고 부르기|Scale degrees|度数を聴く|종지
이동도 시창|Movable do|移動ド|반음계
박수·말·노래 비교|Clap, speak, sing|手拍子・朗読・歌|탭
무음 뒤 첫 박|Return after silence|無音後の拍|클릭 공백
듣고 적어 부르기|Dictation|聴音と記譜|선율 리듬
평균율과 순정률|Tuning systems|平均律と純正律|화음
지속음과 장식음|Drone & ornaments|持続音と装飾音|꾸밈
반주 코드 추정|Chord draft|コード推定|화음
리드와 백보컬|Lead & backing vocals|主旋律とコーラス|분리
악기별 믹스|Instrument stems|楽器ミックス|드럼 베이스
내 소리로 악보 만들기|Transcribe a take|採譜|전사
종이 악보와 성부|Scan to parts|紙の楽譜|OMR PDF MusicXML
여러 지점 반주 정렬|Backing anchors|伴奏の対応点|편곡
다음 보컬 진입|Next entrance|次の入り|전주 간주
곡 버전 보관|Song versions|曲の履歴|믹스 발음
두 마이크 저장|Two inputs|マイク2本|듀엣
더블링 시차|Double timing|ダブルのずれ|자음
화음 이탈과 복귀|Part drift|声部のずれ|유니슨
파트별 연습 파일|Part packs|声部別音源|합창
가사 프롬프터|Prompter|プロンプター|발판
공연 순서와 대기|Set timing|曲順と待機|세트
오디션 촬영본|Audition takes|審査動画|영상
겹쳐 부르기·분할 영상|Layers & split video|重ね録り|카메라
워밍업과 마무리|Warm up & cool down|準備と整理|루틴
허밍·입술 떨기·빨대|Humming & trills|ハミングとトリル|SOVT
숨표와 녹음 비교|Breath plans|息継ぎ|호흡
전후 체감 기록|Check in|体感の記録|휴식
한 주의 발성 시간|Weekly use|週間記録|부하 고음
오늘의 연습 한도|Daily limits|今日の上限|최고음 반복
무성 자음 연습|Unvoiced practice|無声子音|호기
첫 실전 남기기|First run|本番の記録|리허설
학생별 과제 복제|Assign individually|課題を複製|배포
제출 검토함|Submission inbox|提出箱|미제출 답변
평가표와 예시|Rubric|評価表|루브릭
주석과 재시도|Follow up|コメントと再試行|질문
가명과 전달 미리보기|Preview sharing|共有の確認|개인정보
화면 잠금·보호 백업|Lock & backup|ロックとバックアップ|암호화 복원
영상 속 질문과 실습|Interactive video|動画の質問|응답
반 전체 어려운 마디|Class patterns|クラスの傾向|동의 집계
마이크와 입력 환경|Input setup|入力条件|거리 게인
사용한 분석 엔진|Analysis engine|解析エンジン|모델
중단된 녹음 복구|Recover recordings|録音の復旧|충돌
저장 공간·오프라인 준비|Storage & offline|容量とオフライン|캐시
모니터 피치 되감기|Review monitor pitch|モニターを振り返る|정지
진동 준비 박·발판|Silent cues & pedals|振動とペダル|페달
녹음 잡음 검토|Recording noise|録音ノイズ|치찰음 누음
녹음 대기·선행 소리|Pre-record buffer|録音待機|버퍼`.split('\n')
export const catalog = rows.map((text, i) => ({
  id: String.fromCharCode(65 + (i >> 3)) + '0' + ((i % 8) + 1),
  group: i >> 3,
  text,
}))
export const title = (id: string) =>
  label(activityById.get(id)?.text ?? catalog.find((r) => r.id === id)?.text ?? id + '|' + id + '|' + id)
export const words: Record<string, string> = {
  A01: '비교 조건 마이크',
  A02: '진도 느리게 템포',
  A03: '과제 진도 강약 크레셴도 데크레셴도',
  A04: '채점 센트 음치 플랫 샵 음정 박자 기준',
  A05: '꺾기 밴딩 슬라이드',
  A06: '안 잡혀요 녹음 오류 클리핑',
  A07: '수정 되돌리기 피치',
  A08: '오검출 옥타브',
  B01: '자주 틀리는 음정',
  B02: '피드백 다음 과제 다시 부르기 추천',
  B03: '예약 복습 일정',
  B04: '점점 빠르게',
  B05: '전이 비슷한 소절',
  B06: '처음 시작 초보 말하기',
  B07: '자기 평가',
  B08: '리프 애드립 애드리브 런',
  C01: 'AB A/B 비교 무작위',
  C02: '비교 듣기 전환',
  C05: '전후 편집 파일',
  C07: '덮어쓰기 부분 녹음',
  C08: '튠 보정 미리듣기',
  D01: '고음 저음 크기 세기',
  D02: '고음 키추천 테시투라',
  D03: '노래방 키추천',
  D04: '낮추기 높이기 조옮김',
  D07: '믹스 보이스 파사지오 가성 진성 두성 흉성',
  D08: '고음 키추천',
  E01: '포먼트 모음',
  E02: '바이브레이션 떨림',
  E03: '발성 벨팅 브레시 트웽 트왱',
  E04: 'CPP CPPS 음질 합성',
  E07: 'jitter shimmer H1 H2 지터 시머',
  F01: '촉음 발음 ん 일본어 장음 모라 길이',
  F02: '발음 한글 수정 자동 인식 잠금',
  F03: '암기 외우기 가나 히라가나',
  F05: '외국어 딕션',
  F07: '멜리스마',
  F08: '가사 실수',
  G01: '화음 코드톤',
  G02: '도레미',
  G03: '도레미 계이름',
  G04: '박치 박자 리듬 탭',
  G05: '메트로놈 박자 침묵',
  G06: '청음 받아쓰기',
  G08: '장식음 꺾기 드론',
  H01: '코드 추출',
  H02: '코러스 반주 분리',
  H03: '드럼 기타 베이스 MR',
  H04: '전사 채보',
  H05: '악보 PDF 스캔 OCR OMR MusicXML',
  H06: '싱크 밀림',
  H07: '점프 스킵',
  I01: '듀엣 두 명',
  I02: '더블 보컬',
  I03: '듀엣 코러스 화성',
  I04: '합창 성부',
  I05: '무대 가사 크게',
  I06: '콘서트 세트리스트',
  I07: '영상 카메라 촬영',
  I08: '녹화 영상',
  J01: '워밍업 쿨다운 준비',
  J02: '발성 빨대 립트릴 SOVT',
  J03: '호흡 숨쉬기',
  J04: '달력 컨디션 목 상태',
  J05: '통계 연습량',
  J06: '한도 휴식 최고음',
  J07: '호흡',
  J08: '모의 오디션 실전',
  K01: '숙제 학생',
  K02: '숙제 제출',
  K03: '채점표',
  K04: '댓글 피드백',
  K05: '공유 내보내기 익명',
  K06: '개인정보 보안 암호 비밀번호 백업 복구',
  K07: '동영상 과제',
  L01: '환경 설정 마이크 잡음',
  L02: '모델 RMVPE FCPE SwiftF0 Mamba',
  L03: '실수 종료 복원',
  L04: '용량 부족 캐시',
  L05: '지나간 음',
  L06: '발판 단축키 무음',
  L07: '입소리 잡음',
  L08: '프리롤 시작 전',
}
export const findTools = (query: string, group = -1) =>
  catalog.filter(
    (row) =>
      (group < 0 || row.group === group) &&
      query
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .every((w) =>
          (row.id + ' ' + row.text + ' ' + groups[row.group] + ' ' + (words[row.id] ?? ''))
            .toLowerCase()
            .includes(w),
        ),
  )
