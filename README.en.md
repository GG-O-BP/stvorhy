<h1 align="center"><img src="docs/showcase/stvorhy.svg" width="100%" alt="Stvorhy · 스토보리 · すとぼり"></h1>

<p align="center">
  <a href="README.md">한국어</a>　 /　 <a href="README.ja.md">日本語</a>　 /　 <b>English</b>
</p>

<p align="center">
  <strong>Which syllable did your pitch slip on?</strong><br>
  See your voice against a guide track, tap the syllable, and sing it again.
</p>

<p align="center">
  <a href="#first-take">First&nbsp;take</a> · <a href="#build-and-test">Run</a> · <a href="docs/guide.ko.md">Guide&nbsp;(KO)</a> · <a href="#license">License</a>
</p>

## [スキスキ星人](https://www.youtube.com/watch?v=FmG1Sbb2n0A) · すとぷり

Find the second “su” in the chorus of Strawberry Prince’s **Suki Suki Seijin**. Follow the white playhead down to see the volume, harmonics, and waveform at the moment the voice reaches **F4**.

[![Linux desktop in combined view, with all four graphs aligned on the second “su” at 3.59 seconds](docs/showcase/desktop-combined.png)](docs/showcase/desktop-combined.png)

<p align="center">
  <b>Linux</b>　 /　 <a href="docs/showcase/desktop-pitch.png">Pitch</a> · <a href="docs/showcase/desktop-spectrum.png">Waveform</a> · <a href="docs/showcase/desktop-download.png">Export</a>
</p>

Lavender shows the guide vocal isolated from the song preview. Lime shows a synthetic practice take. The controls are in Korean. Japanese syllables appear in Hangul, with a few pronunciation and timing corrections made by hand.

### The same moment on Android

<p align="center">
  <a href="docs/showcase/android-pitch.png"><img width="32%" src="docs/showcase/android-pitch.png" alt="Pitch and volume. Compare the guide and the take syllable by syllable"></a>
  <a href="docs/showcase/android-spectrum.png"><img width="32%" src="docs/showcase/android-spectrum.png" alt="Spectrogram and waveform. Compare the harmonics and amplitude of the two voices"></a>
  <a href="docs/showcase/android-combined.png"><img width="32%" src="docs/showcase/android-combined.png" alt="Combined view with all four plots and recording controls"></a>
</p>

From left to right, the tabs show **pitch and volume**, **spectrogram and waveform**, and **all four graphs**. Syllables appear only on the pitch graph. You can start and stop recording in [full screen](docs/showcase/android-full.png).

### Follow the phrase on both devices

<p align="center">
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/desktop.mp4"><img src="docs/showcase/desktop.gif" width="72%" alt="Moving through the chorus and switching views on Linux"></a>
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/android.mp4"><img src="docs/showcase/android.gif" width="21%" alt="Following the same phrase on Android and entering full screen"></a>
</p>

<p align="center">
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/desktop.mp4"><b>↓&nbsp;Linux&nbsp;MP4</b></a>　 ·　 <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/android.mp4"><b>↓&nbsp;Android&nbsp;MP4</b></a>
</p>

These silent clips step through screen captures from the Linux app and an Android 15 emulator at a slower pace. Select either preview to download the MP4. Watch the [official music video](https://www.youtube.com/watch?v=FmG1Sbb2n0A) to hear the song.

## First take

1. **Check your microphone.** Both [desktop](docs/showcase/desktop-start.png) and [Android](docs/showcase/android-start.png) open with an empty workspace. Check your input with Monitor (모니터), then press Record (녹음). To explore without a microphone, open the synthetic example under **트레이닝 → 합성 예시 열기**.
2. **Sing one syllable again.** Open a track you have permission to use with Import song (곡 불러오기) and turn on syllables. Tap a syllable to jump to its onset, or drag across the graph to loop a section.
3. **Compare two takes.** Overlay the same passage in Lesson history (레슨 기록) and add a note. Export a WAV or choose from three video layouts. All three place syllables in a [caption strip below the graphs](docs/showcase/captions.png).

Audio analysis and AI inference run on your device. Songs and recordings do not sync automatically. Back up your work before clearing app or browser data.

## Build and test

<details>
<summary><b>Run in a browser</b>　·　Node.js 24</summary>

The repository includes the default models. Run these commands at the repository root, then open the [local app](http://127.0.0.1:1421).

```sh
npm ci
sha256sum --check MODELS.sha256
npm run build
npm start
```

Use `npm run dev` for the development server. On the web, **환경 설정 → 오프라인 사용 준비** caches models and teaching materials. YouTube imports on Linux and the local web server require Python 3.10 or newer and an internet connection.

</details>

<details>
<summary><b>Build and test the Linux and Android apps</b>　·　Rust / Tauri</summary>

Run `npm ci` and install the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/), Rust, and Tauri CLI 2. Linux needs GTK 3 and WebKitGTK 4.1. Android needs SDK 37, NDK 27.3, Java 21, and the matching Rust targets. Build the two APKs sequentially and sign release APKs with your own key.

```sh
cargo tauri build --bundles deb
cargo tauri android build --apk --split-per-abi -t aarch64
cargo tauri android build --apk --split-per-abi -t x86_64
npm test
npm run audit:references
```

Further reading in Korean　 [Models and limitations](MODELS.md) · [Test instructions](tests/README.md) · [Distribution checklist](DISTRIBUTION.md)

</details>

## Behind the name

The creator is a fan of **すとぷり (Strawberry Prince, 스토푸리)**. The group’s name inspired Stvorhy, written **스토보리** in Korean and **すとぼり** in Japanese. This is an independent fan project.

[“スキスキ星人”](https://www.youtube.com/watch?v=FmG1Sbb2n0A) is performed by すとぷり and written and composed by ナユタン星人. The repository includes neither the original audio nor the music video.

## License

Original Stvorhy source files are licensed under [MPL 2.0](LICENSE). The combined program incorporating Ngan, Praat WASM and, on Android, youtubedl-android is distributed under [GPLv3](public/licenses/GPL-3). The covered Stvorhy files remain available under MPL 2.0 as well. Distributors of executable builds must provide complete corresponding source for that version.

Third-party code, models, fonts, and music retain their own terms. [Scope](public/NOTICE.txt) · [Third-party notices](public/THIRD-PARTY.txt) · [Distribution guide](DISTRIBUTION.md)
