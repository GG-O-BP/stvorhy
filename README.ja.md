<h1 align="center"><img src="docs/showcase/stvorhy.svg" width="100%" alt="すとぼり · Stvorhy · 스토보리"></h1>

<p align="center">
  <a href="README.md">한국어</a>　 /　 <b>日本語</b>　 /　 <a href="README.en.md">English</a>
</p>

<p align="center">
  <strong>すとぼり · ボーカル練習とレッスンのための録音・分析アプリ</strong><br>
  歌いながらお手本と自分の音程をリアルタイムで見比べ、同じフレーズを違う歌い方で録音して聴き比べられます。
</p>

<p align="center">
  <a href="#初めての録音">録音</a> · <a href="#ビルドとテスト">起動</a> · <a href="docs/guide.ko.md">使い方（韓）</a> · <a href="#ライセンス">ライセンス</a>
</p>

## 主な機能

| 練習の場面 | すとぼりでできること |
| --- | --- |
| 発声練習 | 開始音とテンポを決めて、音階、オクターブの跳躍、ロングトーンを練習します。鍵盤で基準音を聴いてから、同じ高さで歌えます。 |
| 曲の準備 | 音源からボーカルと伴奏を分離したり、別の伴奏を読み込んだりできます。声域に合わせてキーを変え、速いパッセージはテンポを落として練習できます。 |
| 区間録音 | グラフ上でフレーズの前後に余裕を持たせて範囲を選びます。伴奏の音量を保ったまま、ガイドの音量を少しずつ下げて録音できます。 |
| テイクの比較 | 同じ区間の録音を重ねて、拍に対する歌い出しのタイミング、最後の音の長さ、強弱の変化を比べます。 |
| レッスンと復習 | 生徒ごとに録音と時刻付きのメモを保存し、課題やフィードバックをやり取りできます。録音は WAV やグラフ付きの動画で書き出せます。 |

## お手本と自分の声を比べる

統合表示では、音程、音量、スペクトログラム、波形が同じ時間軸に並びます。音が切り替わるところに再生位置を合わせると、それぞれの声が次の音に届くタイミングと、そのときの音量を確認できます。

[![Linux の統合表示で再生位置に揃えた音程、音量、スペクトログラム、波形](docs/showcase/desktop-combined.png)](docs/showcase/desktop-combined.png)

<p align="center">
  <b>Linux</b>　 /　 <a href="docs/showcase/desktop-pitch.png">音程</a> · <a href="docs/showcase/desktop-spectrum.png">波形</a> · <a href="docs/showcase/desktop-download.png">書き出し</a>
</p>

薄紫は試聴音源からボーカルを分離して解析したお手本、黄緑は比較用の合成音声です。この画面例の表示言語は韓国語です。日本語の発音をハングルで表記し、一部の音節とタイミングを手動で調整しました。

### Android でグラフを切り替える

<p align="center">
  <a href="docs/showcase/android-pitch.png"><img width="32%" src="docs/showcase/android-pitch.png" alt="サビでのお手本と合成音声の音程と音量の変化"></a>
  <a href="docs/showcase/android-spectrum.png"><img width="32%" src="docs/showcase/android-spectrum.png" alt="スペクトログラムと波形。二つの声の倍音と強さを比較"></a>
  <a href="docs/showcase/android-combined.png"><img width="32%" src="docs/showcase/android-combined.png" alt="統合表示。四つのグラフと録音ボタンを一画面に表示"></a>
</p>

左から **音程と音量**、**スペクトログラムと波形**、**統合** です。発音は音程グラフのみに表示されます。[全画面表示](docs/showcase/android-full.png)でも録音の開始と停止ができます。

### デスクトップとモバイルの操作動画

<p align="center">
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/desktop.mp4"><img src="docs/showcase/desktop.gif" width="72%" alt="Linux アプリでサビをたどりながら三つのタブを切り替え、全画面表示にする様子"></a>
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/android.mp4"><img src="docs/showcase/android.gif" width="21%" alt="Android アプリで同じフレーズをたどる無音のデモ"></a>
</p>

<p align="center">
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/desktop.mp4"><b>↓&nbsp;Linux&nbsp;MP4</b></a>　 ·　 <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/android.mp4"><b>↓&nbsp;Android&nbsp;MP4</b></a>
</p>

Linux アプリと Android 15 エミュレーターで再生位置を少しずつ動かし、撮影した画面をゆっくりつないだ無音の動画です。プレビューを選ぶと MP4 をダウンロードできます。原曲は[すとぷりの公式MV](https://www.youtube.com/watch?v=FmG1Sbb2n0A)でお楽しみください。

## 初めての録音

[デスクトップ](docs/showcase/desktop-start.png)も [Android](docs/showcase/android-start.png) も、起動すると自由練習画面が開きます。「モニター」でマイク入力を確認します。マイクなしで試すには **トレーニング → 合成音声のデモを開く** で合成サンプルを開きます。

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
<summary><b>ブラウザーで起動する</b>　·　Node.js 24</summary>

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

Node.js 24 と [Windows 用の Tauri 開発環境](https://v2.tauri.app/start/prerequisites/)を用意します。Microsoft C++ Build Tools、WebView2、Rust の MSVC ツールチェーン、Tauri CLI 2 が必要です。プロジェクトのルートで次のコマンドを実行すると、インストーラーの作成を省いて実行ファイルをビルドできます。

```cmd
npm ci
cargo tauri build --no-bundle
```

YouTube から曲を読み込む場合は、`python --version` と `node --version` の両方が実行できることを確認してください。

</details>

<details>
<summary><b>Linux 版と Android 版のビルド・テスト</b>　·　Rust / Tauri</summary>

`npm ci` を実行し、[Tauri の開発環境](https://v2.tauri.app/start/prerequisites/)、Rust、Tauri CLI 2 を用意します。Linux では GTK 3 と WebKitGTK 4.1、Android では SDK 37、NDK 27.3、Java 21 と各アーキテクチャの Rust ターゲットが必要です。APK は順番にビルドし、配布用 APK にはご自身の鍵で署名します。

```sh
cargo tauri build --bundles deb
cargo tauri android build --apk --split-per-abi -t aarch64
cargo tauri android build --apk --split-per-abi -t x86_64
npm test
npm run audit:references
```

韓国語の資料　 [モデルと解析の限界](MODELS.md) · [テスト手順](tests/README.md) · [配布前の確認事項](DISTRIBUTION.md)

</details>

## 名前の由来

制作者は **すとぷり（스토푸리）** のファンです。グループ名から着想を得て Stvorhy と名付けました。日本語では **すとぼり**、韓国語では **스토보리** と書きます。ファンが独自に制作したプロジェクトです。

デモ曲[「スキスキ星人」](https://www.youtube.com/watch?v=FmG1Sbb2n0A)は、歌がすとぷり、作詞・作曲がナユタン星人です。原曲の音源やミュージックビデオはリポジトリに含まれません。

## ライセンス

すとぼり独自のソースコードには [MPL 2.0](LICENSE) が適用されます。Ngan と Praat WASM、Android ではさらに youtubedl-android を組み込んだプログラム全体は [GPLv3](public/licenses/GPL-3) の条件で配布します。対象となる独自のファイルは引き続き MPL 2.0 でも再利用できます。実行ファイルの配布には、そのバージョンに対応した完全なソースの提供が必要です。

外部のコード、モデル、フォント、楽曲などは各権利者の条件に従います。[適用範囲](public/NOTICE.txt) · [第三者の権利表示](public/THIRD-PARTY.txt) · [配布の手引き](DISTRIBUTION.md)
