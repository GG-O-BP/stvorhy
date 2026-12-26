"""Profile isolation, personal voice exemplars and reference/student alignment."""

from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import os, shutil, tempfile, wave, struct, math

expect.set_options(timeout=25000)
with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
    folder = Path(tmp)
    for freq in (220, 330):
        with wave.open(str(folder / f"{freq}.wav"), "wb") as f:
            f.setparams((1, 2, 44100, 0, "NONE", "PCM"))
            f.writeframes(
                b"".join(
                    struct.pack(
                        "<h", int(8000 * math.sin(2 * math.pi * i * freq / 44100))
                    )
                    for i in range(44100 * 4)
                )
            )
    browser = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--disable-gpu"],
    )
    page = browser.new_page(
        locale="ko-KR",
        viewport={"width": 390, "height": 840}, has_touch=True, is_mobile=True
    )
    page.goto(os.environ.get("STVORHY_URL", "http://127.0.0.1:1421"))
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    button = lambda n: page.get_by_role("button", name=n, exact=True)
    page.get_by_title("수강생 관리").click()
    page.locator("dialog input").fill("수강생 A")
    button("추가").click()
    for freq, mode in [(220, "solo"), (330, "student")]:
        button("곡 불러오기").click()
        page.locator("input[type=file]").first.set_input_files(folder / f"{freq}.wav")
        page.locator("#import-method").select_option(mode)
        button("불러오기").click()
        expect(page.locator(".overlay")).to_have_count(0, timeout=120000)
    page.get_by_role("tab", name="스펙트로그램-파형", exact=True).click()
    page.locator(".sonogram .spectrogram").first.tap(position={"x": 125, "y": 64})
    row = page.locator(".values tbody tr").first
    expect(row.locator("td").first).to_contain_text("220.")
    expect(row.locator("td").last).to_contain_text("330.")
    page.locator(".calibrate select").select_option("클린")
    button("현재 발성 추가").click()
    expect(page.locator(".tags")).to_contain_text("클린")
    page.locator(".summary button").click()
    page.locator("dialog textarea").fill("수강생 A 발성 관찰")
    button("저장").click()
    expect(page.locator("dialog")).to_contain_text("레슨 기록에 저장했습니다.")
    page.get_by_title("닫기").click()
    button("레슨 기록").click()
    expect(page.locator("article")).to_have_count(1)
    button("비교").click()
    expect(button("이전 녹음 듣기")).to_be_visible()
    expect(row.locator("td").first).to_contain_text("330.")
    button("가이드로 복귀").click()
    expect(row.locator("td").first).to_contain_text("220.")
    page.get_by_title("수강생 관리").click()
    page.locator("dialog .list-row").first.click()
    expect(page.locator(".tags")).to_be_empty()
    button("레슨 기록").click()
    expect(page.locator("article")).to_have_count(0)
    assert not errors, errors
    print("Profile isolation, reference, student, history, example and note OK")
    browser.close()
