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
        # Keep both sides of the playhead inside each steady section.
        for _ in range(2):
            p.get_by_title("확대", exact=True).first.click()
        timeline = p.locator(".timeline input")
        # No relative level during warmup, no stale values in a dropout.
        timeline.fill("0.52")
        assert p.evaluate("[pitchMarks, pitchDots, differences]") == [[], [], ["0 ct"]]
        timeline.fill("1.66")
        assert p.evaluate("[pitchMarks, differences]") == [[], []]
        positions, widths = {}, {}
        for second, (ct, db) in offsets.items():
            timeline.fill(f"{second}.91")
            # The cursor must stay bright even *through* the pitch and volume strokes.
            sample, dots, marks, values, dimmest = p.locator(".plot canvas").evaluate("""c => {
              const [x,top]=pitchHead
              const rgba=c.getContext('2d').getImageData(Math.floor(x),0,1,c.height).data
              let min=255
              for(let y=Math.ceil(top)+8;y<c.height-24;y++){
                const i=4*y
                min=Math.min(min, Math.min(rgba[i],rgba[i+1],rgba[i+2])*rgba[i+3]/255)
              }
              return [pitchStroke(),pitchDots,pitchMarks,differences,min]
            }""")
            assert sample and not dots and not marks and dimmest > 155, (second, sample, dots, marks, dimmest)
            expected = [f"{ct:+d} ct" if ct else "0 ct", f"{db:+.1f} dB" if db else "0.0 dB"]
            assert values == [v.replace("-", "−") for v in expected], (second, values)
            _, y, width = sample
            assert abs(positions.setdefault(ct, y) - y) <= 1, (ct, db, y, positions)
            assert abs(widths.setdefault(db, width) - width) <= 2, (ct, db, width, widths)
            app.shot(f"pitch-only-{ct}-{db}")
        assert positions[-45] > positions[0] > positions[45]
        assert widths[-6] < widths[0] < widths[6]
        print("Pitch-only view, measured offsets and widths", positions, widths)


def duet():
    # The take follows A. Selecting B must change the target while the
    # transport stays put, including in the expanded pitch display.
    with demo(390, 844, hz=330, has_touch=True, is_mobile=True) as app:
        p = app.p
        p.add_init_script(TRACE)
        p.evaluate(FIXTURE, {"duration": 8, "tone": 330, "duet": 220})
        p.reload()
        app.button("레슨 기록").click()
        app.button("열기").click()
        timeline = p.locator(".timeline input")
        timeline.fill("2.91")
        a = app.button("보컬 A 피치")
        expect(p.locator(".reference-tone")).to_contain_text("목표 E4")
        assert p.evaluate("differences") == ["0 ct", "0.0 dB"]
        a.tap()
        expect(p.locator(".reference-tone")).to_contain_text("목표 A3")
        assert p.evaluate("differences") == ["+702 ct", "0.0 dB"]
        expect(timeline).to_have_value("2.91")
        p.get_by_title("꽉 찬 화면", exact=True).click()
        expect(a).to_have_attribute("aria-pressed", "false")
        a.tap()
        assert p.evaluate("differences") == ["0 ct", "0.0 dB"]
        p.get_by_title("꽉 찬 화면 닫기", exact=True).click()
        timeline.fill("0")
        p.get_by_title("녹음 시작", exact=True).click()
        stop = p.get_by_title("녹음 중지", exact=True)
        expect(stop).to_be_visible()
        p.wait_for_function("() => +document.querySelector('.timeline input').value >= .7", timeout=10000)
        before = float(timeline.input_value())
        a.tap()
        expect(p.locator(".reference-tone")).to_contain_text("목표 A3")
        p.wait_for_function("t => +document.querySelector('.timeline input').value > t + .35", arg=before)
        app.shot("duet-live-B")
        stop.click()
        expect(p.locator(".toast")).to_contain_text("저장했습니다")
        print("Duet pitch switching, reference, live recording and save OK")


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
          // Sample the sustained note behind the join with provisional input.
          const stroke=pitchStroke(-20) ?? pitchStroke(-25)
          if (!stroke || pitchDots.length || pitchMarks.length ||
              !differences[0]?.endsWith(" ct") || !differences[1]?.endsWith(" dB"))
            throw new Error("Missing live comparison: " + differences)
          const [x, y] = stroke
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
          return {counts, y}
        }""")
        steady = pixels["y"]
        pixels = pixels["counts"]
        assert min(pixels.values()) > 8, pixels
        for sign in (1, -1):
            result = page.wait_for_function("""([sign,steady]) => {
              if (pitchMarks.length || pitchDots.length || differences.length !== 2) return
              const [ct, db] = differences.map(s => parseFloat(s.replace('−','-')))
              if (!(Math.abs(ct - sign*45) < 8 && sign*db < -3)) return
              const stroke=pitchStroke(-8)
              if (stroke && sign*(steady-stroke[1]) > 1) return [ct,db]
            }""", arg=[sign,steady], timeout=8500)
            print("Live pitch and level", result.json_value())
            app.shot(f"live-pitch-{sign}")
        stop.click()
        expect(page.locator(".toast")).to_contain_text("저장했습니다")
        print("Live guide, vocal level changes and history in one pitch view", pixels)


if __name__ == "__main__":
    comparison()
    duet()
    run()
