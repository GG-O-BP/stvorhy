"""Help for every route, keyboard access and continuity of the current phrase."""
from next_driver import demo, expect

codes = (["JP", "CV"] + [group+f"{i:02d}" for group in "ABCDEFGHIJKL" for i in range(1,9)]
         + [f"N{i:03d}" for i in range(1,145)])


def open_help(a, key, name):
    t = a.tool
    button = t.locator(".tool-help")
    expect(button).to_have_accessible_name(name)
    expect(button).to_have_attribute("aria-expanded", "false")
    expect(t.locator(".tool-instructions")).to_have_count(0)
    button.click()
    expect(button).to_have_attribute("aria-expanded", "true")
    panel = t.locator(".tool-instructions")
    body = panel.locator(f':scope > p[data-guide="{key}"]')
    expect(body).to_be_visible()
    assert len(body.inner_text()) > 10, key
    assert not t.evaluate("""el=>{
        const parts=[el.querySelector(".tool-title"),el.querySelector(".tool-instructions"),el.closest(".dialog-body")]
        return parts.some(e=>e.scrollWidth>e.clientWidth+1)
    }"""), key
    assert panel.get_attribute("id") == button.get_attribute("aria-controls")
    # Hovering an expanded button must not produce white text on the pale hover color.
    assert button.evaluate("""el=>{
        const s=getComputedStyle(el)
        const brightness=c=>c.match(/\\d+/g).slice(0,3).reduce((sum,x,i)=>sum+Number(x)*[0.2126,0.7152,0.0722][i],0)
        return Math.abs(brightness(s.color)-brightness(s.backgroundColor))>130
    }"""), key
    return button, panel


def coverage():
    with demo(320,640) as a:
        for i,key in enumerate(codes):
            a.open(key)
            button, panel = open_help(a, key, "사용법")
            if key in ("K08","N003","N004"):
                for extra in set(["K08","N003","N004"])-{key}:
                    more = panel.locator("details").filter(has_text=extra)
                    more.locator("summary").click()
                    expect(more.locator(f'p[data-guide="{extra}"]')).to_be_visible()
                a.shot("help-"+key)
            if key in ("C01","N011"):
                expect(a.tool.locator(".tool-range")).to_have_count(0)
            if key in ("JP","N131","N143"):
                a.shot("help-"+key)
            button.click()
            expect(panel).to_have_count(0)
            if not i%25:
                print(key,flush=True)
        print(len(codes), "Korean help entries OK",flush=True)


def continuity():
    with demo(390,844) as a:
        t = a.tool
        a.practice()
        chosen=t.locator(".jp-units button").nth(5)
        chosen.click()
        a.button("▶ 소절 듣기").click()
        toggle, panel = open_help(a,"JP","사용법")
        expect(t.locator(".tool-stop")).to_have_count(1)
        toggle.press("Escape")
        expect(panel).to_have_count(0)
        expect(toggle).to_be_focused()
        expect(chosen).to_have_attribute("aria-pressed","true")
        a.open("K04")
        t.locator(".tool-range summary").click()
        a.field("시작 (초)",0.5)
        query=t.get_by_label("시간에 남길 질문")
        query.fill("다시 들어 볼 부분")
        button, _=open_help(a,"K04","사용법")
        button.click()
        expect(t.locator(".tool-range summary")).to_contain_text("00:00.50")
        expect(query).to_have_value("다시 들어 볼 부분")
        assert not a.takes()
        print("Mora, playback, range and draft preserved",flush=True)
    for locale, name in [("ja-JP","使い方"), ("en-US","How to use")]:
        with demo(320,640,locale=locale) as a:
            for key in ("JP","CV","N003","N042","F08","N143"):
                a.open(key)
                button, panel = open_help(a,key,name)
                a.shot("help-"+locale+"-"+key)
                assert not any("가"<=c<="힣" for c in panel.inner_text())
                if key=="N003":
                    panel.locator("summary").first.focus()
                    a.p.keyboard.press("Escape")
                    expect(button).to_be_focused()
                else:
                    button.press("Enter")
                expect(panel).to_have_count(0)
            print(locale, "localized and keyboard-accessible",flush=True)


def contents():
    with demo(320,640) as a:
        p,t = a.p, a.tool
        a.practice()
        chosen=t.locator(".jp-units button").nth(5)
        chosen.click()
        contents=a.button("이 화면의 도구 찾기")
        nav=p.locator(".coach-index")
        contents.click()
        expect(nav).to_contain_text("발음과 가사 연습")
        target=nav.get_by_text("질문과 레슨")
        target.focus()
        target.press("Escape")
        expect(nav).to_have_count(0)
        expect(contents).to_be_focused()
        contents.press("Enter")
        a.shot("jp-contents")
        target.click()
        expect(t.get_by_text("질문과 레슨",exact=True)).to_be_focused()
        expect(t.locator('[data-related="K04"]')).to_be_in_viewport()
        expect(chosen).to_have_attribute("aria-pressed","true")
        contents.click()
        nav.get_by_text("도구 찾기",exact=True).click()
        expect(a.search).to_be_focused()
        expect(a.search).to_have_value("")
        contents.click()
        expect(nav.get_by_role("button")).to_have_count(13)
        a.shot("finder-contents")
        nav.get_by_text("발음과 가사",exact=True).click()
        summary=p.locator(".next-shelf[open] summary").filter(has_text="발음과 가사")
        expect(summary).to_be_focused()
        first=p.locator(".next-shelf[open] [data-open=JP]")
        expect(first).to_be_in_viewport()
        first.click()
        expect(t).to_have_attribute("data-tool","JP")
        print("Contents moves to JP sections and finder categories without losing the selected unit",flush=True)


if __name__=="__main__":
    contents()
    continuity()
    coverage()
