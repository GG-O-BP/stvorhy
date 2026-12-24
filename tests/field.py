"""Play the instrument and replay a marked moment in an isolated synthetic take."""
from next_driver import demo, expect


def motion():
    for w, h in [(390, 844), (1380, 910)]:
        with demo(w, h, has_touch=True, reduced_motion="no-preference") as a:
            p = a.p
            p.wait_for_function("""() => {
              const keys = [...document.querySelectorAll('.strings-art canvas')]
              return keys.length === 8 && keys.every(c => c.width > 0 && c.height > 0)
            }""")
            art = p.locator(".strings-art")
            assert art.evaluate("""el => {
              const style = getComputedStyle(el)
              return style.animationName === 'open-strings-art, strings-art-breath' &&
                     style.animationDuration === '0.56s, 5.6s' &&
                     el.getAnimations().some(a => a.animationName === 'strings-art-breath' && a.playState === 'running')
            }""")
            # Inspect the actual Web Animations at creation to avoid a
            # screenshot or a busy renderer missing a 445 ms strike.
            p.evaluate("""() => {
              const animate = Element.prototype.animate
              window.attacks = []
              Element.prototype.animate = function(...args) {
                const animation = animate.apply(this, args)
                if (this.closest('.strings-art')) {
                  const {duration, delay} = animation.effect.getTiming()
                  attacks.push([duration, delay])
                }
                return animation
              }
            }""")
            p.locator(".tone-orb").nth(3).tap()
            assert p.evaluate("attacks") == [[445, d] for d in (84, 42, 0, 42, 84)]
            a.shot(f"strike-{w}")
            size = art.locator("canvas").first.evaluate("c => c.width")
            p.set_viewport_size({"width": 640 if w == 390 else 840, "height": h})
            p.wait_for_function("width => document.querySelector('.strings-art canvas').width !== width", arg=size)
            print(w, "Opening, breathing, key response and neighbouring strings after resize OK")


def play():
    with demo(390, 844, 330, reduced_motion="reduce", has_touch=True) as a:
        p = a.p
        keys = p.locator(".tone-orb")
        beads = p.locator(".melody-beads span")
        expect(keys).to_have_count(8)
        assert not p.evaluate("document.querySelector('.instrument').getAnimations({subtree:true}).length")
        keys.first.tap()
        keys.nth(1).press("Enter")
        expect(beads).to_have_text(["C4", "D4"])
        p.get_by_title("마지막 음 지우기").click()
        expect(beads).to_have_text(["C4"])
        p.get_by_title("멜로디 지우기").click()
        expect(beads).to_have_count(0)

        # Brush each key, including a return through the previous note.
        for i, n in enumerate([0, 1, 2, 3, 2]):
            box = keys.nth(n).bounding_box()
            p.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2, steps=4)
            if i == 0:
                p.mouse.down()
        p.mouse.up()
        expect(beads).to_have_text(["C4", "D4", "E4", "F4", "E4"])
        p.locator(".view-tabs button").last.click()
        p.locator(".view-tabs button").first.click()
        expect(beads).to_have_count(5)
        for i in [4, 6, 7, 5, 4, 2, 0]:
            keys.nth(i).tap()
        a.shot("notes")
        a.button("따라 부르기").click()
        a.button("일시 정지").click()
        p.locator(".timeline input").press("Home")
        expect(p.locator(".now strong")).to_have_text("내가 만든 멜로디")
        assert not a.takes()
        a.button("녹음 시작").click()
        stop = a.button("녹음 중지")
        expect(stop).to_be_visible()
        expect(p.locator(".monitor .hz")).to_contain_text("330.")
        stop.press("m")
        marks = p.locator(".moments")
        expect(marks.get_by_role("status")).to_contain_text("· 1")
        p.wait_for_timeout(380)
        marks.locator("button").click()
        expect(marks.get_by_role("status")).to_contain_text("· 2")
        a.shot("mark")
        stop.click()
        expect(p.locator(".toast")).to_contain_text("레슨 기록에 저장",timeout=14000)
        expect(marks.locator("button")).to_have_count(2)
        labels = marks.locator("button").all_text_contents()
        p.reload()
        a.button("레슨 기록").click()
        a.button("열기").click()
        expect(marks.locator("button")).to_have_text(labels)
        marks.locator("button").first.click()
        expect(p.locator(".loopbar")).to_be_visible()
        expect(a.button("일시 정지")).to_be_visible()
        a.shot("replay")
        a.button("일시 정지").click()
        p.locator(".summary button").click()
        expect(p.locator("dialog .list-row").filter(has_text="★")).to_have_count(2)
        p.keyboard.press("Escape")
        assert len(a.takes()) == 1
        print("Tap, drag, keyboard, draft, guide, two marks, recall and partial-take playback OK")


def compare():
    for width, height in [(390, 844), (1380, 910)]:
        with demo(width, height, reduced_motion="reduce") as a:
            p = a.p
            a.button("예시로 보기").click()
            p.locator(".timeline input").fill("2.52")
            p.get_by_role("tab", name="스펙트로그램-파형", exact=True).click()
            toggle = a.button("FFT 설정")
            toggle.click()
            expect(toggle).to_have_attribute("aria-expanded", "true")
            controls = p.locator("#fft-controls")
            expect(controls).to_be_in_viewport()
            plots = p.locator(".lab .sonogram canvas.spectrogram")
            expect(plots).to_have_count(2)
            for i in range(2):
                expect(plots.nth(i)).to_be_in_viewport(ratio=0.95)
            before = p.locator(".timeline input").input_value()
            controls.locator("select").first.select_option("8192")
            controls.locator('[type="range"]').first.fill("12")
            controls.locator('[type="range"]').last.fill("75")
            expect(controls.locator(".spectral-key span")).to_have_text(["-87 dB", "-12 dB"])
            expect(p.locator(".spectral-caption")).to_contain_text("8192 FFT")
            expect(p.locator(".timeline input")).to_have_value(before)
            first, second = [plots.nth(i).bounding_box() for i in range(2)]
            assert first["x"] == second["x"] and first["width"] == second["width"]
            toggle.click()
            expect(toggle).to_have_attribute("aria-expanded", "false")
            expect(p.locator(".timeline input")).to_have_value(before)
            print(width, "FFT controls, aligned plots, scale and playback position OK")


if __name__ == "__main__":
    motion()
    play()
    compare()
