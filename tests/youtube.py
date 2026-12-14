"""Live acceptance with a public YouTube ID supplied as an argument."""

from playwright.sync_api import sync_playwright, expect
import os, sys, shutil

with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--disable-gpu"],
    )
    page = browser.new_page()
    page.goto(os.environ.get("STVORHY_URL", "http://127.0.0.1:1421"))
    page.get_by_role("button", name="곡 불러오기").click()
    page.get_by_role("button", name="YouTube").click()
    page.locator("dialog input[type=url]").fill("https://youtu.be/" + sys.argv[1])
    page.locator("dialog button.primary").click()
    for i in range(200):
        page.wait_for_timeout(2000)
        if not page.locator(".loading").count():
            break
        if i % 5 == 0:
            print(
                page.locator(".loading").inner_text().splitlines()[0],
                page.locator(".loading progress").get_attribute("value"),
                flush=True,
            )
    print(
        page.locator(".now").inner_text(),
        page.locator(".timeline").inner_text(),
        page.locator(".toast").all_inner_texts(),
    )
    expect(page.locator(".now strong")).to_have_text("YouTube 보컬")
    page.get_by_title("재생", exact=True).click()
    page.wait_for_timeout(800)
    assert float(page.locator(".timeline input").input_value()) > 0
    page.get_by_title("일시 정지", exact=True).click()
    page.get_by_role("button", name="전문가", exact=True).click()
    expect(page.locator(".auditions")).to_contain_text("분리 전 듣기")
    print("YouTube loaded, split, analyzed, played")
    browser.close()
