"""First-screen actions and actual hit targets in JP. No Playwright autoscroll before measurement."""
from next_driver import demo, expect


def visible_controls(page, selector, count=2):
    targets = page.locator(selector)
    expect(targets).to_have_count(count)
    # Wait for the opening sheet to settle without scrolling the target into view.
    page.wait_for_timeout(175)
    results = targets.evaluate_all("""buttons=>buttons.map(b=>{
        const r=b.getBoundingClientRect(), middle=document.elementFromPoint(r.x+r.width/2, r.y+r.height/2)
        const bounds=b.closest('.dialog-body').getBoundingClientRect()
        const top=document.querySelector('.coach-tabs').getBoundingClientRect().bottom
        const visible=r.left>=bounds.left-1 && r.right<=bounds.right+1 && r.top>=top-1 && r.bottom<=bounds.bottom+1
        return [b.innerText, visible, b.contains(middle), r.width, r.height, r.top, r.bottom, top, bounds.bottom]
    })""")
    assert all(shown and hit and min(w,h)>=24 for _,shown,hit,w,h,*_ in results), results
    assert not page.locator(".dialog-body").evaluate("v=>v.scrollWidth>v.clientWidth+1")


def layout(locale, sizes):
    with demo(locale=locale) as a:
        p = a.p
        for w,h in sizes:
            p.set_viewport_size({"width":w,"height":h})
            p.reload()
            p.locator(".studio").wait_for()
            a.open("JP")
            name=f"trainer-{locale}-{w}x{h}"
            visible_controls(p, ".jp-example .jp-primary button")
            visible_controls(p, ".tool-help", 1)
            a.shot(name+"-choose")
            # The audition control and phrase must stay under the same finger
            # when the sticky stop action appears, then disappears.
            preview=a.tool.locator(".jp-example .jp-primary button").first
            before=preview.bounding_box()
            p.mouse.click(before["x"]+before["width"]/2, before["y"]+before["height"]/2)
            expect(a.tool.locator(".tool-stop")).to_be_visible()
            visible_controls(p,".tool-stop",1)
            visible_controls(p,".jp-example .jp-primary button")
            during=preview.bounding_box()
            assert max(abs(during[k]-before[k]) for k in before)<1, (name,before,during)
            a.shot(name+"-audition")
            p.mouse.click(before["x"]+before["width"]/2, before["y"]+before["height"]/2)
            expect(a.tool.locator(".tool-stop")).to_have_count(0)
            after=preview.bounding_box()
            assert max(abs(after[k]-before[k]) for k in before)<1, (name,before,after)
            a.tool.locator(".jp-example .jp-primary button.primary").click()
            expect(a.tool.locator(".jp-focus")).to_be_visible()
            visible_controls(p, ".jp-studio > .jp-primary button")
            a.shot(name+"-ready")
            stop=a.tool.locator(".jp-units button[data-kind=stop]")
            stop.click()
            expect(stop).to_have_attribute("aria-pressed","true")
            visible_controls(p, ".jp-focus .tools button", 3)
            expect(stop).to_be_focused()
            a.shot(name+"-closure")
            assert a.tool.locator(".jp-routes").count()==3
            a.tool.locator(".jp-focus .tools button").first.click()
            expect(a.tool.locator(".tool-stop")).to_be_visible()
            visible_controls(p,".tool-stop",1)
            a.tool.locator(".tool-stop").click()
            expect(a.tool.locator(".tool-stop")).to_have_count(0)
            print(name,"ok",flush=True)


def delayed_reading():
    # N037. A deterministic late dictionary reply must never overwrite edits.
    # japanese.py separately uses the bundled IPA dictionary and its real worker.
    with demo(390,844) as a:
        p,t=a.p,a.tool
        p.evaluate("""()=>{
            const WorkerImpl=window.Worker
            window.readRequests=[]
            window.Worker=class {
                constructor(url,options){
                    if (!String(url).includes("reading.worker"))return new WorkerImpl(url,options)
                }
                postMessage(word){
                    window.readRequests.push({
                      reply:()=>this.onmessage({data:[{word,kana:"あい",sound:"あい",alternatives:[],unknown:false}]}),
                      stopped:()=>!!this.ended
                    })
                }
                terminate(){this.ended=true}
            }
        }""")
        a.open("JP")
        t.get_by_text("내 가사로 바꾸기",exact=True).click()
        original=t.get_by_label("일본어 원문")
        kana=t.get_by_label("후리가나",exact=True)
        spoken=t.get_by_label("노래할 소리 · 가나")
        gloss=t.get_by_label("한국어 뜻 · 직접 입력")
        lookup=a.button("기기에서 후리가나 찾기")
        original.fill("愛")
        lookup.click()
        gloss.fill("사랑")
        p.evaluate("readRequests[0].reply()")
        expect(kana).to_have_value("あい")
        expect(gloss).to_have_value("사랑")
        lookup.click()
        spoken.fill("あ")
        assert p.evaluate("readRequests[1].stopped()")
        p.evaluate("readRequests[1].reply()")
        expect(spoken).to_have_value("あ")
        lookup.click()
        kana.fill("あ")
        assert p.evaluate("readRequests[2].stopped()")
        p.evaluate("readRequests[2].reply()")
        expect(kana).to_have_value("あ")
        lookup.click()
        original.fill("音")
        assert p.evaluate("readRequests[3].stopped()")
        p.evaluate("readRequests[3].reply()")
        expect(original).to_have_value("音")
        expect(kana).to_have_value("")
        expect(spoken).to_have_value("")
        expect(a.button("이 소절로 시작")).to_be_disabled()
        a.button("선택한 곡으로 돌아가기").click()
        expect(a.button("이 소절로 시작")).to_be_enabled()
        print("N037 kept a concurrent meaning edit and rejected old readings after kana, sung sound and text changes")


if __name__=="__main__":
    delayed_reading()
    layout("ko-KR", [(320,568),(320,640),(370,580),(390,844),(640,320),(844,390),(834,1112),(1280,720),(1380,910)])
    for loc in ["en-US","ja-JP"]:
        layout(loc,[(320,568),(320,640),(370,580),(640,320),(844,390),(1380,910)])
