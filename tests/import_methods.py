"""Exercise all model routes in a real browser. Supply a local, voiced WAV."""

import os
import shutil
import sys
import tempfile
from pathlib import Path

from native_separation import native_separation
from playwright.sync_api import expect, sync_playwright

source = Path(sys.argv[1])
expect.set_options(timeout=30000)
url = os.getenv("STVORHY_URL", "http://127.0.0.1:1421")
with sync_playwright() as pw, tempfile.TemporaryDirectory() as d:
    browser = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--disable-gpu", "--mute-audio"],
    )
    p = browser.new_page(
        locale="ko-KR",
        viewport={"width": 390, "height": 844},
        has_touch=True,
        is_mobile=True,
        service_workers="block",
    )
    shots = Path(os.getenv("STVORHY_SHOTS", d))
    errors = []
    requests = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.context.on(
        "request",
        lambda r: (
            requests.append(r.url.rsplit("/", 1)[1]) if "/models/" in r.url else None
        ),
    )
    native_separation(p, requests)
    p.goto(url)

    def button(name):
        return p.get_by_role("button", name=name, exact=True)

    def snapshot(method):
        return p.evaluate(
            """async method=>{
           const wait=req=>new Promise((ok,fail)=>{req.onsuccess=()=>ok(req.result);req.onerror=()=>fail(req.error)})
           const db=await wait(indexedDB.open("stvorhy-library"))
           const all=await wait(db.transaction('songs').objectStore('songs').getAll())
           const latest=all.filter(v=>v.name===method).sort((a,b)=>b.updated-a.updated)[0]
           const a=await wait(db.transaction('tracks').objectStore('tracks').get(latest.id))
           db.close()
           const {pitch,frames,samples}=a.guide
           const sha=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))).join("_")
           return {
              name:pitch.method,solo:pitch.solo,split:latest.separated,backing:!!a.backing,
              rate:pitch.frameRate??100,hz:await sha(pitch.hz),size:pitch.hz.length, count:frames.length,
              sample:await sha(await samples.arrayBuffer()),
              known:pitch.hz.filter(h=>h>0).length,
              valid:pitch.hz.every(Number.isFinite)&&pitch.confidence.every(Number.isFinite),
              synced:frames.every(f=>Math.abs(f.hz-((pitch.hz[Math.round(f.t*latest.tempo*(pitch.frameRate??100))]??0)*2**(latest.key/12)))<.002),
              tempo:latest.tempo,key:latest.key
           }
        }""",
            method,
        )

    results = {}
    for mode, expected in [
        ("solo", ["swift-f0.onnx"]),
        ("rmvpe", ["Neri Ultra v5", "rmvpe.onnx"]),
        ("fcpe", ["Neri Ultra v5", "fcpe.onnx"]),
        ("mftfa", ["mftfa_b.onnx", "Neri Ultra v5"]),
        ("split", ["mamba_b.onnx", "mftfa_b.onnx", "Neri Ultra v5"]),
    ]:
        file = Path(d) / (mode + ".wav")
        shutil.copyfile(source, file)
        requests.clear()
        button("곡 불러오기").click()
        select = p.get_by_role("combobox", name="피치 검출 방식", exact=True)
        expect(select.locator("optgroup").first.locator("option")).to_have_count(5)
        select.select_option(mode)
        label = select.locator("option:checked").inner_text()
        p.locator("dialog input[type=file]").first.set_input_files(file)
        p.screenshot(path=shots / f"import-{mode}.png", animations="disabled")
        button("불러오기").click()
        expect(p.locator(".overlay")).to_have_count(0, timeout=360000)
        expect(p.locator(".now strong")).to_have_text(mode)
        routes = [n for n in requests if n not in ("distortion.onnx", "vibrato.onnx", "timbre.onnx")]
        print(mode, routes, flush=True)
        assert routes == expected
        result = snapshot(mode)
        results[mode] = result
        print(
            {k: v for k, v in result.items() if k not in ("hz", "sample")}, flush=True
        )
        assert (
            result["name"] == mode
            and result["valid"]
            and result["synced"]
            and result["known"] > 0
        )
        assert result["solo"] == (mode == "solo") and result["backing"] == (
            mode != "solo"
        )
        assert result["split"] == (mode != "solo")
        p.get_by_role("tab", name="스펙트로그램-파형", exact=True).click()
        # Before the first take, the guide-only evidence is initially folded.
        details = p.locator("details.more").filter(has=p.locator(".evidence"))
        if not details.evaluate("el => el.open"):
            details.locator("summary").first.click()
        evidence = p.locator(".evidence").first
        expect(evidence).to_be_visible()
        expect(evidence).to_contain_text(label)
        evidence.screenshot(path=shots / f"evidence-{mode}.png", animations="disabled")
        p.get_by_role("tab", name="피치-볼륨", exact=True).click()
        if mode == "rmvpe":
            assert result["rate"] == 100
            p.reload()
            button("곡 보관함").click()
            p.locator(".saved-song").filter(has_text=mode).get_by_role(
                "button", name="열기", exact=True
            ).click()
            expect(p.locator(".now strong")).to_have_text(mode)
            assert snapshot(mode) == result
            requests.clear()
            p.get_by_title("속도와 키", exact=True).click()
            p.locator("dialog input").first.fill("0.75")
            p.locator("dialog input").last.fill("2")
            button("적용하기").click()
            expect(p.locator(".overlay")).to_have_count(0, timeout=120000)
            changed = snapshot(mode)
            assert changed["hz"] == result["hz"] and changed["synced"]
            assert changed["key"] == 2 and changed["tempo"] == 0.75
            assert not set(requests).intersection(expected)
    assert (
        results["solo"]["sample"]
        != results["rmvpe"]["sample"]
        == results["split"]["sample"]
    )
    assert results["rmvpe"]["hz"] != results["split"]["hz"]
    assert not errors, errors
    browser.close()
    print("All five pitch paths, stored stems, pitch reuse, tempo and key OK")
