<h1 align="center"><img src="docs/showcase/stvorhy.svg" width="100%" alt="すとぼり · Stvorhy · 스토보리"></h1>

<p align="center">
  <a href="README.md">한국어</a>　 /　 <b>日本語</b>　 /　 <a href="README.en.md">English</a>
</p>

<p align="center">
  <strong>すとぼり · ボーカル練習とレッスンのための録音・分析アプリ</strong><br>
  Web、デスクトップ、Android で伴奏に合わせて歌い、テイクごとの音程や強弱、声質の違いを聴き比べられます。
</p>

<p align="center">
  <a href="#主な機能">主な機能</a> · <a href="#はじめに">はじめに</a> · <a href="docs/guide.ko.md">使い方（韓国語）</a> · <a href="#ビルドとテスト">ビルドとテスト</a> · <a href="#ライセンス">ライセンス</a>
</p>

<p align="center">
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/desktop.mp4"><img width="72%" src="docs/showcase/desktop.gif" alt="デスクトップで「スキスキ星人」を再生しながらグラフやミキサーを開く様子"></a>
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/android.mp4"><img width="22%" src="docs/showcase/android.gif" alt="Android アプリで「スキスキ星人」を再生し、表示を切り替えて全画面にする様子"></a>
</p>

<p align="center">
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/desktop.mp4">Linux · Chrome (MP4)</a>　·　<a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/android.mp4">Android 16 (MP4)</a>
</p>

使用曲はすとぷりの[「スキスキ星人」](https://www.youtube.com/watch?v=81f_GjSAT2w)（作詞・作曲 ナユタン星人）です。[試聴音源](https://music.apple.com/jp/album/スキスキ星人/1517740264?i=1517740836)から分離したガイドと、比較用の合成音声を表示しています。動画は Linux の Chrome と Android 16 エミュレーターで収録しました。音声はなく、画面の表示言語は韓国語です。

<details>
<summary><b>スクリーンショット</b></summary>

[![「スキスキ星人」のガイドと合成音声を並べたデスクトップの統合表示](docs/showcase/desktop-combined.png)](docs/showcase/desktop-combined.png)

<p align="center">
  <a href="docs/showcase/android-pitch.png"><img width="32%" src="docs/showcase/android-pitch.png" alt="合成ボーカルがガイドより高く弱く歌った箇所を示す Android のピッチグラフ"></a>
  <a href="docs/showcase/android-spectrum.png"><img width="32%" src="docs/showcase/android-spectrum.png" alt="Android で見るガイドとボーカルのスペクトログラムと波形"></a>
  <a href="docs/showcase/android-mixer.png"><img width="32%" src="docs/showcase/android-mixer.png" alt="トラックの音量と伴奏の位置を調整する Android のミキサー"></a>
</p>

**デスクトップ**　[音程と音量](docs/showcase/desktop-pitch.png) · [スペクトログラムと波形](docs/showcase/desktop-spectrum.png) · [統合表示](docs/showcase/desktop-combined.png) · [ミキサー](docs/showcase/desktop-mixer.png) · [書き出し設定](docs/showcase/desktop-download.png) · [動画の字幕](docs/showcase/captions.png)

**Android**　[音程と音量](docs/showcase/android-pitch.png) · [スペクトログラムと波形](docs/showcase/android-spectrum.png) · [統合表示](docs/showcase/android-combined.png) · [ミキサー](docs/showcase/android-mixer.png) · [全画面表示](docs/showcase/android-full.png)

</details>

## 主な機能

| 用途 | できること |
| --- | --- |
| 自由練習・発声 | 鍵盤で音域を確かめ、スケールやロングトーン、ビブラートを練習できます。歌声に合わせた[リアルタイムのピアノ伴奏](MODELS.md#자유-연습의-실시간-반주)も利用できます。 |
| 曲の練習 | 音源からボーカルと伴奏を分離したり、[別の伴奏をガイドに合わせたり](docs/backing-sync.md)できます。キーやテンポを変えて、好きな区間を繰り返せます。 |
| 録音・分析 | 歌いながらガイドボーカルと自分の声の音程や強弱をグラフで比べられます。録音後はテイクを切り替えながら、波形、倍音、声質の変化を比べられます。 |
| 歌唱表現 | [日本語ボーカルトレーナー](docs/next-tools.ko.md)で発音とリズムを練習し、[キャラボ歌唱](docs/character-voice.ko.md)で役に合わせて話し方や歌い方を変えてみましょう。 |
| レッスン・復習 | 生徒ごとに録音や課題、フィードバックを管理できます。[グループレッスン](docs/guide.ko.md#그룹-수업과-가곡-연습)では鍵盤やお手本の演奏を共有できます。 |
| 書き出し | 録音は WAV、分析データは CSV、グラフは動画として保存できます。歌詞がある曲では動画に字幕を付けられます。 |

## はじめに

ソースから Web 版を起動するには、Node.js 26.15.1 を用意し、リポジトリのルートで次のコマンドを実行します。基本の分析モデルはリポジトリに含まれています。

```sh
npm ci
sha256sum --check MODELS.sha256
npm run build
npm start
```

ブラウザーで[練習室](http://127.0.0.1:1421)を開くと「自由練習」が始まります。開発サーバーの起動には `npm run dev` を使います。

- **デモを見る**　目のアイコンを押すと、マイクなしでウォーミングアップの例を再生できます。
- **録音する**　自由練習から直接始めるか、「曲を読み込む」で使用許可のある音源を開きます。赤い録音ボタンを押し、歌い終わって停止すると「レッスン履歴」に保存されます。
- **ツールを探す**　虫眼鏡のアイコンか `Ctrl+K` / `⌘K` で練習メニューを検索できます。

### 表示言語とデータの保存

「設定 → 表示言語」で韓国語、日本語、英語から選べます。初期設定では音声解析を端末内で行います。曲と録音は自動で同期されないため、アプリやブラウザーのデータを消す前に[バックアップ](docs/guide.ko.md#수업-시작하기)してください。

Web 版では「設定 → オフライン利用の準備」を済ませると、インターネット接続なしで練習できます。Runpod の利用、追加モデルの取得、YouTube からの読み込みにはインターネット接続が必要です。デスクトップ版とローカル Web 版で YouTube を利用するには Python 3.10 以降も必要です。

## ビルドとテスト

Web 版の依存パッケージをインストールしてから、[Tauri の開発環境](https://v2.tauri.app/start/prerequisites/)を用意します。プロジェクトでは Rust 1.100.1 と Tauri CLI 2.13.1 を使用しています。

**ボーカル分離**の初期設定は Tauri アプリに同梱した非商用の Neri Ultra v5 です。初回ビルド時に Python 3.10 以上で[重みを準備](tools/separation-models.py)します。[Stem Fission v1-Small と v1-Large](MODELS.md#stem-fission) はデスクトップに追加するとオフラインでも使えます。デスクトップとモバイルで Runpod を選ぶと、原曲と解析設定がご自身のアカウントの有料 GPU Pod に送られます。結果を受け取るとアプリが Pod を削除します。

<details>
<summary><b>Windows・Linux・Android のビルド</b></summary>

| 対象 | 必要な環境 | コマンド |
| --- | --- | --- |
| Windows | Microsoft C++ Build Tools、WebView2、Rust MSVC | `npm run tauri -- build --no-bundle` |
| Linux | GTK 3、WebKitGTK 4.1 | `npm run tauri -- build --bundles deb` |
| Android ARM64 | Android SDK と Rust ターゲット | `npm run tauri -- android build --apk --split-per-abi -t aarch64` |
| Android x86-64 | Android SDK と Rust ターゲット | `npm run tauri -- android build --apk --split-per-abi -t x86_64` |

Android のビルドには SDK 37.2、Build Tools 37.0.0、NDK 30.0.16248370、CMake 4.4.5、Java 21 を使用します。APK は一つずつビルドし、配布前にご自身の鍵で署名してください。Linux では [Rust のビルドを JNI ライブラリに絞る方法](docs/engine-upgrade-20261223.md)も使えます。

</details>

```sh
npm test
npm run audit:references
```

### 関連資料（韓国語）

- [テスト手順](tests/README.md) · [モデルの導入方法と分析の限界](MODELS.md) · [伴奏と録音の同時使用時の性能](docs/live-performance-20261224.ko.md)
- [練習ツール](docs/practice-tools.ko.md) · [歌唱練習と教材](docs/next-tools.ko.md) · [オフラインガイドの作成](tests/README.md#오프라인-사용-안내서)

## すとぼりについて

Stvorhy（すとぼり、스토보리）は、すとぷりのグループ名から着想を得た独立したファンプロジェクトです。

## ライセンス

すとぼり独自のソースコードには [MPL 2.0](LICENSE) が適用されます。Ngan と Praat WASM、Android ではさらに youtubedl-android を組み込んだプログラム全体は [GPLv3](public/licenses/GPL-3) の条件で配布します。対象となる独自のファイルは引き続き MPL 2.0 でも再利用できます。実行ファイルの配布には、そのバージョンに対応した完全なソースの提供が必要です。

外部のコード、モデル、フォント、楽曲などは各権利者の条件に従います。[適用範囲](public/NOTICE.txt) · [第三者の権利表示](public/THIRD-PARTY.txt) · [配布の手引き](DISTRIBUTION.md)
