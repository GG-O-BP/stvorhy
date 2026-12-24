"""Saving a take must never move the first retry target or cover the recording controls."""
from next_driver import demo, expect


def exercise(locale, start, record, retry):
    with demo(390, 844, locale=locale) as a:
        page = a.p
        a.open("JP")
        a.button(start).click()
        a.button("● " + record).click()
        retry_button = a.button("● " + retry)
        expect(retry_button).to_be_visible(timeout=22000)
        status = page.locator("dialog [role=status]").filter(
            has_text={"ko-KR": "레슨 기록에 저장", "ja-JP": "レッスン履歴", "en-US": "Lesson history"}[locale]
        )
        # Measure one real save per viewport, not five resizes within the
        # lifetime of one transient announcement on a busy device.
        for i, (w,h) in enumerate([(390,844),(320,640),(640,320),(1380,910)]):
            expect(retry_button).to_be_visible(timeout=22000)
            expect(status).to_be_visible()
            page.set_viewport_size({"width": w, "height": h})
            # Crossing the sheet breakpoint from bottom to side starts a
            # different opening animation. Measure its settled controls.
            page.locator('dialog .sheet').evaluate("""el=>Promise.all(
                el.getAnimations().map(animation=>animation.finished.catch(()=>{}))
            )""")
            page.wait_for_timeout(320)
            before = retry_button.bounding_box()
            assert before and 0 < before["y"]+before["height"]/2 < h, (locale,w,before)
            assert status.evaluate("""el=>{
                const r=el.getBoundingClientRect()
                return el.scrollHeight<=el.clientHeight+1 && el.scrollWidth<=el.clientWidth+1 &&
                    r.left>=0 && r.right<=innerWidth+1 &&
                    el.contains(document.elementFromPoint(r.x+r.width/2, r.y+r.height/2))
            }"""), (w, h, locale)
            a.shot(f"saved-{locale}-{w}")
            expect(status).to_have_count(0, timeout=8500)
            page.wait_for_timeout(120)
            after = retry_button.bounding_box()
            assert max(abs(before[k]-after[k]) for k in before)<1, (locale, w, before, after)
            assert len(a.takes()) == i+1
            page.mouse.click(before["x"]+before["width"]/2, before["y"]+before["height"]/2)
            expect(page.locator(".record-btn.recording")).to_be_visible()
            print(locale, w, "Save status legible, same retry target OK", flush=True)
        expect(retry_button).to_be_visible(timeout=22000)
        expect(status).to_be_visible()
        assert len(a.takes()) == 5
        print(locale, "five recordings OK", flush=True)


exercise("ko-KR", "이 소절로 시작", "소절 녹음", "다시 부르기")
exercise("ja-JP", "この一節で開始", "一節を録音", "歌い直す")
exercise("en-US", "Use this phrase", "Record phrase", "Retry")
