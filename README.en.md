<h1 align="center"><img src="docs/showcase/stvorhy.svg" width="100%" alt="Stvorhy · 스토보리 · すとぼり"></h1>

<p align="center">
  <a href="README.md">한국어</a>　 /　 <a href="README.ja.md">日本語</a>　 /　 <b>English</b>
</p>

<p align="center">
  <strong>Stvorhy · Recording and analysis for vocal practice and lessons</strong><br>
  Watch your pitch against the guide as you sing. Switch between takes on the same beat to hear what changed.
</p>

<p align="center">
  <a href="#first-take">First&nbsp;take</a> · <a href="#build-and-test">Run</a> · <a href="docs/guide.ko.md">Guide&nbsp;(KO)</a> · <a href="#license">License</a>
</p>

<p align="center">
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/desktop.mp4"><img width="72%" src="docs/showcase/desktop.gif" alt="Play a synthetic phrase, audition one syllable, switch graphs and adjust its dynamics in Chrome"></a>
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/android.mp4"><img width="22%" src="docs/showcase/android.gif" alt="Open Melody warm-up in the Android app, change views and play in full screen"></a>
</p>

<p align="center">
  <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/desktop.mp4"><b>Linux · Chrome ↗ MP4</b></a>　 /　 <a href="https://raw.githubusercontent.com/GG-O-BP/stvorhy/main/docs/showcase/android.mp4"><b>Android 16 ↗ MP4</b></a><br>
  Silent screen recordings of synthetic examples in the Korean interface, captured in Chrome on Linux and on an Android 16 emulator.
</p>

## How far off was that note?

Pause on **에** (*e*) at **2.28 seconds** in the desktop example. The guide in white is at 392.0 Hz. The take in lime is at 383.4 Hz. Both read as G4, but the take is **38 cents flat**.

[![A single playhead lines up pitch, volume, spectrograms and waveforms on the syllable 에 at 2.28 seconds](docs/showcase/desktop-combined.png)](docs/showcase/desktop-combined.png)

<p align="center">
  <a href="docs/showcase/desktop-pitch.png">Pitch and dynamics</a> · <a href="docs/showcase/desktop-spectrum.png">Waveforms and frequencies</a> · <a href="docs/showcase/desktop-download.png">Export settings</a> · <a href="docs/showcase/captions.png">Captions in the exported video</a>
</p>

Pause playback and tap a **lyric** to hear the guide. Tap the **lime line** at the same point to hear your take. Its height shows pitch and the glow around it shows volume. Use the button beside dBFS to switch between glow, width, dots and line.

### Change one note and sing it back

<p align="center">
  <a href="docs/showcase/studio-syllable.png"><img width="32%" src="docs/showcase/studio-syllable.png" alt="The selected syllable 에 and its pitch difference on a phone-sized browser screen"></a>
  <a href="docs/showcase/studio-dynamics.png"><img width="32%" src="docs/showcase/studio-dynamics.png" alt="Reducing part of G4 by 5 dB in Melody warm-up"></a>
  <a href="docs/showcase/studio-reprise.png"><img width="32%" src="docs/showcase/studio-reprise.png" alt="A three-repeat guide built from the opening C4 of Melody warm-up"></a>
</p>

1. **Pick a syllable.** The left screen shows 에 in the desktop phrase. For the other two exercises, open the built-in *Melody warm-up* demo.
2. **Listen for a change.** Tap the ear icon and lower part of G4 by 5 dB. Can you tell which version you edited when **Blind test** shuffles the two clips?
3. **Sing it back.** Try **Sing along** on the opening C4 to hear it three times. Use the return arrow to restore the song and your loop.

Your original recording stays intact. Downloaded listening quizzes contain both clips, so check the audio before sharing.

### Try it on Android

In **Free practice**, tap the eye icon (**Try a demo**) to open *Melody warm-up* without a microphone. Pause at **3.20 seconds**. The example is 20 cents above A4. Switch tabs to see the same instant in each view.

<p align="center">
  <a href="docs/showcase/android-pitch.png"><img width="32%" src="docs/showcase/android-pitch.png" alt="Pitch and volume of the synthetic take, 20 cents above A4"></a>
  <a href="docs/showcase/android-spectrum.png"><img width="32%" src="docs/showcase/android-spectrum.png" alt="Spectrograms and waveforms of the guide and example at 3.20 seconds"></a>
  <a href="docs/showcase/android-combined.png"><img width="32%" src="docs/showcase/android-combined.png" alt="Combined view with pitch, volume, spectrograms and waveforms"></a>
</p>

From left to right, the tabs show **pitch and volume**, **spectrograms and waveforms**, and **all four graphs**. You can start and stop recording in [full screen](docs/showcase/android-full.png).

## Features

Open **Training → Character voice singing** or search for **CV**. Speak and sing the same line in two roles, listen with the order hidden and save a cue for next time. The [nine lessons and Japanese sources](docs/character-voice.ko.md) are documented in Korean. Open **Review and notes** for the listening prompt and your notes.

Open **Japanese singing** from **Training** or search for **JP**. You can also start from **Quick practice** below the playable notes. Try a short excerpt from one of 12 Strawberry Prince group originals over a separate piano exercise. Select a mora to hear or record it in context. The [Korean guide](docs/next-tools.ko.md) lists each song, its source and the practice steps for N001–N144. Open **How to use** beside a tool’s name for instructions without losing your place.

| Practice task | What you can do in Stvorhy |
| --- | --- |
| Vocal exercises | Set a starting pitch and tempo for scales, octave jumps, or sustained notes. Play a reference pitch on the keyboard and sing it back. |
| Song preparation | Separate vocals from accompaniment or load a backing track. Change the key to suit your range and slow down fast passages. |
| Recording | Select a phrase on the graph and leave room before and after it. Adjust the guide and backing track independently as you learn to sing with less help from the guide. |
| Take comparison | Overlay two takes of the same passage. Compare where you enter against the beat, how long you hold the last note, and how you shape the dynamics. |
| Lessons and review | Keep recordings and time-stamped notes for each student, exchange assignments and feedback, and export WAV files or videos with graphs. |

## First take

The [desktop](docs/showcase/desktop-start.png) and [Android](docs/showcase/android-start.png) apps open in **Free practice**. Tap the microphone to check your input without saving a take.

For piano accompaniment, choose **Live backing → NanoMaestro RT Light → Install model** on first use. The model is for noncommercial use. **Record along** records the microphone while the piano plays. **Stop backing** silences the piano and keeps recording. Use headphones to keep the piano out of the mic. [Android emulator and browser test results (KO)](docs/live-performance-20261224.ko.md)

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
<summary><b>Run in a browser</b>　·　Node.js 26.15.1</summary>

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

Install Node.js 26.15.1, the [Windows prerequisites for Tauri](https://v2.tauri.app/start/prerequisites/) including Microsoft C++ Build Tools and WebView2, the MSVC toolchain for Rust 1.100.1. The local Tauri CLI 2.13.1 is included. Run these commands in the project root to build the executable without an installer.

```cmd
npm ci
npm run tauri -- build --no-bundle
```

For YouTube imports, check that both `python --version` and `node --version` work.

</details>

<details>
<summary><b>Build and test the Linux and Android apps</b>　·　Rust / Tauri</summary>

Run `npm ci` and install the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/), Rust 1.100.1. The local Tauri CLI 2.13.1 is included. Linux needs GTK 3 and WebKitGTK 4.1. Android needs SDK 37.2, Build Tools 37.0.0, NDK 30.0.16248370, CMake 4.4.5, Java 21, and the matching Rust targets. Build the two APKs sequentially and sign release APKs with your own key.

```sh
npm run tauri -- build --bundles deb
npm run tauri -- android build --apk --split-per-abi -t aarch64
npm run tauri -- android build --apk --split-per-abi -t x86_64
npm test
npm run audit:references
```

Further reading in Korean　 [Models and limitations](MODELS.md) · [Test instructions](tests/README.md) · [Distribution checklist](DISTRIBUTION.md)

</details>

## Behind the name

The creator is a fan of **すとぷり (Strawberry Prince, 스토푸리)**. The group’s name inspired Stvorhy, written **스토보리** in Korean and **すとぼり** in Japanese. This is an independent fan project.

The three layers of the [strawberry](public/mark.svg) meet at one point, just as you can switch between the guide, your previous take and your latest take on one beat. The play-shaped seed stands for tapping a syllable to hear it. Inside the app, the [lime version](src/berry.svg) matches the keyboard and pitch graph.

## License

Original Stvorhy source files are licensed under [MPL 2.0](LICENSE). The combined program incorporating Ngan, Praat WASM and, on Android, youtubedl-android is distributed under [GPLv3](public/licenses/GPL-3). The covered Stvorhy files remain available under MPL 2.0 as well. Distributors of executable builds must provide complete corresponding source for that version.

Third-party code, models, fonts, and music retain their own terms. [Scope](public/NOTICE.txt) · [Third-party notices](public/THIRD-PARTY.txt) · [Distribution guide](DISTRIBUTION.md)
