"""Use synthetic formants and isolated Chrome profiles. No actual microphone or song files."""

import argparse
import math
import struct
import wave

from next_driver import demo, expect
from views import SIZES


def vowels(path, _):
    # Same fundamental, different vocal tract resonances and a rest.
    with wave.open(str(path), "wb") as out:
        out.setparams((1, 2, 44100, 0, "NONE", ""))
        for formants in ((800, 1200, 2600), (300, 2300, 3100), (350, 750, 2400)):
            scale = [
                (
                    0.012
                    + sum(math.exp(-0.5 * ((h * 160 - f) / 96) ** 2) for f in formants)
                )
                / h
                for h in range(1, 25)
            ]
            period = bytearray()
            for i in range(4410):
                val = sum(
                    g * math.sin(i * 2 * math.pi * h * 160 / 44100)
                    for h, g in enumerate(scale, 1)
                )
                period.extend(struct.pack("<h", round(val * 19000)))
            out.writeframes(period * 13)
        out.writeframes(bytes(44100 * 2))


def check_layout(p):
    assert p.locator("main").evaluate(
        "m=>m.scrollWidth===m.clientWidth && m.scrollHeight<=m.clientHeight+1"
    )
    targets = (
        "header .view-tabs button, .monitor-key, .record-btn, .tract-controls button"
    )
    for item in p.locator(targets).all():
        expect(item).to_be_in_viewport(ratio=1)
        assert item.evaluate("""el=>{
            const r=el.getBoundingClientRect()
            return r.width>=30 && r.height>=30 &&
                el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
        }""")
    assert p.locator(".tract").inner_text().strip() == ""


def check_teeth(p):
    # Inspect filled paths in the same jaw coordinate system, independent
    # of viewport zoom or orientation. Touching edges are permitted.
    assert p.evaluate("""()=>{
      const tongue=document.querySelector('.tract-tongue')
      const teeth=document.querySelectorAll('.tract-incisor')
      return teeth.length===2 && [...teeth].every(tooth=>{
        const r=tooth.getBBox()
        for(let x=r.x;x<r.x+r.width;x+=.5)
          for(let y=r.y;y<r.y+r.height;y+=.5) {
            const point=new DOMPoint(x,y)
            if(tooth.isPointInFill(point) && tongue.isPointInFill(point)) return false
          }
        return true
      })
    }""")


def monitor():
    with demo(390, 844, mic_source=vowels, has_touch=True) as app:
        p = app.p
        p.evaluate("""() => {
          const get = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
          window.opens = 0
          navigator.mediaDevices.getUserMedia = opts => { ++opens; return get(opts) }
        }""")
        p.locator("#view-pitch").press("End")
        tab = p.locator("#view-tract")
        expect(tab).to_be_focused()
        expect(tab).to_have_accessible_name("성도 추정")
        panel = p.locator(".tract")
        expect(panel).to_have_attribute("data-state", "idle")
        expect(p.locator("#analysis")).to_have_attribute(
            "aria-labelledby", "view-tract"
        )
        assert not p.evaluate("opens")
        tongue = panel.locator(".tract-tongue")
        lips = panel.locator(".tract-front")
        initial = tongue.get_attribute("d")
        check_teeth(p)
        app.button("입술 확대").tap()
        expect(p.locator(".tract-figure")).to_have_attribute("data-detail", "lips")
        app.shot("tract-lips")
        app.button("입술 확대").tap()
        app.button("혀와 턱 확대").press("Enter")
        expect(p.locator(".tract-figure")).to_have_attribute("data-detail", "mouth")
        app.button("혀와 턱 확대").press("Space")
        expect(lips).to_be_visible()
        for w, h in SIZES:
            p.set_viewport_size({"width": w, "height": h})
            p.wait_for_timeout(150)
            check_layout(p)
            app.shot(f"tract-idle-{w}x{h}")
        p.set_viewport_size({"width": 390, "height": 844})
        p.locator(".monitor-key").tap()
        expect(panel).to_have_attribute("data-state", "live")
        p.wait_for_timeout(230)
        first = (tongue.bounding_box()["y"], lips.bounding_box()["height"])
        app.shot("tract-a")
        p.wait_for_function(
            """([top,opening]) =>
          document.querySelector('.tract').dataset.state==='live' &&
          document.querySelector('.tract-tongue').getBoundingClientRect().y < top-7 &&
          document.querySelector('.tract-front').getBoundingClientRect().height < opening-2""",
            arg=first,
        )
        app.shot("tract-i")
        check_teeth(p)
        app.button("입안 확대").tap()
        expect(app.button("성도 전체 보기")).to_have_attribute("aria-pressed", "true")
        app.shot("tract-zoom")
        expect(panel).to_have_attribute("data-state", "quiet")
        expect(tongue).to_have_attribute("d", initial)
        app.shot("tract-quiet")
        app.button("성도 전체 보기").tap()
        p.locator(".expand").tap()
        expect(p.locator(".studio")).to_have_class("studio focused")
        expect(panel).to_have_attribute("data-state", "live")
        expect(app.button("모니터 중지")).to_be_in_viewport(ratio=1)
        app.shot("tract-full")
        p.keyboard.press("Escape")
        expect(p.locator(".expand")).to_be_focused()
        for w, h in SIZES:
            p.set_viewport_size({"width": w, "height": h})
            p.wait_for_timeout(150)
            check_layout(p)
            app.shot(f"tract-monitor-{w}x{h}")
        p.locator("#view-pitch").tap()
        expect(panel).to_have_count(0)
        p.locator("#view-tract").tap()
        p.wait_for_function(
            "Number(document.querySelector('.timeline input').value)>10.8",
            timeout=15000,
        )
        expect(panel).to_have_attribute("data-state", "live")
        assert p.evaluate("opens") == 1
        app.button("모니터 중지").tap()
        expect(panel).to_have_attribute("data-state", "idle")
        expect(tongue).to_have_attribute("d", initial)
        assert not app.takes()
        print(
            "Monitor, different vowels, quiet, zoom, focus, rolling PCM, tab return and all sizes OK"
        )


def anatomy():
    with demo(390, 844, mic_source=vowels, has_touch=True) as app:
        p = app.p
        p.locator("#view-tract").tap()
        panel = p.locator(".tract")
        opening = panel.locator(".tract-glottis")
        expect(opening).to_be_visible()
        rest = opening.get_attribute("d")
        for name, detail in (("성대 상면 확대", "folds"), ("연구개와 인두, 후두 확대", "throat")):
            app.button(name).press("Enter")
            expect(panel.locator(".tract-figure")).to_have_attribute("data-detail", detail)
            app.button(name).press("Space")
            expect(opening).to_be_visible()
        p.locator(".monitor-key").tap()
        expect(panel).to_have_attribute("data-state", "live", timeout=12000)
        expect(panel.locator(".tract-velum")).to_be_visible()
        expect(panel.locator(".tract-larynx")).to_be_visible()
        for selector in (".tract-velum", ".tract-larynx"):
            part = panel.locator(selector).bounding_box()
            p.touchscreen.tap(part["x"] + part["width"] / 2, part["y"] + part["height"] / 2)
            expect(panel.locator(".tract-figure")).to_have_attribute("data-detail", "throat")
            app.button("성도 전체 보기").tap()
        expect(opening).not_to_have_attribute("d", rest)
        p.wait_for_function("""() => {
            const p=document.querySelector('.tract-glottis')
            return p && p.getBBox().width>18
        }""")
        app.shot("tract-open")
        p.wait_for_function("""() => {
            const p=document.querySelector('.tract-glottis')
            return p && p.getBBox().width<16
        }""")
        app.shot("tract-contact")
        app.button("성대 상면 확대").tap()
        app.button("성대 진동만 정지").tap()
        check_layout(p)
        app.button("성대 진동 한 단계").tap()
        app.shot("tract-step")
        app.button("느린 성대 진동 재개").tap()
        app.button("성도 전체 보기").tap()
        p.locator(".monitor-key").tap()
        expect(opening).to_have_attribute("d", rest)
        p.emulate_media(reduced_motion="reduce")
        p.locator(".monitor-key").tap()
        expect(app.button("성대 진동 한 단계")).to_be_visible(timeout=10000)
        assert p.locator(".tract-passage").evaluate(
            "p=>getComputedStyle(p).animationName === 'none'"
        )
        p.locator(".monitor-key").tap()
        assert not app.takes()
        print("Side and superior views, slow cycle, step, reduce motion and reset OK")


def recording():
    with demo(
        390, 844, has_touch=True, reduced_motion="reduce", mic_source=vowels
    ) as app:
        p = app.p
        app.button("예시로 보기").tap()
        p.locator("#view-tract").tap()
        app.button("재생").tap()
        panel = p.locator(".tract")
        expect(panel).to_have_attribute("data-state", "idle")
        p.wait_for_timeout(350)
        expect(panel).to_have_attribute("data-engine", "reference")
        app.button("일시 정지").tap()
        app.button("녹음 시작").tap()
        expect(panel).to_have_attribute("data-state", "live", timeout=12000)
        expect(app.button("녹음 중지")).to_be_in_viewport(ratio=1)
        app.shot("tract-recording")
        before = float(p.locator(".timeline input").input_value())
        for name in ("combined", "spectrum", "pitch", "tract"):
            p.locator("#view-" + name).tap()
            expect(app.button("녹음 중지")).to_be_in_viewport(ratio=1)
            p.wait_for_timeout(220)
        expect(panel).to_have_attribute("data-state", "live")
        assert float(p.locator(".timeline input").input_value()) > before + 0.5
        app.button("녹음 중지").tap()
        expect(panel).to_have_attribute("data-engine", "reference")
        expect(p.locator(".toast")).to_contain_text("레슨 기록에 저장", timeout=18000)
        assert len(app.takes()) == 1
        print(
            "No animation on demo playback, uninterrupted recording across tabs, one saved take OK"
        )


def denial():
    for language, title in [("ja-JP", "声道の推定"), ("en-US", "Vocal tract estimate")]:
        with demo(320, 640, permissions=[], locale=language) as app:
            p = app.p
            p.get_by_role("tab", name=title).click()
            expect(p.locator(".tract")).to_have_attribute("data-state", "idle")
            p.locator(".monitor-key").click()
            expect(p.locator(".tract")).to_have_attribute("data-state", "denied")
            expect(p.locator(".monitor-key")).to_be_enabled()
            expect(p.locator(".tract")).to_have_attribute("data-engine", "reference")
            assert not app.takes()
            expect(p.locator(".monitor-key")).to_have_attribute("data-blocked", "true")
            expect(p.locator(".tract-figure")).to_have_attribute(
                "aria-label",
                "Microphone access blocked · retry"
                if language == "en-US"
                else "マイクの許可が必要です・再試行",
            )
            p.context.grant_permissions(["microphone"])
            p.locator(".tract-status").click()
            expect(p.locator(".monitor-key")).to_have_attribute("aria-pressed", "true")
            p.locator(".monitor-key").click()
    print("Japanese and English, microphone denied and retry available OK")


def fixed_controls():
    for w, h in [(320, 640), (390, 844), (568, 320), (1380, 910)]:
        with demo(w, h, has_touch=True) as app:
            p = app.p
            p.locator("#view-tract").tap()
            panel = p.locator(".tract")
            expect(panel).to_have_attribute("data-state", "idle")
            for button in (".monitor-key", ".record-btn"):
                control = p.locator(button)
                r = control.bounding_box()
                x, y = r["x"] + r["width"] / 2, r["y"] + r["height"] / 2
                p.touchscreen.tap(x, y)
                expect(panel).to_have_attribute(
                    "data-state", "uncertain", timeout=12000
                )
                # The default synthetic microphone is a sine wave.
                p.wait_for_timeout(300)
                expect(panel).to_have_attribute("data-engine", "reference")
                p.locator(".tract-status").tap()
                expect(p.locator(".tract-signal")).to_be_visible()
                app.shot("tract-uncertain-" + str(w))
                p.locator(".tract-status").tap()
                assert control.evaluate(
                    """(el,[x,y])=>el.contains(document.elementFromPoint(x,y))""",
                    [x, y],
                )
                p.touchscreen.tap(x, y)
                expect(panel).to_have_attribute("data-state", "idle")
                if button == ".monitor-key":
                    assert not app.takes()
                else:
                    expect(p.locator(".toast")).to_contain_text(
                        "레슨 기록에 저장", timeout=18000
                    )
                    assert len(app.takes()) == 1
    print("Sine suppression, touch status and same-position stop on four layouts OK")


def direct():
    with demo(1380, 910, mic_source=vowels) as app:
        p = app.p
        p.locator("#view-tract").click()
        p.locator(".monitor-key").click()
        expect(p.locator(".tract")).to_have_attribute(
            "data-engine", "tensortract2", timeout=30000
        )
        app.shot("tract-tensortract2")
        p.locator(".monitor-key").click()
        expect(p.locator(".tract")).to_have_attribute("data-engine", "reference")
        assert not app.takes()
    print("Local WavLM + TensorTract2 + VocalTractLab response displayed OK")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--direct", action="store_true")
    if parser.parse_args().direct:
        direct()
    else:
        monitor()
        anatomy()
        recording()
        denial()
        fixed_controls()
