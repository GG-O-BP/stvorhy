"""Open a recording without a guide. Keep standalone audio out of the song library."""
from next_driver import demo, expect, signal


def standalone():
    with demo(320, 640) as a:
        p = a.p
        clip = a.folder / "practice-320.wav"
        signal(clip, (330,), 3)
        a.button("곡 불러오기").click()
        dlg = p.locator("dialog")
        mode = dlg.get_by_role("combobox", name="피치 검출 방식", exact=True)
        mode.select_option("solo")
        dlg.locator('input[type=file]').first.set_input_files(clip)
        choose = a.button("내 녹음 분석")
        choose.click()
        expect(choose).to_have_attribute("aria-pressed", "true")
        expect(mode).to_have_value("student")
        expect(dlg).to_contain_text("가이드와의 일치율은 표시하지 않습니다.")
        assert dlg.evaluate("d=>d.scrollWidth<=d.clientWidth+1")
        a.shot("my-take-file")
        choose.click()
        expect(mode).to_have_value("solo")
        expect(dlg).to_contain_text(clip.name)
        choose.click()
        a.button("불러오기").click()
        expect(p.locator(".overlay")).to_have_count(0, timeout=60000)
        expect(p.locator(".now strong")).to_have_text(clip.stem)
        expect(p.locator(".toast")).to_contain_text("내 녹음을 열었습니다.")
        a.shot("my-take-open")
        assert not a.takes()
        a.button("레슨 노트").click()
        a.button("저장").click()
        expect(p.locator("dialog")).to_contain_text("레슨 기록에 저장했습니다.")
        saved = a.takes()
        assert len(saved) == 1 and saved[0]["match"] is None and saved[0]["role"] == "수강생", saved
        cond = saved[0]["cond"]
        assert cond["device"] == "file" and not cond["checked"]
        assert abs(cond["range"][1] - 3) < .005
        p.reload()
        a.button("곡 보관함").click()
        expect(p.locator(".saved-song")).to_have_count(0)
        p.get_by_title("닫기", exact=True).click()
        a.button("레슨 기록").click()
        a.button("열기").click()
        expect(p.locator(".now strong")).to_have_text(clip.stem)
        expect(a.button("도구 찾기")).to_be_visible()
        expect(a.button("테이크 복습")).to_be_visible()
        a.shot("my-take-reopened")
        a.button("테이크 복습").click()
        expect(p.locator("dialog")).to_contain_text(clip.stem)
        a.shot("my-take-review")
        print("Standalone take, no reference score, saved history only, reopen OK")


def compact_controls(locale):
    # Check without Playwright's implicit scroll, including the sticky transport.
    with demo(320, 640, locale=locale) as a:
        p = a.p
        p.locator(".heading .actions .primary").click()
        dlg = p.locator("dialog")
        clip = a.folder / "いっしょに練習 - short clip.wav"
        signal(clip, (294,), 2)
        dlg.locator("input[type=file]").first.set_input_files(clip)
        dlg.locator(".import-method button").click()
        expect(dlg.locator("#import-method")).to_have_value("student")
        dlg.locator(".import-action .primary").click()
        expect(p.locator(".now strong")).to_have_text(clip.stem, timeout=60000)
        expect(p.locator(".overlay")).to_have_count(0)
        expect(p.locator(".toast")).to_have_count(0)
        for w,h in [(320,640), (370,580), (360,620), (375,667), (393,727), (464,689),
                    (568,320), (640,320), (844,390)]:
            p.set_viewport_size({"width":w, "height":h})
            p.wait_for_timeout(210)
            controls = p.evaluate("""()=>['.quick-search','.quick-review','.heading .primary',
              '.summary-toggle','.summary button','.record-btn'].map(name=>{
                const el=document.querySelector(name), b=el.getBoundingClientRect()
                return [name,b.x,b.y,b.width,b.height,
                  el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))]
              })""")
            for name,x,y,bw,bh,hit in controls:
                assert hit and x>=-1 and y>=-1 and x+bw<=w+1 and y+bh<=h+1 and min(bw,bh)>=24, (locale,w,h,name,x,y,bw,bh,hit)
            assert p.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
            if w in (320,640):
                a.shot(f"my-take-{locale}-{w}")
        print(locale, "Search, review, import, summary, notes and record all reachable at 9 phone sizes")


if __name__ == "__main__":
    standalone()
    for lang in ("ko-KR","ja-JP","en-US"):
        compact_controls(lang)
