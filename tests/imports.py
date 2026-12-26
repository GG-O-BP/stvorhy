"""Phone-scale media acceptance. Pass a WAV song and a 440 Hz MP4. No real mic."""

import math
import os
import shutil
import struct
import sys
import tempfile
import wave
from pathlib import Path

from coach_sections import expand
from native_separation import native_separation
from playwright.sync_api import expect, sync_playwright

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
        locale="ko-KR",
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
    native_separation(p)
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
            button("음형·청음").click()
            expand(p, "전문 가수 시범실")
            button("B　메사 디 보체").click()
            p.wait_for_function("document.querySelector('dialog audio')?.currentTime>0.04")
            button("일시정지").click()
            title("닫기").click()
            print("Offline VocalSet playback OK")
        else:
            title("닫기").click()

    def load(file, mode):
        button("곡 불러오기").click()
        p.locator("input[type=file]").first.set_input_files(file)
        p.locator("#import-method").select_option(mode)
        button("불러오기").click()
        stage = p.locator(".loading h2")
        expect(stage).to_contain_text("MF-TFA B" if mode=="split" else "SwiftF0")
        if mode == "split":
            expect(stage).to_contain_text("Neri Ultra v5", timeout=180000)
        expect(p.locator(".overlay")).to_have_count(0, timeout=240000)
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
    # The guide must still follow the pre-separation timeline after reopening
    # offline and transposing. No pitch should be filled from the vocal stem.
    def verify_pitch(tempo, key):
        assert p.evaluate("""async ([tempo, key]) => {
            const db = await new Promise((resolve, reject) => {
                const request = indexedDB.open('stvorhy-library')
                request.onsuccess = () => resolve(request.result)
                request.onerror = () => reject(request.error)
            })
            const rows = db.transaction('tracks').objectStore('tracks').getAll()
            db.close()
            await new Promise((resolve, reject) => {
                rows.onsuccess = resolve
                rows.onerror = reject
            })
            const guide = rows.result.find(r => r.backing && r.guide?.pitch?.solo === false)?.guide
            window.sourcePitch ??= guide.pitch
            const original = window.sourcePitch
            const unchanged = ['hz', 'confidence'].every(field =>
                original[field].length === guide.pitch[field].length &&
                original[field].every((value, i) => value === guide.pitch[field][i]))
            return unchanged && original.hz.some(hz => hz > 0) && guide.frames.length > 0 &&
                guide.frames.every(frame => {
                    const i = Math.round(frame.t * tempo * 100)
                    return Math.abs(frame.hz - (original.hz[i] ?? 0) * 2 ** (key/12)) < 0.001 &&
                           frame.confidence === (original.confidence[i] ?? 0)
                })
        }""", [tempo, key])

    verify_pitch(1, 0)
    for tempo, key in [(0.75, 2), (1.5, -3), (1, 5), (1, 0)]:
        title("속도와 키").click()
        p.locator("dialog input").first.fill(str(tempo))
        p.locator("dialog input").last.fill(str(key))
        button("적용하기").click()
        expect(p.locator(".overlay")).to_have_count(0)
        expect(p.locator(".speed small")).to_have_text(f"{key:+}키" if key else "원키")
        verify_pitch(tempo, key)
    print("Saved source pitch, key/tempo and reset OK")
    title("녹음 시작").click()
    expect(p.locator(".note")).to_have_text("A4")
    p.wait_for_timeout(1800)
    p.get_by_role("tab", name="스펙트로그램-파형", exact=True).click()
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
