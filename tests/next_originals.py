"""Choose by the sound in an excerpt. Selection, spellings and playhead have separate state."""
from next_driver import demo, expect


def register(t):
    t.locator(".jp-units").evaluate("""el=>{
        window.jpVisit=[]
        window.jpSelectedDuringClosure=false
        function read(){
          const cur=el.querySelector('[aria-current=step]')
          const ix=Array.from(el.querySelectorAll('button')).indexOf(cur)
          if(ix===1 && cur?.getAttribute('aria-pressed')==='true')window.jpSelectedDuringClosure=true
          if(window.jpVisit.at(-1)!==ix)window.jpVisit.push(ix)
        }
        new MutationObserver(read).observe(el,{subtree:true,attributes:true,attributeFilter:['aria-current']})
        read()
    }""")


def reading_options(a, first):
    t = a.tool
    t.locator(".jp-display summary").click()
    rows = t.locator(".jp-options input")
    expect(rows).to_have_count(4)
    for i,selector in enumerate(["rt","span[lang=ja-Latn]","span[lang=ko]","small[lang=ko]"]):
        match = t.locator(".jp-sheet").locator(selector).first
        box=rows.nth(i)
        if first:
            expect(match).to_be_visible()
            box.uncheck()
            expect(match).not_to_be_visible()
        else:
            expect(box).not_to_be_checked()
            expect(match).not_to_be_visible()
            box.check()
            expect(match).to_be_visible()
    a.shot("jp-hints-"+str(first))
    t.locator(".jp-display summary").click()


def by_sound():
    with demo(320,640) as a:
        p,t = a.p,a.tool
        a.open("JP")
        songs=t.locator(".jp-songs select")
        expect(songs.locator("option")).to_have_count(12)
        status = t.locator('.jp-step [aria-live="polite"]')
        expect(status).to_have_attribute('aria-atomic', 'true')
        assert status.get_attribute('id') == songs.get_attribute("aria-describedby")
        def check_status():
            title = songs.locator('option:checked').inner_text().split(" · ")[0]
            expect(status.locator('[lang=ja]')).to_have_text(title)
            index = songs.evaluate("el=>el.selectedIndex")
            expect(status).to_contain_text(str(index+1)+" / "+str(songs.locator("option").count()))
        expected={k:[] for k in ("stop","nasal","long","glide")}
        for i in range(12):
            songs.select_option(str(i))
            check_status()
            # Every original fits by word at 320 px. Avoid a leftover closing
            # mora on its own line and preserve the sequence for A/B playback.
            assert t.locator(".jp-preview").evaluate("""el=>{
                const words=Array.from(el.querySelectorAll('.jp-word'))
                return words.length>=2 && el.scrollWidth <= el.clientWidth+1 &&
                    words.every(word => {
                        const buttons=Array.from(word.querySelectorAll('button'))
                        return buttons.length>=2 &&
                            new Set(buttons.map(button=>button.offsetTop)).size===1
                    })
            }"""), i
            for kind in expected:
                if t.locator(f".jp-preview button[data-kind={kind}]").count():
                    expected[kind].append(str(i))
        assert all(expected.values())
        a.button("소리로 찾기").click()
        topics=t.locator(".jp-topics button")
        expect(topics).to_have_count(5)
        a.shot("jp-topics")
        topics.first.press("Escape")
        opener=t.locator(".jp-filter")
        expect(opener).to_be_focused()
        expect(topics).to_have_count(0)
        for i,kind in enumerate(expected,1):
            opener.click()
            topics.nth(i).click()
            expect(opener).to_be_focused()
            expect(opener).to_have_attribute("aria-expanded","false")
            assert songs.locator("option").evaluate_all("opts=>opts.map(x=>x.value)")==expected[kind]
            first=songs.input_value()
            for _ in expected[kind]:
                selected=t.locator('.jp-preview [aria-pressed=true]')
                expect(selected).to_have_attribute("data-kind",kind)
                a.button("다음 곡").click()
                check_status()
            assert songs.input_value()==first
            a.shot("jp-filter-"+kind)
        opener.click()
        topics.first.click()
        expect(songs.locator("option")).to_have_count(12)
        songs.select_option("0")
        reading_options(a,True)
        expect(t.locator(".jp-units button")).to_have_count(11)
        p.reload()
        p.locator(".studio").wait_for()
        a.open("JP")
        expect(t.locator(".jp-sheet rt")).to_have_count(0)
        units=t.locator(".jp-preview button")
        stop=units.nth(1)
        register(t)
        stop.click()
        expect(t.locator(".tool-stop")).to_be_visible()
        expect(stop).to_have_attribute("aria-pressed","true")
        # The closure lasts less than half a second. Use its observed
        # DOM transition rather than a polling interval longer than the note.
        p.wait_for_function("jpSelectedDuringClosure", timeout=3000)
        a.shot("jp-preview-closure")
        expect(t.locator(".tool-stop")).to_have_count(0)
        assert p.evaluate("jpVisit")==[-1,0,1,2,-1],p.evaluate("jpVisit")
        expect(stop).to_have_attribute("aria-pressed","true")
        a.button("이 소절로 시작").click()
        expect(t.locator(".jp-focus")).to_be_visible()
        expect(t.locator(".jp-units button").nth(1)).to_have_attribute("aria-pressed","true")
        reading_options(a,False)
        assert not a.takes()
        print("N123 JP",expected,"selected sound, piano context, independent hints and reload OK",flush=True)


def comparison():
    with demo(390,844) as a:
        a.practice(1)
        t=a.tool
        t.locator(".jp-units button").nth(4).click()
        register(t)
        a.button("▶ 가이드 → 내 녹음").click()
        expect(t.locator(".tool-stop")).to_be_visible()
        expect(t.locator(".tool-stop")).to_have_count(0,timeout=17000)
        path=a.p.evaluate("jpVisit")
        left=list(range(11))
        assert path==[-1]+left+[-1]+left+[-1],path
        expect(t.locator(".jp-units button").nth(4)).to_have_attribute("aria-pressed","true")
        assert len(a.takes())==1
        print("Two synchronized listening passes, silent gap and original selection after A/B OK",flush=True)


def studio_loop():
    with demo(390,844) as a:
        a.practice()
        p=a.p
        p.keyboard.press("Escape")
        expect(p.locator("dialog")).not_to_be_visible()
        p.locator(".note-sequence button").filter(has_text="っ").first.click()
        a.button("앞뒤 모라 반복").click()
        a.button("일본어 가창 트레이너 열기").click()
        units=a.tool.locator(".jp-units button")
        expect(units).to_have_count(3)
        expect(units.nth(1)).to_have_attribute('data-kind','stop')
        expect(units.nth(1)).to_have_attribute('aria-pressed','true')
        expect(a.tool.locator(".jp-focus")).to_contain_text("00:00.79 – 00:01.26")
        a.shot('jp-repeat-closure')
        print("Studio loop includes neighbours, trainer still selects the closure OK",flush=True)


if __name__=="__main__":
    studio_loop()
    by_sound()
    comparison()
