<h1 align="center"><img src="docs/showcase/stvorhy.svg" width="100%" alt="Stvorhy · 스토보리 · すとぼり"></h1>

<p align="center">
  <a href="README.md">한국어</a>　 /　 <a href="README.ja.md">日本語</a>　 /　 <b>English</b>
</p>

<p align="center">
  <strong>Stvorhy · Vocal practice, recording and lessons</strong><br>
  Sing with a backing track and compare the pitch, dynamics and tone of your takes on the web, desktop or Android.
</p>

<p align="center">
  <a href="#features">Features</a> · <a href="#quick-start">Quick start</a> · <a href="docs/guide.ko.md">User guide (KO)</a> · <a href="#build-and-test">Build and test</a> · <a href="#license">License</a>
</p>

<p align="center">
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/desktop.mp4"><img width="72%" src="docs/showcase/desktop.gif" alt="Playing スキスキ星人 on desktop and switching from the graphs to the track mixer"></a>
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/android.mp4"><img width="22%" src="docs/showcase/android.gif" alt="Playing スキスキ星人 in the Android app and switching to full screen"></a>
</p>

<p align="center">
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/desktop.mp4">Linux · Chrome (MP4)</a>　·　<a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/android.mp4">Android 16 (MP4)</a>
</p>

The demos use [“スキスキ星人” by すとぷり](https://www.youtube.com/watch?v=81f_GjSAT2w), written and composed by ナユタン星人. They compare a guide vocal isolated from the [public preview](https://music.apple.com/jp/album/スキスキ星人/1517740264?i=1517740836) with a synthetic take. Both silent videos show the Korean interface, recorded in Chrome on Linux and on an Android 16 emulator.

<details>
<summary><b>Screenshots</b></summary>

[![Combined desktop view of the guide and synthetic vocal for スキスキ星人](docs/showcase/desktop-combined.png)](docs/showcase/desktop-combined.png)

<p align="center">
  <a href="docs/showcase/android-pitch.png"><img width="32%" src="docs/showcase/android-pitch.png" alt="Android pitch graph showing the synthetic voice singing higher and more softly than the guide"></a>
  <a href="docs/showcase/android-spectrum.png"><img width="32%" src="docs/showcase/android-spectrum.png" alt="Spectrograms and waveforms on Android"></a>
  <a href="docs/showcase/android-mixer.png"><img width="32%" src="docs/showcase/android-mixer.png" alt="Android mixer with track levels and backing alignment"></a>
</p>

**Desktop**　[Pitch and volume](docs/showcase/desktop-pitch.png) · [Spectrograms and waveforms](docs/showcase/desktop-spectrum.png) · [Combined view](docs/showcase/desktop-combined.png) · [Track mixer](docs/showcase/desktop-mixer.png) · [Export settings](docs/showcase/desktop-download.png) · [Video captions](docs/showcase/captions.png)

**Android**　[Pitch and volume](docs/showcase/android-pitch.png) · [Spectrograms and waveforms](docs/showcase/android-spectrum.png) · [Combined view](docs/showcase/android-combined.png) · [Track mixer](docs/showcase/android-mixer.png) · [Full screen](docs/showcase/android-full.png)

</details>

## Features

| Task | What you can do |
| --- | --- |
| Warm up | Check your range on the keyboard and practice scales, sustained notes and vibrato. [Live piano backing](MODELS.md#자유-연습의-실시간-반주) can follow your voice. |
| Rehearse a song | Separate the vocals from a mix or [align a backing track with the guide](docs/backing-sync.md). Change the key or tempo and loop a section. |
| Record and analyze | Compare your pitch and dynamics with the guide vocal as you sing. Switch between takes and compare waveforms, harmonics and vocal tone. |
| Practice expression | Work on pronunciation and rhythm with the [Japanese singing trainer](docs/next-tools.ko.md) or try different roles in [character voice exercises](docs/character-voice.ko.md). |
| Teach and review | Keep recordings, assignments and feedback for each student. Share keyboard input and demonstrations in [group lessons](docs/guide.ko.md#그룹-수업과-가곡-연습). |
| Export | Save audio as WAV, analysis data as CSV and graphs as videos with optional captions. |

## Quick start

To run the web app from source, install Node.js 26.15.1 and run these commands in the repository root. The repository includes the default analysis models.

```sh
npm ci
sha256sum --check MODELS.sha256
npm run build
npm start
```

Open the [local app](http://127.0.0.1:1421) to start in **Free practice**. For development, use `npm run dev`.

- **Try a demo.** Select the eye icon to play the built-in warm-up without a microphone.
- **Make a recording.** Start in free practice or use **Import song** to open a track you have permission to use. Press the red record button. When you stop, the take is saved in **Lesson history**.
- **Find tools.** Use the search icon or press `Ctrl+K` / `⌘K` to find an exercise.

### Languages and storage

Choose Korean, Japanese or English under **Settings → Display language**. Audio analysis runs on your device by default. Songs and recordings do not sync automatically. [Back up your work](docs/guide.ko.md#수업-시작하기) before clearing app or browser data.

On the web, select **Settings → Set up offline use** to practice without a connection. Runpod, model downloads and YouTube imports require internet access. YouTube imports on desktop and the local web server also require Python 3.10 or later.

## Build and test

After installing the web dependencies, set up the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/). The project uses Rust 1.100.1 and Tauri CLI 2.13.1.

**Vocal separation** defaults to Neri Ultra v5 in the Tauri app, for non-commercial use. The first build requires Python 3.10+ to [prepare its weights](tools/separation-models.py). Install [Stem Fission v1-Small and v1-Large](MODELS.md#stem-fission) for offline desktop use. Selecting Runpod on desktop or mobile sends the mix and analysis settings to a paid GPU Pod in your account. The app deletes the Pod after retrieving the results.

<details>
<summary><b>Windows, Linux and Android builds</b></summary>

| Target | Requirements | Command |
| --- | --- | --- |
| Windows | Microsoft C++ Build Tools, WebView2, Rust MSVC | `npm run tauri -- build --no-bundle` |
| Linux | GTK 3, WebKitGTK 4.1 | `npm run tauri -- build --bundles deb` |
| Android ARM64 | Android SDK and Rust target | `npm run tauri -- android build --apk --split-per-abi -t aarch64` |
| Android x86-64 | Android SDK and Rust target | `npm run tauri -- android build --apk --split-per-abi -t x86_64` |

Android builds use SDK 37.2, Build Tools 37.0.0, NDK 30.0.16248370, CMake 4.4.5 and Java 21. Build one APK at a time and sign release APKs with your own key. On Linux, you can [build just the JNI library for the Rust step](docs/engine-upgrade-20261223.md).

</details>

```sh
npm test
npm run audit:references
```

### Documentation in Korean

- [Test instructions](tests/README.md) · [Models and limitations](MODELS.md) · [Performance with live backing and recording](docs/live-performance-20261224.ko.md)
- [Practice tools](docs/practice-tools.ko.md) · [Singing and lesson resources](docs/next-tools.ko.md) · [Build an offline guide](tests/README.md#오프라인-사용-안내서)

## About Stvorhy

Stvorhy (스토보리, すとぼり) is an independent fan project named after the group すとぷり (Strawberry Prince).

## License

Original Stvorhy source files are licensed under [MPL 2.0](LICENSE). The combined program incorporating Ngan, Praat WASM and, on Android, youtubedl-android is distributed under [GPLv3](public/licenses/GPL-3). The covered Stvorhy files remain available under MPL 2.0 as well. Distributors of executable builds must provide complete corresponding source for that version.

Third-party code, models, fonts, and music retain their own terms. [Scope](public/NOTICE.txt) · [Third-party notices](public/THIRD-PARTY.txt) · [Distribution guide](DISTRIBUTION.md)
