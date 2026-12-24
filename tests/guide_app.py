"""Exercise a generated guide and the web app together using only loopback.
Run launch.sh, then give this script the local HTML guide as its argument.
"""
from pathlib import Path
import os
import shutil
import sys
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


ROOT = "http://127.0.0.1:1421/"
html = Path(sys.argv[1]).resolve(strict=True)
folder = Path(os.environ["STVORHY_SHOTS"]) if os.environ.get("STVORHY_SHOTS") else None
if folder:
    folder.mkdir(exist_ok=True, parents=True)


def check(link, query, key, index=None, credit=None):
    expect(link).to_have_count(1)
    href = link.get_attribute("href")
    assert href.startswith(ROOT + "#find="), href
    with ctx.expect_page() as opened:
        link.click()
    studio = opened.value
    field = studio.locator(".tool-search input")
    expect(field).to_have_value(query, timeout=18000)
    assert studio.url == ROOT
    assert studio.evaluate("window.opener === null && !document.referrer")
    expect(studio.locator(".record-btn.recording")).to_have_count(0)
    expect(studio.locator(".tool-detail")).to_have_count(0)
    expect(studio.locator("button[data-open=" + key + "]").first).to_be_in_viewport()
    if folder and index in (0, 7):
        studio.screenshot(path=folder / f"search-{index}.png")
    field.press("Enter")
    tool = studio.locator(".tool-detail")
    expect(tool).to_have_attribute("data-tool", key, timeout=12000)
    if index is not None:
        expect(tool.locator(".jp-songs select")).to_have_value(str(index))
        expect(tool.locator(".jp-example")).to_contain_text("작사 " + credit)
        expect(tool.locator(".jp-example a").first).to_have_attribute(
            "href", "https://www.uta-net.com/song/" + href.split("JP-")[-1] + "/"
        )
        if folder and index in (0, 7):
            studio.screenshot(path=folder / f"song-{index}.png")
    assert studio.evaluate("window.requestedMedia || 0") == 0
    studio.close()
    assert not errors, errors
    print(query, key, index, "OK", flush=True)


def training_entry():
    for title in ("피치-볼륨", "스펙트로그램-파형", "통합"):
        studio = ctx.new_page()
        studio.set_viewport_size({"width": 320, "height": 640})
        studio.goto(ROOT)
        view = studio.get_by_role("tab", name=title, exact=True)
        view.click()
        expect(view).to_have_attribute("aria-selected", "true")
        if title == "피치-볼륨":
            expect(studio.locator(".jp-start button")).to_be_in_viewport()
        train = studio.get_by_role("button", name="트레이닝", exact=True)
        expect(train).to_be_in_viewport()
        train.click()
        jp = studio.locator(".jp-training")
        expect(jp).to_contain_text("일본어 가창 트레이너")
        expect(jp).to_be_in_viewport()
        jp.click()
        tool = studio.locator(".tool-detail[data-tool=JP]")
        expect(tool.locator(".jp-songs option")).to_have_count(12)
        expect(tool.locator(".jp-preview button").first).to_be_visible()
        assert studio.evaluate("window.requestedMedia || 0") == 0
        assert not errors, errors
        print(title, "Training menu to original songs, no recording OK", flush=True)
        studio.close()


def local_only(route):
    url = route.request.url
    if urlsplit(url).scheme in ("http", "https") and not url.startswith(ROOT):
        errors.append("Off-device request " + urlsplit(url).netloc)
        route.abort()
    else:
        route.continue_()


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--use-fake-device-for-media-stream", "--mute-audio"],
    )
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, locale="ko-KR", service_workers="block", permissions=[])
    ctx.set_default_timeout(14000)
    ctx.add_init_script("""if (navigator.mediaDevices) {
        navigator.mediaDevices.getUserMedia = () => {
            window.requestedMedia = (window.requestedMedia || 0) + 1
            return Promise.reject(new Error('No automatic access'))
        }
    }""")
    errors = []
    ctx.on("weberror", lambda exc: errors.append(str(exc.error)))
    ctx.route("**/*", local_only)
    guide = ctx.new_page()
    guide.goto(html.as_uri())
    expect(guide.locator(".hero")).to_contain_text("트레이닝 → 일본어 가창 트레이너")
    training_entry()
    songs = guide.locator(".song")
    expect(songs).to_have_count(12)
    for i in range(12):
        row = songs.nth(i)
        author = row.locator(".tags").inner_text().removeprefix("작사 ")
        check(row.locator(".web-search"), row.locator("h3").inner_text(), "JP", i, author)
    for target in ("JP", "CV", "N001", "N066", "N142", "K04"):
        field = guide.locator("#search")
        field.fill(target)
        field.press("Enter")
        check(guide.locator(".details .web-search"), target, target)
    browser.close()
    print("All 12 original references and 6 tool paths. No automatic microphone or external requests.", flush=True)
