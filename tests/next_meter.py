"""Live peak warnings keep units, the mora row, and the graph in place."""
import math
import struct
import wave
from next_driver import demo, expect


def peaks(filename, hz):
    with wave.open(str(filename), "wb") as wav:
        wav.setparams((1, 2, 44100, 0, "NONE", ""))
        wav.writeframes(b"".join(
            struct.pack("<h", round((32760 if (i // 33075) % 2 else 5200) *
                                    math.sin(i * 2 * math.pi * hz[0] / 44100)))
            for i in range(44100 * 6)
        ))


MEASURE = """() => new Promise((resolve, reject) => {
    const seen = {}, start = performance.now(), targets = new Set()
    let anchor, frames = 0
    function read() {
        const row = document.querySelector('.monitor .meter .row')
        const seq = document.querySelector('.monitor .note-sequence')
        const chart = document.querySelector('.pitch .plot')
        const hz = document.querySelector('.monitor .hz')
        const current = document.querySelector('.record-btn.recording')
        if (current && row && seq && chart && hz) {
            const point = [seq.getBoundingClientRect().top, chart.getBoundingClientRect().top]
            if (!anchor) anchor = point
            if (point.some((y, i) => Math.abs(y - anchor[i]) >= 1))
                return reject(new Error('Live rows moved: ' + JSON.stringify({anchor, point, frames,
                   text: document.querySelector('.monitor').innerText})))
            frames++
            targets.add(document.querySelector('.monitor .reference-tone').textContent)
        }
        if (current && row && seq && chart && hz && hz.textContent.includes('330.')) {
            const value = row.querySelector('strong')
            const info = row.querySelector('[role=img], button.ink-key')
            if (!info) return reject(new Error('Missing level indicator: ' + row.innerText))
            const bounds = (el) => el.getBoundingClientRect()
            const kind = value.classList.contains('red') ? 'peak' : 'normal'
            seen[kind] = {
                level: value.innerText,
                label: info.getAttribute('aria-label'),
                labelWidth: bounds(info).width,
                segment: bounds(document.querySelector('.meter .segments i:first-child')).width,
                h: bounds(row).height,
                w: row.clientWidth,
                spill: Math.max(row.scrollWidth - row.clientWidth, bounds(value).right - bounds(row).right),
                mora: bounds(seq).top, chart: bounds(chart).top,
                lines: Math.round(bounds(value).height / parseFloat(getComputedStyle(value).lineHeight))
            }
            if (kind === 'peak' && seen.normal && targets.size >= 2 && performance.now() - start >= 2200)
                return resolve({samples: seen, frames, targets: targets.size})
        }
        if (performance.now() - start > 9000) reject(new Error('Missing level change: ' + JSON.stringify(seen)))
        else requestAnimationFrame(read)
    }
    read()
})"""


def verify(width, height, locale, start, warning):
    with demo(width, height, 330, locale=locale, mic_source=peaks) as a:
        a.open("JP")
        a.button(start).click()
        a.tool.locator(".jp-primary button.primary").first.click()
        expect(a.p.locator(".record-btn.recording")).to_be_visible()
        report = a.p.evaluate(MEASURE)
        if height > width:
            box = a.p.locator(".pitch-bottom").bounding_box()
            assert box and box["height"] <= 48, box
        samples = report["samples"]
        a.shot(f"meter-{width}-{height}-{locale}")
        print(width, height, locale, report, flush=True)
        for result in samples.values():
            assert result["lines"] == 1 and result["spill"] <= 1
            assert "dBFS" in result["level"]
            assert result["labelWidth"] >= 12 and result["segment"] >= 1
        assert samples["peak"]["label"] == warning
        assert samples["normal"]["label"] != warning
        for key in ("mora", "chart", "h"):
            assert abs(samples["normal"][key] - samples["peak"][key]) < 1, key


if __name__ == "__main__":
    for w, h in ((390, 844), (320, 568), (1380, 910)):
        verify(w, h, "ko-KR", "이 소절로 시작", "입력 과다")
    verify(320, 568, "ja-JP", "この一節で開始", "入力過大")
    verify(411, 865, "ja-JP", "この一節で開始", "入力過大")
    verify(320, 568, "en-US", "Use this phrase", "Clipping")
    verify(640, 320, "en-US", "Use this phrase", "Clipping")
