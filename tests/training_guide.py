"""Open a generated local guide offline. With no path, generate a guide without browser results."""
from pathlib import Path
import csv
import io
import os
import re
import shutil
import subprocess
import sys
import tempfile

from playwright.sync_api import expect, sync_playwright


def check(w, guide, width, height):
    browser = w.chromium.launch(executable_path=shutil.which("google-chrome") or shutil.which("chromium"))
    page = browser.new_page(offline=True, locale="ko-KR",viewport=dict(width=width, height=height))
    page.set_default_timeout(7500)
    errors=[]
    leaked=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.on("request",lambda r:leaked.append(r.url) if not r.url.startswith("file:") else None)
    page.goto(guide.as_uri())
    search=page.locator("#search")
    title=page.locator("main h1")
    box=page.locator("main")
    expect(title).to_contain_text("한 소절")
    def tab(k):
        page.locator(f'nav [data-tab="{k}"]').click()
    def shot(k):
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1"),(width,k,page.evaluate("Array.from(document.querySelectorAll('main *')).filter(n=>n.getBoundingClientRect().right>innerWidth+1).slice(0,5).map(n=>n.tagName+' '+n.textContent.slice(0,75))"))
        if folder:
            page.screenshot(path=folder/f"{width}-{k}.png")
    def top():
        page.evaluate("window.scrollTo(0,0)")
    expect(page.locator(".song")).to_have_count(12)
    local=box.locator(".song a.web-search")
    expect(local).to_have_count(12)
    targets=local.evaluate_all("items => items.map(e => [e.hash, e.host, e.target, e.rel])")
    assert len({row[0] for row in targets})==12
    for fragment,host,target,rel in targets:
        assert fragment.startswith("#find=JP-") and fragment[9:].isdigit()
        assert host=="127.0.0.1:1421" and target=="_blank" and {"noopener","noreferrer"} <= set(rel.split())
    shot('home')
    launch=box.locator(".launch")
    launch.locator("summary").click()
    expect(launch).to_contain_text('launch.cmd')
    expect(launch).to_contain_text('sh launch.sh')
    expect(launch).to_contain_text('N128')
    expect(launch).to_contain_text('스토보리 JP')
    expect(launch).to_contain_text('N129')
    expect(launch.locator("a")).to_have_attribute("href", "http://127.0.0.1:1421/")
    launch.locator("a").scroll_into_view_if_needed()
    shot("launch")
    launch.locator("summary").click()
    top()
    order=page.get_by_role("button", name="한 소절 따라 하기", exact=True)
    expect(order).to_have_css("user-select", "none")
    if height >= 560:
        expect(order).to_be_in_viewport(ratio=1)
        songs=page.get_by_role("button",name="연습곡 고르기")
        expect(songs).to_be_in_viewport(ratio=1)
        assert abs(order.bounding_box()["y"] - songs.bounding_box()["y"])<1
    order.click()
    expect(title).to_contain_text("일본어 가창 트레이너")
    expect(box.locator("article > ol > li")).to_have_count(7)
    expect(box.locator("article > ol > li").last).to_contain_text("앞뒤 모라 반복")
    walk=box.locator(".walk")
    expect(walk).to_have_attribute("open","")
    picker=walk.get_by_label('따라 할 단계')
    back=walk.get_by_role("button",name="이전")
    onward=walk.get_by_role("button",name="다음")
    expect(back).to_be_disabled()
    expect(walk.locator('img')).to_have_count(7)
    expect(walk).to_contain_text("합성음")
    for i in range(7):
        step=walk.locator('figure:visible')
        expect(step).to_have_count(1)
        expect(step.locator("b")).to_contain_text(str(i+1)+'. ')
        expect(picker).to_have_value(str(i))
        assert step.locator('img').evaluate("async img=>{await img.decode();return img.naturalWidth>100 && img.src.startsWith('data:image/png;') && !!img.alt}")
        if i==4:
            expect(step).to_contain_text("し · 여기부터 확인")
            expect(step.locator('img')).to_have_attribute('alt',re.compile("미확인 み 한 음"))
            expect(step).to_contain_text("미확인 1 · み")
            help_box = step.locator("details.missing-notes")
            summary = help_box.locator("summary")
            expect(summary).to_contain_text("0/10이 뜨면 어떻게 하나요?")
            expect(step.locator(".missing-notes")).to_contain_text("가이드와 겹친 시간이 짧아요")
            summary.focus()
            page.keyboard.press("Enter")
            expect(help_box.locator("ol")).to_be_visible()
            expect(help_box.locator("li")).to_have_count(3)
            expect(help_box).to_contain_text("느리게 준비")
            expect(help_box).to_contain_text("이전 곡으로 돌아가기")
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
            summary.evaluate("s=>s.scrollIntoView({block:'center'})")
            shot("unverified")
            page.keyboard.press("Enter")
            expect(help_box.locator("ol")).not_to_be_visible()
        if i==5:
            expect(step).to_contain_text("내 소리 · 앞뒤 포함")
            expect(step).to_contain_text("앞뒤 모라와 녹음")
        if i in (1,4,5,6):shot('step-'+str(i+1))
        if i in (1,4,5):
            photo=step.locator('button.example')
            photo.click()
            picture=page.locator('#picture')
            expect(picture).to_be_visible()
            expect(picture.locator('img')).to_have_attribute('alt',step.locator("img").get_attribute("alt"))
            assert picture.locator('img').evaluate("async img=>{await img.decode();return img.clientWidth>200}")
            toggle=page.locator('#bigger')
            if width < 708:
                expect(toggle).to_be_visible()
                toggle.click()
                assert picture.locator('.pan').evaluate("el=>el.scrollWidth>el.clientWidth")
                toggle.click()
                assert picture.locator('.pan').evaluate("el=>el.scrollWidth<=el.clientWidth")
            shot('picture-'+str(i+1))
            if i==1:page.keyboard.press('Escape')
            else:picture.get_by_role('button',name='닫기').click()
            expect(picture).not_to_be_visible()
            expect(photo).to_be_focused()
            expect(picker).to_have_value(str(i))
        if i<6:onward.click()
    expect(onward).to_be_disabled()
    back.click()
    expect(picker).to_have_value('5')
    # The visible step and six hidden siblings must all reach paper. A
    # single block with break-inside:avoid can push it past a blank sheet.
    page.emulate_media(media="print")
    expect(box.locator("article").first).to_have_css("break-inside", "auto")
    expect(walk.locator("figure:visible")).to_have_count(7)
    expect(walk.locator("figure img:visible")).to_have_count(7)
    expect(walk.locator(".walk-nav")).not_to_be_visible()
    for i, step in enumerate(walk.locator("figure").all()):
        expect(step.locator("b")).to_contain_text(str(i+1)+'. ')
        expect(step).to_have_css("break-inside","avoid")
    page.emulate_media(media="screen")
    expect(walk.locator("figure:visible")).to_have_count(1)
    expect(walk.locator("figure:visible b")).to_contain_text("6. ")
    expect(picker).to_have_value('5')
    picker.select_option('0')
    expect(back).to_be_disabled()
    page.keyboard.press("Escape")
    expect(order).to_be_focused()
    page.get_by_role("button", name="연습곡 고르기").click()
    shot('songs')
    expect(box.locator("#songs")).to_be_focused()
    assert 0 <= box.locator("#songs").bounding_box()["y"] < height*0.55
    page.evaluate("""() => {
       Object.defineProperty(navigator,'clipboard',{value:{writeText:()=>Promise.reject(new Error("offline"))}})
       document.execCommand=()=>{throw new Error("copy disabled")}
    }""")
    copy=box.locator(".song [data-copy]").first
    expected=copy.get_attribute("data-copy")
    copy.click()
    value=page.get_by_label("복사할 값")
    expect(value).to_be_focused()
    expect(value).to_have_value(expected)
    assert value.evaluate("v=>v.selectionStart===0 && v.selectionEnd===v.value.length")
    assert value.evaluate("""v => {
        const box=v.getBoundingClientRect()
        return box.top>=0 && box.bottom<=innerHeight &&
            document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)===v
    }""")
    shot("manual-copy")
    for what,n in [('촉음 っ',4),('비음 ん',5),('장음 ー',4),('요음 ゃゅょ',3)]:
        page.get_by_role("button",name=what,exact=True).first.click()
        expect(page.locator(".song")).to_have_count(n)
        assert all(what in t for t in page.locator(".song").all_text_contents())
    search.fill("청춘초콜릿")
    expect(page.locator(".song")).to_have_count(1)
    expect(page.locator(".song h3")).to_contain_text("青春チョコレート")
    expect(page.locator("main h3 [data-tool=JP]")).to_have_count(1)
    expect(box.locator('.song .web-search')).to_have_attribute("href","http://127.0.0.1:1421/#find=JP-313650")
    if height >= 560:
        expect(box.locator('.song .web-search')).to_be_in_viewport(ratio=1)
        expect(box.locator('.song [data-copy]')).to_be_in_viewport(ratio=1)
    shot('song-hit')
    for term, key in [('보컬 분석','N131'),('내 목소리를 분석하고 싶어요','N131'),
                      ('모라 연습','JP'),('録音履歴','N085'),('lesson question','K04')]:
        search.fill(term)
        expect(page.locator('main h3 [data-tool]').first).to_have_attribute('data-tool',key)
    for term in ("もっ","motto","못토"):
        search.fill(term)
        expect(page.locator('.song h3')).to_contain_text('スキスキ星人')
    search.fill("たい")
    expect(page.locator('.song')).to_have_count(2)
    search.fill("박자 밀림")
    expect(page.locator('[data-tool]').first).to_be_visible()
    search.fill("N066")
    expect(page.locator('main [data-tool]').first).to_have_attribute('data-tool','N066')
    search.press("Enter")
    expect(title).to_contain_text("지터·시머")
    expect(box).to_contain_text("내 녹음 측정")
    expect(box.locator('.details .web-search')).to_have_attribute("href","http://127.0.0.1:1421/#find=N066")
    shot('detail')
    page.reload()
    expect(title).to_contain_text("N066")
    page.keyboard.press("Escape")
    search.fill("NoRESULT404xyz")
    expect(box).to_contain_text("조건에 맞는 항목이 없습니다")
    page.get_by_role("button",name="검색 조건 지우기").click()
    tab('tools')
    expect(box.locator("article")).to_have_count(242)
    shot('tools')
    assert box.locator("[data-copy]").evaluate_all("all=>all.every(b=>b.clientHeight<=48 && b.scrollWidth<=b.clientWidth+1)")
    page.locator("#filter").select_option("발음과 가사")
    expect(page.locator('#filter')).to_have_value('발음과 가사')
    target=box.locator('h3 [data-tool=N042]').first
    target.scroll_into_view_if_needed()
    target.evaluate("el=>el.scrollIntoView({block:'center'})")
    old=page.evaluate("scrollY")
    target.click()
    expect(title).to_contain_text("빠른 가사")
    page.locator('[data-return]').first.click()
    expect(page.locator('#filter')).to_have_value('발음과 가사')
    assert abs(page.evaluate("scrollY")-old)<5,(width,old,page.evaluate("scrollY"))
    expect(target).to_be_focused()
    def matrix():
        with page.expect_download() as download:
            box.get_by_role("button",name="144개 기능 확인표 저장 · CSV").click()
        local = download.value
        assert local.suggested_filename == 'Stvorhy-N001-N144.csv'
        raw = local.path().read_bytes()
        assert raw.startswith(b"\xef\xbb\xbf")
        data = list(csv.reader(io.StringIO(raw.decode("utf-8-sig"))))
        assert len(data)==145 and len(data[0])==10
        status = '통과' if page.evaluate('guide.tests') else '결과 미첨부'
        for i,row in enumerate(data[1:],1):
            assert row[0]==f"N{i:03d}" and len(row)==10
            assert row[1]==('기존 도구 개선' if i<=12 else '추가 기능')
            assert all(row[2:6]) and not any("https://" in s for s in row)
            assert row[7]==status and row[8].endswith('.py') and row[9].endswith('.test.ts')
            assert not any(re.match(r"^\s*[+@=-]",cell) for cell in row)
        assert "모라" in " ".join(data[33]) and "꾸밈음" in " ".join(data[50])
        return raw

    tab('tools')
    full=matrix()
    tab('routes')
    expect(box.locator("article")).to_have_count(8)
    shot('routes')
    expect(box).to_contain_text('고민별 연습 순서')
    tab('songs')
    expect(box.locator("article")).to_have_count(12)
    shot('titles')
    search.fill('청춘초콜릿')
    expect(box.locator(".song h3")).to_contain_text('青春チョコレート')
    page.locator("#clear").click()
    expect(box.locator("article")).to_have_count(12)
    tab('verify')
    assert matrix()==full
    count = page.evaluate("guide.tests")
    expect(box).to_contain_text(f"브라우저 검사 {count}개의 결과" if count else "결과가 없습니다")
    expect(box).to_contain_text("90.29%")
    expect(box.locator('table').first).to_be_visible()
    shot('verify')
    box.locator('table').nth(1).scroll_into_view_if_needed()
    expect(box).to_contain_text("9/10은 확인한 음의 수입니다.")
    expect(box).to_contain_text("し 한 음, +200 ct")
    if width == 320:
        assert box.locator('table').nth(1).locator('tbody tr').last.locator('td').last.evaluate("""cell => {
            const text = cell.firstChild
            const offset = text.nodeValue.indexOf('+200')
            const r = document.createRange()
            r.setStart(text, offset)
            r.setEnd(text, text.length)
            return r.getClientRects().length === 1
        }""")
    shot('numbers')
    top()
    tab('home')
    page.keyboard.press("/")
    expect(search).to_be_focused()
    search.fill("<img src=x onerror=alert(1)>")
    expect(box.locator("img")).to_have_count(0)
    page.keyboard.press("Escape")
    if width == 390:
        # Check the order a reader sees, including exact codes and titles in
        # all three locales. Run after the focus and scroll tests.
        result = page.evaluate("""() => {
            const field = document.querySelector('#search')
            const tasks = new Map()
            const cases = []
            for (const row of guide.tools) {
                for (const q of [row.id, row.name, row.ja, row.en]) cases.push([q,[row.id]])
                for (const [q,score] of Object.entries(row.matches)) {
                    if (!tasks.has(q)) tasks.set(q,[])
                    tasks.get(q).push([score,row.id])
                }
            }
            for (const [q,ranked] of tasks)
                cases.push([q,ranked.sort(([a],[b])=>b-a).map(([,id])=>id)])
            for (const song of guide.songs) cases.push([song.title,[]])
            const failures = []
            for (const [q,ids] of cases) {
                field.value=q
                field.dispatchEvent(new InputEvent('input',{bubbles:true}))
                const hits = [...document.querySelectorAll('main h3 [data-tool]')].map(b=>b.dataset.tool)
                const title = document.querySelector('main .song h3')?.textContent
                if (ids.some((id,i)=>hits[i]!==id) || (!ids.length && !title?.includes(q)))
                    failures.push([q,ids,hits.slice(0,4),title])
            }
            return [tasks.size,cases.length,failures.slice(0,8)]
        }""")
        assert result == [222, 4*242+222+12, []], result
        print("All 1,202 offline queries in order", flush=True)
    assert not leaked and not errors,(leaked,errors)
    print(width,height,"offline, 12 Japanese references, filters, restored scroll and no network OK",flush=True)
    browser.close()


with tempfile.TemporaryDirectory() as tmp, sync_playwright() as playwright:
    if len(sys.argv)>1:
        source=Path(sys.argv[1]).resolve(strict=True)
    else:
        source=Path(tmp)/"Stvorhy.html"
        subprocess.run(["node","--experimental-strip-types","tools/training-guide.ts",str(source)],check=True)
    folder=Path(os.environ["STVORHY_SHOTS"]) if os.environ.get("STVORHY_SHOTS") else None
    if folder:folder.mkdir(exist_ok=True,parents=True)
    for size in [(320,640),(390,844),(640,320),(834,1112),(1380,910)]:
        check(playwright,source,*size)
