<h1 align="center"><img src="docs/showcase/stvorhy.svg" width="100%" alt="すとぼり · Stvorhy · 스토보리"></h1>

<p align="center">
  <a href="README.md">한국어</a>　 /　 <b>日本語</b>　 /　 <a href="README.en.md">English</a>
</p>

<p align="center">
  <strong>すとぼり · ボーカル練習とレッスンのための録音・分析アプリ</strong><br>
  歌いながらガイドと自分の音程を見比べ、録音後は同じ拍でテイクを切り替えて聴き比べられます。
</p>

<p align="center">
  <a href="#初めての録音">録音</a> · <a href="#ビルドとテスト">起動</a> · <a href="docs/guide.ko.md">使い方（韓）</a> · <a href="#ライセンス">ライセンス</a>
</p>

<p align="center">
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/desktop.mp4"><img width="72%" src="docs/showcase/desktop.gif" alt="Chrome で合成フレーズの一音節を聴き、グラフを切り替えて強弱を変える様子"></a>
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/android.mp4"><img width="22%" src="docs/showcase/android.gif" alt="Android アプリでメロディー練習を開き、表示を切り替えて全画面で再生する様子"></a>
</p>

<p align="center">
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/desktop.mp4"><b>Linux · Chrome ↗ MP4</b></a>　 /　 <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/android.mp4"><b>Android 16 ↗ MP4</b></a><br>
  合成音を使った無音の操作動画です。左は Linux の Chrome、右は Android 16 エミュレーターで、表示言語は韓国語です。
</p>

## 同じ G4 でも、どれくらい低い？

左の動画で使ったフレーズの **2.28 秒**、「에（エ）」のところで止めてみます。白いガイドは 392.0 Hz、黄緑のテイクは 383.4 Hz。どちらも表示は G4 ですが、テイクのほうが **38 セント低く**なっています。

[![「에」の位置で音程、音量、スペクトログラム、波形を同じ再生線に揃えた統合表示](docs/showcase/desktop-combined.png)](docs/showcase/desktop-combined.png)

<p align="center">
  <a href="docs/showcase/desktop-pitch.png">音程と強弱</a> · <a href="docs/showcase/desktop-spectrum.png">波形と周波数</a> · <a href="docs/showcase/desktop-download.png">書き出し設定</a> · <a href="docs/showcase/captions.png">動画に付いた字幕</a>
</p>

再生を止めてグラフ上の**歌詞**を押すとガイドが、同じ位置の**黄緑の線**を押すと自分の声が聴けます。線の高さが音程、光の広がりが音量です。dBFS の横にあるボタンで強弱の表示を光・幅・粒・線から選べます。

### 一音だけ変えて聴き、歌ってみる

<p align="center">
  <a href="docs/showcase/studio-syllable.png"><img width="32%" src="docs/showcase/studio-syllable.png" alt="スマートフォン幅のブラウザーで「에」を選択し、目標との音程差を表示"></a>
  <a href="docs/showcase/studio-dynamics.png"><img width="32%" src="docs/showcase/studio-dynamics.png" alt="メロディー練習で G4 の一部分だけを 5 dB 下げた画面"></a>
  <a href="docs/showcase/studio-reprise.png"><img width="32%" src="docs/showcase/studio-reprise.png" alt="メロディー練習の最初の C4 を 3 回繰り返すガイド"></a>
</p>

1. **音節を選びます。** 左は「에」を選んだ画面です。中央と右の練習には、アプリ内の「メロディー練習」のデモを使います。
2. **変化を聴き取ります。** 耳のボタンを押して、G4 の一部だけを 5 dB 下げます。**聴き比べ**で二つの音の順番を入れ替えても、変更したほうがわかりますか？
3. **声に出してみます。** 最初の C4 で「歌ってみる」を押すと、同じ音が 3 回流れます。左の戻る矢印で元の曲とリピート区間に戻れます。

元の録音はそのまま残ります。ダウンロードした聴き比べの問題には両方の音声が入るので、共有する前に確認してください。

### Android で試す

**自由練習**で目のボタン（**デモを見る**）を押すと、マイクなしで「メロディー練習」が開きます。**3.20 秒**で止めて、上のタブを切り替えてみましょう。デモの声が A4 より 20 セント高い瞬間を三つの画面で見比べられます。

<p align="center">
  <a href="docs/showcase/android-pitch.png"><img width="32%" src="docs/showcase/android-pitch.png" alt="A4 より 20 セント高いデモの声の音程と音量"></a>
  <a href="docs/showcase/android-spectrum.png"><img width="32%" src="docs/showcase/android-spectrum.png" alt="3.20 秒でのガイドとデモの声のスペクトログラムと波形"></a>
  <a href="docs/showcase/android-combined.png"><img width="32%" src="docs/showcase/android-combined.png" alt="音程、音量、スペクトログラム、波形の統合表示"></a>
</p>

左から **音程と音量**、**スペクトログラムと波形**、**統合表示** です。[全画面表示](docs/showcase/android-full.png)でも録音の開始と停止ができます。

## 主な機能

**トレーニング → キャラボ歌唱** またはツール検索の **CV** から、全9課題を始められます。同じ台詞を二役で話し、歌い分け、順番を隠して聴き比べます。「復習とメモ」に次回のための気づきを残せます。[課題一覧と出典（韓国語）](docs/character-voice.ko.md)

**日本語ボーカルトレーナー**はトレーニングメニューかツール検索の **JP** から開けます。自由練習の「クイック練習」からも始められます。すとぷりのグループオリジナル曲12曲から短いフレーズを引用し、独自の練習用ピアノ音型に合わせて発音と拍を練習します。録音後、気になるモーラの前後だけを録り直せます。各ツール名の横の **使い方** を開くと、選択した区間を保ったまま手順を確認できます。[曲名と出典・N001〜N144 の使い方（韓国語）](docs/next-tools.ko.md)

| 練習の場面 | すとぼりでできること |
| --- | --- |
| 発声練習 | 開始音とテンポを決めて、音階、オクターブの跳躍、ロングトーンを練習します。鍵盤で基準音を聴いてから、同じ高さで歌えます。 |
| 曲の準備 | 音源からボーカルと伴奏を分離したり、別の伴奏を読み込んだりできます。声域に合わせてキーを変え、速いパッセージはテンポを落として練習できます。 |
| 区間録音 | グラフ上でフレーズの前後に余裕を持たせて範囲を選びます。伴奏の音量を保ったまま、ガイドの音量を少しずつ下げて録音できます。 |
| テイクの比較 | 同じ区間の録音を重ねて、拍に対する歌い出しのタイミング、最後の音の長さ、強弱の変化を比べます。 |
| レッスンと復習 | 生徒ごとに録音と時刻付きのメモを保存し、課題やフィードバックをやり取りできます。録音は WAV やグラフ付きの動画で書き出せます。 |

## 初めての録音

[デスクトップ](docs/showcase/desktop-start.png)も [Android](docs/showcase/android-start.png) も自由練習から始まります。マイクのボタンを押すと、録音せずに入力を確認できます。

ピアノ伴奏を使うには、初回に **リアルタイム伴奏 → NanoMaestro RT Light → モデルを入手** を選びます。モデルは非商用の用途に限り利用できます。**伴奏で録音** でマイクの音を録りながら歌えます。**伴奏のみ停止** を押しても録音は続きます。伴奏の録り込みを防ぐにはイヤホンをお使いください。[Android エミュレーターとブラウザーでの測定結果（韓国語）](docs/live-performance-20261224.ko.md)

1. **最後の音を長く伸ばすフレーズを選びます。** 「曲を読み込む」で使用許可のある音源を開きます。歌い出しの前に息を吸う余裕を取り、最後の音を離した後までグラフをドラッグして範囲を決めます。
2. **同じフレーズを二度録音します。** 一度目は最後の音を一定の音量で伸ばします。二度目は音の高さと長さを保ちながら、伸ばした音の後半で少しずつ声を弱めてみましょう。
3. **伴奏に合わせて二つの録音を聴き比べます。** どちらの歌い終わりが歌詞の余韻を引き立てますか？ 「レッスン履歴 → 比較」で一度目の録音を重ね、声を弱め始めたところから音程がどう変わったかを確認します。

次に試したいことを「レッスンノート」に書き留めておきましょう。録音は WAV または三種類のグラフ動画で書き出せます。発音データがある曲では[グラフの下に字幕](docs/showcase/captions.png)が付きます。

音声解析と AI 推論は端末内で行います。録音や曲は自動で同期されないため、アプリやブラウザーのデータを削除する前にバックアップしてください。

## 表示言語

**設定 → 表示言語** で 한국어、日本語、English から選べます。初期設定の **システム設定に従う** では、端末の言語リストの上から順に対応する言語を選びます。該当する言語がない場合は韓国語で表示します。選択はこの端末に保存されます。

録音中でも画面を再読み込みせずに切り替えられます。ガイドの解析言語、ハングルの発音表記、音名の表示方法、自分で書いたメモはそのままです。翻訳はアプリに含まれているので、オフラインでも使えます。従来の解析ツールを使う場合は **書き出し → すべてのCSVで従来の解析用列名を使う** をオンにしてください。

## ビルドとテスト

<details>
<summary><b>ブラウザーで起動する</b>　·　Node.js 26.15.1</summary>

基本モデルは同梱されています。リポジトリのルートで次のコマンドを実行し、[ローカルアプリ](http://127.0.0.1:1421)を開きます。

```sh
npm ci
sha256sum --check MODELS.sha256
npm run build
npm start
```

開発サーバーは `npm run dev` で起動します。Web 版では **設定 → オフライン利用の準備** でモデルと教材を端末に保存できます。ローカル Web 版とデスクトップ版で YouTube から読み込むには Python 3.10 以上とインターネット接続が必要です。

</details>

<details>
<summary><b>Windows 用実行ファイルのビルド</b>　·　Rust / Tauri</summary>

Node.js 26.15.1 と [Windows 用の Tauri 開発環境](https://v2.tauri.app/start/prerequisites/)を用意します。Microsoft C++ Build Tools、WebView2、Rust の MSVC ツールチェーン、Tauri CLI 2.13.1 が必要です。プロジェクトのルートで次のコマンドを実行すると、インストーラーの作成を省いて実行ファイルをビルドできます。

```cmd
npm ci
npm run tauri -- build --no-bundle
```

YouTube から曲を読み込む場合は、`python --version` と `node --version` の両方が実行できることを確認してください。

</details>

<details>
<summary><b>Linux 版と Android 版のビルド・テスト</b>　·　Rust / Tauri</summary>

`npm ci` を実行し、[Tauri の開発環境](https://v2.tauri.app/start/prerequisites/)、Rust 1.100.1 を用意します。Tauri CLI 2.13.1 は同梱の設定でインストールされます。Linux では GTK 3 と WebKitGTK 4.1、Android では SDK 37.2、Build Tools 37.0.0、NDK 30.0.16248370、CMake 4.4.5、Java 21 と各アーキテクチャの Rust ターゲットが必要です。APK は順番にビルドし、配布用 APK にはご自身の鍵で署名します。

```sh
npm run tauri -- build --bundles deb
npm run tauri -- android build --apk --split-per-abi -t aarch64
npm run tauri -- android build --apk --split-per-abi -t x86_64
npm test
npm run audit:references
```

韓国語の資料　 [モデルと解析の限界](MODELS.md) · [テスト手順](tests/README.md) · [配布前の確認事項](DISTRIBUTION.md)

</details>

## 名前の由来

制作者は **すとぷり（스토푸리）** のファンです。グループ名から着想を得て Stvorhy と名付けました。日本語では **すとぼり**、韓国語では **스토보리** と書きます。ファンが独自に制作したプロジェクトです。

[いちごのロゴ](public/mark.svg)は、ガイド・前のテイク・今回のテイクを同じ拍で切り替えられるように、三つの層が先端で重なる形にしました。再生ボタンの形をした種は、一音節を押して聴く操作を表しています。アプリ内では鍵盤やグラフに合わせて[黄緑のロゴ](src/berry.svg)を使っています。

## ライセンス

すとぼり独自のソースコードには [MPL 2.0](LICENSE) が適用されます。Ngan と Praat WASM、Android ではさらに youtubedl-android を組み込んだプログラム全体は [GPLv3](public/licenses/GPL-3) の条件で配布します。対象となる独自のファイルは引き続き MPL 2.0 でも再利用できます。実行ファイルの配布には、そのバージョンに対応した完全なソースの提供が必要です。

外部のコード、モデル、フォント、楽曲などは各権利者の条件に従います。[適用範囲](public/NOTICE.txt) · [第三者の権利表示](public/THIRD-PARTY.txt) · [配布の手引き](DISTRIBUTION.md)
