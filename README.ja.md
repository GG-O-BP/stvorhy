<h1 align="center"><img src="docs/showcase/stvorhy.svg" width="100%" alt="すとぼり · Stvorhy · 스토보리"></h1>

<p align="center">
  <a href="README.md">한국어</a>　 /　 <b>日本語</b>　 /　 <a href="README.en.md">English</a>
</p>

<p align="center">
  <strong>どの音で、音程が揺れたんだろう？</strong><br>
  お手本と自分の声を重ねて見ながら、気になる一音から歌い直せるボーカル練習アプリです。
</p>

<p align="center">
  <a href="#初めての録音">録音</a> · <a href="#ビルドとテスト">起動</a> · <a href="docs/guide.ko.md">使い方（韓）</a> · <a href="#ライセンス">ライセンス</a>
</p>

## [スキスキ星人](https://www.youtube.com/watch?v=FmG1Sbb2n0A) · すとぷり

サビの二つ目の「ス」にカーソルを合わせました。白い線を上からたどると、**F4** に届いた瞬間の音量、倍音、波形を順に確認できます。

[![Linux デスクトップの統合表示。3.59 秒の「ス」で揃えた音程、音量、スペクトログラム、波形](docs/showcase/desktop-combined.png)](docs/showcase/desktop-combined.png)

<p align="center">
  <b>Linux</b>　 /　 <a href="docs/showcase/desktop-pitch.png">音程</a> · <a href="docs/showcase/desktop-spectrum.png">波形</a> · <a href="docs/showcase/desktop-download.png">書き出し</a>
</p>

薄紫は試聴音源からボーカルを分離して解析したお手本、黄緑は比較用の合成音声です。画面の操作項目は韓国語です。日本語の発音をハングルで表記し、一部の音節とタイミングを手動で調整しました。

### Android で同じ瞬間を見る

<p align="center">
  <a href="docs/showcase/android-pitch.png"><img width="32%" src="docs/showcase/android-pitch.png" alt="音程と音量。音節ごとにお手本と自分の声を比較"></a>
  <a href="docs/showcase/android-spectrum.png"><img width="32%" src="docs/showcase/android-spectrum.png" alt="スペクトログラムと波形。二つの声の倍音と強さを比較"></a>
  <a href="docs/showcase/android-combined.png"><img width="32%" src="docs/showcase/android-combined.png" alt="統合表示。四つのグラフと録音ボタンを一画面に表示"></a>
</p>

左から **音程と音量**、**スペクトログラムと波形**、**統合** です。発音は音程グラフのみに表示されます。[全画面表示](docs/showcase/android-full.png)でも録音の開始と停止ができます。

### 二つの画面でフレーズをたどる

<p align="center">
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/desktop.mp4"><img src="docs/showcase/desktop.gif" width="72%" alt="Linux アプリでサビをたどりながら三つのタブを切り替え、全画面表示にする様子"></a>
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/android.mp4"><img src="docs/showcase/android.gif" width="21%" alt="Android アプリで同じフレーズをたどる無音のデモ"></a>
</p>

<p align="center">
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/desktop.mp4"><b>↓&nbsp;Linux&nbsp;MP4</b></a>　 ·　 <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/android.mp4"><b>↓&nbsp;Android&nbsp;MP4</b></a>
</p>

Linux アプリと Android 15 エミュレーターで再生位置を少しずつ動かし、撮影した画面をゆっくりつないだ無音の動画です。プレビューを選ぶと MP4 をダウンロードできます。原曲は[すとぷりの公式MV](https://www.youtube.com/watch?v=FmG1Sbb2n0A)でお楽しみください。

## 初めての録音

1. **マイクをオンにする。** [デスクトップ](docs/showcase/desktop-start.png)も [Android](docs/showcase/android-start.png) も、起動時は空の自由練習画面です。「모니터」で入力を確認して「녹음」を押します。マイクなしで試すには **트레이닝 → 합성 예시 열기** で合成サンプルを開きます。
2. **一音だけ歌い直す。** 「곡 불러오기」で利用許諾のある音源を開き、発音を表示します。音節をタップするとその位置に移動します。グラフをドラッグすると、選んだ範囲を繰り返せます。
3. **録音を聴き比べる。** 「레슨 기록」で同じ箇所を重ねて聴き、メモを残せます。WAV と三種類のグラフ動画を書き出せます。動画では発音を[グラフの下の字幕](docs/showcase/captions.png)に表示します。

音声解析と AI 推論は端末内で行います。録音や曲は自動で同期されないため、アプリやブラウザーのデータを削除する前にバックアップしてください。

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

開発サーバーは `npm run dev` で起動します。Web 版では **환경 설정 → 오프라인 사용 준비** でモデルと教材を端末に保存できます。ローカル Web 版と Linux 版で YouTube から読み込むには Python 3.10 以上とインターネット接続が必要です。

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
