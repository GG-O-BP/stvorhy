<h1 align="center"><img src="docs/showcase/stvorhy.svg" width="100%" alt="すとぼり · Stvorhy · 스토보리"></h1>

<p align="center">
  <a href="README.md">English</a>　 /　 <a href="README.ko.md">한국어</a>　 /　 <b>日本語</b>
</p>

<p align="center">
  <strong>すとぼり · ボーカル練習とレッスンのための録音・分析アプリ</strong><br>
  Web、デスクトップ、Android で伴奏に合わせて歌い、テイクごとの音程や強弱、声質の違いを聴き比べられます。
</p>

<p align="center">
  <a href="#4つの練習タブ">練習画面</a> · <a href="#録音後の動画書き出し">書き出した動画</a> · <a href="#主な機能">主な機能</a> · <a href="#はじめに">はじめに</a> · <a href="docs/guide.ko.md">使い方（韓国語）</a> · <a href="#ビルドとテスト">ビルドとテスト</a> · <a href="#ライセンス">ライセンス</a>
</p>

<p align="center">
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/desktop.mp4"><img width="72%" src="docs/showcase/desktop.gif" alt="デスクトップで音程と波形を比較し、声道の推定、ミキサー、書き出し設定を開く様子"></a>
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/android.mp4"><img width="22%" src="docs/showcase/android.gif" alt="Android でタブを切り替え、統合グラフを全画面にしてからマイクで声道を推定する様子"></a>
</p>

<p align="center">
  <b>操作デモ (MP4)</b><br>
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/desktop.mp4">Linux · Chrome</a> · <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/android.mp4">Android 16 エミュレーター</a>
</p>

## 4つの練習タブ

最初の 3 つのタブは、同じ録音の **6.31 秒**の時点を示しています。再生位置の上にある **−27 ct** と **+0.4 dB** は、ガイドより音程が 27 セント低く、相対音量が 0.4 dB 大きいという意味です。

| **音程と音量** · [Android](docs/showcase/android-pitch.png) | **スペクトログラムと波形** · [Android](docs/showcase/android-spectrum.png) |
| :--- | :--- |
| [![白いガイドと黄緑の録音の音程と音量の差を再生位置に表示したグラフ](docs/showcase/desktop-pitch.png)](docs/showcase/desktop-pitch.png) | [![上段のガイドと下段の録音の倍音や波形、右側の音響分析表](docs/showcase/desktop-spectrum.png)](docs/showcase/desktop-spectrum.png) |
| 線の高さで音程を、太さで強弱を読み取ります。 | 声の出だしを波形で、倍音の変化を色の帯で比べます。 |
| **統合表示** · [Android](docs/showcase/android-combined.png) | **声道の推定** · [Android](docs/showcase/android-tract.png) |
| [![音程の線と両トラックのスペクトログラム、波形を同じ再生位置で比較する画面](docs/showcase/desktop-combined.png)](docs/showcase/desktop-combined.png) | [![録音中の音声から推定した声道の断面、正面から見た唇、上から見た声帯の模型](docs/showcase/desktop-tract.png)](docs/showcase/desktop-tract.png) |
| グラフをタップして、同じ位置の音程と波形を見比べます。 | マイクに向かって母音を変えると、舌や唇、声帯の模型が動きます。 |

スマートフォンでは[全画面表示](docs/showcase/android-full.png)をタップすると、グラフを大きく表示できます。

## 録音後の動画書き出し

録音を止め、[書き出し](docs/showcase/desktop-download.png)でグラフと動画の縦横比を選びます。動画の音声には、[デスクトップ](docs/showcase/desktop-mixer.png)や [Android](docs/showcase/android-mixer.png) のミキサーで調整した音量が反映されます。

<p align="center">
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/export-combined.mp4"><img width="72%" src="docs/showcase/export-combined.gif" alt="横長の統合動画で音程、波形、音響分析表、周波数スペクトル、倍音レベルが変化する様子"></a>
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/export-pitch.mp4"><img width="23%" src="docs/showcase/export-pitch.gif" alt="縦長の動画で音程と音量のグラフに合わせて字幕の発音が強調される様子"></a>
</p>

<p align="center">
  <b>動画全編 (MP4 · 11.2 秒)</b><br>
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/export-combined.mp4">統合表示 · 16:9</a> · <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/export-pitch.mp4">音程と音量 · 9:16</a>
</p>

同じテイクを 2 通りの形式で書き出しました。**横長**の動画には音響分析表、周波数スペクトル、倍音レベルを加え、**縦長**の動画では音程の線を大きく表示しています。どちらも再生位置に合わせて[発音の字幕](docs/showcase/captions.png)が光ります。

> 動画はすべて無音で、画面の表示言語は韓国語です。ガイドの音程と強弱を変え、仮想マイクで比較用に録音しました。声道の推定には合成した母音を使いました。[デモのクレジット](public/NOTICE.txt)

## 主な機能

| 用途 | できること |
| --- | --- |
| 自由練習・発声 | 鍵盤で音域を確かめ、スケールやロングトーン、ビブラートを練習できます。歌声に合わせた[リアルタイムのピアノ伴奏](MODELS.md#자유-연습의-실시간-반주)も利用できます。 |
| [声道の推定](MODELS.md#실시간-성도-추정) | マイクに向かって母音を変えながら、声道の断面や唇、声帯の模型をタップして拡大できます。生徒ごとに[発声の基準](docs/guide.ko.md#그래프-보기)を登録すると、以前の輪郭を重ねて比較できます。[推定の仕組みと限界](docs/tract-research.ko.md) |
| 曲の練習 | 音源からボーカルと伴奏を分離したり、[別の伴奏をガイドに合わせたり](docs/backing-sync.md)できます。キーやテンポを変えて、好きな区間を繰り返せます。 |
| 録音・分析 | 歌いながらガイドボーカルと自分の声の音程や強弱をグラフで比べられます。録音後はテイクを切り替えながら、波形、倍音、声質の変化を比べられます。 |
| 歌唱表現 | [日本語ボーカルトレーナー](docs/next-tools.ko.md)で発音とリズムを練習できます。[キャラボ歌唱](docs/character-voice.ko.md)の[役別トレーニング](docs/character-focus.ko.md)では、せりふで作った役の声で曲の一節を歌ってみましょう。 |
| レッスン・復習 | 生徒ごとに録音や課題、フィードバックを管理できます。[グループレッスン](docs/guide.ko.md#그룹-수업과-가곡-연습)では鍵盤やお手本の演奏を共有できます。 |
| 端末間の曲の移動 | [曲一覧](docs/guide.ko.md#다른-기기로-곡-옮기기)から、1 曲または生徒ごとの全曲を可逆圧縮した `.stvs` ファイルに保存できます。ガイド、伴奏、発音情報、分析結果に加え、レッスン履歴も一緒に移せます。 |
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

**端末内の分析**では、内蔵モデル 16 種の実行にネイティブ版の ONNX Runtime を優先して使います。Android 版は APK に同梱したランタイムを使い、デスクトップ版は互換性のある共有ライブラリを探します。[環境ごとの処理方法と代替手段](MODELS.md#설치형-앱의-연산-경로)もご覧ください。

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

> 🍓 **不具合報告**　推しの話をすると声が1オクターブ上がります。<br>
> **開発者**　私の声帯でも再現しました。仕様です。(〃ω〃) `wontfix`

開発者の私はすとぷりのファンです。グループ名からヒントを得て、アプリに「**すとぼり**」（Stvorhy、스토보리）と名付けました。このプロジェクトはすとぷりとは一切関係ありません。

## ライセンス

すとぼり独自のソースコードには [MPL 2.0](LICENSE) が適用されます。Ngan と Praat WASM、Android ではさらに youtubedl-android を組み込んだプログラム全体は [GPLv3](public/licenses/GPL-3) の条件で配布します。対象となる独自のファイルは引き続き MPL 2.0 でも再利用できます。実行ファイルの配布には、そのバージョンに対応した完全なソースの提供が必要です。

外部のコード、モデル、フォント、楽曲などは各権利者の条件に従います。[適用範囲](public/NOTICE.txt) · [第三者の権利表示](public/THIRD-PARTY.txt) · [配布の手引き](DISTRIBUTION.md)
