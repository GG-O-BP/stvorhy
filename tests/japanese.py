"""Japanese path with bundled readings, local fake mic and no external requests."""
from pathlib import Path
import os
import shutil
from playwright.sync_api import sync_playwright, expect

url = os.getenv("STVORHY_URL", "http://127.0.0.1:1421")
shots = os.getenv("STVORHY_SHOTS")
with sync_playwright() as pw:
    b = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--use-fake-device-for-media-stream", "--mute-audio"],
    )
    for w,h in [(390,844),(1380,910),(320,640)]:
        p = b.new_page(viewport={"width":w,"height":h},locale="ko-KR",
            permissions=["microphone"], service_workers="block")
        errors = []
        p.on("pageerror",lambda err:errors.append(str(err)))
        p.on("request",lambda req:errors.append(req.url) if req.url.startswith("http") and not req.url.startswith(url) else None)
        p.set_default_timeout(6000)
        p.goto(url)
        def shot(name):
            p.wait_for_timeout(170)
            if shots:
                p.screenshot(path=Path(shots)/f"jp-{w}-{name}.png")
            assert not errors,errors
        def btn(name):
            return p.get_by_role("button",name=name,exact=True)
        p.locator(".studio").wait_for()
        shot("start")
        if p.locator(".jp-start button").is_visible():
            p.locator(".jp-start button").click()
        else:
            btn("트레이닝").click()
            p.locator(".jp-training").click()
        tool=p.locator("[data-tool=JP]")
        expect(tool).to_contain_text("스토푸리 오리지널")
        songs=tool.locator(".jp-songs select")
        expect(songs.locator("option")).to_have_count(12)
        # Android WebView previously selected a word in the action label and
        # opened Copy/Share on a slow tap. Lyrics must still be selectable.
        primary = tool.locator(".jp-example .jp-primary button.primary")
        expect(primary).to_have_css("user-select", "none")
        expect(tool.locator(".jp-sheet strong").first).not_to_have_css("user-select", "none")
        for i in range(12):
            songs.select_option(str(i))
            expect(tool.locator(".jp-sheet strong")).to_be_visible()
            expect(tool.locator(".jp-example a")).to_be_visible()
        btn("다음 곡").click()
        expect(songs).to_have_value("0")
        shot("presets")
        tool.get_by_text("내 가사로 바꾸기",exact=True).click()
        tool.get_by_label("일본어 원문").fill("明日は晴れる")
        btn("기기에서 후리가나 찾기").click()
        expect(tool.get_by_label("후리가나",exact=True)).to_have_value("あしたははれる",timeout=15000)
        expect(tool.get_by_label("노래할 소리 · 가나")).to_have_value("あしたわはれる")
        btn("선택한 곡으로 돌아가기").click()
        btn("이 소절로 시작").click()
        expect(tool.locator(".jp-focus")).to_be_visible()
        tool.get_by_role("button",name="っ",exact=True).click()
        expect(tool.locator(".jp-focus")).to_contain_text("촉음")
        expect(tool.locator(".jp-focus")).to_contain_text("건반이 한 모라 쉬어요")
        expect(tool.locator(".next-related button:visible")).to_have_count(0)
        choices=tool.locator(".jp-routes button").evaluate_all("bs=>bs.map(b=>b.dataset.related)")
        assert len(set(choices))==10 and {"N033","N042","N034","N043","N142"}<=set(choices),choices
        btn("▶ 가이드 · 앞뒤 포함").click()
        expect(tool.locator(".tool-stop")).to_contain_text("앞뒤 포함")
        tool.locator(".tool-stop").click()
        shot("practice")
        btn("● 소절 녹음").click()
        expect(p.locator(".record-btn.recording")).to_be_visible()
        p.wait_for_timeout(1100)
        shot("sing")
        expect(tool).to_contain_text("다시 부르기",timeout=17000)
        shot("review")
        btn("▶ 내 소리 · 앞뒤 포함").click()
        expect(tool.locator(".tool-stop")).to_contain_text("앞뒤 포함")
        tool.locator(".tool-stop").click()
        tool.get_by_role("button",name="도구 찾기",exact=True).click()
        field=p.locator(".tool-search input")
        field.fill("후렴만 가면 자꾸 처져요")
        expect(p.locator(".next-match")).to_have_count(2)
        shot("find")
        for query,res in [("삑사리","N064"),("내 키","N025"),("박자 밀림","N077"),("가사 까먹음","N034")]:
            field.fill(query)
            assert p.locator(".tool-links button").first.get_attribute("data-open")==res
        shot("problem")
        p.close()
        print(w,"OK",flush=True)
    b.close()
