"""Decode all aspect / graph combinations from a synthetic Korean recording."""

import os
import shutil
import tempfile
import zipfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from views import FIXTURE, URL, VIEWS

SIZES = {
    "portrait": (1080, 1350),
    "tall": (1080, 1920),
    "square": (1080, 1080),
    "landscape": (1920, 1080),
}


def check_video(decoder, path, size, shot):
    decoder.locator("input").set_input_files(path)
    result = decoder.locator("input").evaluate("""async input=>{
        const v=document.querySelector('video')
        const file=input.files[0]
        v.src=URL.createObjectURL(file)
        await new Promise((ok,fail)=>{v.onloadeddata=ok;v.onerror=fail})
        await new Promise((ok,fail)=>{v.onseeked=ok;v.onerror=fail;v.currentTime=2.29})
        const c=document.createElement('canvas')
        const w=c.width=v.videoWidth,h=c.height=v.videoHeight, ctx=c.getContext('2d')
        ctx.drawImage(v,0,0)
        const data=ctx.getImageData(w/2-55,Math.floor(h*.86),110,Math.floor(h*.14)).data
        let green=0
        for(let i=0;i<data.length;i+=4)
          if(data[i+1]>160 && data[i+1]-data[i+2]>35)green++
        const audio=new AudioContext()
        const pcm=await audio.decodeAudioData(await file.arrayBuffer())
        await audio.close()
        return [w,h,v.duration,pcm.duration,green]
    }""")
    assert tuple(result[:2]) == size and result[-1] > 60, result
    assert all(abs(d - 3.28) < 0.07 for d in result[2:4]), result
    video = decoder.locator("video")
    video.screenshot(path=shot)
    # A stalled video stream can still report the full duration of the audio.
    last = video.evaluate("""v=>new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('No frame near the end')),5000)
        v.requestVideoFrameCallback((_,metadata)=>{
            clearTimeout(timer)
            resolve(metadata.mediaTime)
        })
        v.currentTime=v.duration-.05
    })""")
    assert last >= 3.28 - 0.35, (path, last)
    decoder.evaluate("URL.revokeObjectURL(document.querySelector('video').src)")


def run(browser, out):
    page = browser.new_page(
        viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True,
        service_workers="block", locale="ko-KR",
    )
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(URL)
    page.get_by_title("환경 설정").wait_for()
    page.evaluate(FIXTURE, 3.6)
    page.reload()
    page.get_by_role("button", name="레슨 기록", exact=True).click()
    page.get_by_role("button", name="열기", exact=True).click()
    expect(page.locator(".now strong")).to_contain_text("합성 검사")
    decoder = browser.new_page(viewport={"width": 390, "height": 844})
    decoder.set_content(
        '<style>*{margin:0}video{display:block;width:100%}</style>'
        '<input type="file" hidden><video muted playsinline></video>'
    )

    def export(aspect, views):
        page.get_by_title("내보내기", exact=True).click()
        page.get_by_role("checkbox", name="오디오", exact=True).uncheck()
        expect(page.locator(".movie-aspects")).to_have_count(0)
        for label in views:
            page.get_by_role("checkbox", name=label + " 영상", exact=True).check()
        page.locator(f"input[value={aspect}]").check()
        w, h = SIZES[aspect]
        expect(page.locator(".take-export [role=group] small")).to_have_text(
            ["WAV"] + [f"{w} × {h}"] * 3
        )
        if len(views) > 1:
            page.screenshot(path=out / f"{aspect}-menu.png")
        with page.expect_download(timeout=90000) as result:
            page.locator(".take-export button.primary").click()
        return result.value

    for aspect, size in SIZES.items():
        with zipfile.ZipFile(export(aspect, VIEWS).path()) as files:
            assert len(files.namelist()) == 3
            for i, view in enumerate(VIEWS):
                name = next(n for n in files.namelist() if n.endswith(f"-{view}.webm"))
                path = out / f"{aspect}-{i}.webm"
                path.write_bytes(files.read(name))
                check_video(decoder, path, size, path.with_suffix(".png"))
        print(aspect, size, "video dimensions, captions and audio duration OK", flush=True)

    page.evaluate("() => { window.VideoEncoder = undefined }")
    path = out / "recorder.webm"
    export("tall", ["통합"]).save_as(path)
    check_video(decoder, path, SIZES["tall"], path.with_suffix(".png"))
    print("MediaRecorder fallback, portrait combined video through final syllable OK")
    assert not errors, errors


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        out = Path(os.getenv("STVORHY_SHOTS", tmp))
        out.mkdir(exist_ok=True, parents=True)
        browser = pw.chromium.launch(
            executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
            args=["--mute-audio"],
        )
        run(browser, out)
        browser.close()
