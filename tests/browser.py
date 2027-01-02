"""Local Chrome integration test. Run after npm run dev (Playwright Python)."""

import re, math, os, shutil, struct, tempfile, wave
from pathlib import Path
from urllib.parse import quote
from native_separation import native_separation
from playwright.sync_api import sync_playwright, expect


def tone(filename, hz, volume=0.25):
    with wave.open(str(filename), "wb") as f:
        f.setparams((1, 2, 44100, 0, "NONE", "PCM"))
        f.writeframes(
            b"".join(
                struct.pack(
                    "<h", int(volume * 32767 * math.sin(2 * math.pi * i * hz / 44100))
                )
                for i in range(44100 * 5)
            )
        )


def levels(file):
    with wave.open(str(file)) as f:
        assert f.getframerate() == 44100
        samples = struct.unpack("<44100h", f.readframes(44100))

    def magnitude(hz):
        z = 2 * math.pi * hz / 44100
        return (
            2
            * math.hypot(
                sum(s * math.cos(i * z) for i, s in enumerate(samples)),
                sum(s * math.sin(i * z) for i, s in enumerate(samples)),
            )
            / 44100
            / 32768
        )

    return [magnitude(hz) for hz in (440, 107, 330)]


expect.set_options(timeout=30000)
with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
    d = Path(tmp)
    tone(d / "voice.wav", 440)
    tone(d / "guide.wav", 330)
    tone(d / "piano.wav", 107, 0.1)
    b = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        headless=True,
        args=[
            "--disable-gpu",
            "--use-fake-device-for-media-stream",
            "--use-fake-ui-for-media-stream",
            "--use-file-for-fake-audio-capture=" + str(d / "voice.wav"),
        ],
    )
    p = b.new_page(locale="ko-KR", viewport={"width": 1280, "height": 800})
    p.set_default_timeout(15000)
    errors = []
    p.on("pageerror", lambda msg: errors.append(str(msg)))
    p.on(
        "console",
        lambda msg: (
            print(msg.type, msg.text[:260], flush=True)
            if msg.type in ["error", "warning"]
            else None
        ),
    )
    p.goto(os.environ.get("STVORHY_URL", "http://127.0.0.1:1420"))
    button = lambda n: p.get_by_role("button", name=n, exact=True)
    title = lambda n: p.get_by_title(n, exact=True)
    # Exercise desktop model selection before emulating the mobile PCM bridge.
    button("곡 불러오기").click()
    separator = p.locator("#import-separator")
    expect(separator.locator("option")).to_have_text(["Neri Ultra v5", "Stem Fission v1-Small", "Stem Fission v1-Large"])
    expect(separator).to_have_value("neri")
    note = p.locator("#separator-note")
    expect(note).to_be_hidden()
    p.locator(".separator-info").press("Enter")
    expect(note).to_be_visible()
    expect(note).to_contain_text("비상업적")
    p.keyboard.press("Escape")
    expect(note).to_be_hidden()
    separator.select_option("v1-Small")
    expect(note).to_have_count(0)
    expect(p.locator("#import-effort")).to_have_value("medium")
    separator.select_option("v1-Large")
    expect(p.locator("#import-effort")).to_have_value("highest")
    p.locator("#import-effort").select_option("high")
    expect(p.locator("#import-runpod")).not_to_be_checked()
    for mode in ("split", "mftfa", "fcpe", "rmvpe", "swift"):
        p.locator("#import-method").select_option(mode)
        expect(separator).to_have_value("v1-Large")
        expect(p.locator("#import-effort")).to_have_value("high")
    p.locator("#import-method").select_option("solo")
    expect(separator).to_have_count(0)
    native_separation(p)
    p.reload()
    button("곡 불러오기").click()
    p.locator("input[type=file]").first.set_input_files(d / "guide.wav")
    expect(p.locator("#import-method")).to_have_value("solo")
    p.get_by_label("별도 반주 파일 사용").check()
    p.locator("input[type=file]").last.set_input_files(d / "piano.wav")
    button("불러오기").click()
    expect(p.locator(".now strong")).to_have_text("guide", timeout=120000)
    expect(p.locator(".overlay")).to_have_count(0)
    p.locator(".plot canvas").click(position={"x": 204, "y": 93})
    expect(p.locator(".note")).to_have_text("E4")
    print("guide loaded", p.locator(".hz").inner_text())
    title("5초 뒤로").click()
    title("녹음 시작").click()
    expect(p.locator(".note")).to_have_text("A4")
    p.wait_for_timeout(1450)
    print("microphone", p.locator(".monitor").inner_text().replace("\n", " "))
    expect(p.locator(".note")).to_have_text("A4")
    title("녹음 중지").click()
    expect(p.get_by_text("레슨 기록에 저장했습니다.")).to_be_visible()
    title("내보내기").click()
    for track, includes in [("내 보컬 + 반주", True), ("내 보컬", False)]:
        with p.expect_download() as dl:
            p.locator("dialog button.list-row").filter(
                has_text=track
            ).last.click() if not includes else p.locator(
                "dialog button.list-row"
            ).filter(has_text=track).first.click()
        f = d / ("mix.wav" if includes else "dry.wav")
        dl.value.save_as(f)
        a, r, g = levels(f)
        print(track, a, r, g)
        assert a > 0.08 and g < 0.008 and (r > 0.045 if includes else r < 0.008)
    title("닫기").click()
    button("레슨 노트").click()
    p.locator("dialog textarea").fill("모음 비교")
    button("저장").click()
    title("닫기").click()
    p.reload()
    button("레슨 기록").click()
    expect(p.locator("article.record")).to_have_count(1)
    button("열기").click()
    expect(p.locator(".now strong")).to_have_text("guide")
    p.locator(".summary button").click()
    expect(p.get_by_text("모음 비교", exact=False)).to_be_visible()
    title("닫기").click()
    p.get_by_role("tab", name="스펙트로그램-파형", exact=True).click()
    p.locator(".sonogram .spectrogram").last.click(position={"x": 190, "y": 65})
    student_pitch = p.locator("table tbody tr").first.locator("td").last
    a4 = re.compile(r"^(439[.]\d|440[.]\d)$")
    expect(student_pitch).to_have_text(a4)
    expect(p.locator("table tbody tr").nth(2).locator("td").last).not_to_have_text("—")
    print("acoustics", p.locator("table").inner_text().replace("\n", " "))
    assert "—" not in p.locator("table tbody tr").nth(2).inner_text()
    button("녹음 정밀 재분석").click()
    expect(p.locator(".overlay")).to_have_count(0)
    expect(
        p.locator(".evidence").last.locator(".metric").first.locator("strong")
    ).not_to_have_text("—")
    button("FFT 설정").click()
    p.get_by_label("FFT 크기").select_option("2048")
    p.get_by_label("주파수 축").select_option("0")
    p.get_by_label("색상").select_option("오션")
    expect(p.locator(".spectral-caption")).to_contain_text("2048 FFT")
    title("구간 반복").click()
    p.locator("dialog input").first.fill("0.25")
    p.locator("dialog input").last.fill("1.35")
    button("반복 재생").click()
    p.wait_for_timeout(1580)
    assert 0.25 <= float(p.locator(".timeline input").input_value()) <= 1.35
    title("일시 정지").click()
    title("마이크 모니터링").click()
    position = "Number(document.querySelector('.timeline input').value)"
    for _ in range(2):
        p.wait_for_function(position + " < 0.65")
        p.wait_for_function(position + " > 0.9")
        expect(student_pitch).to_have_text(a4)
    button("모니터 중지").click()
    button("구간 확대").click()
    expect(p.locator(".loopbar")).to_be_visible()
    title("반복 해제").click()
    for width in [320, 360, 390, 412, 620, 834, 1280]:
        p.set_viewport_size({"width": width, "height": 812})
        p.wait_for_timeout(90)
        assert p.evaluate("document.body.scrollWidth<=innerWidth"), width
    p.get_by_role("tab", name="피치-볼륨", exact=True).click()
    button("트레이닝").click()
    button("롱톤").click()
    button("연습 시작").click()
    title("일시 정지").click()
    p.locator(".timeline input").fill("1")
    expect(p.locator(".note")).to_have_text("C4")
    title("속도와 키").click()
    button("반음 올리기").click()
    button("반음 올리기").click()
    button("적용하기").click()
    expect(p.locator(".overlay")).to_have_count(0, timeout=60000)
    expect(p.locator(".now small")).to_contain_text("+2키")
    expect(p.locator(".note")).to_have_text("D4")
    expect(p.locator(".speed small")).to_have_text("+2키")
    for width in [320, 360, 390, 412, 620, 834, 1280]:
        p.set_viewport_size({"width": width, "height": 812})
        assert p.evaluate("document.body.scrollWidth<=innerWidth"), width

    # Serve distinct tones for the two IDs so a swapped or ignored source is audible.
    p.set_viewport_size({"width": 390, "height": 844})
    videos = {"aqz-KE-bpKQ": "guide.wav", "ac7KhViaVqc": "piano.wav"}
    titles = {"aqz-KE-bpKQ": '원곡 "새벽" · Live 100% 🎤', "ac7KhViaVqc": "다른 영상 반주"}
    requests = []
    pending = []

    def youtube(route):
        video_id = route.request.headers["x-video-id"]
        if video_id.startswith("_"):
            pending.append(route)
            return
        requests.append(video_id)
        route.fulfill(
            path=d / videos[video_id],
            content_type="application/octet-stream",
            headers={"x-video-title": quote(titles[video_id])},
        )

    p.route("**/api/youtube", youtube)
    song = p.get_by_role("group", name="곡", exact=True)
    bed = p.get_by_role("group", name="별도 반주")
    # Hold both requests to verify that neither track blocks the other.
    button("곡 불러오기").click()
    song.get_by_text("YouTube").click()
    first = "https://youtu.be/_1234567890?si=abc"
    second = "https://youtu.be/_9876543210?si=def"
    p.get_by_label("곡 YouTube 주소").fill(first)
    p.get_by_label("피치 그래프에 원곡 영상 표시").uncheck()
    p.get_by_label("별도 반주 파일 사용").check()
    bed.get_by_text("YouTube").click()
    p.get_by_label("반주 YouTube 주소").fill(second)
    button("불러오기").click()
    expect(p.locator(".transfer")).to_have_count(2)
    expect(p.locator(".loading small")).to_contain_text(re.compile(r"00:0[1-9] 경과"))
    assert len(pending) == 2
    button("취소").click()
    expect(p.get_by_label("곡 YouTube 주소")).to_have_value(first)
    expect(p.get_by_label("반주 YouTube 주소")).to_have_value(second)
    for route in pending:
        route.abort()
    pending.clear()
    button("불러오기").click()
    expect(p.locator(".loading small")).to_contain_text(re.compile(r"00:0[1-9] 경과"))
    for route in pending:
        if route.request.headers["x-video-id"] == "_9876543210":
            route.fulfill(status=422, body="영상 확인 실패")
        else:
            route.fulfill(path=d / "guide.wav", content_type="application/octet-stream")
    expect(p.locator(".inline-message")).to_contain_text("반주 · 영상 확인 실패")
    expect(p.get_by_label("곡 YouTube 주소")).to_have_value(first)
    expect(p.get_by_label("반주 YouTube 주소")).to_have_value(second)
    title("닫기").click()
    for mode in ("solo", "split"):
        requests.clear()
        button("곡 불러오기").click()
        if mode == "solo":
            expect(p.get_by_label("곡 YouTube 주소")).to_have_value("")
            song.get_by_text("음악·영상 파일").click()
            song.locator("input[type=file]").set_input_files(d / "guide.wav")
        else:
            song.get_by_text("YouTube").click()
            p.get_by_label("곡 YouTube 주소").fill("https://youtu.be/aqz-KE-bpKQ")
        p.locator("#import-method").select_option(mode)
        if mode == "split":
            expect(separator).to_have_value("v1-Large")
            expect(p.locator("#import-effort")).to_have_value("high")
            separator.select_option("neri")
        expect(p.get_by_label("별도 반주 파일 사용")).to_be_checked()
        bed.get_by_text("음악·영상 파일").click()
        bed.locator("input[type=file]").set_input_files(d / "voice.wav")
        bed.get_by_text("YouTube").click()
        expect(button("불러오기")).to_be_disabled()
        url = p.get_by_label("반주 YouTube 주소")
        url.fill("https://example.com/watch?v=ac7KhViaVqc")
        expect(bed.get_by_role("alert")).to_be_visible()
        expect(button("불러오기")).to_be_disabled()
        url.fill("https://music.youtube.com/watch?v=ac7KhViaVqc")
        button("불러오기").click()
        expect(p.locator(".overlay")).to_have_count(0, timeout=180000)
        assert sorted(requests) == (["ac7KhViaVqc"] if mode == "solo" else sorted(videos))
        expected = "guide" if mode == "solo" else titles["aqz-KE-bpKQ"]
        expect(p.locator(".now strong")).to_have_text(expected)
        # Reopen the most recent import without fetching either video again.
        p.reload()
        button("곡 보관함").click()
        expect(p.locator(".saved-song strong").first).to_have_text(expected)
        p.locator(".saved-song").first.get_by_role("button", name="열기").click()
        expect(p.locator(".now small")).to_contain_text("보관됨")
        expect(p.locator(".now strong")).to_have_text(expected)
        assert sorted(requests) == (["ac7KhViaVqc"] if mode == "solo" else sorted(videos))
        title("트랙 믹서").click()
        expect(p.locator("dialog")).to_contain_text(titles["ac7KhViaVqc"])
        title("닫기").click()
        title("내보내기").click()
        with p.expect_download() as dl:
            p.locator("dialog .list-row").filter(has_text="반주").last.click()
        dl.value.save_as(d / "backing.wav")
        stale, piano, guide = levels(d / "backing.wav")
        assert piano > 0.09 and max(stale, guide) < 0.008
        title("닫기").click()
        print(mode, "YouTube backing", requests, piano)
    print("UI errors", errors)
    assert not errors
    b.close()
