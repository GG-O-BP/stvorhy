"""Open new activities via actual keyboard search, watch layout & online requests."""
import os
import shutil
from pathlib import Path
from playwright.sync_api import sync_playwright,expect

url=os.getenv("STVORHY_URL","http://127.0.0.1:1421")
shots=os.getenv("STVORHY_SHOTS")
ids=os.getenv("STVORHY_CASES","1-144")
cases=[]
for pair in ids.split(","):
    n=[int(x) for x in pair.split("-")]
    cases.extend(f"N{i:03d}" for i in range(n[0],n[-1]+1))
fail=[]
with sync_playwright() as pw:
    browser=pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--use-fake-device-for-media-stream","--mute-audio"])
    for w,h in [(320,640),(390,844),(1380,910)]:
        page=browser.new_page(viewport={"width":w,"height":h},locale="ko-KR",
            service_workers="block",permissions=["camera","microphone"])
        errors=[]
        page.on("pageerror",lambda e: errors.append(str(e)))
        page.on("request",lambda req: errors.append(req.url) if req.url.startswith("http") and not req.url.startswith(url) else None)
        page.set_default_timeout(4400)
        page.goto(url)
        def button(label):
            return page.get_by_role("button",name=label,exact=True)
        page.locator(".studio").wait_for()
        page.keyboard.press("Control+k")
        search=page.locator(".tool-search input")
        tool=page.locator(".tool-detail")
        def choose(key):
            search.fill(key)
            expect(page.locator(".tool-links button")).to_have_count(1)
            search.press("Enter")
            expect(tool).to_have_attribute("data-tool",key)
            expect(tool.locator("h3").first).to_be_focused()
            expect(tool.locator(':scope > span[role=status]')).to_have_count(0)
        def back():
            tool.locator(".tool-head button").first.click()
            expect(search).to_be_visible()
        def shot(key):
            if shots:
                page.screenshot(path=Path(shots)/f"{key}-{w}.png")
        if w!=320:
            choose("JP")
            button("이 소절로 시작").click()
            expect(tool.locator(".jp-focus")).to_be_visible()
            if w==1380:
                for label in ("● 소절 녹음","● 다시 부르기"):
                    button(label).click()
                    expect(page.locator(".record-btn.recording")).to_be_visible()
                    expect(tool).to_contain_text("다시 부르기",timeout=18000)
            back()
        for k,key in enumerate(cases):
            try:
                choose(key)
                if k%10==0:
                    print(w,key,flush=True)
                assert not errors,errors
                report=tool.evaluate("""el => {
                  const clip = el.closest('.sheet').getBoundingClientRect()
                  const content = [...el.children].filter(node=>!node.matches('h3,.tool-title,.tool-head,.tool-heading,.tool-range,.next-related,.tool-stop'))
                  const over = [...el.querySelectorAll('button,select,input,img,video,audio,svg,canvas,textarea,summary,a')].filter(e=>{
                    const r=e.getBoundingClientRect()
                    if(!r.width||r.left>=clip.left-2&&r.right<=clip.right+2)return false
                    for(let k=e.parentNode;k&&k!==el;k=k.parentNode){
                      if(['auto','scroll'].includes(getComputedStyle(k).overflowX)) return false
                    }
                    return true
                  }).map(e=>e.tagName+' '+e.textContent.slice(0,35))
                  return {over,body:content.length,text:el.innerText}
                }""")
                if (report["over"] or not report["body"] or any(x in report["text"] for x in ("NaN","Infinity","undefined"))):
                    print("CHECK",w,key,report,flush=True)
                    fail.append([w,key])
                    shot("check-"+key)
                elif key in ["N014","N015","N023","N034","N041","N043","N044","N046","N049","N052","N066","N074","N085","N096","N107","N116","N124","N137","N144"]:
                    shot(key)
                back()
            except Exception:
                print(w,key,errors,flush=True)
                shot("error-"+key)
                raise
        assert not errors,errors
        page.close()
    browser.close()
assert not fail,fail
print(len(cases)*3, "views OK")
