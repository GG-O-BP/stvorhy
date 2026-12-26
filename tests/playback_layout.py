"""Check every painted frame while opening, playing and resuming a local song."""

from coach_sections import expand
from i18n import change
from next_driver import demo, expect
from views import FIXTURE, TRACE


# Use the same synthetic performance for a guide-only library entry and a
# lesson with a vocal that starts later. Include rests, sharps and changing
# analysis results, which can otherwise be hard to trigger on a short song.
PREPARE = """async () => {
    const result = request => new Promise((resolve,reject) => {
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
    })
    const db = await result(indexedDB.open('stvorhy'))
    const audio = db.transaction('audio','readwrite').objectStore('audio')
    const song = await result(audio.get('practice'))
    for (const track of [song.guide, song.student]) {
        for (const f of track.frames) {
            if (f.t > .9 && f.t < 1.25) f.peak = -.6
            if (f.t > 1.34 && f.t < 2.05) f.hz *= 2 ** (1/12)
            if (f.hz && f.t > 1.95 && f.t < 3.55) f.vibrato = 5.6
            if (f.t > 2.75 && f.t < 3.7) {
                f.ai = {breathy:.84, rough:.15, belt:.05, bright:.2, straight:.1, breath:.75,
                        gt:[.1,.2,.8,.1,.2,.5]}
                f.stars = .92
            }
        }
    }
    // A Japanese lesson adds a row of pronunciation and listening controls.
    song.lyrics.language = 'ja'
    song.lyrics.cues.forEach((cue,i) => { cue.text = 'あいうえおかきくけこ'[i] })
    await result(audio.put(song, song.id))
    db.close()
    const open = indexedDB.open('stvorhy-library', 1)
    open.onupgradeneeded = () => {
        open.result.createObjectStore('songs',{keyPath:'id'}).createIndex('profile','profile')
        open.result.createObjectStore('tracks')
    }
    const library = await result(open)
    const tx = library.transaction(['songs','tracks'], 'readwrite')
    const {guide, student, lyrics, ...info} = song
    const samples = new Blob([guide.samples])
    tx.objectStore('songs').put({...info, profile:'내 연습', updated:Date.now(),
        hasGuide:true, hasBacking:true, mix:{guide:.6,backing:.7}, offset:0, tempo:1, key:0})
    tx.objectStore('tracks').put({guide:{...guide,samples}, backing:samples}, song.id)
    await new Promise((resolve,reject) => {tx.oncomplete = resolve; tx.onabort = reject})
    library.close()
}"""

# Exercise the real audio clock. Hold its ready signal long enough to observe
# the preparation UI, even on a browser with an already-running AudioContext.
PLAYBACK = """
const resume = AudioContext.prototype.resume
AudioContext.prototype.resume = async function() {
    await resume.call(this)
    await new Promise(resolve => setTimeout(resolve, 340))
}
// TRACE observes the ruler ticks when drawn. Track full-frame copies too,
// since moving the playhead can reuse a previously painted pitch layer.
const cachedRows = new WeakMap()
const drawImage = CanvasRenderingContext2D.prototype.drawImage
CanvasRenderingContext2D.prototype.drawImage = function(source,...args) {
    if (args.length === 2) {
        if (source.closest?.('.plot')) cachedRows.set(this.canvas, pitchRows.slice())
        if (this.canvas.closest('.plot') && cachedRows.has(source)) pitchRows = cachedRows.get(source).slice()
    }
    return drawImage.call(this, source, ...args)
}
"""

OBSERVE = """() => {
    const parts = ['.plot canvas', '.sonogram > canvas', '.monitor', '.note-sequence', '.lyric-bar',
        '.play', '.transport', '.timeline', '.evidence .metric:first-of-type']
    const get = selector => document.querySelector(selector)
    function positions() {
        const values = {scroll:get('main').scrollTop, window:scrollY}
        for (const selector of parts) {
            document.querySelectorAll(selector).forEach((node, i) => {
                const {top,height} = node.getBoundingClientRect()
                values[selector + i] = [top,height]
            })
        }
        if (get('.plot')) values.rows = pitchRows.slice()
        return values
    }
    const initial = positions(), changes = [], tones = new Set()
    let frame, frames = 0, waiting = 0, hot = false, playing = 0
    function check() {
        ++frames
        if (get('.play').disabled) ++waiting
        if (get('.play svg.lucide-pause')) ++playing
        if (get('.meter strong.red')) hot = true
        if (get('.tech b')) tones.add(get('.tech b').textContent)
        const here = positions()
        for (const key of Object.keys(initial)) {
            const a = [initial[key]].flat(), b = [here[key]].flat()
            if (a.length !== b.length || a.some((v,i) => !(Math.abs(v-b[i]) < .5))) {
                if (changes.length < 4) changes.push([key, a, b, get('.timeline input').value])
            }
        }
        frame = requestAnimationFrame(check)
    }
    check()
    window.finishLayout = () => {
        cancelAnimationFrame(frame)
        return {frames,waiting,playing,hot,tones:[...tones],changes,rows:initial.rows?.length}
    }
}"""


def verify(app, view, width, height, playback=False):
    p = app.p
    p.set_viewport_size({"width": width, "height": height})
    p.locator("#view-" + view).click()
    time = p.locator(".timeline input")
    time.fill("0")
    p.evaluate("document.fonts.ready")
    p.wait_for_timeout(440)
    if view != "spectrum":
        expect(p.locator(".plot canvas")).to_be_visible()
    if view != "pitch":
        expect(p.locator(".sonogram > canvas").first).to_be_visible()
    p.evaluate(OBSERVE)
    play = p.locator(".play")
    if playback:
        for until in (0.75, 1.6):
            play.tap()
            expect(app.button("일시 정지")).to_be_visible()
            p.wait_for_function("t => +document.querySelector('.timeline input').value >= t", arg=until)
            play.tap()
            expect(app.button("재생")).to_be_visible()
    for pos in (0.5, 0.94, 1.42, 2.2, 3.17, 4.2, 6.1):
        time.fill(str(pos))
        p.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
        if pos == 3.17:
            app.shot(f"{view}-{width}x{height}-{p.locator('html').get_attribute('lang')}")
    report = p.evaluate("finishLayout()")
    print(view, width, height, report, flush=True)
    assert not report["changes"], report
    if view != "spectrum":
        assert report["rows"], report
    if view == "pitch":
        assert report["hot"] and len(report["tones"]) >= 3, report
    if playback:
        assert report["waiting"] >= 2 and report["playing"] >= 2, report


def run():
    with demo(390, 844, has_touch=True, is_mobile=True, device_scale_factor=2) as app:
        p = app.p
        p.add_init_script(TRACE + PLAYBACK)
        p.evaluate(FIXTURE, 6.4)
        p.evaluate(PREPARE)
        for library in (True, False):
            p.reload()
            app.button("곡 보관함" if library else "레슨 기록").click()
            app.button("열기").first.click()
            expect(p.locator(".now strong")).to_have_text("가나 발음 · 합성 검사")
            if library:
                verify(app, "pitch", 390, 844, playback=True)
                verify(app, "pitch", 360, 740, playback=True)
                verify(app, "pitch", 844, 390)
                verify(app, "pitch", 1380, 910)
            else:
                expect(p.locator(".note-sequence[lang=ja]")).to_be_visible()
                verify(app, "pitch", 320, 640, playback=True)
                verify(app, "combined", 320, 640, playback=True)
                verify(app, "spectrum", 390, 844, playback=True)
        p.locator("#view-pitch").click()
        app.button("오늘").click()
        expand(p, "연습실 조작")
        p.locator(".coach-box").get_by_text("큰 글자와 높은 대비", exact=True).first.click()
        p.keyboard.press("Escape")
        expect(p.locator(".studio.large")).to_be_visible()
        for lang in ("ja", "en"):
            change(p, lang)
            verify(app, "pitch", 320, 640)


if __name__ == "__main__":
    run()
