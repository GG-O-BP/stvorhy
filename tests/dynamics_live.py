"""Check independent pitch and dynamics on the pitch canvas and during capture."""
import math
import struct
import wave

from next_driver import demo, expect
from views import FIXTURE, TRACE


def steps(filename, frequencies):
    with wave.open(str(filename), "wb") as f:
        f.setparams((1, 2, 44100, 0, "NONE", ""))
        # Vary just the gain, then bend pitch and change gain in opposite directions.
        cycle = [math.sin(t) + 0.35*math.sin(2*t) + 0.19*math.sin(3*t)
                 for t in (2*math.pi*frequencies[0]*j/44100 for j in range(52920))]
        for amplitude in (9200, 2800, 19400, 9200, 9200):
            f.writeframes(b"".join(struct.pack("<h", round(amplitude * v)) for v in cycle))
        for cents, amplitude in ((45, 4600), (-45, 17000)):
            omega = 2 * math.pi * frequencies[0] * 2**(cents/1200) / 44100
            samples = (math.sin(t) + 0.35*math.sin(2*t) + 0.19*math.sin(3*t)
                       for t in (omega*j for j in range(52920)))
            f.writeframes(b"".join(struct.pack("<h", round(amplitude*v)) for v in samples))


def comparison():
    # The last 200 ms of each selected second changes one or both values.
    # Leave three seconds between gain changes for the mic reference to recover.
    offsets = {2: (0, 0), 4: (45, 0), 6: (-45, 0), 8: (0, 6), 12: (0, -6),
             16: (45, -6), 20: (-45, 6)}
    with demo(320, 640, has_touch=True, is_mobile=True) as app:
        p = app.p
        p.add_init_script(TRACE)
        p.evaluate(FIXTURE, {"duration": 22, "tone": 330, "steps": {str(k): v for k, v in offsets.items()}})
        p.reload()
        app.button("레슨 기록").click()
        app.button("열기").click()
        app.button("세로 음역").click()
        app.button("음정 편차").click()
        p.keyboard.press("Escape")
        timeline = p.locator(".timeline input")
        # No relative level during warmup, no stale values in a dropout.
        timeline.fill("0.52")
        assert p.evaluate("differences") == ["0 ct"]
        timeline.fill("1.66")
        assert p.evaluate("[pitchMarks, differences]") == [[], []]
        positions, widths = {}, {}
        for second, (ct, db) in offsets.items():
            timeline.fill(f"{second}.91")
            rows, dots, values = p.evaluate("[pitchMarks, pitchDots, differences]")
            target, voice = rows
            assert dots == [voice[:2]] and target[0] == voice[0], rows
            expected = [f"{ct:+d} ct" if ct else "0 ct", f"{db:+.1f} dB" if db else "0.0 dB"]
            assert values == [v.replace("-", "−") for v in expected], (second, values)
            height = target[1] - voice[1]
            assert abs(positions.setdefault(ct, height) - height) < 1e-5
            assert abs(widths.setdefault(db, voice[2]) - voice[2]) < 1e-5
            app.shot(f"pitch-only-{ct}-{db}")
        assert positions[-45] < positions[0] == 0 < positions[45]
        assert widths[-6] < widths[0] < widths[6]
        print("Pitch-only view, measured offsets and widths", positions, widths)


def run():
    with demo(390, 844, hz=330, has_touch=True, is_mobile=True, mic_source=steps) as app:
        page = app.p
        page.add_init_script(TRACE)
        page.evaluate(FIXTURE, {"duration": 12, "tone": 330})
        page.reload()
        app.button("레슨 기록").click()
        app.button("열기").click()
        page.get_by_title("축소", exact=True).first.click()
        app.button("세로 음역").click()
        app.button("음정 편차").click()
        page.keyboard.press("Escape")
        page.get_by_title("녹음 시작", exact=True).click()
        stop = page.get_by_title("녹음 중지", exact=True)
        expect(stop).to_be_visible()
        page.wait_for_function("() => +document.querySelector('.timeline input').value >= 4.5", timeout=14000)
        app.shot("live-dynamics")
        # Inspect the whole recording in one paint, well behind the moving cursor.
        # The guide and vocal envelopes must coexist. The earlier low and high
        # sections must still be distinguishable once the mic level recovers.
        pixels = page.locator(".plot canvas").evaluate("""c => {
          const [[x, y], voice] = window.pitchMarks
          if (!voice || !differences[0]?.endsWith(" ct") || !differences[1]?.endsWith(" dB"))
            throw new Error("Missing live comparison: " + differences)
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
        for sign in (1, -1):
            result = page.wait_for_function("""sign => {
              if (pitchMarks.length !== 2 || differences.length !== 2) return
              const [ct, db] = differences.map(s => parseFloat(s.replace('−','-')))
              const [guide, voice] = pitchMarks
              if (Math.abs(ct - sign*45) < 8 && sign*db < -3 &&
                  sign*(guide[1] - voice[1]) > 0 && sign*(voice[2] - (guide[2]-2)) < 0)
                return [ct,db]
            }""", arg=sign, timeout=8500)
            print("Live pitch and level", result.json_value())
            app.shot(f"live-pitch-{sign}")
        stop.click()
        expect(page.locator(".toast")).to_contain_text("저장했습니다")
        print("Live guide, vocal level changes and history in one pitch view", pixels)


if __name__ == "__main__":
    comparison()
    run()
