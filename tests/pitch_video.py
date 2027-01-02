"""Exercise a local WebM with a delayed audio track. No external media or devices."""

import base64
import os
import shutil
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

URL = os.getenv("STVORHY_URL", "http://127.0.0.1:1421").rstrip("/")
SHOTS = os.getenv("STVORHY_SHOTS")
ENCODER = (
    Path(__file__).resolve().parents[1]
    / "node_modules/mediabunny/dist/bundles/mediabunny.mjs"
)
# Moving, high-contrast edges, a bright cut and a pitch sweep with rests.
FIXTURE = """async videoOnly => {
    const m = await import('/fixture.mjs')
    const target = new m.BufferTarget()
    const out = new m.Output({target, format:videoOnly ? new m.Mp4OutputFormat({fastStart:"in-memory"}) : new m.WebMOutputFormat()})
    const canvas = Object.assign(document.createElement('canvas'), {width: 640, height: 360})
    const ctx = canvas.getContext('2d')
    const video = new m.CanvasSource(canvas, {codec:videoOnly?'avc':'vp8', bitrate:400000})
    const audio = new m.AudioSampleSource({codec:'opus',bitrate:96000})
    out.addVideoTrack(video)
    if (!videoOnly) out.addAudioTrack(audio)
    await out.start()
    let phase=0
    for(let i=0;i<108;i++){
        const t=i/12
        ctx.fillStyle = t>=3 && t<4 ? '#fff' : '#18114b'
        ctx.fillRect(0,0,640,360)
        if (t<3 || t>=4) {
            for (let j=0; j<16; j++) {
                ctx.fillStyle=['#ff7296','#fbb158','#71fffb','#ffffff'][j%4]
                const y=170+100*Math.sin(t+j/6)
                ctx.fillRect(j*42,y,30,360-y)
            }
            ctx.beginPath()
            ctx.arc(320+120*Math.sin(t),136,90,0,Math.PI*2)
            ctx.fillStyle='#ff567a'
            ctx.fill()
        }
        await video.add(t,1/12,{keyFrame:i%12===0})
        if(!videoOnly && i>=6){
            const data=Float32Array.from({length:4000},(_,j)=>{
                const u=t+j/48000
                phase+=2*Math.PI*(330+55*Math.sin(u*3))/48000
                return u%2<.12 ? 0 : .2*Math.sin(phase)
            })
            const sample=new m.AudioSample({data, format:'f32-planar', numberOfChannels:1, sampleRate:48000, timestamp:t})
            await audio.add(sample)
            sample.close()
        }
    }
    video.close()
    if (!videoOnly) audio.close()
    await out.finalize()
    const reader = new FileReader()
    return new Promise(resolve => {
        reader.onload=()=>resolve(reader.result.split(',')[1])
        reader.readAsDataURL(new Blob([target.buffer]))
    })
}"""


def run(browser):
    page = browser.new_page(
        locale="ko-KR", viewport={"width": 1380, "height": 910}, service_workers="block"
    )
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_default_timeout(15000)
    page.route(
        "**/*",
        lambda r: r.continue_() if r.request.url.startswith(URL + "/") else r.abort(),
    )
    page.route(
        URL + "/fixture.mjs",
        lambda r: r.fulfill(path=ENCODER, content_type="text/javascript"),
    )
    page.route(
        URL + "/make-video",
        lambda r: r.fulfill(body="<html></html>", content_type="text/html"),
    )
    page.goto(URL + "/make-video")
    movie = base64.b64decode(page.evaluate(FIXTURE, False))
    silent = base64.b64decode(page.evaluate(FIXTURE, True))
    page.goto(URL)

    def button(name):
        return page.get_by_role("button", name=name, exact=True).first

    def shot(name):
        if SHOTS:
            page.screenshot(path=Path(SHOTS) / (name + ".png"))

    def local():
        button("곡 불러오기").click()
        page.locator("#import-method").select_option("solo")
        page.locator("input[type=file]").first.set_input_files(
            {"name": "합성 영상.webm", "mimeType": "video/webm", "buffer": movie}
        )

    video = page.locator(".plot video")
    toggle = button("배경 영상")
    timeline = page.locator(".timeline input")
    play = page.locator("footer .play")
    choice = page.get_by_label("피치 그래프에 원곡 영상 표시", exact=True)

    def aligned(speed=1, start=0.5):
        page.wait_for_function(
            """([speed,start]) => {
            const v = document.querySelector('.plot video')
            const t = document.querySelector('.timeline input').valueAsNumber
            return v && v.muted && v.readyState >= 2 && !v.seeking &&
                Math.abs(v.currentTime-t*speed-start)<0.095
        }""",
            arg=[speed, start],
        )

    def playing():
        page.wait_for_function("""() => {
            const v = document.querySelector('.plot video')
            return v && !v.paused && v.currentTime>0.55
        }""")

    local()
    expect(choice).to_be_checked()
    shot("import")
    button("불러오기").click()
    expect(page.locator(".now strong")).to_have_text("합성 영상", timeout=45000)
    aligned()
    assert video.evaluate(
        "v=>v.paused && v.playsInline && !v.controls && v.src.startsWith('blob:')"
    )
    shot("desktop")
    for width, height in [(320, 640), (568, 320)]:
        page.set_viewport_size({"width": width, "height": height})
        expect(toggle).to_be_in_viewport()
        expect(video).to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        shot(f"{width}x{height}")
    page.set_viewport_size({"width": 390, "height": 844})
    page.wait_for_timeout(250)
    shot("phone")
    button("세로 음역").click()
    page.get_by_role("slider", name="배경 영상 밝기").press("End")
    expect(page.locator(".pitch-video")).to_have_css("opacity", "0.44")
    shot("brightness")
    page.keyboard.press("Escape")
    timeline.fill("2.85")
    aligned()
    shot("bright")
    page.locator(".plot canvas").click(position={"x": 115, "y": 87})
    assert 1 < float(timeline.input_value()) < 2
    aligned()
    play.click()
    playing()
    aligned()
    page.wait_for_timeout(500)
    aligned()
    shot("moving")
    toggle.click()
    expect(video).to_have_count(0)
    expect(play).to_have_attribute("aria-label", "일시 정지")
    toggle.click()
    playing()
    aligned()
    play.click()
    aligned()
    assert video.evaluate("v=>v.paused")
    page.get_by_role("tab", name="스펙트로그램-파형", exact=True).click()
    expect(video).to_have_count(0)
    page.get_by_role("tab", name="통합", exact=True).click()
    aligned()
    shot("combined")
    page.get_by_role("tab", name="피치-볼륨", exact=True).click()
    aligned()
    page.get_by_title("꽉 찬 화면", exact=True).first.click()
    aligned()
    shot("focus")
    page.get_by_title("꽉 찬 화면 닫기", exact=True).first.click()
    page.get_by_title("속도와 키", exact=True).click()
    page.locator("dialog input").first.fill("0.75")
    button("적용하기").click()
    expect(page.locator(".overlay")).to_have_count(0, timeout=30000)
    aligned(0.75)
    page.emulate_media(reduced_motion="reduce")
    page.reload()
    button("곡 보관함").click()
    page.locator(".saved-song").get_by_role("button", name="열기", exact=True).click()
    expect(toggle).to_have_attribute("aria-pressed", "false")
    expect(video).to_have_count(0)
    toggle.click()
    aligned(0.75)
    page.emulate_media(reduced_motion="no-preference")
    # Seek through the actual transport while the restored movie is playing.
    timeline.fill("0.5")
    play.click()
    playing()
    button("5초 앞으로").click()
    page.wait_for_function("document.querySelector('.timeline input').valueAsNumber>=5")
    playing()
    aligned(0.75)
    button("5초 뒤로").click()
    page.wait_for_function("document.querySelector('.timeline input').valueAsNumber<3")
    playing()
    aligned(0.75)
    play.click()
    button("구간 반복").click()
    page.get_by_role("spinbutton").first.fill("1.1")
    page.get_by_role("spinbutton").last.fill("2.5")
    button("반복 재생").click()
    playing()
    page.wait_for_function("document.querySelector('.timeline input').valueAsNumber>2")
    aligned(0.75)
    page.wait_for_function(
        "document.querySelector('.timeline input').valueAsNumber<1.5"
    )
    aligned(0.75)
    assert abs(video.evaluate("v=>v.playbackRate") - 0.75) < 0.06
    play.click()
    button("녹음 시작").click()
    playing()
    aligned(0.75)
    page.wait_for_timeout(350)
    shot("recording")
    expect(button("녹음 중지")).to_have_count(0, timeout=12000)
    expect(page.get_by_text("레슨 기록에 저장했습니다.", exact=True)).to_be_visible(
        timeout=15000
    )
    assert video.evaluate("v=>v.paused")
    print(
        "Delayed audio, seek, brightness, loop, tempo, visibility, library and capture OK",
        flush=True,
    )

    # Preserve the audio track offset with the native audio fallback too.
    page.evaluate("window.AudioDecoder = undefined")
    local()
    button("불러오기").click()
    aligned()
    expect(page.locator(".overlay")).to_have_count(0, timeout=30000)
    local()
    choice.uncheck()
    button("불러오기").click()
    expect(page.locator(".overlay")).to_have_count(0, timeout=30000)
    expect(video).to_have_count(0)
    expect(toggle).to_have_count(0)

    requests = []
    missing = False

    def mock(route):
        picture = route.request.headers.get("x-video-only") == "1"
        requests.append(picture)
        if missing and picture:
            return route.fulfill(status=422, body="missing picture")
        route.fulfill(
            body=silent if picture else movie,
            content_type="application/octet-stream",
            headers={
                "x-video-title": "Audio%20only" if missing else "Local%20simulation"
            },
        )

    page.route(URL + "/api/youtube", mock)
    button("곡 불러오기").click()
    page.get_by_role("group", name="곡", exact=True).get_by_text("YouTube").click()
    page.get_by_label("곡 YouTube 주소").fill("https://youtu.be/_1234567890")
    expect(choice).not_to_be_checked()
    choice.check()
    button("불러오기").click()
    expect(page.locator(".now strong")).to_have_text("Local simulation", timeout=30000)
    assert sorted(requests) == [False, True], requests
    play.click()
    playing()
    aligned(start=0)
    play.click()
    missing = True
    button("곡 불러오기").click()
    page.get_by_label("곡 YouTube 주소").fill("https://youtu.be/_1234567891")
    choice.check()
    button("불러오기").click()
    expect(page.locator(".now strong")).to_have_text("Audio only", timeout=30000)
    expect(toggle).to_have_count(0)
    play.click()
    page.wait_for_function("document.querySelector('.timeline input').valueAsNumber>.3")
    play.click()
    assert sorted(requests) == [False, False, True, True], requests
    assert not errors, errors
    print(
        "Local opt-out, simulated silent MP4 and optional download failure OK",
        flush=True,
    )
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
            args=[
                "--mute-audio",
                "--use-fake-device-for-media-stream",
                "--use-fake-ui-for-media-stream",
            ],
        )
        run(browser)
        browser.close()
