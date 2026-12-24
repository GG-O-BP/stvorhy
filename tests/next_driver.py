"""Isolated Korean UI with a synthetic mic, no user profile or network media."""
import math
import os
import shutil
import struct
import tempfile
import wave
from contextlib import contextmanager
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

url = os.getenv("STVORHY_URL","http://127.0.0.1:1421")
shots = os.getenv("STVORHY_SHOTS")
def signal(filename, hz=(220,), seconds=9):
    with wave.open(str(filename), "w") as f:
        f.setnchannels(len(hz))
        f.setsampwidth(2)
        f.setframerate(44100)
        f.writeframes(b"".join(
            struct.pack("<"+"h"*len(hz),
                        *(int(7200*math.sin(i*2*math.pi*k/44100)) for k in hz))
            for i in range(round(44100*seconds))))

@contextmanager
def demo(width=390, height=844, hz=220, permissions=None, locale="ko-KR", mic_source=signal, keep_context=False, **kwargs):
    with tempfile.TemporaryDirectory(prefix="stvorhy-next-") as d, sync_playwright() as pw:
        folder=Path(d)
        tone=folder/"input.wav"
        mic_source(tone,(hz,))
        browser=pw.chromium.launch(
            executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
            args=["--use-fake-device-for-media-stream","--mute-audio",f"--use-file-for-fake-audio-capture={tone}"])
        settings = dict(viewport={"width":width,"height":height}, locale=locale,
                        service_workers=kwargs.pop("service_workers", "block"),
                        permissions=["microphone"] if permissions is None else permissions, **kwargs)
        # In the upgrade test all old tabs must close without discarding the profile.
        page = browser.new_context(**settings).new_page() if keep_context else browser.new_page(**settings)
        errors=[]
        page.on("pageerror",lambda e: errors.append(str(e)))
        page.on("request",lambda req: errors.append(req.url) if req.url.startswith("http") and not req.url.startswith(url) else None)
        page.set_default_timeout(6800)
        page.goto(url)
        page.locator(".studio").wait_for()
        app=UI(page,folder,errors)
        try:
            yield app
            assert not errors,errors
        except Exception:
            if not app.p.is_closed():
                print(errors,app.p.locator('body').inner_text()[-1300:],flush=True)
                app.shot("error-next")
            raise
        finally:
            browser.close()

class UI:
    def __init__(self,page,folder,errors):
        self.p=page
        self.folder=folder
        self.errors=errors
        self.tool=page.locator(".tool-detail")
        self.search=page.locator(".tool-search input")
    def shot(self,name):
        if shots:
            self.p.screenshot(path=Path(shots)/(name+".png"))
    def button(self,label):
        return self.p.get_by_role("button",name=label,exact=True)
    def textbutton(self,label):
        return self.tool.get_by_role("button").filter(has_text=label).first
    def field(self,title,n):
        el=self.tool.get_by_label(title).first
        el.fill(str(n))
        el.press("Tab")
    def open(self,key):
        if self.tool.is_visible():
            self.tool.locator(".tool-head button").first.click()
        if not self.search.is_visible():
            self.p.keyboard.press("Control+k")
        self.search.fill(key)
        expect(self.p.locator(".tool-links button")).to_have_count(1)
        self.search.press("Enter")
        expect(self.tool).to_have_attribute("data-tool",key)
        expect(self.tool.locator(':scope > span[role=status]')).to_have_count(0)
    def practice(self,recordings=0):
        self.open("JP")
        self.button("이 소절로 시작").click()
        expect(self.tool.locator(".jp-focus")).to_be_visible()
        for i in range(recordings):
            self.button("● 다시 부르기" if i else "● 소절 녹음").click()
            expect(self.p.locator(".record-btn.recording")).to_be_visible()
            expect(self.tool).to_contain_text("다시 부르기",timeout=18000)
    def takes(self):
        return self.p.evaluate("""async()=>{const db=await new Promise(resolve=>{const r=indexedDB.open('stvorhy');r.onsuccess=()=>resolve(r.result)})
        const request=db.transaction('index').objectStore('index').getAll()
        const rows=await new Promise(res=>request.onsuccess=()=>res(request.result))
        db.close()
        return rows.map(x=>({id:x.id,source:x.source,role:x.role,match:x.match,cond:x.conditions}))}""")
