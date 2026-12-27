import { revised } from './registry.ts'

export const instructions: Record<string, [string, string]> = {
  CV: [
    'Pick a numbered lesson. Follow the green record button from A to B, then tap a waveform to listen. Try My line → Piano before singing. Character focus lets you shape the voice, add a reference and use your own lines. Mark reviewed and continue to save your note and progress.',
    '番号で課題を選び、緑の録音ボタンを目印にAとBを録音します。波形を押して聴き比べ、歌う前に「自分の台詞 → 鍵盤」を試しましょう。「役別トレーニング」では声の特徴、台詞、お手本を選べます。「復習を完了して次へ」でメモと進捗を保存します。',
  ],
  JP: [
    'Choose a song, listen to the piano and record the phrase. Select a mora to listen, retry with the surrounding sounds or ask a question. Select Unverified to find the note and check why. Slow preview keeps your take. The melody and tempo are for practice. Tab to the phrase actions shortcut. In a mora row, move with ← → and select with Enter.',
    '曲を選んで鍵盤を聴き、一節を開いて録音します。モーラを押すと、聴き直し、前後を含む録音、質問ができます。「未確認」で位置と理由を確認し、「ゆっくり練習」で元の録音を残して練習できます。音型とテンポは練習用です。Tab で一節の操作への近道を表示します。モーラの列では ← → で移動し、Enter で選びます。',
  ],
  A01: [
    'Record twice with a different backing key and check which conditions changed.',
    '伴奏のキーだけ変えて2回録音し、比較の前に条件の違いを確認します。',
  ],
  A02: [
    'Check why the BPM was suggested. Measure latency if entry timing is missing.',
    '推奨BPMの理由を確認します。入りの情報が足りない時は先に遅延を測ります。',
  ],
  A03: [
    'Record a long tone, a swell, a leap or vibrato. Review the measures for that exercise.',
    'ロングトーン、強弱、跳躍、ビブラートのいずれかを録音し、課題の指標を見ます。',
  ],
  A04: [
    'Choose pitch, rhythm or both. Adjust tolerance and compare with the criteria at recording time.',
    '音程、リズム、両方から選び、許容幅を変えて録音時の基準と比べます。',
  ],
  A05: [
    'Mark only the scoop or fall as expression. Check the center of the remaining note.',
    'しゃくりやフォールの範囲だけを表現として指定し、残った部分の音程を確認します。',
  ],
  A06: [
    'Listen to each unverified note. Check bleed, input level, latency and dropouts before recording again.',
    '保留した音を聴き、音の回り込み、入力レベル、遅延、途切れを確かめて再録音します。',
  ],
  A07: [
    'After reanalysis, listen where estimates disagree. Keep any boundaries corrected by your teacher.',
    '再解析後に推定の差が大きい所を聴きます。先生が直した境界は残せます。',
  ],
  A08: [
    'Select a short range, detect again and listen where the estimates differ.',
    '短い区間を選び、再検出して前の推定と異なる所を聴きます。',
  ],
  B01: [
    'Record the phrase several times. Count high, low, early and late notes per syllable.',
    '同じ一節を数回録音し、音節ごとに高低と入りの早遅を回数で確かめます。',
  ],
  B02: [
    'Listen, try the suggested leap, spoken phrase or ending once, then return to the song.',
    '録音を聴き、表示された跳躍、朗読、語尾の課題を1回試して曲に戻ります。',
  ],
  B03: [
    'Name the phrase and set a review date. Record the first attempt that day and set the next interval.',
    '一節に名前を付けて復習日を決めます。当日の初回を録音して次の間隔を調整します。',
  ],
  B04: [
    'Set the repeats and choose tempo or guide level. Restore the initial settings when done.',
    '反復回数と、速さまたはガイド音量を選びます。終わったら元の設定に戻せます。',
  ],
  B05: [
    'Add another song with a guide. Listen to similar patterns and choose a phrase to try for the first time.',
    'ガイド付きの別の曲を追加します。似た音型を聴き、初めて歌う一節を選びます。',
  ],
  B06: [
    'Keep the same mic position. Record speech, a sustained note or a short phrase for later comparison.',
    'マイクの位置を揃え、話し声、持続音、短い歌から比較したいものを録音します。',
  ],
  B07: [
    'Sing with the display hidden. Describe your impressions before opening the graph and checking the sound.',
    '画面を隠して歌い、感覚を記録してからグラフを開いて音を確認します。',
  ],
  B08: [
    'Start with the last two notes. Add two or three earlier notes at a time. Check missing and extra notes separately.',
    '最後の2音から始め、前に2〜3音ずつ加えます。抜けや余分な音は音程と分けて確認します。',
  ],
  C01: [
    'Record the same range twice. Listen to A and B and explain your preference before revealing the names.',
    '同じ部分を2回録音します。AとBを聴いて好みと理由を記録してから名前を表示します。',
  ],
  C02: [
    'Switch among the current take, earlier take and guide during playback. Check the overlap and lead-in.',
    '再生中に今回、前回、ガイドを切り替え、重なる範囲と前後の余白を確認します。',
  ],
  C03: [
    'Open an excluded take and check changes in guide support, key, tempo or input device.',
    '比較から外れた録音を開き、補助、キー、速さ、入力機器の違いを確認します。',
  ],
  C04: [
    'Select a repeated lyric line. Check the arrangement if the melody or rhythm differs.',
    '繰り返す歌詞の行を選びます。音型や拍が異なる時は編曲を確認します。',
  ],
  C05: [
    'Write a question and preview two excerpts of up to 60 seconds each. The ZIP contains the WAV pair and question.',
    '質問を書き、前後の抜粋を各60秒以内で試聴します。ZIPにはWAV 2本と質問が入ります。',
  ],
  C06: [
    'Skip gaps in speech or a free take. Select a note to hear the surrounding audio in the original.',
    '朗読や自由録音の無音を飛ばします。メモを選ぶと元の録音の前後を聴けます。',
  ],
  C07: [
    'Select one line and record it again. Combine it with the previous take and listen to the result.',
    '録音から1行選んで録り直し、前回の録音とつないで結果を聴きます。',
  ],
  C08: [
    'Change either entry or pitch. Compare the preview with the original, then record your own attempt.',
    '入りか音程の一方を動かし、試聴版と原音を比べてから自分で歌います。',
  ],
  D01: [
    'Choose a comfortable short note and mark its intensity. Compare dates and audio from the same input setup.',
    '楽に出した短い音と強さを記録し、同じ入力条件の日付と音源を比べます。',
  ],
  D02: [
    'Set a comfortable upper limit. Compare the most frequent note, high passages and rests in different keys.',
    '楽な上限を決め、キーごとによく出る音、高音の長さ、休める所を比べます。',
  ],
  D03: [
    'Save how each key felt and a successful line. Keep practice and performance choices separate.',
    'キーごとの感覚と歌いやすかった1行を、練習用と本番用に分けて残します。',
  ],
  D04: [
    'Record the high and low phrases in the suggested and adjacent keys. Restore the original key after comparing.',
    '提案キーと隣のキーで高い所と低い所を録音し、比べたら原曲のキーに戻します。',
  ],
  D05: [
    'Expand a note and direction to compare center, ending drift and spread. Each take counts once per cell.',
    '音と進行方向を開き、中心、語尾の動き、幅を比較します。同じ欄では録音ごとに1回数えます。',
  ],
  D06: [
    'Save ranges by vowel and duration. Short and sustained notes split at one second. Select a high lyric to check.',
    '母音と長さ別に記録します。短音と持続音の境は1秒です。高い歌詞を選んで確認します。',
  ],
  D07: [
    'Mark register changes for rising and falling passages separately. Compare teacher and singer notes with the audio.',
    '上行と下行を分けて声区の変化を記録し、先生と本人の印を原音で確認します。',
  ],
  D08: [
    'Preview different keys. Check which words leave your comfortable range before transposing.',
    'キーを仮に変え、楽な音域から外れる歌詞を確認してから移調します。',
  ],
  E01: [
    'Save short clear vowels at different pitches. Compare F1, F2 and their paths at similar pitches.',
    '明瞭な母音を異なる高さで短く記録し、近い高さのF1・F2と軌跡を比べます。',
  ],
  E02: [
    'Select one vibrato note. Track width, speed, center and level by cycle.',
    'ビブラートのある1音を選び、周期ごとの幅、速さ、中心、音量を確認します。',
  ],
  E03: [
    'Tag the techniques you hear. Compare clear examples, counterexamples and uncertain sounds by ear.',
    '聴き取った技法を複数選び、明確な例、反例、不確かな例を原音で比べます。',
  ],
  E04: [
    'Read the units and limits first. Change one parameter of the synthetic example and listen again.',
    '単位と限界を確認し、合成例の変数を1つだけ変えて聴きます。',
  ],
  E05: [
    'Use the same vowel. Compare F1 and F2 with nearby harmonics. Leave unstable estimates blank.',
    '同じ母音でF1・F2と近い倍音の差を比べます。推定が不安定な所は空欄です。',
  ],
  E06: [
    'Choose matched takes, FFT settings, bands and exclusions. Export CSV or repeat using the same settings.',
    '同じ条件の録音を選び、FFT、帯域、除外区間を決めてCSVに保存するか再解析します。',
  ],
  E07: [
    'Select a steady vowel lasting 0.8–6 seconds. Review jitter, shimmer and measurement limits for research.',
    '安定した母音を0.8〜6秒選び、研究用のジッターとシマー、測定の限界を確認します。',
  ],
  E08: [
    'Import stereo mic and EGG signals on separate channels. Check channel order, polarity and delay.',
    'マイクと実測EGGが別チャンネルのステレオ音源を開き、順序、極性、時間差を確認します。',
  ],
  F01: [
    'Choose っ or ん. Compare its marked duration with the gap to the next vowel.',
    'っ・んを選び、自分で確かめた長さと次の母音までの間隔を比べます。',
  ],
  F02: [
    'Correct and lock syllables. Review reanalysis suggestions and unchecked spans before applying or cancelling.',
    '音節を修正して固定し、再解析候補と未確認区間を見て適用または取消を選びます。',
  ],
  F03: [
    'Progress from full lyrics to blanks, initials, first morae and hidden text. Reopen missed lines.',
    '全文から穴埋め、頭文字、最初のモーラ、非表示へ進みます。間違えた行だけ開けます。',
  ],
  F04: [
    'Check consonant, vowel, っ and ん boundaries. Compare vowel onsets with a clear take.',
    '整列した録音の子音、母音、っ、んの境界を見て、明瞭な録音と母音の入りを比べます。',
  ],
  F05: [
    'Add accepted readings per word. Choose a song or singer and select just the occurrences to change.',
    '単語の読み方を複数登録し、曲か歌手を選んで変更する箇所だけを指定します。',
  ],
  F06: [
    'Choose two pronunciation models as A and B. Listen, then record a note and a full phrase. Save teacher feedback separately.',
    '発音見本AとBを聴き分け、単音と一節で録音します。先生の意見は別に残します。',
  ],
  F07: [
    'Select the syllable’s range, group its notes and adjust the vowel, っ and ん boundaries.',
    '音節が続く範囲を選び、音符をまとめ、母音とっ・んの位置を調整します。',
  ],
  F08: [
    'Compare the lyrics with the recognized take. Listen to each difference and exclude optional ad-libs.',
    '歌詞と録音の認識結果を比べ、差のある所を聴きます。任意のアドリブは除外できます。',
  ],
  G01: [
    'Choose chords and a starting tone. Move to the nearest tone of each new chord. Disable pitch scoring for improvisation.',
    'コード進行と最初の音を決め、次の和音の近い音に移ります。即興では音程評価を切ります。',
  ],
  G02: [
    'Listen to the cadence, name and sing the degree, then return to the tonic. Try a new key.',
    '終止形を聴き、度数を答えて歌い、主音に戻ります。別の調でも試します。',
  ],
  G03: [
    'Set the tonic and choose movable do or numbers. Open sight singing and reset the tonic at key changes.',
    '主音と移動ドまたは度数を選んで視唱を始め、転調に合わせて主音を変えます。',
  ],
  G04: [
    'Record clapping, speech and singing at the same BPM. Compare their onset patterns.',
    '同じBPMで手拍子、話し声、歌の順に録音し、入りの分布を比べます。',
  ],
  G05: [
    'Set where the click disappears and for how long. Check the first returning beat and later recovery separately.',
    'クリックを消す位置と長さを選び、再開の1拍目とその後の立て直しを分けて見ます。',
  ],
  G06: [
    'Enter the notes and durations you hear. Sing your answer and the original in turn.',
    '聴き取った音と長さを入力し、解答と原曲を交互に歌います。',
  ],
  G07: [
    'Listen to thirds and fifths against a drone. Switch between equal and just intonation.',
    '持続音に合わせて平均律と純正律の3度・5度を切り替えて聴きます。',
  ],
  G08: [
    'Set the tonic, ornaments and cycle. Save the model passage and compare your take.',
    '主音、装飾音、周期を設定し、見本の区間を保存して自分の録音と比べます。',
  ],
  H01: [
    'Listen to the major and minor triads proposed for the backing. Fill gaps before practicing chord tones.',
    '伴奏の長三和音と短三和音の候補を聴き、不明な所を補ってから構成音を練習します。',
  ],
  H02: [
    'Adjust lead, chorus and backing separately. If the chorus is missing, add a backing vocal file.',
    'リード、コーラス、伴奏の音量を調整します。コーラスがなければ別の音源を追加します。',
  ],
  H03: [
    'Add stems in the same key and tempo. Set each start time relative to the original and adjust gain.',
    '同じキーと速さの楽器音源を追加し、原曲からの開始時刻とゲインを調整します。',
  ],
  H04: [
    'Set the grid, rests, ties, ornaments and bends for the recorded phrase. Refine the score in the editor.',
    '録音した一節の量子化、休符、タイ、装飾音、音の曲がりを選び、楽譜で修正します。',
  ],
  H05: [
    'Open a straight staff image or PDF. Check the suggested notes against the original and correct them.',
    '水平に撮った五線やPDFを開き、音符候補を原本と比べて直します。',
  ],
  H06: [
    'Mark several matching times in the song and backing. Skip missing sections and audition the alignment.',
    '原曲と伴奏の対応する時刻を複数指定し、欠けた区間を除いて位置合わせを聴きます。',
  ],
  H07: [
    'Check the next lyric and starting note. Move back one or two bars and rehearse the entry.',
    '次の歌詞と最初の音を確認し、1〜2小節前に戻って入りを練習します。',
  ],
  H08: [
    'Name a version after editing the mix and lyrics. Load it, then return to your earlier practice.',
    'ミックスと歌詞の編集後に版名を付けます。別の版を開いて元の練習に戻れます。',
  ],
  I01: [
    'Choose two inputs and get permission from both singers before saving. Check individual and mixed audio.',
    '2入力を選んで両者の保存同意を得てから録音し、個別とミックスを聴きます。',
  ],
  I02: [
    'Align syllable boundaries in two takes of the same phrase. Listen first to the largest delays.',
    '同じ一節の2録音で発音の境界を合わせ、時間差の大きな音節から聴きます。',
  ],
  I03: [
    'Choose a take and target interval or guide. Listen to unison, departures and returns.',
    '録音と目標音程差またはガイドを選び、ユニゾン、他声部へのずれ、復帰を聴きます。',
  ],
  I04: [
    'From a multipart score, create a cue and mixes with each part highlighted, balanced or muted.',
    '多声部譜から入りの音と、各パートを強調、均等、除外した音源を作ります。',
  ],
  I05: [
    'Check lyrics and roles, then record with the prompter. Navigate with arrows, a pedal or automatic tracking.',
    '歌詞と役割を確認し、プロンプターで録音します。矢印、ペダル、自動追跡で進めます。',
  ],
  I06: [
    'Add start cues and transition times. Rearrange songs and check which entries wait for your signal.',
    '開始合図と転換時間を設定し、曲順を入れ替えて手動開始の位置を確認します。',
  ],
  I07: [
    'Allow camera and microphone access. Mark the introduction and song entry, then check the selected cut.',
    'カメラとマイクを許可し、自己紹介と歌の開始を分けて撮影し、選んだ範囲を確認します。',
  ],
  I08: [
    'Layer videos and audio over the same range. Select the layers to play along with the waveform.',
    '同じ区間に各パートの映像と原音を重ね、使う層だけ選んで波形と一緒に再生します。',
  ],
  J01: [
    'Choose an opening, midpoint or closing exercise. Match the pattern to your time and range.',
    '開始、中間、仕上げから選び、時間と音域に合う音型を歌います。',
  ],
  J02: [
    'Follow the model or use the silent timer. Carry the same melody over to vowels and lyrics.',
    '見本や無音タイマーを使い、同じ旋律を母音と歌詞に移します。',
  ],
  J03: [
    'Compare plans A and B with likely pauses. Listen to both sides and adjust the breath marks.',
    'プランA・Bと休止候補を比べ、前後の言葉を聴いてブレスを直します。',
  ],
  J04: [
    'Before and after practice, log comfort, effort, breaks and a private note.',
    '練習前後の楽さ、力の入り方、休憩と自分用メモを記録します。',
  ],
  J05: [
    'Compare weekly recording time, detected singing, high passages and sustained activity. Check manual entries separately.',
    '週ごとの録音時間、発声、高音、連続発声を比べ、手入力分を分けて確認します。',
  ],
  J06: [
    'Set today’s highest pitch and repeat limit. Lower the key or pause when you approach them.',
    '今日の最高音と反復の上限を決め、近づいたらキーを下げるか休憩します。',
  ],
  J07: [
    'Record an unvoiced consonant. Check duration and relative level, then apply its rhythm to the lyrics.',
    '無声子音を録音し、長さと相対音量を確かめて同じリズムを歌詞に移します。',
  ],
  J08: [
    'Set the wait, first note and retry rules. Keep the first run separate from later attempts.',
    '待ち時間、最初の音、再挑戦の設定を決め、初回の本番と後の練習を分けて残します。',
  ],
  K01: [
    'Check the shared goal and each student’s alias, key, part and criteria before creating the ZIP.',
    '共通目標と生徒ごとの別名、キー、声部、評価基準を確認してZIPを作ります。',
  ],
  K02: [
    'Select an assignment. Check submission and reply status, then listen to the earlier attempts.',
    '課題を選び、提出と返信の状況を見て、以前の提出音源を聴きます。',
  ],
  K03: [
    'Add goals, criteria and examples. Compare teacher and student assessments of the same items.',
    '目標、基準、例を課題に追加し、同じ項目の先生と生徒の評価を比べます。',
  ],
  K04: [
    'Listen to the range and save a question. Record another attempt and link it to the original question for comparison.',
    '区間を聴いて質問を残します。再録音後に元の質問から今回の録音を関連付けて比較します。',
  ],
  K05: [
    'Use an alias. Choose audio, video, title and notes separately. Check the inclusion list and preview the sound.',
    '別名を使い、音声、映像、曲名、メモを個別に選びます。含める内容と音を確認します。',
  ],
  K06: [
    'Lock the screen or save an encrypted backup. Check the contents before restoring to a new profile.',
    '画面をロックするか暗号化したバックアップを保存し、内容を確認して新しいプロフィールに復元します。',
  ],
  K07: [
    'Choose a local video and mark where to ask or imitate. Pause there to answer or record.',
    '端末の映像で質問や模唱の位置を指定します。その場で止めて回答または録音します。',
  ],
  K08: [
    'In teacher mode, choose consenting students for one task. A bar needs at least five participants to be shown.',
    '先生モードで同じ課題に同意した生徒を選びます。参加者が5人未満の小節は集計しません。',
  ],
  L01: [
    'Log mic distance and gain. Measure the noise floor and recheck processing and latency after a device change.',
    'マイクの距離とゲインを記録し、背景音を測ります。機器の変更後は処理と遅延を確認します。',
  ],
  L02: [
    'Check the selected method, detector used, model identifier, fallback reason and optional packages.',
    '選んだ方式、実際の検出器、モデル識別子、代替理由、追加パックを確認します。',
  ],
  L03: [
    'Open the interruption notice. Recover through the last saved block or confirm before discarding it.',
    '中断通知を開き、最後に保存した部分まで復元するか、確認してから破棄します。',
  ],
  L04: [
    'Check available space, expected PCM and WAV sizes, stored media and offline readiness.',
    '空き容量、PCMとWAVの見込み、保存済みの素材とオフラインの準備を確認します。',
  ],
  L05: [
    'Rewind the recent pitch trace while monitoring continues. The temporary trace clears when monitoring ends.',
    'モニター中に直前の音程線を巻き戻します。一時的な線はモニター終了時に消えます。',
  ],
  L06: [
    'Set a visual or vibration count-in. Assign short and long presses on a keyboard-style pedal.',
    '画面か振動のカウントを選び、キーボード式ペダルの短押しと長押しを割り当てます。',
  ],
  L07: [
    'Compare suspected noise in the original and cleaned audio. Exclude intentional sounds and retain the original.',
    '雑音候補を原音と処理後で聴き比べます。意図した発音を除外し、原音は残します。',
  ],
  L08: [
    'Arm recording and choose the pre-roll duration. Listen separately to the audio captured before the start.',
    '録音待機を有効にし、先行録音の長さを選びます。開始前の音を分けて聴きます。',
  ],
  N001: [
    'Check targeted, verified, in-tolerance and unverified notes. Listen to missed targets and return to B04.',
    '目標、確認済み、基準内、未確認の音を見ます。抜けた音を聴いてB04に戻ります。',
  ],
  N002: [
    'Set rhythm, pitch or both in A04. Record and inspect recurring differences in B01.',
    'A04でリズム、音程、両方から選び、録音後にB01で繰り返すずれを見ます。',
  ],
  N003: [
    'As the teacher, check consent for one assignment. Listen to the guide for the difficult bars.',
    '先生モードで同じ課題への同意を確認し、難しい小節のガイドを聴きます。',
  ],
  N004: [
    'Separate setup problems affecting a whole take from unverified bars and retries on the same task.',
    '同じ課題で録音全体の機器の問題と小節ごとの保留や再挑戦を分けて見ます。',
  ],
  N005: [
    'Set a phrase and interval in B03. Try it without help before choosing the next interval.',
    'B03で一節と復習間隔を決め、補助なしの初回を残してから次の間隔を選びます。',
  ],
  N006: [
    'Select a pitch and direction. Expand the range or filter to the first occurrence.',
    '音と進行方向を選び、詳細を開きます。最初の例だけに絞ることもできます。',
  ],
  N007: [
    'Select two or more notes. Compare interval sizes and rhythm with passages in other songs.',
    '2音以上を選び、ほかの曲の音程の動きとリズムを比較します。',
  ],
  N008: [
    'Align Japanese pronunciation, listen for the end of っ or ん and confirm the end time manually.',
    '日本語の発音を整列し、っ・んの終わりを聴いて終点を手動で確定します。',
  ],
  N009: [
    'Enter allowed readings in F05. Check only the intended occurrences and compare in F08.',
    'F05で許容する読みと適用箇所を指定し、F08で照合します。',
  ],
  N010: [
    'Recognize a long range in F02. Check locked points and coverage, then listen to differences in F08.',
    'F02で長い範囲を認識し、固定箇所と確認範囲を見てF08で差を聴きます。',
  ],
  N011: [
    'Enable playback level matching for blind comparisons in C01 or switching takes in C02.',
    'C01のブラインド比較かC02の切替再生で、試聴時の音量合わせを有効にします。',
  ],
  N012: [
    'Compare imported and current records. Check mismatched and unknown conditions first.',
    '読み込んだ記録と現在の記録を比べ、条件の違いと不明な項目を先に調べます。',
  ],
  N013: [
    'Choose the song, performance date and times available for practice.',
    '目標曲と本番の日を決め、練習できる日と時間を選びます。',
  ],
  N014: [
    'Set the minutes available. Pause or shorten the plan if your schedule changes.',
    '残り時間を設定して開始します。途中で止めたり時間を短くしたりできます。',
  ],
  N015: [
    'Open the line-by-line map and listen to lines with little evidence.',
    '曲の行ごとの地図を開き、まだ確認が少ない行を聴きます。',
  ],
  N016: [
    'Pick a target note. Link the first take, corrective exercise and retry in the song.',
    '目標音を選び、初回の録音、修正練習、元の曲での再挑戦をつなぎます。',
  ],
  N017: [
    'Sing the same range with the full guide, then the starting note, then unaided.',
    '同じ一節をガイド全体、最初の音だけ、補助なしの順に歌います。',
  ],
  N018: [
    'Alternate two or three tasks, then return to the first phrase.',
    '2〜3個の課題を交互に練習し、最初の一節に戻ります。',
  ],
  N019: [
    'Set a time and item limit for today’s review. Pin the phrases to do first.',
    '今日の復習時間と件数を決め、先に歌う一節を固定します。',
  ],
  N020: [
    'Listen to the take and predict pitch direction and confidence before revealing the result.',
    '録音を聴き、結果を見る前に音程の高低と自信の度合いを選びます。',
  ],
  N021: [
    'Check where you stopped, preview the passage and continue.',
    '中断した位置を確認し、一度聴いてから続けます。',
  ],
  N022: [
    'Compare methods for one difficulty using unaided takes of the same passage at the original tempo.',
    '同じ課題で使った練習法を、同じ区間の原速・ガイドなしの録音で比べます。',
  ],
  N023: [
    'Search by lyrics, pronunciation or Korean initials. Jump to a time or add a song alias and karaoke number.',
    '歌詞、読み、ハングルの初声で探して時刻へ移動します。別名やカラオケ番号も登録できます。',
  ],
  N024: [
    'Set a range and key. Sort by high-note time, sustained runs, low notes, rests or vowel.',
    '音域とキーを決め、高音の合計、連続時間、低音、休み、母音で並べ替えます。',
  ],
  N025: [
    'Compare time above and below your range and sustained highs. Listen to both extremes.',
    '音域の上下を外れた時間と高音の連続を確認し、低い所と高い所を聴きます。',
  ],
  N026: [
    'Save the venue, backing key, original starting note and adjustment. Check the starting note of other versions.',
    '会場、伴奏の調、元の開始音、調整値を保存し、別の版の開始音と比べます。',
  ],
  N027: [
    'Choose a transition range, direction and vowel. Listen to the highlighted phrases.',
    '声区が変わる音域と進行方向、母音を選び、表示された一節を聴きます。',
  ],
  N028: [
    'Enter each singer’s agreed range and each part’s required range separately.',
    '2人が共有に同意した音域と各パートに必要な音域を個別に入力します。',
  ],
  N029: [
    'Check this version with backing and without a guide. Mark whether it is ready for performance.',
    'この版の伴奏とガイドなしの歌を確認し、本番で使えるか自分で決めて保存します。',
  ],
  N030: [
    'Combine final pitch, vowel, leap, rapid notes and the preceding rest to find similar passages.',
    '終音の高さ、母音、跳躍、速い音の数、直前の休みを組み合わせて探します。',
  ],
  N031: [
    'Set the occasion and minutes left. Add songs using adjusted tempo and any skipped interludes.',
    '場面と残り時間を設定し、速さと省略する間奏を反映して候補曲を追加します。',
  ],
  N032: [
    'Record the same two passages in adjacent keys. Rate comfort in each key and reverse the order next day.',
    '同じ2区間を隣のキーでも録音し、歌いやすさを記録します。翌日は順番を変えます。',
  ],
  N033: [
    'Choose a word, one mora and a replacement kana. Compare them in speech, on one note and with the melody.',
    '単語とモーラの位置、置き換える仮名を選び、話し声、単音、旋律の順に比べます。',
  ],
  N034: [
    'Choose words or morae. Tap a blank to mark whether you remembered it.',
    '単語かモーラを選び、空欄を押して思い出せたか記録します。',
  ],
  N035: [
    'Draw a starting point and enter after hearing the cue. Reveal the previous line or a hint if needed.',
    '開始位置を抽選し、最初の音を聴いて入ります。必要なら前の一節やヒントを開きます。',
  ],
  N036: [
    'Use headphones. Pick the first word from your take or a model and set its lead in beats.',
    'イヤホンを使い、自分の録音や見本の最初の言葉を選んで何拍早く聴くか決めます。',
  ],
  N037: [
    'Split where the language changes. Edit and lock the original, reading, meaning and IPA for each word.',
    '言語が変わる所で分け、単語ごとに原文、発音、意味、IPAを編集し固定します。',
  ],
  N038: [
    'Note spoken pitch and emphasis. Choose a strong or weak beat and compare the model with your recording.',
    '話し声の高低と強調を記録し、強拍か弱拍を選んで見本と自分の録音を比べます。',
  ],
  N039: [
    'Mark vowel onset, transition and final consonant. Listen on each side of the transition.',
    '母音の始まり、切替時刻、最後の子音を指定し、切替の前後を聴きます。',
  ],
  N040: [
    'Set allowed repeats, optional words and responses by occurrence. Check them against your take in F08.',
    '箇所ごとに反復範囲、任意の語、応答パートを設定し、F08で原音と比べます。',
  ],
  N041: [
    'Pick A and B clips of up to eight seconds each. Add words and speaker aliases, then shuffle the quiz.',
    '8秒以内の録音をA・Bに選び、単語と話者の別名を入力して問題を混ぜます。',
  ],
  N042: [
    'Choose the density window at original speed. Set separate rates for speech, rhythmic reading and singing.',
    '原速で密度を見る時間幅を決め、話す、拍に合わせて読む、歌う速さを別々に設定します。',
  ],
  N043: [
    'Choose an ornament type in your take. Listen singly or in sequence and accept or hide each candidate.',
    '録音から技法を選び、候補を個別または連続で聴いて採用か非表示を選びます。',
  ],
  N044: [
    'Select a note and model. Save the target vibrato beat and overlay the two durations at 100%.',
    '1音と見本を選び、ビブラートの開始拍を保存します。長さを100%に揃えて重ねられます。',
  ],
  N045: [
    'Select a held note. Alternate the original with previews of reduced drift or reduced oscillation.',
    '持続音を選び、原音と、ずれまたは揺れを弱めた試聴版を聴き比べます。',
  ],
  N046: [
    'Choose the focus word and peak. Align another chorus and save the dynamics target.',
    '中心語とピークを選び、別のサビと開始位置を合わせて強弱の目標を保存します。',
  ],
  N047: [
    'Choose a fade, cutoff or fall. Listen to the guide, ending and backing, then sing your target release.',
    '減衰、切り、フォールから選び、ガイド、終音、伴奏を聴いてから歌います。',
  ],
  N048: [
    'Choose grouping, accents and a practice syllable. Sing the run, then return to the lyrics.',
    '区切り、強調位置、練習音節を選んでランを歌い、元の歌詞に戻ります。',
  ],
  N049: [
    'Attach models with different styles. Record an imitation or your own interpretation.',
    '異なるスタイルの見本を付け、模唱か自分の解釈で録音します。',
  ],
  N050: [
    'Enter a Japanese style, teacher-confirmed ornament, reference pitch, bar and beat. Overlay the model.',
    '日本語歌唱のスタイル、先生と確認した技法名、基準音、小節と拍を入力し、見本を重ねます。',
  ],
  N051: [
    'Tag multiple techniques in E03 or N050 with commas. Choose familiar or new audio and identify what you hear in X.',
    'E03かN050で複数の技法をカンマで区切り、既聴か初聴の音源を選んでXの技法を答えます。',
  ],
  N052: [
    'Add the scene partner and action to a lyric line. Select a video, mark the current scene and attach a question.',
    '歌詞に相手と動きを書き、映像を選んで現在の場面に印と質問を付けます。',
  ],
  N053: [
    'Start by humming, or choose a straw, tube or mask and save only settings you know.',
    'ハミングで始めるか、ストロー、チューブ、マスクを選んで分かる設定だけを記録します。',
  ],
  N054: [
    'Choose a timer without mic input, an observation recording or a comparison after removing the device.',
    'マイクなしタイマー、観察用の録音、器具を外した後の比較から選びます。',
  ],
  N055: [
    'Enter mic distance and record before and after warming up. Rate the experience before seeing the comparison.',
    'マイクの距離を記録し、準備の前後に録音します。比較を見る前に感覚を記入します。',
  ],
  N056: [
    'Set low, high and starting notes. Listen to the pattern, record and return to the song or the post-warmup take.',
    '低音、高音、開始音を決め、音型を聴いて録音し、元の曲か準備後の録音に戻ります。',
  ],
  N057: [
    'Choose a vowel and range cell. Save both the measurement and how it felt after recording.',
    '母音と音域の欄を選び、録音後に測定値と感覚を保存します。',
  ],
  N058: [
    'Use a comfortable range and keep vowel and speed constant. Mark changes separately on the ascent and descent.',
    '楽な範囲で母音と速さを揃えて録音し、上行と下行の変化を別々に記録します。',
  ],
  N059: [
    'Log an activity outside the app with start, end and estimate status. Review and edit the weekly totals.',
    'アプリ外の活動、開始、終了、推定かどうかを入力し、週の記録を確認して修正します。',
  ],
  N060: [
    'Include two consecutive lines. Save two breath plans and record both. Listen for shortened preceding morae.',
    '連続する2行でブレス位置をA・Bに保存して録音し、直前のモーラが短くないか聴きます。',
  ],
  N061: [
    'Open a CSV or TSV with time and channels. Match two shared events in the belt signal and recording.',
    '時刻とチャンネルが入ったCSVかTSVを開き、ベルト信号と録音の共通する2点を合わせます。',
  ],
  N062: [
    'Assign oral and nasal channels. Check units, zero and scale, then select a phrase or sound to export.',
    '口と鼻のチャンネルを選び、単位、ゼロ点、倍率を確認し、出力する一節か発音を選びます。',
  ],
  N063: [
    'Run the six synthetic examples or enter authorized reference times and pitches in seconds and Hz.',
    '6つの合成例を開くか、利用できる参照データの時刻と高さを秒・Hzで入力します。',
  ],
  N064: [
    'Listen to the original, half and double frequency. Check the spectrum before correcting only the selected range.',
    '原音、半分、2倍の周波数を聴き、スペクトルを確認して対象区間だけを修正します。',
  ],
  N065: [
    'Choose the export range and save a CSV. You can limit it to selected octave candidates.',
    '出力範囲を決めCSVを保存します。選んだオクターブ候補だけにも絞れます。',
  ],
  N066: [
    'Select a steady 0.8–6 s vowel or find a steady second. Listen before selecting it. Compare the two analyses, checking the reason for any hold.',
    '安定した母音を0.8〜6秒選ぶか、安定した1秒を探して試聴します。両解析を比べ、保留の理由を確認します。',
  ],
  N067: [
    'Select a short solo vowel, ceiling and window length. Compare six candidates before choosing a time and setting.',
    '短い独唱母音で上限と窓長を決め、6候補を比べて時刻と設定を選びます。',
  ],
  N068: [
    'Select a cell by note and 5 dB band. Listen to the corresponding vowel and original audio.',
    '音名と5dB刻みの欄を選び、該当する母音と原音を聴きます。',
  ],
  N069: [
    'Set the start in either plot. Play both views together and adjust their frequency scales separately.',
    '上下どちらかの図で開始点を選び、両方を一緒に聴きます。周波数軸は個別に変えられます。',
  ],
  N070: [
    'Choose a vowel and copy B to A as a reference. Change one variable at a time, such as F1 or F2.',
    '母音を選び、BからAにコピーして基準にします。基本周波数やF1・F2などを1つずつ変えます。',
  ],
  N071: [
    'Add a reviewer and annotation or import morae, notes, techniques or breaths. Choose layers to merge and export separately.',
    '評価者と区間注釈を入力するか、モーラ、音符、技法、ブレスを読み込み、統合と出力の層を選びます。',
  ],
  N072: [
    'Open real two-channel EGG and mic data. Check sides and polarity, match two sync points and preview.',
    '実測EGGとマイクの2チャンネルを開き、左右と極性を確かめ、同期点を2つ合わせて試聴します。',
  ],
  N073: [
    'Listen to two repeatedly missed notes. Pick the interval, hum it, then return to the lyrics and change key.',
    '苦手な2音を聴き、音程差を選んでハミングします。歌詞に戻り、別のキーでも試します。',
  ],
  N074: [
    'Set length, scale, plays, pickup, rests and ties. Tap only new attacks from the first note.',
    '小節数、音階、再生回数、弱起、休符、タイを設定し、最初から新しい発音だけを打ちます。',
  ],
  N075: [
    'Set range, leaps, accidentals, rests and meter. Review the score in teacher view before a new sight-reading attempt.',
    '音域、跳躍、臨時記号、休符、拍子を決めます。先生画面で譜面を承認し、新しい旋律を視唱します。',
  ],
  N076: [
    'Set the tonic, transposition and key change. Keep only the notation or solfège you want to see.',
    '主音、移調、転調の位置を決め、数字譜、移動ド、固定ド、五線譜から見たいものだけ残します。',
  ],
  N077: [
    'Record one sound per beat. Set BPM and the first reference beat. Review initial offset and drift per beat separately.',
    '1拍に1回発音して録音します。BPMと基準拍を決め、最初のずれと拍ごとの変化を分けて見ます。',
  ],
  N078: [
    'Choose a meter or load it from the score. Use + for groups and spaces between bars. Adjust the offbeat.',
    '拍子を選ぶか楽譜から読み込み、拍のまとまりは＋、小節間は空白で区切り、裏拍を調整します。',
  ],
  N079: [
    'Tap each vowel on the screen, with Space or with an assigned pedal. Save the intervals for another attempt.',
    '母音ごとに画面、スペースキー、割り当てたペダルで拍を打ち、間隔を保存します。',
  ],
  N080: [
    'Choose a drone, interval and tuning system. Move the upper voice by ear before checking the target.',
    '持続音、音程、調律を選びます。耳で上声を動かし、基準を確かめます。',
  ],
  N081: [
    'Listen for the same note in chords A and B. Identify its role in each and sing different resolutions.',
    'AとBで共通の音を聴き、各和音での役割を選んで、異なる解決方向を歌います。',
  ],
  N082: [
    'Set a comfortable range and number of targets. Start the mic and hum each target for 0.45 seconds.',
    '楽な音域と目標数を決め、マイクを開始して各音を0.45秒ハミングします。',
  ],
  N083: [
    'Choose matched takes and a trial count. Hear A and B, identify X or choose unsure, then rate your preference.',
    '同条件の2録音と試行数を決めます。A・Bを聴き、Xを選ぶか不明と答え、好みは最後に記録します。',
  ],
  N084: [
    'Select three to eight takes and one criterion. Listen by number and rate each from 1 to 5.',
    '3〜8件の録音と基準を1つ選び、番号順に聴いて1〜5で評価します。',
  ],
  N085: [
    'Choose a mora and previous take. Set the playback order and gap, hear the three clips, then move to the next mora.',
    'モーラと前の録音を選び、再生順と間隔を決めます。3つを続けて聴いて次のモーラに進みます。',
  ],
  N086: [
    'Choose excerpts from different takes. Set the edit point, crossfade length and split, then audition the join.',
    '録音ごとに使う部分を選び、切替点、クロスフェードの長さ、境界前の割合を決めて試聴します。',
  ],
  N087: [
    'Set the replacement range. Check breaths and consonants, choose a boundary and listen from two beats earlier.',
    '録り直す範囲を決め、ブレスや子音の候補を確認して境界の2拍前から聴きます。',
  ],
  N088: [
    'Choose the note and protect consonants and ornaments. Compare previews at 0, 25, 50 and 100%.',
    '1音を選び、保護する子音と装飾音を確認して、0・25・50・100%で試聴します。',
  ],
  N089: [
    'Choose another take. Set consonants, vowels and endings to partial alignment, locked or unchanged.',
    '別の録音を選び、子音、母音、語尾ごとに部分補正、固定、そのままを選びます。',
  ],
  N090: [
    'Select breath and sibilance candidates. Hear only the removed sound with Δ and protect words or individual sounds.',
    'ブレスや歯擦音を選び、Δで減る音だけを聴いて単語全体か個別の音を保護します。',
  ],
  N091: [
    'Set export level and guide inclusion. Alternate mix and solo at peak and masked moments.',
    '出力音量とガイドの有無を決め、ピークや埋もれやすい時刻でミックスと歌を交互に聴きます。',
  ],
  N092: [
    'Choose BPM and beats per bar. Loop the phrase, select the next layer and record on the bar.',
    'BPMと小節の拍数を決めてループします。次の層を選び、小節に合わせて録音します。',
  ],
  N093: [
    'Enter a chord or select an example. Change the inversion and hear the bass, target note and whole chord.',
    'コードを入力するか例から選び、転回形を変えてベース、歌う音、和音全体を聴きます。',
  ],
  N094: [
    'Choose the basic split or optional HT-Demucs 6s. Check time and space, then listen to the separated tracks.',
    '簡易分離か追加のHT-Demucs 6sを選び、時間と容量を確認して各トラックを聴きます。',
  ],
  N095: [
    'Compare lead and backing vocals on a short range. Hear the difference with Δ, then swap parts or exclude from scoring.',
    '短い範囲でリードとコーラスを比べ、Δで差を聴き、声部の入替か評価からの除外を選びます。',
  ],
  N096: [
    'Choose the score and part. Align to the guide or take and check proposed bar positions against the audio.',
    '楽譜と声部を選んでガイドか録音に合わせ、小節位置の候補を原音と照合します。',
  ],
  N097: [
    'Enter song and backing times for the same moments. Set a threshold, align, then measure again.',
    '原曲と伴奏で同じ瞬間の時刻を指定し、しきい値を決めて整列後に再測定します。',
  ],
  N098: [
    'Open a photo or PDF. Adjust tilt and staff area. Check each symbol’s type, pitch, duration and bar.',
    '写真やPDFの傾きと五線範囲を合わせ、記号ごとに種類、高さ、長さ、小節を確認します。',
  ],
  N099: [
    'Check the score before exporting MusicXML or MIDI. Reopen the saved file to compare it with the score.',
    'MusicXMLやMIDIの出力前に確認し、保存したファイルを開き直して譜面と比較します。',
  ],
  N100: [
    'Mark notes and symbols where playback should wait. Decide whether voice can resume it at each point.',
    '待つ音と記号を指定し、各位置で声による再開を許可するか決めます。',
  ],
  N101: [
    'Name sections, duplicate or reorder them, and choose which part and backing to bring forward.',
    '区間に名前を付けて複製や並べ替えを行い、強調する声部と伴奏を選びます。',
  ],
  N102: [
    'Select a new backing or saved version. Listen to A and B at shared bars and adjust misaligned bars.',
    '新しい伴奏か保存版を選び、共通小節でA・Bを聴いてずれた箇所を調整します。',
  ],
  N103: [
    'Select a starting bar and 16 or 32 bars. Check pickups, transposition, intro, pauses and spoken introduction.',
    '開始小節と16・32小節を選び、弱起、移調、前奏、停止、自己紹介を確認します。',
  ],
  N104: [
    'Open a video or submission. Enter the required length, intro rules, orientation, format, codec and filename.',
    '映像や提出ファイルを開き、指定時間、自己紹介の扱い、向き、形式、コーデック、名前を設定します。',
  ],
  N105: [
    'Choose your part and a reference. Practice at 100, 60, 30 and 0% support for your part.',
    '自分の声部と比較相手を選び、自声部の補助を100、60、30、0%と下げて練習します。',
  ],
  N106: [
    'Pair your entry with the other part’s last word. Use piano or a recording in the same key and tempo as a cue.',
    '自分の入りと相手の語尾を組にし、鍵盤か同じ曲・キー・速さの録音を合図にします。',
  ],
  N107: [
    'Set range, version, open part and reference beat. Include only authorized guide material for your partner.',
    '範囲、版、空きパート、基準拍を決め、許可を得たガイドだけを相手用に保存します。',
  ],
  N108: [
    'Choose a part, bar and note. Edit a score mark, breath, lyric or reading and check the conductor’s change.',
    '声部、小節、音符を選び、記号、ブレス、歌詞、読みを修正して指揮者の変更を確認します。',
  ],
  N109: [
    'Add a take with backing to the set. Check both ends, gaps, lyric version, key, count-in and pedal.',
    '伴奏付き録音を曲順に追加し、両端、空白、歌詞の版、キー、カウント、ペダルを確認します。',
  ],
  N110: [
    'Test 392 Hz on the default output. When prompted, select the device you heard. Confirm that only your earpiece plays 784 Hz.',
    '既定の出力で392 Hzを聴き、求められた場合はその機器を選びます。784 Hzがイヤホンだけで聞こえることを確認します。',
  ],
  N111: [
    'Save chorus and bridge bars and a count-in. Use C, B, N or an assigned pedal on stage.',
    'サビとブリッジの小節、カウントを保存し、舞台ではC・B・Nキーかペダルで操作します。',
  ],
  N112: [
    'Choose a role and entry cue. Open ChordPro with chords in square brackets and check the display.',
    '役割と入りの合図を決め、角括弧にコードを書いたChordProを開いて表示を確認します。',
  ],
  N113: [
    'Narrow the requested range. Listen to the earlier take, teacher model and resubmission, then record your evidence.',
    '指定範囲を絞り、指摘前、先生の見本、再提出を聴いて判断の根拠を残します。',
  ],
  N114: [
    'Open a video question from K07 or Today. Loop the marked scene, record a practice take and link it.',
    'K07か今日の映像質問を開き、印の前後を繰り返して練習を録音し、関連付けます。',
  ],
  N115: [
    'Select a guide excerpt, lead-in beats and materials. Check the actual audio, lyrics, notes and original position.',
    'ガイドの範囲、先行拍、共有素材を選び、抜粋音、歌詞、音符、原曲の位置を確認します。',
  ],
  N116: [
    'Choose start, end and audio track. Turn off picture for audio-only WAV. Check both ends before attaching.',
    '開始、終了、音声トラックを指定します。音声だけのWAVは映像を外し、両端を確認して添付します。',
  ],
  N117: [
    'Set up the rubric and add consented excerpts. Give each reviewer an alias and rate without identities.',
    '評価表を作って同意のある一節を登録し、評価者ごとに別名を付け、情報を隠して評価します。',
  ],
  N118: [
    'Set lesson and target dates, then sort. Open the first question or primary submission and choose dates to export.',
    'レッスン日と目標日を決めて並べ替え、最初の質問や代表提出を開き、出力する日を選びます。',
  ],
  N119: [
    'Check individual consent in K08. Open a shared trouble spot and choose a follow-up exercise.',
    'K08で個別の集計同意を確認し、共通の難所から補習課題を開いて練習を選びます。',
  ],
  N120: [
    'Connect the group. The teacher sends a question and participants opt in before answering anonymously.',
    'グループを接続して先生が質問を送ります。各自が匿名集計への参加を選んで答えます。',
  ],
  N121: [
    'For each goal, choose first, latest and sight-reading clips. Mark missing attempts and add teacher notes. Export only selected clips with consent.',
    '目標ごとに初回・直近・初見の範囲を選び、未実施を区別します。講師の根拠を記し、同意済みの必要な部分だけを書き出します。',
  ],
  N122: [
    'Open a .stv reply or submission and compare the assignment, submission ID, version, time and text. Append or keep it separately. Check again when you have the original.',
    '.stv の提出物や返事を開き、元の課題・提出番号・版・時刻・内容を確認します。追記または別に保存し、元の課題が届いたら再確認します。',
  ],
  N123: [
    'Open search or press Ctrl+K and describe the difficulty. If the issue is unclear, compare the pitch and rhythm examples and open the matching tool. Or enter a song title, sound or tool ID.',
    '検索ボタンまたは Ctrl+K で悩みを入力します。音程かリズムか迷ったら合成例を聴き比べ、必要なツールを開きます。曲名・発音・ツール番号でも探せます。',
  ],
  N124: [
    'Choose a range in F07 and add a MIDI, MusicXML or MXL score. Switch between guide and score notes. In K04, draft a question, then open the lesson or cancel.',
    'F07 で区間を選んで MIDI・MusicXML・MXL を追加し、ガイドと楽譜を切り替えます。K04 で質問を書き、レッスンを開くか取り消します。',
  ],
  N125: [
    'Note your input, headphones and direct monitoring. Stop app audio and turn off one return path at a time. Speak for 2.5 seconds, listen for doubling and recheck latency.',
    '入力・イヤホン・直接モニターを記録し、アプリの音を止めて返しを一つずつ切ります。2.5 秒話して二重に聞こえる箇所を記し、遅延を再測定します。',
  ],
  N126: [
    'Sample room noise in A and a consistent reference note in B. Save your room and position. Repeat there under the same conditions and compare raw and adjusted playback.',
    'A に環境音、B に同じ高さの基準音を取り、場所と位置を保存します。同じ条件で再測定し、原音と試聴用の補正音を比べます。',
  ],
  N127: [
    'Preview and restore an interrupted take in L03. Choose its song and mark the same two events in both recordings. Verify the version and play them together.',
    'L03 で中断した録音を試聴して復元します。曲を選び、両方で同じ二つの位置を指定します。版を確認して同時に聴きます。',
  ],
  N128: [
    'Prepare offline use in your browser. Open the offline check from Today or an assignment and choose a lesson and engines. Test ZIPA and RomajiASR for Japanese. Assign alternatives to missing steps.',
    'ブラウザーでオフラインの準備をし、今日または課題から次の授業とエンジンを検査します。日本語の発音は ZIPA と RomajiASR を試し、使えない手順の代わりを指定します。',
  ],
  N129: [
    'Select recordings, lessons and attachments. Switch between .stv and protected .stv1 and check the table. Enter the passphrase twice for .stv1.',
    '録音・レッスン・添付を選び、.stv と保護付き .stv1 を切り替えて表を確認します。.stv1 はパスフレーズを二度入力します。',
  ],
  N130: [
    'Choose saved songs and a size limit. Save every .stvp1 file. To restore, select the complete set, check references and listen to a sample in a new profile.',
    '保存曲と最大サイズを選び、すべての .stvp1 ファイルを保存します。復元は一式を選択し、参照を確認して新しいプロフィールで試聴します。',
  ],
  N131: [
    'Open from take review. Use left and right to move by note, up and down for notes outside the tolerance, P for your take, G for the guide and R to retry the range.',
    'テイクの復習から開きます。左右で音を移動し、上下で許容範囲を外れた音を探します。P で自分の声、G でガイドを聴き、R でその区間を録音します。',
  ],
  N132: [
    'Start the monitor, sing briefly, then freeze pitch rewind. Select a pattern within the last eight seconds, listen to the synthesized cue and record a new attempt.',
    'モニターを開始して短く歌い、ピッチの巻き戻しを止めます。直近 8 秒から音型を選び、合成したお手本を聴いて録音します。',
  ],
  N133: [
    'Review the tempo history and record at an untested BPM. Return to the full recorded phrase to change the reference take.',
    'テンポ別の記録を確認して未挑戦の BPM で録音します。基準テイクを変えるときは録音したフレーズ全体に戻ります。',
  ],
  N134: [
    'Mark demonstrations, questions and replies at their original times. Merge split items, then search by kind or word. Send a timestamp to K04 for a question.',
    '元の時刻に実演・質問・回答を記します。分割された項目は次とまとめ、種類や語句で検索して聴きます。質問はその時刻で K04 に残せます。',
  ],
  N135: [
    'Set the target pitch, tolerance and level limits. Start monitoring and log only the time you want to keep at the end.',
    '目標音・許容幅・音量の上下限を設定し、モニターを開始します。終了後に必要な時間だけ記録します。',
  ],
  N136: [
    'Mute the backing. Capture room noise in A and change pitch while singing into B. Listen to a persistent narrow band in both and discard the samples.',
    '伴奏を止め、A に環境音、B に高さを変えた声を取ります。共通して残る狭い帯域を両方で聴き、サンプルを破棄します。',
  ],
  N137: [
    'Connect a student window in the browser. Choose the passage and reveal the target when needed. Set speed, pauses and order on the teacher side. Use one screen if necessary.',
    'ブラウザーで生徒用の窓を接続して区間を選び、必要なときに目標を表示します。講師側で速さ・待ち時間・順序を決めます。一画面でも進められます。',
  ],
  N138: [
    'Edit roles, lines and order, then start the turn display. Check handoff times after splitting a line. Confirm consent on each turn before individual recording.',
    '役割・歌詞・順番を編集し、交代表示を始めます。行を分けたら交代時刻を確認し、個人録音はその都度同意を確かめます。',
  ],
  N139: [
    'Add a rehearsal, public title, part, bars and instructions. Enter aliases, parts and attendance. Preview the piano for each member and save the catch-up ZIP.',
    '練習を作り、配布用の曲名・声部・小節・指示を入れます。メンバーの仮名・パート・出欠を登録し、各自の鍵盤音を確認して補習用 ZIP を保存します。',
  ],
  N140: [
    'Choose Sa and degree names. Set allowed motion by degree and adjust the drone and rhythm separately. Listen to the synthesized cue and record in scale degrees.',
    '基準の Sa と音名を選び、各音で許容する動きを決めます。持続音とリズムを別々に調整し、合成音を聴いて階名で録音します。',
  ],
  N141: [
    'Describe the external effect and its state. For a separate dry signal, check left and right, then apply to the next take. Listen to the processed channel after recording.',
    '外部エフェクトの名前と状態を記します。原音が別なら左右を確かめて次の録音に適用し、録音後に処理音だけを聴きます。',
  ],
  N142: [
    'Select a Japanese word or phrase and note whether you used a training aid. Record speech, a single pitch and the melody in order. Compare where the vowels begin.',
    '日本語の単語や一節を選び、器具の使用を記します。朗読・一音・旋律の順に録音し、続けて聴いて母音が始まる位置を比べます。',
  ],
  N143: [
    'Trim your own demonstration to 90 seconds or less. Choose two patterns, a Strawberry Prince song and a question. Check and save a .stlesson file. Open it to try all four steps.',
    '自分の実演を 90 秒以内に切り、基本・簡単な音型、すとぷりの曲、質問を選びます。確認して .stlesson を保存し、受け取った端末で四つの手順を開きます。',
  ],
  N144: [
    'Select one piano-roll note and drag to draw. Arrows change time or pitch by 10 cents. Hold Shift for eight steps or a semitone. Compare estimate, target and voice, then record a copy.',
    'ピアノロールの一音を選び、ドラッグして描きます。左右で時刻、上下で 10 セント、Shift で 8 コマ・半音ずつ動かします。推定音・目標・自分の声を聴き、コピーで録音します。',
  ],
}

// Extract the Korean action column at build time and when preparing handouts.
export function koreanInstructions(markdown: string) {
  const actions: Record<string, string> = {
    JP: '곡을 고르고 건반을 들어 본 뒤 ‘이 소절로 시작’을 눌러 녹음하세요. 모라를 누르면 그 소리를 다시 듣고 앞뒤를 함께 부르거나 질문을 남길 수 있습니다. ‘미확인’을 누르면 위치와 이유를 봅니다. ‘느리게 준비’로 원래 녹음을 남겨 둔 채 연습할 수 있습니다. 음형과 빠르기는 연습용입니다. 첫 Tab으로 소절 버튼 바로가기를 찾을 수 있습니다. 모라 줄에서는 ← →로 옮기고 Enter로 고르세요.',
  }
  for (const [, key, action] of markdown.matchAll(
    /^\| (CV|[A-L]\d{2}|N\d{3}) \| [^|\n]+ \| ([^|\n]+) \| [^|\n]+ \|\r?$/gm,
  )) {
    if (actions[key]) throw new Error('Duplicate practice instruction: ' + key)
    actions[key] = action.replace(/[*\x60]/g, '')
  }
  return actions
}

// A legacy tool and its revisions share one panel (K08 has two revisions).
export function usageKeys(id: string) {
  const panel = revised[id] ?? id
  return [...new Set([id, panel, ...Object.keys(revised).filter((k) => revised[k] === panel)])]
}
