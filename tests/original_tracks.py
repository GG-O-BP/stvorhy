"""Download stored pre-calibration samples, including unclipped peaks, without opening a song."""

import os
import shutil
import struct

from playwright.sync_api import expect, sync_playwright


def check(browser, width):
    page = browser.new_page(
        viewport={"width": width, "height": 844},
        locale="ko-KR",
        is_mobile=width < 600,
        has_touch=width < 600,
    )
    page.goto(os.environ.get("STVORHY_URL", "http://127.0.0.1:1421"))
    library = page.get_by_role("button", name="곡 보관함", exact=True)
    library.click()
    expect(page.get_by_text("아직 저장한 곡이 없어요")).to_be_visible()
    page.evaluate("""async () => {
      const db = await new Promise(resolve => {
        const req = indexedDB.open('stvorhy-library')
        req.onsuccess = () => resolve(req.result)
      })
      const tx = db.transaction(['songs','tracks'], 'readwrite')
      const raw = (...values) => new Blob([new Float32Array(values)])
      const info = {id:'both',name:'여름밤',profile:'내 연습',updated:Date.now(),duration:4,
          hasGuide:true,hasBacking:true,mix:{guide:0,backing:0},offset:0.4,key:3,tempo:.75,kind:'내 파일'}
      tx.objectStore('songs').put(info)
      tx.objectStore('tracks').put({
        guide: {samples:raw(.01,.02),start:1}, backing:raw(.03,.04),backingVocals:raw(99),
        original:{guide:raw(1.25,-.7,.001),backing:raw(-1.3,.4,.002),rate:1.1,cents:-4}
      },info.id)
      tx.objectStore('songs').put({...info,id:'wet',name:'울림',hasReverb:true})
      tx.objectStore('tracks').put({
        guide:{samples:raw(.03,.04)},wetGuide:raw(.05,.06),backing:raw(.07,.08),
        original:{guide:raw(.1,.2),wetGuide:raw(1.35,-.25),backing:raw(-.8,.7)}
      },'wet')
      tx.objectStore('songs').put({...info,id:'bgv',name:'합창',hasBgv:true,mix:{guide:0,backing:0,bgv:0}})
      tx.objectStore('tracks').put({
        guide:{samples:raw(.03,.04)},bgv:raw(-.75,-.5),backing:raw(-.25,.5),
        original:{guide:raw(.01,.02,.03),backing:raw(.75,-.25),bgv:raw(.5,.5,.125)}
      },'bgv')
      tx.objectStore('songs').put({...info,id:'bed',name:'반주만',hasGuide:false})
      tx.objectStore('tracks').put({backing:raw(.003)},'bed')
      tx.objectStore('songs').put({...info,id:'solo',name:'독창',hasBacking:false})
      tx.objectStore('tracks').put({guide:{samples:raw(.004)}},'solo')
      await new Promise((ok,fail)=>{tx.oncomplete=ok;tx.onabort=fail})
      db.close()
    }""")
    page.reload()
    library.click()
    rows = page.locator(".saved-song")
    expect(rows).to_have_count(5)
    for title, guide, backing in [
        ("여름밤", [1.25, -0.7, 0.001], [-1.3, 0.4, 0.002]),
        ("울림", [0.1, 0.2], [-0.8, 0.7]),
        ("합창", [0.01, 0.02, 0.03], [1.25, 0.25, 0.125]),
        ("반주만", None, [0.003]),
        ("독창", [0.004], None),
    ]:
        row = rows.filter(has_text=title)
        wet = [1.35, -0.25] if title == "울림" else None
        for label, samples, name in [
            ("가이드 보컬 원본 다운로드", guide, "가이드"),
            ("리버브 포함 가이드 보컬 원본 다운로드", wet, "리버브 포함 가이드"),
            ("백보컬 포함 반주 다운로드" if title == "합창" else "반주 원본 다운로드", backing, "반주"),
        ]:
            button = row.get_by_role("button", name=label, exact=True)
            if not samples:
                expect(button).to_have_count(0)
                continue
            expect(button).to_be_enabled()
            assert button.bounding_box()["height"] >= 44
            with page.expect_download() as result:
                button.click()
            download = result.value
            assert download.suggested_filename == f"{title} · {name}.wav"
            data = download.path().read_bytes()
            assert data[:4] == b"RIFF" and data[8:16] == b"WAVEfmt "
            assert struct.unpack_from("<HHI", data, 20) == (3, 1, 44100)
            assert struct.unpack_from("<I", data, 4)[0] == len(data) - 8
            assert data[38:42] == b"fact" and data[50:54] == b"data"
            assert struct.unpack_from("<II", data, 42) == (4, len(samples))
            assert data[58:] == struct.pack("<" + "f" * len(samples), *samples)
    assert page.locator("dialog[open]").evaluate("(el) => el.scrollWidth <= el.clientWidth + 1")
    print("Original tracks", width, "OK", flush=True)
    page.close()


with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"), args=["--disable-gpu"]
    )
    for width in [1280, 390, 320]:
        check(browser, width)
    browser.close()
