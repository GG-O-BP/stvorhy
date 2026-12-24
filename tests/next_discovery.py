"""Find a practice step by symptom and take a detour to attach materials."""
from next_driver import demo, expect
from next_editing import audio, original
from next_review import seed
from next_alignment import xml
from next_research import select


def japanese_sounds():
    with demo(320,640) as a:
        p,t=a.p,a.tool
        p.keyboard.press("Control+k")
        for q,song,ix,kind in [
            ("촉음 연습","スキスキ星人",0,"stop"),
            ("ん","大好きになればいいんじゃない？",2,"nasal"),
            ("일본어 장음","はりーはりーらぶ",11,"long"),
            ("拗音","おかえりらぶっ！",1,"glide"),
            ("청춘초콜릿 장음","青春チョコレート",7,"long"),
        ]:
            a.search.fill(q)
            expect(p.locator(".tool-space")).to_contain_text(song)
            a.search.press("Enter")
            expect(t).to_have_attribute("data-tool","JP")
            expect(t.locator(".jp-songs select")).to_have_value(str(ix))
            a.button("이 소절로 시작").click()
            expect(t.locator(".jp-units button[aria-pressed=true]")).to_have_attribute("data-kind",kind)
            expect(t.locator(".jp-origin")).to_contain_text(song)
            a.shot(f"sound-{kind}-{ix}")
            t.locator(".tool-head button").first.click()
        a.search.fill("촉음")
        a.search.press("Enter")
        expect(t.locator(".jp-songs select")).to_have_value("0")
        t.locator(".tool-head button").first.click()
        a.search.fill("JP")
        a.search.press("Enter")
        expect(t.locator(".jp-origin")).to_contain_text("青春チョコレート")
        expect(t.locator(".jp-songs")).to_have_count(0)
        print("N123 N033 four Japanese sounds, title priority, no replacement on cancelled preview OK", flush=True)


def finder():
    for locale, query, tool in [
        ("ja-JP", "リズムが遅れる", "N077"),
        ("en-US", "My key", "N025"),
        ("ko-KR", "ㅃ ㅅ ㄹ", "N064"),
    ]:
        with demo(320, 680, locale=locale) as a:
            p,t=a.p,a.tool
            p.keyboard.press("Control+k")
            field=a.search
            expect(field).to_be_focused()
            a.shot("finder-"+locale)
            field.fill(query)
            expect(p.locator(".next-match")).to_have_count(1)
            expect(p.locator(".tool-links button[data-open="+tool+"]")).to_have_count(1)
            a.shot("search-"+locale)
            field.press("Enter")
            expect(t).to_have_attribute("data-tool",tool)
            expect(t.locator('h3').first).to_be_focused()
    with demo(320, 640) as a:
        p,t=a.p,a.tool
        p.keyboard.press('Control+k')
        field=a.search
        for name,key in [('공연 전 오프라인 점검','N109'),('저장 공간·오프라인 준비','L04'),('Japanese ornament lesson','N050'),('내 키 선택 기록','N032'),('프로포즈','JP')]:
            field.fill(name)
            expect(p.locator(".tool-links button").first).to_have_attribute("data-open",key)
            expect(p.locator(".tool-links button").first).to_be_in_viewport()
            if key=='JP':
                expect(p.locator(".tool-links button").first).to_contain_text("プロポーズ")
                a.shot("find-stpr-title")
            field.press('Enter')
            expect(t).to_have_attribute("data-tool",key)
            if key=='JP':
                expect(t.locator(".jp-songs select")).to_have_value("3")
            t.locator(".tool-head button").first.click()
        print('N123 exact names before symptoms, small phone and artist title preview OK',flush=True)
    with demo(390, 846) as a:
        p,t=a.p,a.tool
        seed(a)
        p.evaluate("""async()=>{
        const db=await new Promise(r=>{const q=indexedDB.open('stvorhy');q.onsuccess=()=>r(q.result)})
        const tx=db.transaction('index','readwrite')
        for(const id of ['four-notes-4','four-notes-5']){
          const store=tx.objectStore('index'),q=store.get(id)
          q.onsuccess=()=>{
            const s=q.result
            s.observation.issues=[{kind:"rhythm", start:3.2,end:4.1},{kind:"pitch",start:4.32,end:4.4}]
            if(id.endsWith('5')){s.role='강사 시범';s.title='unrelated-model'}
            store.put(s,id)
          }
        }
        await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject})
        db.close()
        }""")
        p.reload()
        p.locator('.studio').wait_for()
        p.keyboard.press("Control+k")
        field=a.search
        field.fill("후렴만 가면 자꾸 처져요")
        field.press("Enter")
        match=p.locator(".next-match")
        expect(match).to_have_count(2)
        expect(match.first).to_contain_text("Four notes")
        expect(match.last).not_to_contain_text("unrelated-model")
        samples=match.locator("button[aria-pressed]")
        expect(samples.first).to_be_focused()
        samples.first.press("Enter")
        expect(samples.first).to_have_attribute("aria-pressed","true")
        samples.last.click()
        expect(samples.last).to_have_attribute("aria-pressed","true")
        expect(samples.first).to_have_attribute("aria-pressed","false")
        a.shot("find-ambiguous")
        field.fill("ㅂㅈ ㅁㄹ")
        field.press("Enter")
        expect(t).to_have_attribute("data-tool","N077")
        expect(t.locator(".tool-range summary")).to_contain_text("00:03.00 – 00:04.30")
        expect(t.locator('h3').first).to_be_focused()
        a.shot("find-recent")
        a.button("▶ 이 구간의 원음").click()
        expect(t.locator(".tool-stop")).to_be_visible()
        expect(t.locator(".tool-stop")).not_to_contain_text("▶")
        a.button("앞뒤 박자까지 넓히기").click()
        expect(t.locator(".tool-range summary")).to_contain_text("00:01.80 – 00:06.60")
        t.get_by_role("button", name="도구 찾기", exact=True).click()
        field.fill("qqqqqqqq")
        expect(p.locator(".next-empty")).to_be_visible()
        a.button("가사 까먹음").click()
        field.press("Enter")
        expect(t).to_have_attribute("data-tool","N034")
        print("N123 variants, keyboard, no duplicate routes, anonymous synthetic examples and recent range OK", flush=True)


def attach():
    with demo(390,844) as a:
        p,t=a.p,a.tool
        audio(a)
        base=original(p)
        a.open("F07")
        select(a,2.2,4.6)
        region=t.locator(".tool-range summary")
        expect(region).to_contain_text("00:02.20 – 00:04.60")
        expect(t).to_contain_text("さ ━ D4")
        add=a.textbutton('악보 추가')
        add.click()
        a.button('취소').click()
        expect(t).to_contain_text("さ ━ D4")
        add.click()
        f=xml("CDGFAB")
        f['buffer']=f['buffer'].replace(b'tempo="60"',b'tempo="120"')
        t.locator("input[type=file]").set_input_files(f)
        expect(t).to_contain_text("✓ part.musicxml")
        expect(t).to_have_attribute("data-tool","F07")
        expect(region).to_contain_text("00:02.20 – 00:04.60")
        expect(t).to_contain_text("さ ━ G4 → F4 → A4")
        assert t.locator("rect[data-note]").evaluate_all("notes=>notes.map(n=>n.dataset.note)")==["G4","F4","A4"]
        a.button("가이드에서 찾은 음").click()
        expect(t.locator("rect[data-note]")).to_have_count(0)
        expect(t).to_contain_text("さ ━ D4")
        a.textbutton("악보 음표").click()
        a.button("이 음들을 한 글자로 묶기").click()
        expect(t).to_contain_text("さ · 2.20s")
        expect(t).to_contain_text("さ · 4.00s")
        assert base==original(p)
        a.shot("melisma")
        print("N124 F07 cancellation, in-place attachment, preserved lyrics, score vs detected notes, unchanged audio OK",flush=True)


def questions():
    with demo(680,840) as a:
        p,t=a.p,a.tool
        seed(a)
        a.open('K04')
        select(a,2.4,3.6)
        field=t.get_by_role("textbox",name="시간에 남길 질문")
        field.fill("first draft")
        a.button("질문할 녹음 바꾸기").click()
        expect(p.locator("article.record")).to_have_count(6)
        p.keyboard.press("Escape")
        expect(field).to_have_value("first draft")
        expect(t.locator(".tool-range summary")).to_contain_text("00:02.40 – 00:03.60")
        a.button("질문할 녹음 바꾸기").click()
        p.locator("article.record").nth(2).get_by_role("button",name="열기",exact=True).click()
        expect(field).to_have_value("first draft")
        expect(t.locator(".tool-range summary")).to_contain_text("00:02.00 – 00:03.00")
        assert not p.evaluate("JSON.stringify(localStorage).includes('first draft')")
        a.shot("same-question")
        p.reload()
        p.locator(".studio").wait_for()
        a.open("K04")
        field.fill("second draft")
        a.button("질문할 녹음 열기").click()
        p.locator("article.record").first.get_by_role("button",name="열기",exact=True).click()
        expect(t).to_have_attribute("data-tool","N124")
        expect(t).to_contain_text("second draft")
        expect(t.locator(".next-related")).to_have_count(0)
        p.wait_for_timeout(380)
        a.shot("confirm-question")
        a.textbutton('주석과 재시도').click()
        expect(t).to_have_attribute("data-tool","K04")
        expect(field).to_have_value("second draft")
        expect(a.button("이 구간에 질문 남기기")).to_be_enabled()
        assert not p.evaluate("JSON.stringify(localStorage).includes('second draft')")
        print("N124 cancel, same song at 1.2x, alternate song consent, transient prompt OK",flush=True)


def task_search():
    with demo(320,640) as a:
        p,t=a.p,a.tool
        p.evaluate("""() => {
            window.micAttempts = 0
            const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
            navigator.mediaDevices.getUserMedia = (...args) => {
                window.micAttempts++
                return open(...args)
            }
        }""")
        p.keyboard.press('Control+k')
        search=a.search
        routes=p.locator('.search-routes')
        search.fill("내 목소리를 분석하고 싶어요")
        picks=routes.locator("button[data-open]")
        expect(picks).to_have_count(3)
        assert picks.evaluate_all("buttons => buttons.map(b => b.dataset.open)") == ["N131","N077","N069"]
        for index,part in enumerate(("음정","박자","음색")):
            expect(picks.nth(index)).to_contain_text(part)
        a.shot("search-analysis")
        search.press("Enter")
        expect(picks.first).to_be_focused()
        p.keyboard.press("Tab")
        p.keyboard.press("Enter")
        expect(t).to_have_attribute("data-tool","N077")
        t.locator(".tool-head button").first.click()
        for query, key in [("음정 확인","N131"),("이 모라에 질문","K04"),
                           ("모라 연습","JP"),("보컬 트레이닝","JP")]:
            search.fill(query)
            expect(p.locator(".tool-links button").first).to_have_attribute("data-open",key)
            search.press("Enter")
            expect(t).to_have_attribute("data-tool",key)
            t.locator(".tool-head button").first.click()
        search.fill("たい")
        choices=routes.locator("button[data-song]")
        expect(choices).to_have_count(2)
        expect(choices.first).to_contain_text("スキスキ星人")
        expect(choices.last).to_contain_text("ストロベリー☆プラネット！")
        search.press("Enter")
        expect(choices.first).to_be_focused()
        a.shot("search-two")
        choices.last.click()
        expect(t.locator(".jp-songs select")).to_have_value("10")
        t.locator(".tool-head button").first.click()
        for q in ("もっ","motto","못토"):
            search.fill(q)
            expect(p.locator(".tool-links button[data-open=JP]")).to_contain_text("スキスキ星人")
        search.press("Enter")
        expect(t.locator(".jp-songs select")).to_have_value("0")
        t.locator(".tool-head button").first.click()
        search.fill("바로 녹음")
        expect(routes.locator("[data-shortcut=record]")).to_be_in_viewport()
        a.shot("search-record")
        search.press("Enter")
        expect(p.locator(".transport .record-btn")).to_be_focused()
        expect(p.locator(".record-btn.recording")).to_have_count(0)
        a.shot("search-ready")
        assert p.evaluate("window.micAttempts") == 0
        assert not a.takes()
        p.keyboard.press("Control+k")
        a.search.fill("이전 녹음 듣기")
        expect(routes.locator("[data-shortcut=records]")).to_be_visible()
        expect(p.locator("dialog[open]")).not_to_contain_text("녹음 버튼을 눌러 시작하세요.")
        a.shot("search-previous")
        a.search.press("Enter")
        expect(a.search).to_have_count(0)
        expect(p.locator("dialog[open]")).to_contain_text("레슨 기록")
        assert p.evaluate("window.micAttempts") == 0
        print("N123 plain-language search, deliberate actions, snippets and ambiguous choice, no auto recording OK", flush=True)


if __name__ == "__main__":
    task_search()
    japanese_sounds()
    finder()
    attach()
    questions()
