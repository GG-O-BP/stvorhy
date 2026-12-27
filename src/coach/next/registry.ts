// Codes are stable across UI languages and local lesson archives. A change
// to an existing path is an alias, not a second copy of its state or actions.
export const revised: Record<string, string> = {
  N001: 'A06',
  N002: 'A04',
  N003: 'K08',
  N004: 'K08',
  N005: 'B03',
  N006: 'D05',
  N007: 'B05',
  N008: 'F01',
  N009: 'F08',
  N010: 'F02',
  N011: 'C01',
  N012: 'A01',
}
const masked = new Set(['C01', 'B07', 'N020', 'N083', 'N084', 'N041', 'N051', 'N055', 'N117'])
export const hidesSource = (id?: string) => !!id && masked.has(revised[id] ?? id)
export type Requirement = 'any' | 'voice' | 'class' | 'guide' | 'lyrics' | 'pair' | 'audio' | 'sheet'
export type Activity = { id: string; group: number; text: string; need: Requirement; related: string[] }
const data = `JP|F|any|일본어 가창 트레이너|Japanese singing|日本語ボーカルトレーナー|스토푸리 すとぷり 촉음 장음 요음 ん っ J-POP JPOP 제이팝 일본 노래 발음 후리가나 가나 모라 독음 번역 로마자 히라가나 가타카나 무성화 애니송 ボカロ カラオケ|N033 N034 N042 N043 N142
CV|I|any|캬라보 가창|Character voice singing|キャラボ歌唱|キャラボ キャラソン キャラクターソング キャラ声 キャラクターボイス 声優 歌い分け 一人二役 ひとり二役 캐릭터 가창 캐릭터송 캐라보 캬라보 성우 연기 캐릭터 보컬 캐릭터 목소리 집중훈련 캬라보가창 목소리 모사 성대모사 보이스 트레이닝 役別 声真似 character focus voice imitation 1인 2역 커리큘럼 character song singing in character|JP N052 N142
N001|A|voice|확인한 음과 빠진 음|Checked and missing notes|確認音と未確認音|미확인 빈칸 통과율|A04 A06 B04
N002|A|voice|과제 기준별 복습|Review by task criteria|課題基準で復習|리듬만 음정만|A03 A04 B01
N003|K|class|악보 마디별 집계|Class by score bar|小節ごとに集計|못갖춘마디 변박 템포|K08 H06
N004|K|class|반 전체 입력 보류|Class input holds|クラスの入力保留|장비 점검 집계|K08 A06
N005|B|any|오늘 복습일|Review dates|復習日|복습 예정 다음 간격|B03
N006|D|voice|같은 음의 여러 시도|Repeated pitches|同音の試行|중앙값 D4|D05
N007|B|guide|다른 곡의 닮은 소절|Similar phrases|似たフレーズ|윤곽 비교|B05
N008|F|voice|っ·ん 길이와 모음 간격|Closure and vowel gap|促音・撥音と母音間隔|촉음 발음 ん 모라 길이|F01 F04
N009|F|lyrics|허용 발음으로 대조|Approved readings|許容発音と照合|발음 변형|F05 F08
N010|F|lyrics|긴 가사 끝까지 확인|Full lyric check|歌詞の最後まで照合|가사 누락|F02 F08
N011|C|pair|겹쳐 부른 곳만 음량 맞추기|Match voiced overlap|共通発声の音量合わせ|공통 발성 RMS|C01 C02
N012|A|pair|불러온 평가 조건 비교|Imported criteria|読込条件の比較|조건 순서|A01 C03
N013|B|guide|목표일에서 거꾸로 짠 달력|Plan from a deadline|本番から逆算|발표회 오디션 일정 달력 목표곡|B03 J08
N014|J|any|남은 시간에 맞춰 연습|Practice in spare minutes|すきま時間の練習|7분 짧게 바빠요 시간없어|J01 J06
N015|B|guide|완곡 준비도 지도|Full-song readiness|通しの準備度|완성도 공연 지도|B02 J08
N016|B|voice|교정 전후 묶기|Before and after a change|修正前後の比較|전후 비교|B01 B02 B04
N017|B|voice|가이드 없이 다시 확인|Check without guide|ガイドなしで再確認|무가이드 반주만 기억|B04 B03 J08
N018|B|guide|두 곡 번갈아 연습|Alternate songs|二曲交互に練習|교차 약점|B01 B03 B05
N019|B|any|밀린 복습 정리|Review backlog|復習の振り分け|예산 시간 밀렸어요|B03
N020|B|voice|내 귀와 녹음 비교|Calibrate self-assessment|自己評価の調整|평가 귀 정확도|B07 K03
N021|B|any|하던 곳에서 이어가기|Resume practice|続きから|중단 지난번 이어서|K02 L04
N022|B|any|효과가 남은 연습법|What carried over|効果が残った練習|효과 확인|B02 J01
N023|D|any|가사·독음·노래방 번호 찾기|Search lyrics and karaoke IDs|読み・歌詞・カラオケ番号|곡 번호 별칭 검색 한글 초성 제목 일본어 가수|H08
N024|D|guide|최고음이 같은 곡 비교|Compare high-note load|同じ最高音の負担|테시투라 높은 음 오래|D02 D06
N025|D|guide|저음과 고음이 편한 내 키|Find a comfortable key|低音と高音が楽なキー|내키 키추천 음역대 고음 낮추기|D02 D03 D04
N026|D|guide|장소별 내 키와 편곡|Keys by venue|場所別のキー|노래방 공연장 조옮김|D03 H08 I06
N027|D|guide|전환 음역이 반복되는 곡|Find register shifts|換声域の繰り返し|파사지오 목소리 뒤집혀|D06 D07
N028|D|guide|듀엣 공통 키|Shared duet key|デュエットのキー|남녀 두사람|D03 D08 I04
N029|D|any|연습곡과 실전곡 나누기|Practice and ready songs|練習曲と本番曲|준비도 선곡|I06 J08
N030|D|guide|다른 곡에서 같은 기법 찾기|Technique across songs|別の曲の同じ技法|기교 검색|B05 G03
N031|I|any|상황별 선곡 목록|Shortlists by occasion|場面別の選曲|세트리스트 공연 노래방|I06
N032|D|guide|내 키 선택 기록|Key consistency|キーの安定性|컨디션 재현성|D03 D04 J04
N033|F|any|같은 멜로디에 모라 바꾸기|Swap morae on one melody|同じ旋律でモーラ交替|일본어 촉음 장음 요음 발음 ん っ ー|F01 F05 F06
N034|F|lyrics|매번 바뀌는 가사 빈칸|Rotating lyric blanks|歌詞の穴埋め|모라 암기 가사 까먹음 잊어버림|F03 B03
N035|F|lyrics|가사 한 곳에서 시작|Start from any lyric|歌詞の途中から|무작위 랜덤 가사 암기|F03 H07 I05
N036|F|lyrics|반 박 먼저 첫말 듣기|Half-beat word cue|半拍前の歌い出し|힌트 큐|F03 H07
N037|F|lyrics|한 줄 안의 언어 전환|Languages within a line|行内の言語切り替え|영어 섞인 일본어 혼합 다국어|F02 F05
N038|F|lyrics|말의 높낮이와 노래 강박|Spoken accent and meter|アクセントと強拍|악센트 억양 강세 높낮이 피치 악센트|F04 F07
N039|F|lyrics|여러 음에 걸친 모음 전환|Vowel turns on held notes|複数音での母音変化|이중모음 장모음 멜리스마|F02 F07
N040|F|lyrics|가사와 애드리브 구분|Lyrics and ad-libs|歌詞とアドリブ|즉흥 애드립|F02 F08
N041|F|any|헷갈린 모라 듣기|Hear tricky morae|苦手なモーラの聞き分け|최소대립 발음 구분|F06 F05 B03
N042|F|lyrics|빠른 가사 속도 훈련|Rapid lyric pacing|早口歌詞トレーニング|보컬로이드 ボカロ VOCALOID 애니송 랩 초당 모라 혀꼬임|F04 J07 G04
N043|E|voice|しゃくり·こぶし·フォール 찾기|Scoop, turn and fall|しゃくり・こぶし・フォール|끌어올림 꺾기 내리기 장식음 샤쿠리 코부시 폴|A05 E03 G08
N044|E|voice|비브라토 시작 박|Vibrato entry|ビブラート開始拍|바이브레이션 흔들기|E02 A03
N045|E|voice|음정 밀림과 떨림 분리|Drift and vibrato|ピッチのずれと揺れ|비브라토 흔들려요|A03 E02 C08
N046|E|voice|한 소절 강약 그리기|Shape phrase dynamics|強弱を描く|셈여림 볼륨 크레셴도|A03 C01 C04
N047|E|guide|끝음 놓기|Practice releases|語尾の処理|여운 마무리 폴|F04 A05 E03
N048|E|guide|런의 묶음과 강조|Run grouping|フェイクのまとまり|런 리프 빠른 음|B08 F07
N049|E|any|스타일 시범과 내 해석|Style references|スタイルと自分の表現|창법 장르 JPOP|E03 G08
N050|E|any|일본 가창 꾸밈음 수업|Japanese ornament lesson|日本の歌唱装飾|엔카 演歌 코부시 こぶし 샤쿠리 포크 민요|G08 E03
N051|E|any|듣고 기법 맞히기|Identify vocal techniques|歌唱技法の聞き分け|창법 퀴즈|E03 K03 B07
N052|I|lyrics|배역과 대사 리허설|Character rehearsal|役と台詞の稽古|감정 연기 애니송 캐릭터|I07 K07 J08
N053|J|any|빨대·튜브 설정 기록|Straw and tube settings|ストロー・チューブの設定|SOVT 물 깊이 길이|J02 L01
N054|J|any|기포와 감쇠 마스크|Bubbles and damping masks|泡と減衰マスク|빨대 물거품|J02 L07 A06
N055|J|guide|워밍업 전후 같은 소절|Warmup comparison|準備運動の前後|몸풀기 준비 운동|J02 J04 C01
N056|J|guide|오늘 곡으로 몸풀기|Warm up with this song|曲から準備運動|워밍업 음형|J01 D02 D06
N057|D|any|음역도 빈칸 확인|Revisit range gaps|声域の空白|VRP 측정|D01 D06 B06
N058|D|any|상행·하행 전환 음역|Shifts up and down|上行・下行の換声域|파사지오 고음 뒤집힘|D07 D05 J04
N059|J|any|앱 밖 발성 일지|Off-app voice log|アプリ外の発声記録|말하기 수업 연습량|J05 B06
N060|J|lyrics|숨표 전후 짧아진 모라|Morae near breaths|息継ぎ前後のモーラ|호흡 가사 짧음|J03 F04 G04
N061|J|audio|호흡 벨트 동기화|Breathing belt alignment|呼吸ベルトの同期|호흡 벨트 CSV|E08 J03
N062|E|audio|기류·압력과 음향 주석|Airflow and pressure|気流・圧力と音響|실측 유량 압력|E08
N063|A|any|검출기가 놓친 소리|Detector blind spots|検出漏れ|끊김 미검출 안잡혀요|A07 A08 L02
N064|A|voice|옥타브 혼동 점검|Octave confusion|オクターブ誤認|삑사리 음이튐 두배 반|A06 A08
N065|A|voice|신뢰도와 공백 내보내기|Export confidence and gaps|信頼度と欠測を出力|CSV 피치 분석|A08 E06 L02
N066|E|any|지터·시머 교차 확인|Jitter and shimmer cross-check|ジッター・シマーの確認|미세 변동 지속 모음 jitter shimmer|E07 E06
N067|E|voice|포먼트 설정 비교|Formant sensitivity|フォルマントの設定比較|LPC F1 F2 모음|E01 E05 E07
N068|E|voice|음역도 원음과 음질|Range cell audio|声域の原音と音質|VRP CPP|D01 E01 E06
N069|E|audio|발음·배음 두 분석창|Two spectrogram windows|発音と倍音の二窓|FFT 스펙트로그램|E06
N070|E|any|가상 성도와 모음 실험|Vocal tract simulation|声道と母音の実験|성도 모음 포먼트 합성|E04 E05
N071|E|audio|여러 주석 층 교환|Annotation tiers|注釈層の交換|TextGrid 충돌 주석 파일|E03 F02 K03
N072|E|any|EGG 품질과 동기 점검|EGG quality and drift|EGG品質と同期|전기성문|E08 L02
N073|G|voice|놓친 음정으로 청음|Ear drills from misses|外した音程で聴音|도약 귀 훈련|G02 G06 B01
N074|G|any|쉼표·붙임줄 받아쓰기|Dictate rests and ties|休符とタイの聴音|여러 마디 청음|G06 G03
N075|G|any|같은 난도 초견 재시험|Equivalent sight-reading|同難度の初見再試|시창 초견|G03 K01
N076|G|any|숫자보·이동도·오선보 가리기|Fade notation|記譜を段階的に隠す|계이름 악보|G03
N077|G|voice|박자 밀림과 가속 구분|Early entry or rushing|入りと走りを区別|늦음 박치 느려져 빨라져 리듬 급함|G04 G05
N078|G|any|복합박·변박·스윙 연습|Compound meter and swing|複合拍子・変拍子・スイング|셋잇단 박자 메트로놈 6/8|G04 G05
N079|G|any|무음에서 리듬 입력|Silent rhythm taps|無音のリズム入力|키보드 탭 청음|G04 G06
N080|G|any|화음 안에서 조율|Tune within a chord|和音の調律|순정률 화성|G07 I03
N081|G|any|같은 음의 코드 역할|Chord roles by ear|同音のコード機能|근음 청음|G01 G02
N082|G|any|내 음역 음높이 게임|Pitch game in range|声域内の音当て|음치 피치 게임|G02 G03 J06
N083|C|pair|ABX 구별과 선호|ABX and preference|ABXと好み|가려 듣기 차이|C01 B07
N084|C|pair|세 테이크 이상 가려 듣기|Blind multi-take test|三つ以上のブラインド試聴|블라인드 비교|C01 C03
N085|C|voice|문제 모라 앞뒤 이어 듣기|Sequence a tricky mora|苦手なモーラの前後|비교 순서|C02 B01
N086|C|pair|조합 출처와 경계 편집|Edit comp sources|コンピング境界編集|컴핑 크로스페이드|C07
N087|C|voice|부분 녹음 경계 미리 듣기|Punch boundary preview|パンチ境界の試聴|펀치인 자음 숨|C07 F04
N088|C|voice|한 음의 보정 강도|Per-note tuning preview|一音の補正強度|피치 보정 튠|C08 A04
N089|C|pair|더블링 간격 비교|Doubling alignment|ダブリングのずれ|두겹 ADT|I02 C08
N090|C|voice|숨과 치찰음 따로 듣기|Breath and sibilance|息と歯擦音を分ける|디에서 숨소리 さ し|L07 J03
N091|C|voice|내보낼 믹스 점검|Mix check|書き出し前のミックス|클리핑 음량 작은 말|C05
N092|C|audio|마디별 보컬 루프|Layered vocal loops|小節ルーパー|루퍼 쌓기 반복|I08 H03
N093|H|any|7화음·전위·베이스|Sevenths and inversions|七の和音・転回・低音|코드 인식|H01 G01
N094|H|audio|기기 내 악기 분리|Local instrument stems|端末内の楽器分離|보컬 드럼 기타 베이스 피아노 반주 MR|H03 H02 L02
N095|H|audio|리드와 코러스 바꾸기|Repair lead swaps|主旋律とコーラスの入替|분리 오류|H02 L07 A08
N096|H|sheet|악보와 음원 자동 연결|Align score to audio|楽譜と音源の自動同期|마디 싱크 정렬 MIDI|H05 H06
N097|H|audio|정렬 사이 오차 확인|Check alignment error|同期点間の誤差|박자 밀림 싱크|H06 H08 L02
N098|H|any|악보 사진 기호 검토|Score image review|楽譜画像の確認|OMR OCR PDF 스캔|H05
N099|H|sheet|악보 내보내기 대조|Score round trip|楽譜出力の比較|MIDI MusicXML 전사|H04 H05
N100|H|guide|기다렸다 맞추는 반주|Wait and follow|待って追従する伴奏|가창 추종 반주 루바토|H07
N101|H|audio|공연 편곡 일괄 적용|Shared stage arrangement|本番用の構成を適用|구조 순서 공연 파일|H08 H07 I04
N102|H|audio|새 반주로 기록 옮기기|Migrate to a new backing|新伴奏へ移行|버전 이관 MR|H08 F02 K01
N103|I|audio|오디션 마디·시간 맞추기|Audition cuts|審査用の尺合わせ|16 32 마디 제한|I07 H05 H06
N104|I|any|오디션 제출 요건 확인|Audition checklist|応募条件チェック|파일 형식 제출|I07 J08
N105|I|guide|내 성부 소리 줄이기|Fade my part|自分のパートを弱める|합창 연습|I04 B04 I03
N106|I|guide|다른 성부 끝말로 진입|Other-part cue|別パートの語尾キュー|합창 큐|I03 I04 H07
N107|I|audio|기기 간 듀엣 교환|Exchange a duet|端末間デュエット|원격 두명 주고받기|I01 I08 K05
N108|I|guide|성부별 수정 사항 배포|Part revisions|パート別の修正配布|지휘자 합창|I04 K01 H08
N109|I|audio|공연 전 오프라인 점검|Stage preflight|本番前オフライン点検|리허설 세트리스트|I06 L04
N110|I|audio|반주와 내 큐 출력 분리|Separate cue output|伴奏とキューの出力分離|오디오 인터페이스 관객 인이어|I06 L06
N111|I|audio|무대에서 후렴 반복·다음 곡|Repeat or cue next|サビ反復・次の曲|세트리스트 앵콜 공연 중|I06 L06 I05
N112|I|audio|역할별 가사·코드 화면|Lyrics by role|役割別の歌詞・コード|프롬프터|I05 I06 H01
N113|K|voice|선생님 요청 구간 비교|Teacher-requested comparison|指定箇所の比較|레슨 피드백 전후|K02 K04 B02
N114|K|any|영상 피드백을 오늘 연습으로|Video to daily practice|動画から今日の課題へ|과제 할 일|K04 K07
N115|K|audio|과제 한 소절만 내보내기|One-phrase assignment|一節だけの課題|선택 공유|K01 K05
N116|K|any|공유할 영상 자르기|Trim shared video|共有動画の切り出し|클립 영상 범위|K05 I07 I08
N117|K|pair|평가자 기준 맞추기|Rater agreement|評価者の基準合わせ|채점표 루브릭|K03 C01
N118|K|any|마감·제출 순서|Due and submission order|締切・提出順|과제 지각|K01 K02
N119|K|class|반의 보충 과제|Class follow-up|クラスの補習|공통 난점|K08 K01
N120|K|class|수업 중 익명 응답|Anonymous class poll|授業中の匿名回答|실시간 동시 설문|G04 K07
N121|K|voice|학기 목표별 녹음 모음|Term portfolio|学期の録音集|포트폴리오 성장|K03 B03 K02
N122|K|any|답장 충돌 합치기|Merge offline replies|返信の競合を統合|오프라인 과제 피드백|K02 K04 H08
N123|B|any|어려운 점으로 찾기|Describe a problem|悩みから探す|후렴만 가면 자꾸 처져요|B02 A06
N124|H|any|필요한 자료 이어 붙이기|Resume after adding files|素材追加後に再開|이전 작업 원래 소절|K04 L04
N125|L|any|입력 변경과 재점검|Input route changes|入力経路の変更|오디오 마이크 장치|L01 A01 C03
N126|L|any|연습실별 기준 소리|Room references|部屋別の基準音|부스 캘리브레이션|L01 L07 E06
N127|L|any|복구 녹음 위치 맞추기|Place recovered audio|復旧録音の位置合わせ|원곡 위치 복원|L03 A01 H06
N128|L|any|오프라인에서 실제로 열기|Offline open test|オフライン動作確認|비행기모드 설치|L04 L02
N129|L|any|일반·보호 백업 비교|Compare backup modes|バックアップの違い|개인정보 암호|K06 L04
N130|L|any|나눠 백업하고 복원 점검|Split backup and verify|分割保存と復元確認|분할 묶음 대용량|K06 L04 H08
N131|L|voice|결과를 소리로 듣기|Hear the results|結果を音で聴く|접근성 귀로 음성 안내 화면 읽기 그래프 없이 키보드 screen reader 読み上げ|L06 A04 I05
N132|L|any|방금 부른 음형 반복|Repeat a monitor phrase|直前の音型を反復|모니터 자유 연습|L05 L08 B07
N133|B|guide|유지 가능한 최고 속도|Sustainable tempo|維持できる最高速度|BPM 빠르기 템포|A02 B04
N134|C|audio|긴 수업 녹음에서 말 찾기|Index spoken clips|長い授業の発話抽出|강의 발언|C06 K04
N135|L|any|목표 음높이와 크기 유지|Hold pitch and level|音高と音量を維持|롱톤 모니터|L05 D01
N136|L|any|남는 주파수 찾기|Find lingering frequencies|残る周波数|하울링 피드백 FFT|L05 E05
N137|K|any|학생 화면과 교사 조작 분리|Student display|生徒画面の分離|프로젝터 듀얼|I05 J08 K07
N138|K|any|그룹 돌아가며 한 소절|Group turns|グループで交代|차례 순서|I05 K01 J08
N139|K|any|합창 출석과 보충 자료|Choir attendance|出欠と補習教材|결석 참석|K01 I04
N140|G|any|인도식 기준음과 도수|Indian tonic and degrees|インドの主音と階名|사르감 Sargam Sa|G08 G02 G03
N141|L|any|외장 화음·더블러 기록|External effects log|外部ハーモニーの記録|하모나이저 장비|L01 A01 I02
N142|F|any|낭독에서 노래까지|From speech to song|朗読から歌へ|일본어 발음 말하기 리듬|B06 J02 J07
N143|K|any|짧은 발성 수업 묶음|Mini lesson pack|短い発声レッスン集|강사 커리큘럼|K07 B02
N144|H|guide|한 음 직접 그리기|Draw one guide note|一音を手で描く|가이드 수정 전사|A07 H04 B02`
export const activities: Activity[] = data.split('\n').map((line) => {
  const [id, group, need, ko, en, ja, keywords, related] = line.split('|')
  return {
    id,
    group: group.charCodeAt(0) - 65,
    need: need as Requirement,
    text: [ko, en, ja, keywords].join('|'),
    related: related.split(' ').filter(Boolean),
  }
})
export const activityById = new Map(activities.map((x) => [x.id, x]))
export const newTools = activities.filter((x) => !revised[x.id])
export const supportedTool = (id: string) => /^[A-L]0[1-8]$/.test(id) || activityById.has(id)
