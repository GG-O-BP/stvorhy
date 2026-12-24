"""Links from the offline guide prefill only a local, cold-start search."""
from next_driver import demo, expect, url


def check():
    with demo(320, 640) as a:
        p, t = a.p, a.tool
        p.add_init_script("""if (navigator.mediaDevices) {
          const m = navigator.mediaDevices
          const get = m.getUserMedia.bind(m)
          window.micRequests = 0
          m.getUserMedia = (...args) => { window.micRequests++; return get(...args) }
        }""")

        def visit(code):
            p.goto("about:blank")
            p.goto(url.rstrip("/") + "/#find=" + code)
            p.locator(".studio").wait_for()

        for key in ("N001", "A06", "N144"):
            visit(key)
            expect(a.search).to_have_value(key)
            expect(p.locator(".tool-links [data-open="+key+"]")).to_be_visible()
            assert "#" not in p.url
            expect(t).to_have_count(0)
            assert p.evaluate("window.micRequests") == 0
            a.search.press("Enter")
            expect(t).to_have_attribute("data-tool", key)
            p.reload()
            p.locator(".studio").wait_for()
            expect(a.search).to_have_count(0)
        visit("JP-313650")
        expect(a.search).to_have_value("青春チョコレート")
        item = p.locator("[data-open=JP]").first
        expect(item).to_be_in_viewport()
        a.shot("guide-to-song")
        item.click()
        expect(t.locator(".jp-songs select")).to_have_value("7")
        assert not a.takes() and p.evaluate("window.micRequests") == 0
        a.button("이 소절로 시작").click()
        a.button("● 소절 녹음").click()
        expect(p.locator(".record-btn.recording")).to_be_visible()
        p.evaluate("location.hash = '#find=N142'")
        expect(p.locator(".record-btn.recording")).to_be_visible()
        expect(t.locator(".jp-review")).to_be_visible(timeout=24000)
        expect(t.locator(".jp-origin")).to_contain_text("青春チョコレート")
        expect(a.search).to_have_count(0)
        assert len(a.takes()) == 1
        visit("JP-999999")
        expect(a.search).to_have_count(0)
        p.evaluate("localStorage.setItem('stvorhy-screen-lock','test')")
        p.goto("about:blank")
        p.goto(url.rstrip("/") + "/#find=JP")
        expect(p.locator('input[type=password]')).to_be_visible()
        expect(a.search).to_have_count(0)
        assert p.evaluate("window.micRequests") == 0
        print("Guide search, explicit decision, fresh load, recording, unlisted ID, locked screen OK")


if __name__ == "__main__":
    check()
