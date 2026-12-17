"""Check loop scheduling with real Web Audio buffers and no audio device."""

import os
import shutil

from playwright.sync_api import sync_playwright


CHECK = """async rate => {
    const { Studio } = await import('/src/studio.ts')
    const { SR } = await import('/src/audio/core.ts')
    const s = new Studio()
    const samples = hz => Float32Array.from({length: 2 * SR},
        (_, i) => Math.sin(i * 2 * Math.PI * hz / SR) * 0.2)
    s.song = {
        kind: '내 파일', duration: 2, uid: 'loop',
        guide: {samples: samples(330), start: 0, frames: []},
        backing: samples(107),
        student: {samples: samples(440), start: 0.25, frames: []},
    }
    s.offset = 0.125
    s.mode = 'play'
    s.activeLoop = true
    s.mix = {guide: 0, backing: 0, student: 1}
    const context = () => new OfflineAudioContext(1, rate, rate)
    const play = start => {
        s.time = start
        s.loop = [start, start + 0.75]
        s.schedule(0)
        if (s.sources.length !== 3) throw Error('missing track')
        return s.sources
    }
    s.ctx = context()
    const first = play(0.5)
    const repeat = play(0.5)
    if (repeat.some((n, i) => n === first[i] || n.buffer !== first[i].buffer))
        throw Error('expected fresh sources with the same buffers')
    s.song.student.samples = samples(221)
    const edited = play(0.5)
    if (edited.some((n, i) => (n.buffer === repeat[i].buffer) !== (i < 2)))
        throw Error('only the replaced recording needs a new buffer')
    const shifted = play(0.75)
    if (shifted.some((n, i) => n.buffer === edited[i].buffer))
        throw Error('stale samples from a different interval of the same length')
    const last = play(0.75)
    const output = (await s.ctx.startRendering()).getChannelData(0)
    s.stopSources()
    s.ctx = context()
    if (play(0.75).some((n, i) => n.buffer === last[i].buffer))
        throw Error('stop retained a buffer')
    const fresh = (await s.ctx.startRendering()).getChannelData(0)
    if (!output.some(x => x > 0.1) || output.some((x, i) => x !== fresh[i]))
        throw Error('looped recording differs from fresh playback')
    s.stopSources()
}"""


with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--disable-gpu", "--mute-audio"],
    )
    page = browser.new_page(service_workers="block")
    page.goto(os.getenv("STVORHY_URL", "http://127.0.0.1:1420"))
    for rate in (44100, 48000):
        page.evaluate(CHECK, rate)
        print(rate, "Hz loop reuse, track replacement and seek OK")
    browser.close()
