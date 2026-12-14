"""Phone-scale media acceptance. Pass a WAV song and a 440 Hz MP4. No real mic."""

from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import os, sys, shutil, tempfile, wave, math, struct

song = Path(sys.argv[1])
video = Path(sys.argv[2])
expect.set_options(timeout=30000)
with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
    d = Path(tmp)
    with wave.open(str(d / "fake.wav"), "wb") as f:
        f.setparams((1, 2, 44100, 0, "NONE", "PCM"))
        f.writeframes(
            b"".join(
                struct.pack("<h", round(6500 * math.sin(2 * math.pi * i * 440 / 44100)))
                for i in range(44100 * 4)
            )
        )
    b = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=[
            "--disable-gpu",
            "--use-fake-device-for-media-stream",
            "--use-fake-ui-for-media-stream",
            "--use-file-for-fake-audio-capture=" + str(d / "fake.wav"),
        ],
    )
    p = b.new_page(
        viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True
    )
    p.set_default_timeout(60000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on(
        "console",
        lambda m: (
            print(m.type, m.text[:170])
            if m.type in ("warning", "info", "error")
            else None
        ),
    )
    p.goto(os.environ.get("STVORHY_URL", "http://127.0.0.1:1421"))
    button = lambda n: p.get_by_role("button", name=n, exact=True)
    title = lambda n: p.get_by_title(n, exact=True)
    if p.get_by_title("환경 설정").count():
        title("환경 설정").click()
        if p.get_by_text("오프라인 사용 준비").count():
            p.get_by_text("오프라인 사용 준비").click()
            expect(p.get_by_text("오프라인 사용 준비를 마쳤습니다.")).to_be_visible()
            p.context.set_offline(True)
            p.reload()
            print("Offline reload OK")
        else:
            title("닫기").click()

    def load(file, mode):
        button("곡 불러오기").click()
        p.locator("input[type=file]").first.set_input_files(file)
        p.locator("dialog select").select_option(mode)
        button("불러오기").click()
        expect(p.locator(".overlay")).to_have_count(0)
        expect(p.locator(".now strong")).to_have_text(file.stem)

    load(video, "solo")
    p.locator(".plot canvas").tap(position={"x": 130, "y": 55})
    expect(p.locator(".note")).to_have_text("A4")
    print("MP4", p.locator(".hz").inner_text())
    assert abs(float(p.locator(".hz").inner_text().split()[0]) - 440) < 1
    load(song, "split")
    # Use the stored separated tracks for the rest of this offline test.
    p.reload()
    button("곡 보관함").click()
    saved = p.locator(".saved-song").filter(has_text=song.stem)
    expect(saved).to_contain_text("가이드 · 반주")
    saved.get_by_role("button", name="열기").click()
    expect(p.locator(".now strong")).to_have_text(song.stem)
    title("녹음 시작").click()
    expect(p.locator(".note")).to_have_text("A4")
    p.wait_for_timeout(1800)
    button("전문가").click()
    p.wait_for_timeout(600)
    print("Live", p.locator(".evidence").last.inner_text().replace("\n", " "))
    expect(
        p.locator(".evidence").last.locator(".metric").first.locator("strong")
    ).not_to_have_text("—")
    title("녹음 중지").click()
    expect(p.get_by_text("레슨 기록에 저장했습니다.")).to_be_visible()
    for name in ("분리 전", "가이드", "수강생", "반주"):
        button(name + " 듣기").click()
        expect(button(name + " 정지")).to_be_visible()
        button(name + " 정지").click()
    assert p.evaluate("document.body.scrollWidth<=innerWidth")
    title("내보내기").click()

    def download(index):
        with p.expect_download() as dl:
            p.locator("dialog .list-row").nth(index).click()
        path = d / (str(index) + ".wav")
        dl.value.save_as(path)
        with wave.open(str(path)) as f:
            length = f.getnframes()
            assert length > 44100
            return struct.unpack("<" + str(length) + "h", f.readframes(length))

    mixed, dry, guide, bed = [download(i) for i in range(4)]
    assert len(dry) == len(mixed) and len(guide) == len(bed)
    power = lambda x: math.sqrt(sum(i * i for i in x) / len(x))
    assert min(power(guide), power(bed)) > 30
    error = power([m - v - 0.85 * r for m, v, r in zip(mixed, dry, bed)])
    print(
        "Source and accompaniment RMS",
        power(guide),
        power(bed),
        "mix error in 16-bit PCM levels",
        error,
    )
    assert error < 2
    print("UI errors", errors)
    assert not errors
    b.close()
