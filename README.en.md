<h1 align="center"><img src="docs/showcase/stvorhy.svg" width="100%" alt="Stvorhy · 스토보리 · すとぼり"></h1>

<p align="center">
  <a href="README.md">한국어</a>　 /　 <a href="README.ja.md">日本語</a>　 /　 <b>English</b>
</p>

<p align="center">
  <strong>Stvorhy · Recording and analysis for vocal practice and lessons</strong><br>
  Compare your pitch with a guide vocal as you sing, then listen back to different takes of the same phrase.
</p>

<p align="center">
  <a href="#first-take">First&nbsp;take</a> · <a href="#build-and-test">Run</a> · <a href="docs/guide.ko.md">Guide&nbsp;(KO)</a> · <a href="#license">License</a>
</p>

## Features

| Practice task | What you can do in Stvorhy |
| --- | --- |
| Vocal exercises | Set a starting pitch and tempo for scales, octave jumps, or sustained notes. Play a reference pitch on the keyboard and sing it back. |
| Song preparation | Separate vocals from accompaniment or load a backing track. Change the key to suit your range and slow down fast passages. |
| Recording | Select a phrase on the graph and leave room before and after it. Adjust the guide and backing track independently as you learn to sing with less help from the guide. |
| Take comparison | Overlay two takes of the same passage. Compare where you enter against the beat, how long you hold the last note, and how you shape the dynamics. |
| Lessons and review | Keep recordings and time-stamped notes for each student, exchange assignments and feedback, and export WAV files or videos with graphs. |

## Compare your voice with a guide

The combined view aligns pitch, volume, spectrograms, and waveforms on one timeline. Place the playhead at a note change to compare when each voice reaches the new pitch and how the volume changes through the transition.

[![Combined view on Linux with pitch, volume, spectrograms, and waveforms aligned at the playhead](docs/showcase/desktop-combined.png)](docs/showcase/desktop-combined.png)

<p align="center">
  <b>Linux</b>　 /　 <a href="docs/showcase/desktop-pitch.png">Pitch</a> · <a href="docs/showcase/desktop-spectrum.png">Waveform</a> · <a href="docs/showcase/desktop-download.png">Export</a>
</p>

Lavender shows the guide vocal isolated from the song preview. Lime shows a synthetic practice take. This example uses the Korean interface. Japanese syllables appear in Hangul, with a few pronunciation and timing corrections made by hand.

### Switch between graphs on Android

<p align="center">
  <a href="docs/showcase/android-pitch.png"><img width="32%" src="docs/showcase/android-pitch.png" alt="Pitch and volume of the guide and the synthetic vocal through the chorus"></a>
  <a href="docs/showcase/android-spectrum.png"><img width="32%" src="docs/showcase/android-spectrum.png" alt="Spectrogram and waveform. Compare the harmonics and amplitude of the two voices"></a>
  <a href="docs/showcase/android-combined.png"><img width="32%" src="docs/showcase/android-combined.png" alt="Combined view with all four plots and recording controls"></a>
</p>

From left to right, the tabs show **pitch and volume**, **spectrogram and waveform**, and **all four graphs**. Syllables appear only on the pitch graph. You can start and stop recording in [full screen](docs/showcase/android-full.png).

### Desktop and mobile walkthroughs

<p align="center">
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/desktop.mp4"><img src="docs/showcase/desktop.gif" width="72%" alt="Moving through the chorus and switching views on Linux"></a>
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/android.mp4"><img src="docs/showcase/android.gif" width="21%" alt="Following the same phrase on Android and entering full screen"></a>
</p>

<p align="center">
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/desktop.mp4"><b>↓&nbsp;Linux&nbsp;MP4</b></a>　 ·　 <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/android.mp4"><b>↓&nbsp;Android&nbsp;MP4</b></a>
</p>

These silent clips step through screen captures from the Linux app and an Android 15 emulator at a slower pace. Select either preview to download the MP4. Watch the [official music video](https://www.youtube.com/watch?v=FmG1Sbb2n0A) to hear the song.

## First take

Both [desktop](docs/showcase/desktop-start.png) and [Android](docs/showcase/android-start.png) open in free practice. Check your input with **Monitor**. To explore without a microphone, open the synthetic example under **Training → Open synthetic demo**.

1. **Choose a phrase that ends on a sustained note.** Open a track you have permission to use with **Import song**. Drag across the graph to select the phrase. Leave room for a breath before you come in and a beat after you release the note.
2. **Record two takes.** In the first, keep the last note at an even volume. In the second, gradually taper the volume over the second half of that note. Aim for the same pitch and duration both times.
3. **Listen to each take with the backing track.** Which ending brings out the meaning of the lyric? Use **Lesson history → Compare** to overlay the first take on the second. Trace your pitch from the point where you started to sing more softly.

Use **Lesson notes** to jot down one change to try next. Export a WAV or choose from three video layouts. If the track has pronunciation cues, they appear in a [caption strip below the graphs](docs/showcase/captions.png).

Audio analysis and AI inference run on your device. Songs and recordings do not sync automatically. Back up your work before clearing app or browser data.

## Display language

In **Settings → Display language**, choose 한국어, 日本語 or English. The default, **Use system language**, selects the first supported language in your device’s list. If none match, the app uses Korean. Your choice is saved on this device.

You can switch languages during a take without reloading. The guide analysis language, Hangul pronunciation, note names and your notes stay as you set them. All three translations are available offline. For existing analysis scripts, turn on **Export → Use original column IDs for all CSV files**.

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

Use `npm run dev` for the development server. On the web, **Settings → Set up offline use** caches models and teaching materials. YouTube imports in the desktop apps and on the local web server require Python 3.10 or newer and an internet connection.

</details>

<details>
<summary><b>Build the Windows executable</b>　·　Rust / Tauri</summary>

Install Node.js 24, the [Windows prerequisites for Tauri](https://v2.tauri.app/start/prerequisites/) including Microsoft C++ Build Tools and WebView2, the MSVC toolchain for Rust, and Tauri CLI 2. Run these commands in the project root to build the executable without an installer.

```cmd
npm ci
cargo tauri build --no-bundle
```

For YouTube imports, check that both `python --version` and `node --version` work.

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
