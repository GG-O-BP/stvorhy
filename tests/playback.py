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
        return [...s.sources] // Ended slices are released during rendering.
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

    // Advance the audio clock by 18 ms per PCM copy. In the old scheduler
    // the last three starts fell into the past despite identical timestamps.
    const impulse = (start, level=.125) => {
        const data = new Float32Array(SR)
        data[Math.round((.6 - start) * SR)] = level
        return data
    }
    const lead = () => ({samples:impulse(.08), start:.08, frames:[]})
    s.song = {kind:'내 파일', duration:1, guide:lead(), duet:lead(),
        wetGuide:impulse(.08,.25), bgv:impulse(.08), backing:impulse(.12)}
    s.mix = {guide:1, duet:1, reverb:1, bgv:1, backing:1, student:1}
    s.time = .25
    s.loop = [.25, .9]
    s.offset = .12
    const ctx = s.ctx = context()
    let now = 0
    const times = []
    Object.defineProperty(ctx, 'currentTime', {get:()=>now})
    const buffer = ctx.createBuffer.bind(ctx)
    ctx.createBuffer = (...args) => {
        now += .018
        return buffer(...args)
    }
    const source = ctx.createBufferSource.bind(ctx)
    ctx.createBufferSource = () => {
        const node = source(), start = node.start.bind(node)
        node.start = (t, off=0) => {
            times.push([now,t-off])
            start(Math.max(now,t),off)
        }
        return node
    }
    s.schedule(0)
    if (times.length !== 5 || times.some(([now,t])=>t<=now || t!==s.anchor))
        throw Error('late or staggered starts: ' + JSON.stringify(times))
    const expected = context()
    const ref = expected.createBufferSource()
    ref.buffer = expected.createBuffer(1,SR,SR)
    ref.buffer.getChannelData(0).set(impulse(.25,.625))
    ref.connect(expected.destination)
    ref.start(s.anchor)
    const summed = (await ctx.startRendering()).getChannelData(0)
    const one = (await expected.startRendering()).getChannelData(0)
    if (!summed.some(x=>x>.25) || summed.some((x,i)=>Math.abs(x-one[i])>1e-6))
        throw Error('five aligned impulses did not sum to a single impulse')
    s.stopSources()

    // Compare the two joins and the full tail against continuous playback.
    // The lead enters 200 ms after the backing. Every slice boundary
    // therefore occurs at two distinct instants on the same clock.
    const length = 26
    const pcm = Float32Array.from({length: length*SR},
        (_,i)=>i<SR ? 0 : .2*Math.sin(i*.21)+.1*Math.cos(i*.054))
    const chunked = s.ctx = new OfflineAudioContext(1, rate*length, rate)
    const part = (scale,start=.58) => pcm.subarray(Math.round(start*SR)).map(x=>x*scale)
    const voice = scale => ({samples:part(scale), start:.58, frames:[]})
    s.song = {kind:'내 파일', duration:length, guide:voice(.125), duet:voice(.25),
        wetGuide:part(.375), bgv:part(.125), backing:part(.25,.12)}
    s.time = .38
    s.activeLoop = false
    s.schedule(0)
    if (s.sources.length!==5 || s.sources.some(s=>s.buffer.duration>9))
        throw Error('expected five bounded playback buffers')
    const joined = [5.5,13.5].map((t,i)=>chunked.suspend(t).then(async()=>{
        // Simulate a hidden tab on the second refill.
        s.scheduled.ahead(chunked,s.anchor,s.anchor+s.end-s.start,s.sources,i===1)
        await chunked.resume()
    }))
    const actual=(await chunked.startRendering()).getChannelData(0)
    await Promise.all(joined)
    const flat=new OfflineAudioContext(1,rate*length,rate)
    const single=flat.createBufferSource()
    const tail=pcm.subarray(Math.round(s.time*SR))
    single.buffer=flat.createBuffer(1,tail.length,SR)
    single.buffer.getChannelData(0).set(tail)
    single.connect(flat.destination)
    single.start(s.anchor)
    single.stop(s.anchor+s.end-s.start)
    const continuous=(await flat.startRendering()).getChannelData(0)
    let error=0
    for(let i=0;i<actual.length;i++)error=Math.max(error,Math.abs(actual[i]-continuous[i]))
    // Independent resamplers accumulate slightly different floating-point
    // phases over 26 seconds. Keep the peak error below -110 dBFS.
    if (error>3e-6) throw Error('discontinuous playback: '+error)
    s.stopSources()
    return error
}"""


with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--disable-gpu", "--mute-audio"],
    )
    page = browser.new_page(service_workers="block")
    page.goto(os.getenv("STVORHY_URL", "http://127.0.0.1:1420"))
    for rate in (44100, 48000):
        error = page.evaluate(CHECK, rate)
        print(
            rate,
            "Hz loop, replacement, seek, five-stem launch OK. Peak slice error",
            error,
        )
    browser.close()
