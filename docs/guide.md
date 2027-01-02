# Stvorhy user guide

**English** / [한국어](guide.ko.md) / [日本語](guide.ja.md)

[Project overview](../README.md) · [Getting started](#getting-started) · [First lesson](#first-lesson) · [Lessons and backups](#lessons-and-backups) · [Move songs](#moving-songs-between-devices) · [Export a recording](#export-a-recording)

Stvorhy puts your microphone, guide vocal and backing track on the same timeline. You can switch between all four views while recording. Choose **Settings → Display language** to change the interface language.

You can practice without an account. Analysis runs on your device by default. If you enable [Runpod for vocal separation](#guide-pitch-and-vocal-separation), the app sends the mix and analysis settings to a paid GPU Pod in your account.

## Free practice and recording

[Desktop](coach/studio/desktop-start.png) and Android open in **Free practice**. Select the eye icon (**Try a demo**) to explore without a mic. To see your own pitch, turn on the mic at the bottom. Use the red record button to save a take. The exercises below the keyboard in [earlier Android versions](coach/studio/android-start.png) are now under the dumbbell icon at the top.

- In **Live backing**, choose **NanoMaestro RT Light** or **Pro** and select **Install model** the first time. Both are for non-commercial use. For MRT3 on desktop, [start the local engine](../MODELS.md#자유-연습의-실시간-반주) and choose your instruments.
- Set the tempo and volume. **Practice along** lets you sing without saving a take. **Record along** records the mic while the piano plays. Use headphones to keep the backing out of the mic.
- The music note at the bottom adjusts backing volume. **Stop backing** leaves the mic and recording running. **Stop** ends the backing too.
- During a take, tap **Mark now** or press `M`. After stopping, choose a time under **Replay marks** to loop the part around it. Marks stay with the take. Remove them in **Lesson notes**.

## Reading the graphs

Compare the [four practice tabs](../README.md#four-practice-tabs). The first three screenshots show the same take at 6.31 seconds. The vocal tract example uses synthesized vowels through a virtual mic.

From left to right, the tabs are [Pitch and volume](showcase/desktop-pitch.png), [Spectrogram and waveform](showcase/desktop-spectrum.png), [Combined](showcase/desktop-combined.png) and [Vocal tract estimate](showcase/desktop-tract.png). Hover to see a name or focus the tabs and use the left and right arrows.

### Vocal tract and voice baseline

In **Vocal tract estimate**, turn on the mic at bottom left and sustain “ah”, “ee” and “oo” at one pitch. Tap the tongue, soft palate, larynx, lips or vocal folds to zoom in. Tap again to zoom out. You can pause the slow-motion vocal folds and step through the cycle. Tap the mic again to finish without saving, or use the red button to start and stop recording.

Tap **≈** to check mic access, sound detection and how clear the estimate is. Tap the lock to request mic access again. The [model inferred from sound](../MODELS.md#실시간-성도-추정) may differ from your actual tongue and lip positions. Highlights fade when the sound is unclear. The model returns to its resting shape in silence or when only a demo or recording is playing.

Select a student and tap the fingerprint icon for **Voice baseline**. The app does not use fingerprint data.

1. Stop playback and the mic. Choose **Calibrate voice**. At each step, tap **Start** and make the sound in a comfortable range. When the ring fills, the mic turns off. Retry or continue.
2. Work through the five vowels, two nasal sounds, pitch changes, breathy and clear sounds, dynamics, speech and singing. Select **Save on this device**. The old baseline stays in place until the save succeeds. Closing early keeps both the previous baseline and the current song.
3. With personalization on, the app picks the closest registered vowel. Toggle the earlier outline with the purple overlapping shapes. The overlay may disappear when the voice is unclear.
4. Before a lesson, monitor a short sound and choose **Save recent contours**. Or stop monitoring, select **Use a lesson take** and choose a song and start time. You can save up to six seconds of contours. After the lesson, select the same reference under the same student and repeat the sound at the same pace. Compare the current outline with the purple dashed line. Alignment starts at the first voiced sound, so a change in pace affects the comparison.
5. You can turn personalization off. To remove a baseline or contour, select it, tap the trash icon and confirm. A contour taken from a lesson and its source recording are separate items.

Use distinct profile names for students who share a name. Personalization saves features and contours without an extra copy of the audio. Use the model to compare changes in your own voice. It cannot measure tissue tension or anatomical dimensions.

The tract moves during mic monitoring and recording. [Video export](#export-a-recording) covers the other three tabs.

### Combined and mobile views

In **Combined**, follow the playhead to compare syllable onsets, target notes, volume, harmonics and waveforms. Tap any graph to move all of them together. The four corners icon opens [Full screen](showcase/android-full.png), leaving just the graphs and the controls for playback and recording. Tap it again or press `Esc` to return.

On phones, **Pitch and volume** shows the melody and pitch error first. Expand **Practice summary** for results. Use **⋯** beside the song title to open tools on small screens. Rotate to landscape to see the current and target notes on the left. If you choose **Full screen** on the pitch tab, the app remembers it the next time it opens on a small screen.

## Singing a phrase in Japanese

Select the dumbbell icon and open **Training → Japanese singing**, or search for **JP**. Start with a passage that has Japanese lyrics in the current song, or use **Change song** to open the practice list.

1. Choose a song under **Strawberry Prince originals**. Read the furigana and meaning. Use **Piano** to check the pitch and tempo, then select **Use this phrase**.
2. Choose **Record phrase**, then play **Guide → recording**. Tap a mora, a unit of timing in Japanese, and choose **Record in context** to include its neighbors. Mark any difficult morae for later.
3. Search for **N131** to listen note by note or **N142** to start with speech. After recording, use **Ask about this mora** to check the timestamp and leave a question in **K04**. Questions stay on your device. See the [Japanese singing and lesson tools in Korean](next-tools.ko.md).

## Lessons and backups

1. Set a goal and duration under **Today**, then check the input. In teacher view the first menu is **Lessons**.
2. Use **Ear training** to record a demonstration and take turns. **Training** also lets you choose a basic pattern and tempo.
3. Under **Passages**, name and save a section with lead-in and lead-out time. Continuous recording saves each pass separately. A wait cue at the end pauses ordinary playback there.
4. In **Review**, switch between a demonstration and a take at the same point. Correct any errors in the analysis. In **Lessons**, assign work to individual students and exchange selected takes and feedback.
5. Under **Lessons → Selective backup and restore**, save a `.stv` file and transfer it yourself. Selected takes and assignments include their guide and backing. Assignment exports omit student takes and private teacher notes. A submission includes the take the student chose.

**Profiles have no lock and these backups are unencrypted.** Check the contents before sharing. To move songs with their analysis and optional lesson history, use a [`.stvs` song file](#moving-songs-between-devices).

## More practice tools

Use the list button at the top of the practice and lesson screens to jump to a tool. See the [directory of 96 tools in Korean](practice-tools.ko.md).

- **Exercises** lets you alternate between two singer demonstrations and practice keyboard, rhythm and chords. Record the demonstration and response one key at a time and change direction for the next round.
- **Song practice** keeps slow two- or three-note takes, the original lyrics, transitions and a take without the guide together. Edit a multi-part score, listen to individual parts or start adaptive backing.
- **Review** shows observations and notes for each note. Individual scoring pauses if several people share a mic. Separating unaccompanied choirs requires [additional non-commercial models](ensemble-models.md).
- **Spectrogram and waveform** shows the spectrum of a passage and how F1 and F2 change over time. Listen to a harmonic or a frequency band in isolation.
- In **Lessons**, save teaching materials without personal recordings. You can also save assignments, submissions, teacher feedback and selective backups separately. A voice recorded into an assignment’s guide or backing travels with that audio.

## Remote keyboard and MIDI

Open **Ear training → Find tools on this screen → Create a keyboard pattern**.

- As the teacher, open **Remote keyboard**, share the invitation code and enter the student’s reply code. Play or choose **Send current pattern**. This sends the notes, rests and accents for one pass in the first key.
- As the student, check the [incoming score](coach/0.1.10/phrase-phone.png) with **Preview**. Choose **Apply to my pattern** to practice now, or **Save as material** to keep your current edits. You can reopen the incoming pattern after a disconnection until you leave this screen.
- Open **Connect MIDI keyboard → MIDI settings** to select a device and channel. If notes continue after you release the pedal, try reversing its polarity. If the selected device disconnects, the app waits for it even if another keyboard is available.
- Before class, take turns playing one note and check when the other person hears it. A delay that works for taking turns may make singing together difficult.

## Latency and two voices

- **Today → Input check → 4-second latency test** puts three arrival times on one scale. A dashed line marks a later, louder signal. Review the result before applying it. With headphones, compare the recording position with the metronome yourself.
- In **Ear training → Find tools on this screen → Live two-part harmony**, choose the left and right channels or two separate inputs. The app withholds the interval when the waveforms are too similar. Sing one at a time for **Isolation check** and compare the levels. Use **Timing check** to see when the same sound reaches two fixed mics.
- When the audio connection changes, the app disables extra compensation and beat assessment if it detects the change. Reopening retains the manual offset and clears the connection check. Check again after switching devices, since some switches go undetected.

## Playing the keyboard in a remote lesson

- Open **Ear training → Create a keyboard pattern → Connect MIDI keyboard**. The default is **Add to pattern**. Choose **Free play** to listen without editing. Hold two notes to see their names and interval in semitones. The pedal can sustain a note for up to nine seconds from key-down.
- Linux uses the ALSA sequencer, Android uses the system MIDI byte stream and browsers use Web MIDI. Leaving the Android app disconnects the keyboard. Tap connect again when you return.
- Use **Remote keyboard** to take turns and **Lessons → Live group lesson** for a teacher demonstration. Each student turns on the teacher’s sound. On Linux, the app handles the connection when WebKitGTK lacks WebRTC.

## Group lessons and art songs

| Open | Try this |
| --- | --- |
| Today → Demos and quizzes | Pick an instruction from eight topics and alternate between video and a synthesized pattern. Quiz responses, bookmarks and private notes stay with the profile. Built-in videos work offline. Links to the teacher’s original materials require a connection. |
| Passages → From speech to art song | Compare the opening German or French phrase in speech and song. Tap a syllable under the text to hear the note. Practice the opening vocal and piano parts or edit the full score. |
| Lessons → Live group lesson | Make a new invitation for each student and paste the reply to admit them. Students can send questions and readiness signals. Start broadcasting and recording the demonstration separately. |
| Song practice → Adaptive backing | Tempo corrections ease off during sustained notes. Choose regular recording to practice a steady beat. |

**What others receive.** Devices must be able to connect directly. There is no external relay, so some networks cannot connect. Exchange codes only with your lesson partner because they contain connection addresses. After joining, the devices exchange status, preset cues, practice patterns, tempo, reference notes and timing signals. The connection does not open student devices or recordings. While the teacher broadcasts, students receive the teacher’s microphone and selected camera. Surrounding sounds may be audible.

**Replays.** A teacher’s demo recording stays in the current profile on the teacher’s device. Preview and recording can continue after broadcasting stops. End recording and turn off the devices. To give students a replay, save and share the file yourself. Regular backups omit replays. To back up **My observations**, select both **Include assignments and scores** and **Include private teacher notes and my observations**.

## Essential lesson tools

| Open | What you can do |
| --- | --- |
| Today → 30-day vocal course | Choose three minutes before a performance, ten minutes daily or a 30-minute lesson. Loop a video excerpt and follow it with a singer’s demonstration and an exercise in your range. |
| Exercises → Create a keyboard pattern | Play notes and rests on the 88-key or MIDI keyboard. Exchange invitation and reply codes to propose taking turns. |
| Exercises → Sight-singing or Live two-part harmony | Generate a score for your part and level, or compare two pitches and their interval. Harmony readings are temporary. |
| Song practice → Text and reading | Listen to readings in seven languages. In the English demos, compare the same singer speaking and singing a vowel. Edit the IPA hints as needed. |
| Song library and Song practice | Choose by range and phrase length. Correct detected beats and sections in the backing, then mark instructions and jump points on a PDF. |
| Review | Exchange pronunciation intervals as TextGrid files. Combine the best parts of several takes as a WAV while keeping the original recordings and scores. |

Remote keyboard requires WebRTC and a direct connection. It exchanges key numbers, velocity, event times, clock checks, lesson cues, pattern IDs, starting notes, BPM and acceptance times. Sending a pattern adds pitches, durations, rests, accents and a receipt confirmation. Each device plays locally with some network delay. Mic audio, video, song files and profiles stay out of the keyboard connection.

## Timing a high note within a phrase

If a high note in the chorus always sounds late, start listening one word earlier with the backing on. When does the preceding vowel end? Where does the new vowel land after the consonant?

1. Drag on the graph from just before the breath through the high note into the next word. Adjust both ends in **Loop**.
2. Record the phrase as usual. On the second take, end the previous vowel a little earlier. Keep the key and tempo unchanged. A regular take saves after one pass and returns to the start.
3. Listen to both takes with the backing. Does the note land on the intended beat? Does the previous word sound rushed? Overlay the first take with **Lesson history → Compare** to see when the pitch changes.

Tap a pronunciation cue or note name to jump there. Zoom around the target with the magnifier on the right on desktop or the crosshairs below the graph on narrow screens. Listen to check diction because the consonant can start before the first detectable pitch.

| Choose an exercise | [Compare two takes](coach/review.png) | Spectrogram and waveform |
| :---: | :---: | :---: |
| ![Eight drills with starting note, tempo and repetitions](coach/training-mobile.png) | ![Review of two takes of the same passage](coach/review.png) | ![The last 12 ms beside the full phrase](coach/graphs/spectrum.png) |

These browser examples use synthetic audio and a virtual mic. Some show earlier versions. See also [saving a passage](coach/sections.png) and [retrying a Japanese phrase](practice/jp-steps/again.png).

## Getting started

Follow [Build and test](../README.md#build-and-test) to build from source for your platform.

| Platform | How to start |
| --- | --- |
| Windows | Run `stvorhy.exe` with WebView2 installed. Select a file in **Import song** or drag one from File Explorer. |
| Linux x86-64 | Run `Stvorhy` or install `Stvorhy_<version>_amd64.deb`. You need GTK 3 and WebKitGTK 4.1. |
| Android ARM64 | Copy `Stvorhy-arm64.apk` to your phone and install it. Use a recent Android System WebView. |
| Android x86-64 | Install `Stvorhy-x86_64.apk` on an emulator. Sign APKs you build with your own key. |
| Desktop or mobile web | Run `npm start` on the build computer and open the [local app](http://127.0.0.1:1421) there. A phone needs HTTPS for web mic access. On a phone, localhost refers to the phone itself. |

For the prebuilt **Stvorhy-Web.zip**, extract it on a computer with Node.js 24. Run `launch.cmd` on Windows or `sh launch.sh` on Linux or macOS and open the address in the terminal. For links to implementation files, tests and lesson sources, open the README in `Stvorhy-Source.zip`. Use `SHA256SUMS` to verify executables, installers and archives.

On Linux, keyboard, video and voice connections between WebKitGTK 2.54.3 and Chrome have been tested. Your system may need ALSA sequencer access, OpenSSL 3 and support for Opus, VP8 and WebM. See the [Android test notes in Korean](next-verification.ko.md#android) for emulator coverage and checks on a physical device.

Android cannot update an installation directly with an APK signed with a different key. Back up recordings and assignments before changing installations and test on a separate device first.

**Offline practice.** On the web, select **Settings → Set up offline use** and wait for completion. The browser caches the app, demos and models. Check the space required in Settings. For a pending update, save your practice, close all app tabs and reopen. Installed apps can analyze local files and record offline. Saved songs work offline too. New YouTube imports, model downloads and Runpod need a connection.

## First lesson

1. **Choose a student.** Open the top-right profile, select **Manage students** and add a name. The first launch and each profile switch start in free practice at zero. For a synthesized guide and vocal, choose **Training → Open synthetic demo**.
2. **Check your mic.** Tap the bottom mic and allow access. The wave icon beside dBFS switches between Glow, Width, Dots and Line. Tap a note name on the left or a note with a speaker to hear a reference. The arrow and cents beside the current note show the difference from the guide at that instant, or from the nearest note in free practice and backing-only songs. Use **Mark now** during recording to flag a moment for replay.
3. **Warm up.** Open **Training** with the dumbbell icon in free practice or a song. Choose a warm-up, five-note scale, octave, sustained note, dynamics, vibrato, chromatic movement or tone contrast. Set the starting note, BPM and repeats. Starting plays the guide. Rewind before recording if needed.
4. **Import a song.** Pick a file or paste a YouTube URL in **Import song**. Under **Pitch detection method**, use a before- or after-separation method for a mix, or **No separation** for a solo voice. Enable **Use a separate backing track** to pick another file or URL. The entire audio of the second video plays, so choose an instrumental. Two URLs download together. Android shows progress and elapsed time for each. The URLs remain if you cancel or an error occurs. Keep the guide with **Add to current song → Backing only · Replace current track**. You can also add a student recording.
5. **Set the mix.** The guide starts muted when there is backing. In **Track mixer**, adjust the guide, backing and your vocal. Stop playback and use **Auto-sync to guide** for the start time, speed, key and fine tuning of the backing. Listen to **Before** and **After**, then tap **Done**. Use **Speed and key** at the bottom for linked or independent key changes.
6. **Record.** Mic monitoring alone saves nothing. **Record** starts a take at the playhead. When you stop, your voice and backing stay on separate tracks in local lesson history. Use headphones to avoid picking up the guide or metronome. Compensate for residual recording delay in Settings. Bluetooth latency can vary.
7. **Loop a phrase.** Tap a graph to jump or drag horizontally to select a range. Use **Zoom to range** or the magnifier, then refine the times in seconds in **Loop**. Playback repeats the selection. With the studio focused, `Space` plays or stops, the arrow keys move left or right by two seconds and `Esc` closes menus or leaves full screen.
8. **Review and save.** Save goals and timed comments in **Lesson notes**. **Lesson history → Compare** overlays a previous take. Choose recordings with the same song start. In **Export**, [save the recorded passage as audio or graph videos](#export-a-recording). Multiple formats arrive in one ZIP.

### Matching pitch and dynamics to the guide

Show the guide and your vocal together. Above the playhead, **ct** shows how sharp or flat you are and **dB** shows how much louder or softer you are relative to the guide. Tap or zoom in after recording. **Line** mode shows pitch alone.

In the default view the white outline shows the guide’s dynamics. Where the green fill falls short of the outline your voice is softer. Where it extends beyond the outline your voice is louder. The pitch trace lights up in lime green when both pitch and dynamics match.

Compare the two numbers in these separate synthetic vocal examples.

| 7.71 s · Sharp and soft | 12.81 s · Close match | 14.87 s · Flat and loud |
| :---: | :---: | :---: |
| ![103 cents sharp and 7.6 dB softer](coach/graphs/pitch-high-soft.png) | ![Same pitch and 0.1 dB softer](coach/graphs/pitch-matched.png) | ![46 cents flat and 5.6 dB louder](coach/graphs/pitch-low-strong.png) |

To account for different mic and source levels, the app uses moments in the last three seconds when both voices were present. It waits to compare dynamics until there is enough overlap, especially at the start or after a pitch gap. Mixer volume does not change the result.

### Editing and comparing a short passage

Stop playback. Tap [lyrics on the graph](coach/studio/studio-syllable.png) to hear the guide, or the vocal line at the same point to hear your take. Playback returns to the original start.

1. Tap the ear icon. If a loop is active, it opens the first five seconds or the full loop if shorter. Otherwise it uses the current syllable, note or a short section around the playhead.
2. In **dB**, move the [arrows](coach/studio/studio-dynamics.png) horizontally to choose a moment and vertically to change its level. Keyboard arrows work too. In **ct**, shift the whole excerpt by up to one semitone either way. The original take stays intact.
3. In **Blind test**, listen to both A and B to the end before answering. The download saves an offline HTML exercise with both clips. A test made from a real take contains that person’s voice.
4. Use **Sing along** to make a [guide that repeats three times](coach/studio/studio-reprise.png). Turn on the mic and recording yourself. The purple return arrow above the graph restores the original song position and loop.

### Aligning the backing with the guide

- Compare the green guide with the orange backing over the same passage. Drag the lower waveform, use the 10 ms and 100 ms buttons or enter seconds in the center.
- If only the opening fits, choose **Pin here**. Move to the chorus on the time bar and drag the backing. Its speed changes while the opening stays aligned.
- With playback stopped, choose **Track mixer → Backing sync → Guide only** to check separated vocals. Compare the same four seconds with **Both tracks**. Neither preview changes the mixer levels. While editing, the buttons read **Before** and **After**.
- For the whole guide, turn up **Guide vocals** and mute **Backing** and **My vocals**.
- Automatic alignment waits for enough sound in common. **Undo** restores the alignment from when you opened the panel. **Reset** removes backing corrections. Volume and mute changes apply immediately. See the [alignment guide in Korean](backing-sync.md).

### Export a recording

Compare the [landscape Combined and portrait Pitch and volume videos](../README.md#export-a-recording) made from the same take.

**Export** offers eight formats. The speaker saves WAV audio and the pitch line saves a **Pitch and volume** video. The waveform represents **Spectrogram and waveform**. A pitch line over a waveform represents **Combined**. Each of the last two views offers three versions.

- The graph icon alone gives you the standard video.
- The table icon adds acoustic measurements.
- The table and bars add a frequency spectrum and harmonic levels H1–H12. The dashed white line follows the guide and the solid green line follows your vocal. The frequency range, axis, FFT size and reference F0 come from the acoustic analysis settings.

Select multiple formats to get one ZIP. The table updates the time and 14 measures, including reference F0, HNR, CPP and formants, eight times a second. Spectrum and harmonics use the same timestamps. The guide appears beside your voice when available. A dash means there is no reading. Wide videos put the table to the right of the graph. Others put it below.

**Video aspect ratio** appears when you select a video. It applies to all videos in that export. Portrait helps when reading pitch on a phone.

| Aspect ratio | Resolution | Time visible at once |
| --- | --- | --- |
| Default | Pitch or spectrogram 960×540, Combined 960×1080 | Up to 8 s |
| Wide 16:9 | 1920×1080 | Up to 8 s |
| Portrait 4:5 | 1080×1350 | Up to 6 s |
| Portrait 9:16 | 1080×1920 | Up to 4 s |
| Square 1:1 | 1080×1080 | Up to 6 s |

The visible window changes with the width. Duration and speed stay the same. A portrait Combined video gives pitch more room at the top and splits the rest between spectrogram and waveform.

- Any practice tab can produce all seven videos. Pitch and volume overlap the two tracks. Spectrogram and waveform put the guide above your voice. Without a guide, only your voice appears.
- If a song has pronunciation cues, every video shows the current syllable, progress and neighboring syllables in a [caption strip](showcase/captions.png), even when you hide the cues in the studio.
- Open **Export → Track mixer** for last-minute adjustments. Both audio and video follow the vocal, guide and backing levels, mutes and backing offset. A muted voice remains visible. If the mix exceeds the peak limit, the app lowers all tracks proportionally.
- Supported devices prepare the default pitch and spectrogram videos offscreen during recording. Other sizes, Combined videos and reopened takes use saved audio and analysis. The standard format is 24 fps WebM with VP8 and Opus.
- A device using its built-in recorder takes the length of the take to make a WebM or MP4. Above 960×540 it uses up to 12 fps. If the last frames are missing, the app can retry at a lower rate or redraw WebM graphs and captions at 8 fps while keeping the audio. This takes longer. Try **Default** if the ending is still missing. WAV remains available without a video encoder.
- **WAV by track** offers individual vocal, backing and guide files or a mix of just your voice and the backing. **Lesson materials** includes time-stamped measurements in CSV and the summary, goals and notes in TXT.

### Practicing in another key

1. Open **Speed and key** with **1.0× / Original** on the playback bar. Both tracks share a speed from 0.5× to 1.5× in steps of 0.05×.
2. Choose **Separately** for files in different keys. Each starts at zero in its own key. Use **−**, **+** or a slider to shift either track by up to 12 semitones in either direction.
3. With **Together**, a one-semitone increase takes a guide at +2 and backing at −1 to +3 and 0. When one reaches its limit, both stop.
4. Tap **Apply**. The bar lists the guide first if the keys differ. The guide sets the reference for the pitch graph and pitch match. Changing just the backing leaves that reference in place.

**Original** returns both shifts to zero and keeps the speed. **Reset** also restores 1× speed. With one track, only its controls appear. A replacement backing starts with the guide’s current shift.

The library keeps the original and the settings. Every adjustment starts with the original. For songs saved at a different speed by an older version, choose **Speed and key → Apply** once to rebuild them. Earlier takes stay in lesson history. Open the original from the library to practice in a new key.

### Guide pitch and vocal separation

To inspect an existing recording, choose **Import song → Analyze my take** and open **Review**. In an empty studio you see just your pitch and volume, with no guide match. With a guide or backing open, the take starts at the beginning of that song. Save it to keep it in lesson history.

**Import song → Pitch detection method** offers the same six methods for files and YouTube. The processing order appears under the selection. The app remembers the pitch and separation settings, Effort, Runpod, backing and pronunciation choices and the last input tab. Select files or enter URLs again for each import.

| Method | Audio used to find pitch |
| --- | --- |
| Mamba B + MF-TFA B | Averages pitch probabilities from both models. Uses the final lead vocal with v1-Large and the original mix otherwise. |
| MF-TFA B | Uses the final lead vocal with v1-Large and the original mix otherwise. |
| After separation · FCPE | Runs FCPE on the separated voice. |
| After separation · RMVPE (default) | Uses the separated voice. Sounds lost during separation may be missed. |
| After separation · SwiftF0 | Refines the pitch of the separated vocal using the waveform and harmonics. |
| No separation · SwiftF0 | Applies the same refinement to an unaccompanied voice and saves only the original guide. |

The first five save the separated voice and backing. **Use a separate backing track** saves your chosen backing instead. All methods use the guide for pronunciation and timbre. Search for **L02** to check the engine and fallback. See [method comparisons in Korean](import-methods.md).

**Choosing a model**

- Choose Neri Ultra v5 (the non-commercial default in installed apps), Stem Fission v1-Small or Stem Fission v1-Large under **Vocal separation model**. Stem Fission offers Medium, High and Highest **Effort**. Small does the same amount of processing at Medium and High.
- With **v1-Large**, enable **Separate backing vocals** and **Separate reverb** independently. With both on, Gabox Karaoke HY separates the backing vocals, then gilliaan DeEffect removes reverb from the lead. Pitch and pronunciation use the remaining vocal.
- Enable **Split duet · UNMIXX** to see both leads on one pitch chart. Both lines are solid. A is cyan and B is orange. The glow widens as each voice gets louder. At unison, read A’s volume above the shared pitch and B’s below it. Tap **A** or **B** to hide or show that line. When both are visible, pitch and dynamics comparisons use A. When just one is visible, comparisons follow that singer. The track mixer controls playback volume and mute independently. The two voices can bleed into one another or switch places. For a duet, Runpod requests the GPU you select on Community Cloud.
- **Track mixer** starts **Backing vocals** at 85% and **Reverb** at 0%. Match the reverb and guide levels to hear the original reverb balance. Both follow the speed and key of the guide.

**Local processing and Runpod**

On desktop, install the [Stem Fission pack](../MODELS.md#stem-fission) or enable **Runpod**. Mobile Stem Fission requires Runpod. Enter your API key, save or import it, and use the trash icon to remove it. Choose a GPU. If unavailable, the app retries the same GPU type every five seconds for up to two minutes. Your file selection and settings are preserved. Both Runpod and the GPU selection persist for the next song. Turn Runpod off to return to local processing.

**Runpod sends the original mix and analysis settings to a paid GPU Pod in your account.** Only send audio you have permission to upload. The app requests Pod deletion when results arrive or you cancel. If the connection drops or the app closes unexpectedly, check the Pod in your account. Keep the Android app open during this work.

Follow **Setup → Upload → Analysis → Receive**. The progress bar counts completed setup steps, then shows how many segments the vocal separator has processed during analysis. Each percentage applies to the current task. Elapsed time starts when you begin the import.

If a job fails, open **Import song → Runpod → Recent error** to see which step failed and whether the Pod was deleted. This device keeps the last five failures. **Clear error history** leaves your saved API key in place.

Before uploading audio, Stvorhy verifies a calculation on the GPU. If initialization fails, it checks the driver and retries on the same server. If startup fails or stalls, the app can restart the container once on the same Pod when supported. Previous failures do not exclude hosts from future requests. Stvorhy never automatically rents a replacement Pod.

**Using an identical instrumental**

If your separate backing comes from the same recording and edit as the mix, enable **Same backing as the original**. This locks detection to **After separation · SwiftF0**. Disabling either checkbox restores your earlier choice.

The app skips the separation model, aligns the start and speed, then corrects local level and phase differences to subtract the instrumental. It saves the vocal used for analysis, corrected backing and start time. Use a backing without vocals. Different mastering or compression can leave residual sounds. If the waveforms cannot be aligned reliably, analysis and saving stop. Check the versions before retrying. For a cover or a different arrangement, leave this option off, its default, to use the backing for playback only.

Initial analysis can take longer than the song. Check progress or cancel from the status screen. Reopening a song or changing speed or key reuses the saved pitch. Reimport the original to analyze an older song with a new model.

### Song library

**Import song** automatically saves the guide and backing for the current student, even without a take. This works with files, YouTube, extracted backing and separate instrumentals.

- The title comes from the filename without its extension or the video title, falling back to `YouTube · video ID`. A new backing-only song takes the backing’s name. Replacing the backing under a guide keeps the song title.
- Beside preview, use the mic with a download arrow for guide vocals and the music note with an arrow for backing. The backing WAV includes any separated backing vocals at their original level. Practice changes to key, speed, levels and start time are omitted.
- If you separated reverb, use the mic for the dry guide or the mic with sound waves for the original guide with reverb.
- **Song library → Rename** selects the current name. Type a new one and choose **Save name** or press `Enter`. **Cancel** or `Esc` keeps the old name.
- Wait for **Saved** under the title. The library keeps Hangul cues and times, pitch analysis, backing alignment, speed and fine tuning, track levels and key settings. Replacing backing or editing pronunciation updates the entry.
- Use **Song library → Open** to practice without repeating the import, separation or analysis. Rename or delete songs in the list. Another import with the same name creates a separate entry.
- For an older take, choose **Lesson history → Open**, then **Song library → Save current song**. The library leaves the student’s voice and notes in lesson history. Deleting from one list does not delete from the other.
- If you see **Save failed**, keep the song open, check available space and permissions and choose **Song library → Save current song again**.

Each device, app and browser keeps its own library. Songs do not sync automatically. Uninstalling, resetting the app or clearing site data may erase them.

### Moving songs between devices

Use version 0.1.26 or later on both devices. You can take an analyzed song to your phone and bring new takes back to your desktop.

1. On the sending device, wait for **Saved** and open **Song library**. Use the document with a down arrow (**Save file**) under one title, or the stacked documents (**Save all**) at top right. Save all includes the current student’s entire library, even during a search.
2. **Include lesson history** is on by default. Clear it to omit recordings and lesson materials. For songs with a background, **Include background videos and images** is on by default. The original video may contain audio. Select **Save file** at bottom right and transfer the `.stvs` file. Update the receiving app for STVS 2 files. Older STVS 1 files still open.
3. On the receiving device, select the student. In **Song library**, choose the folder with an incoming arrow (**Import song file**). Select the file, check the song and lesson counts, then tap the folder with a plus (**Add to library**).
4. Open a song marked **Imported**. Find its recordings in **Lesson history**. Each repeated import creates another copy.

The [lossless archive](song-file.ko.md) contains the guide, backing, saved originals, keys, speed, offset, levels, timed Hangul cues and analysis. Backing-only songs work too. Incomplete analysis transfers only as far as it was saved. Leave space to unpack and store the data.

Lesson history can include voices, the tracks used for each take, corrections, notes, feedback, linked assignments and teaching materials. It excludes unrelated songs with the same name, free practice, other students, profile-wide private notes and items reserved for protected backups. **Song files are unencrypted.** Check what you are sharing.

### Background imports on Android

After choosing **Import song**, wait for the message that processing can continue with the screen off or on the home screen. You can then switch apps or lock the screen. This can cover files, YouTube, pitch detection, separation, Hangul cues, speed and key changes, detailed reanalysis and preparation of downloads.

- **Enable progress notifications** is optional. Tap a notification to return to the studio or **Cancel** to stop analysis. Cancel disappears during the library write.
- The song goes into the current student’s library and studio. If saving finishes while you are away, the app can reopen the song once for that student even after a restart. For **Save failed**, follow the library steps above.
- The download destination dialog waits until you return. Mic input and recording stop when you leave the app.
- Swiping the app away or forcing it to stop can interrupt the work. [Android time limits](https://developer.android.com/develop/background-work/services/fgs/timeout) and power-saving settings apply. If the app asks you to keep it open, wait for completion.

### Bluetooth headphones on Android

The installed app uses Bluetooth headphones for playback. If those are all you have connected, sing toward the phone mic. In **Settings → Microphone**, automatic mode prefers wired or USB input, then the built-in mic. Return to automatic if a previously chosen input is gone. Stopping monitoring and recording or leaving the app releases the input. On the web, the browser controls mic behavior.

### Hangul pronunciation above the guide

- In **Import song**, select the pitch method and enable **Show guide pronunciation in Hangul**. **Japanese** is the default. Choose **Multilingual** for mixed-language passages. For an existing song, choose **Add Hangul readings** on the graph.
- The pitch graphs in **Pitch and volume** and **Combined** highlight the current syllable during playback. Zoom into dense passages. Toggle cues with **Pronunciation**. The spectrogram tab omits them.
- Pronunciation analysis uses the final guide on your device even when Runpod handles separation. For Japanese, ZIPA suggests onsets and RomajiASR aligns readings and times. **Edit pronunciation → Reanalyze** preserves locked parts. Lock manual corrections in **F02** first.
- Hangul is a reading aid. If the text, kana and sung sounds differ, use **Reading, meaning and timing** in the Japanese trainer. Sustained notes, fast lyrics, overlapping voices and residual backing can affect estimates.
- In **Edit pronunciation**, adjust text and start times, then select **Apply readings**. Clear a character to remove it or add one at the playhead. Recording saves cues with the lesson. Editing a reopened take updates that record.

[Japanese guide with Hangul cues in an earlier version](guide.png)

### Reading microphone pitch

**Pitch and volume** and **Combined** use the full range of the visible guide and take, including brief high and low notes. A note stays at the same height as you zoom horizontally or move between phrases.

- Video files and YouTube sources default to **Show the original video behind the pitch graph**. Stvorhy remembers your YouTube preference. For a saved song, use **Add background** on the graph, select a video, image, or YouTube link, then press **Apply**. The audio and pitch analysis stay intact. Use **Pitch range → Change background** to replace or remove it. Toggle visibility on the graph and adjust brightness under **Pitch range**. Reduced motion turns videos off initially. Song files can include the background. Exported recordings omit it.
- Spread two fingers vertically to zoom in, pinch to zoom out and drag vertically with one finger to pan. In **↕ Pitch range**, select **1 oct.** or **2 oct.** or move one semitone with the arrows. **Full range** restores the whole song. These changes leave the loop, saved range lock and exported video scale intact.
- Toggle **Pitch error** and **Volume plot** separately. Drag each graph’s right handle vertically or focus it and use the arrow keys. **Reset** restores the range, heights and visibility.
- With both voices visible, read the melody above and the difference from the guide below at the same playhead. Above **0 ct** is sharp, below is flat. Beyond a semitone (100 ct), an edge marker shows direction. This scale stays fixed. The dashed purple line shows the earlier take’s error.
- When you sing outside the visible range, an arrow points toward your note. In **Full range**, sustained notes expand that side of the scale. The range holds through rests and loops. Reduced motion skips the transition. Set the highest and lowest notes yourself under **Studio controls → Lock pitch range**.

A G4 against a C4 target is about 700 ct sharp. When the guide rests or the input is uncertain, the app leaves the difference blank. **Coverage** is the proportion of valid targets in the selection that can be compared with your input. **Pitch match** is the fraction of moments with both pitches detected that fall within ±50 ct. **Mean deviation** averages the absolute differences.

**Thin lines are live estimates. Thick lines are refined values.** Desktop and mobile use the same detector. SwiftF0 uses another 176 ms of sound to refine the pitch at the original timestamp. Actual display delay depends on the device and model startup. Unrefined sections stay thin after monitoring ends. To check the end of a recording, open **Spectrogram and waveform → Reanalyze recording in detail**.

When the waveform repeats weakly, as in some distorted vocals, the app can infer pitch from harmonic spacing. **≈** appears before the frequency. **Unclear pitch** means there is signal but no reliable pitch. **Awaiting input** means the level is below the threshold. Noise can cause gaps or octave errors.

## Spectrogram and waveform

- **Waveform.** The outer edge shows the minimum and maximum samples per column. The inner region shows the RMS level. Red tips mark samples at the amplitude limit. Switch between **dB** for quiet sounds and **±1** for linear amplitude. Both tracks share a scale.
- **Timing.** Pause and hover over the waveform for peak and RMS over a 20 ms window centered on the pointer. Wide screens enlarge the 12 ms before the pointer or playhead to compare cycles. Use the magnifier to narrow the full view to 8 ms.
- **FFT settings.** Both voices share the frequency axis and colors. Choose 512–16,384 points, frequency limits, logarithmic or linear spacing, one of three palettes, sensitivity and display range. Larger FFTs separate nearby frequencies but blur quick changes.
- **Listening.** The before-separation preview recombines the extracted voice and residual backing in mono. Alternate between guide, student and backing to hear each from the same loop start. Replacing the backing removes the recombined preview.
- **Harmonics.** Solid lines mark F0 and expected harmonics. Dotted lines mark F0/2, F0/3 and F0/4. Check colors, peaks and levels for actual energy. To investigate an octave error, enter a reference F0, check the peaks and clear the field to resume tracking.
- **Acoustic analysis** shows the measurement time, formants F1–F5, HNR, CPP, spectral tilt, H1−H2 and other values. Compare the spectrum and H1–H12 levels. Unvoiced passages, high pitches and heavy distortion can give missing or unstable readings.
- **Vocal technique** can show several traits together, such as twang and belting. From the top, the bands are Clean or Harsh, Twang, Breathy, Belting and Vibrato. Select overlapping colors to inspect the evidence at that moment.
- **CSV.** The `technique` column lists the same combinations. Primary belting and breathiness scores are in `belt_score` and `breathy_score`, supporting scores in `timbre_belt` and `timbre_breathy`. The energy shares at 1–2, 2–4 and 4–8 kHz are `mid_ratio`, `ring_ratio` and `air_ratio`. Reanalyze older takes to fill missing supporting scores.

The Clean or Harsh label uses both model scores and periodicity. To compare twang, keep the vowel, pitch and mic distance constant and look at the three energy shares and spectral centroid. A vowel with most of its energy at low frequencies can still show twang with enough high-frequency energy and brightness. Clear periodicity and agreement between two models may support a breathiness label even without a pitch. These indicators cannot establish how your vocal organs are moving or assess their health.

Save at least two kinds of teacher-verified sounds per student under **Custom tone samples**. Close matches get a custom label alongside any other traits. Tap a sample to remove it. **Reanalyze recording in detail** uses the current input threshold across the entire recording and preserves the original audio and notes.

## Data and compatibility

- Songs, recordings, names and notes stay in IndexedDB and local storage for each app or browser. Profiles have no account lock or automatic sync. Export important work before clearing storage or uninstalling, especially on shared devices.
- The device decodes files locally. Codec support for WAV, MP3, M4A, FLAC, MP4, MOV and WebM depends on the OS. The app tries Mediabunny for video audio first, then the default decoder. Split long songs on low-memory devices. Separation runs in blocks but keeps the source and tracks in memory.
- For YouTube, use public videos you have permission to use. The browser sends the video ID to the same-origin local server. Windows and Linux report guide and backing progress separately. Use Python 3.10+ (`python` on Windows, `python3` on Linux) and a recent Node.js on desktop and the local server. Android includes the runtime. Sign-in, region, age, platform restrictions or the 90 MiB limit can prevent an import.
- A static web deployment supports mic and file analysis. YouTube import requires the local server or a supported app. The local server listens on loopback for personal use. On iOS, open the web app over HTTPS.

## Build and test

[Build commands and Android targets](../README.md#build-and-test) · [Distribution notes](../DISTRIBUTION.md)

After the web build, run `python3 tools/package.py --output release/local` to create the web and source archives. Build Android architectures one at a time and check each [APK’s contents](../tests/README.md#android-릴리스의-분석-파일).

Further references in Korean include [models and measurements](../MODELS.md) and [test instructions](../tests/README.md). See also [third-party notices](../public/THIRD-PARTY.txt).
