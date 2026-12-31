<h1 align="center"><img src="docs/showcase/stvorhy.svg" width="100%" alt="Stvorhy · 스토보리 · すとぼり"></h1>

<p align="center">
  <b>English</b>　 /　 <a href="README.ko.md">한국어</a>　 /　 <a href="README.ja.md">日本語</a>
</p>

<p align="center">
  <strong>Stvorhy · Vocal practice and recording for singers and teachers</strong><br>
  Sing along with a backing track, follow your pitch in real time and compare takes on the web, desktop or Android.
</p>

<p align="center">
  <a href="#four-practice-tabs">Practice tabs</a> · <a href="#export-a-recording">Video exports</a> · <a href="#features">Features</a> · <a href="#quick-start">Quick start</a> · <a href="docs/guide.md">User guide</a> · <a href="#build-and-test">Build and test</a> · <a href="#license">License</a>
</p>

<p align="center">
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/desktop.mp4"><img width="72%" src="docs/showcase/desktop.gif" alt="Desktop demo comparing pitch and waveforms, monitoring the vocal tract and opening the mixer and export settings"></a>
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/android.mp4"><img width="22%" src="docs/showcase/android.gif" alt="Android demo switching tabs, expanding the combined graph to full screen and monitoring the vocal tract"></a>
</p>

<p align="center">
  <b>App demos (MP4)</b><br>
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/desktop.mp4">Linux · Chrome</a> · <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/android.mp4">Android 16 emulator</a>
</p>

## Four practice tabs

The first three tabs show the same take at **6.31 seconds**. The numbers above the playhead show that the recorded voice is **27 cents lower** and **0.4 dB louder** than the guide.

| **Pitch and volume** · [Android](docs/showcase/android-pitch.png) | **Spectrogram and waveform** · [Android](docs/showcase/android-spectrum.png) |
| :--- | :--- |
| [![White guide and green vocal pitch lines with pitch and volume differences at the playhead](docs/showcase/desktop-pitch.png)](docs/showcase/desktop-pitch.png) | [![Guide above the recorded voice, with harmonics, waveforms and a table of acoustic measurements](docs/showcase/desktop-spectrum.png)](docs/showcase/desktop-spectrum.png) |
| Line height shows pitch. Line thickness shows volume. | Compare when each voice comes in and how its harmonics change. |
| **Combined view** · [Android](docs/showcase/android-combined.png) | **Vocal tract estimate** · [Android](docs/showcase/android-tract.png) |
| [![One playhead across the pitch lines and both tracks’ spectrograms and waveforms](docs/showcase/desktop-combined.png)](docs/showcase/desktop-combined.png) | [![Estimated vocal tract in profile, lips from the front and vocal folds from above during recording](docs/showcase/desktop-tract.png)](docs/showcase/desktop-tract.png) |
| Tap to compare pitch, harmonics and waveforms at one point in time. | Change vowels at the mic to see the tongue, lips and vocal folds move in the model. |

On a phone, tap [Full screen](docs/showcase/android-full.png) to give the graphs more room.

## Export a recording

Stop recording, then open [Export](docs/showcase/desktop-download.png) to choose a graph and aspect ratio. The video uses the audio levels you set in the track mixer on [desktop](docs/showcase/desktop-mixer.png) or [Android](docs/showcase/android-mixer.png).

<p align="center">
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/export-combined.mp4"><img width="72%" src="docs/showcase/export-combined.gif" alt="Landscape video with pitch, waveforms, acoustic measurements, frequency spectrum and harmonic levels"></a>
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/export-pitch.mp4"><img width="23%" src="docs/showcase/export-pitch.gif" alt="Portrait video with pitch and volume graphs and the current syllable highlighted in the captions"></a>
</p>

<p align="center">
  <b>Full videos (MP4 · 11.2 s)</b><br>
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/export-combined.mp4">Combined · 16:9</a> · <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/export-pitch.mp4">Pitch and volume · 9:16</a>
</p>

Both videos show the same take. The **landscape** version includes acoustic measurements, a frequency spectrum and harmonic levels. The **portrait** version gives the pitch lines more space. The [captions](docs/showcase/captions.png) highlight the current syllable.

> These demos are silent and show the Korean interface. A virtual mic recorded a copy of the guide with changes in pitch and dynamics. The live vocal tract demo uses synthetic vowels. [Demo credits](public/NOTICE.txt)

## Features

| Task | What you can do |
| --- | --- |
| Warm up | Check your range on the keyboard and practice scales, sustained notes and vibrato. [Live piano backing](MODELS.md#자유-연습의-실시간-반주) can follow your voice. |
| [Vocal tract estimate](MODELS.md#실시간-성도-추정) | Sing different vowels into the mic and tap to zoom in on the model of the vocal tract, lips or vocal folds. Set a [voice baseline](docs/guide.md#vocal-tract-and-voice-baseline) for each student to compare the current outline with an earlier one. [Methods and limitations](docs/tract-research.ko.md) |
| Rehearse a song | Separate the vocals from a mix or [align a backing track with the guide](docs/backing-sync.md). Change the key or tempo and loop a section. |
| Record and analyze | Compare your pitch and dynamics with the guide vocal as you sing. Switch between takes and compare waveforms, harmonics and vocal tone. |
| Practice expression | Work on pronunciation and rhythm with the [Japanese singing trainer](docs/next-tools.ko.md). In [character voice exercises](docs/character-voice.ko.md), use [Character focus](docs/character-focus.ko.md) to carry a voice from spoken dialogue into a song. |
| Teach and review | Keep recordings, assignments and feedback for each student. Share keyboard input and demonstrations in [group lessons](docs/guide.md#group-lessons-and-art-songs). |
| Move songs between devices | Export one song or a student's entire [song library](docs/guide.md#moving-songs-between-devices) as a lossless `.stvs` archive. It includes guide vocals, backing tracks, pronunciation cues and analysis results. You can also include lesson history. |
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

Choose Korean, Japanese or English under **Settings → Display language**. Audio analysis runs on your device by default. Songs and recordings do not sync automatically. [Back up your work](docs/guide.md#lessons-and-backups) before clearing app or browser data.

On the web, select **Settings → Set up offline use** to practice without a connection. Runpod, model downloads and YouTube imports require internet access. YouTube imports on desktop and the local web server also require Python 3.10 or later.

## Build and test

After installing the web dependencies, set up the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/). The project uses Rust 1.100.1 and Tauri CLI 2.13.1.

**Vocal separation** defaults to Neri Ultra v5 in the Tauri app, for non-commercial use. The first build requires Python 3.10+ to [prepare its weights](tools/separation-models.py). Install [Stem Fission v1-Small and v1-Large](MODELS.md#stem-fission) for offline desktop use. Selecting Runpod on desktop or mobile sends the mix and analysis settings to a paid GPU Pod in your account. The app deletes the Pod after retrieving the results.

**On-device analysis** uses native ONNX Runtime for the 16 bundled models when available. Android uses the runtime in the APK. The desktop app looks for a compatible shared library. See [platform support and fallbacks](MODELS.md#설치형-앱의-연산-경로).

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

The [screenshot of “スキスキ星人”](docs/showcase/desktop-pitch.png) probably gave me away. I’m a fan of すとぷり (Strawberry Prince).

I took just a little inspiration from their name. Stvorhy (스토보리) is written すとぼり in Japanese, so that’s… three characters out of four.

Stvorhy is an independent project with no affiliation with Strawberry Prince.

## License

Original Stvorhy source files are licensed under [MPL 2.0](LICENSE). The combined program incorporating Ngan, Praat WASM and, on Android, youtubedl-android is distributed under [GPLv3](public/licenses/GPL-3). The covered Stvorhy files remain available under MPL 2.0 as well. Distributors of executable builds must provide complete corresponding source for that version.

Third-party code, models, fonts, and music retain their own terms. [Scope](public/NOTICE.txt) · [Third-party notices](public/THIRD-PARTY.txt) · [Distribution guide](DISTRIBUTION.md)
