"""Read the actual pitch canvas while a constant-pitch synthetic mic changes level."""
import math
import struct
import wave

from next_driver import demo, expect
from views import FIXTURE


def steps(filename, frequencies):
    with wave.open(str(filename), "wb") as f:
        f.setparams((1, 2, 44100, 0, "NONE", ""))
        # Keep the fundamental and harmonics fixed across all gain changes.
        cycle = [math.sin(t) + 0.35*math.sin(2*t) + 0.19*math.sin(3*t)
                 for t in (2*math.pi*frequencies[0]*j/44100 for j in range(52920))]
        for amplitude in (9200, 2800, 19400, 9200, 9200):
            f.writeframes(b"".join(struct.pack("<h", round(amplitude * v)) for v in cycle))


def run():
    with demo(390, 844, hz=330, has_touch=True, is_mobile=True, mic_source=steps) as app:
        page = app.p
        page.evaluate(FIXTURE, {"duration": 12, "tone": 330})
        page.reload()
        app.button("레슨 기록").click()
        app.button("열기").click()
        page.get_by_title("축소", exact=True).first.click()
        page.evaluate("""() => {
          const arc = CanvasRenderingContext2D.prototype.arc
          CanvasRenderingContext2D.prototype.arc = function(x, y, r, ...args) {
            if (this.canvas.closest('.plot') && r > 6) window.marker = {x,y}
            return arc.call(this, x, y, r, ...args)
          }
        }""")
        page.get_by_title("녹음 시작", exact=True).click()
        stop = page.get_by_title("녹음 중지", exact=True)
        expect(stop).to_be_visible()
        page.wait_for_function("() => +document.querySelector('.timeline input').value >= 4.5", timeout=14000)
        app.shot("live-dynamics")
        # Inspect the whole recording in one paint, well behind the moving dot.
        # The guide and vocal envelopes must coexist. The earlier low and high
        # sections must still be distinguishable once the mic level recovers.
        pixels = page.locator(".plot canvas").evaluate("""c => {
          const {x, y} = window.marker
          const {width} = c
          const a = c.getContext('2d').getImageData(0, Math.round(y), width, 21).data
          // Measure the silhouette with luminance alone. Ignore the playhead,
          // pitch centre and labels. The unrecorded part still has a guide.
          const light = (col, row) => {
            const i = (row * width + col) * 4
            // Canvas readback is unpremultiplied. Composite on the plot
            // background before comparing a translucent guide and the fill.
            const alpha = a[i+3]/255
            return alpha*(2*a[i] + 5*a[i+1] + a[i+2])/8 + (1-alpha)*16
          }
          const counts = {guide:0, soft:0, loud:0, matched:0}
          for (let col = Math.ceil(x)+26; col < width-14; col++)
            if (light(col, 5)>65 && light(col, 17)<60) counts.guide++
          for (let col = 60; col < x-23; col++) {
            let edge = 7
            for (let i=8; i<=13; i++)
              if (light(col, i)>light(col, edge)) edge=i
            if (light(col, edge)<127) continue
            if (light(col, edge+3)>96) counts.loud++
            else if (light(col, edge-2)<107) counts.soft++
            else counts.matched++
          }
          return counts
        }""")
        assert min(pixels.values()) > 8, pixels
        stop.click()
        expect(page.locator(".toast")).to_contain_text("저장했습니다")
        print("Live guide, vocal level changes and history in one pitch view", pixels)


if __name__ == "__main__":
    run()
