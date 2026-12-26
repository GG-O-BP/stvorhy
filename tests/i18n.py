"""Three locales, the real transport, a synthetic microphone and a local build."""

import csv
import os
import re
import shutil

from coach_sections import expand
from playwright.sync_api import expect, sync_playwright

URL = os.getenv("STVORHY_URL", "http://127.0.0.1:1421")
LANGS = ["ko", "ja", "en"]
SUSTAINED = ["롱톤", "ロングトーン", "Sustained notes"]
SAVED = ["레슨 기록에 저장했습니다.", "レッスン履歴に保存しました。", "Saved to Lesson history."]


def change(page, lang):
    page.locator("header .settings").click()
    picker = page.locator("#ui-language")
    picker.select_option(lang)
    expect(picker).to_have_value(lang)
    if lang != "auto":
        expect(page.locator("html")).to_have_attribute("lang", lang)
    page.locator(".dialog-head button").last.click()


def open_page(browser, lang):
    p = browser.new_page(locale=lang, viewport={"width": 390, "height": 844},
                         permissions=["microphone"], service_workers="block")
    p.set_default_timeout(20000)
    p.goto(URL)
    p.locator(".settings").wait_for()
    return p


def exercise(browser, start):
    lang = LANGS[start]
    page = open_page(browser, lang + "-" + ["KR", "JP", "GB"][start])
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    expect(page.locator("html")).to_have_attribute("lang", lang)
    page.locator("header nav button").nth(1).click()
    page.locator(".drills button").nth(3).click()
    page.locator("dialog .primary").last.click()
    page.locator(".play").click()
    expect(page.locator(".now strong")).to_have_text(SUSTAINED[start])
    page.locator(".mix-controls button").nth(1).click()
    page.get_by_role("spinbutton").first.fill("0.25")
    page.get_by_role("spinbutton").last.fill("4.75")
    page.locator("dialog .primary").last.click()
    page.locator(".play").click()
    # Changing the locale must keep the original document, mic, loop and clock.
    page.evaluate("window.originalRecord = document.querySelector('.record-btn')")
    for number in [1, 2]:
        page.locator(".timeline input").press("Home")
        page.locator(".record-btn").click()
        stop = page.locator(".record-btn.recording")
        stop.wait_for()
        page.wait_for_timeout(350)
        before = page.locator(".timeline time").first.inner_text()
        dest = (start + number) % 3
        change(page, LANGS[dest])
        expect(page.locator(".now strong")).to_have_text(SUSTAINED[dest])
        assert stop.evaluate("button => button === window.originalRecord")
        expect(page.locator(".loopbar")).to_contain_text("00:04.75")
        page.wait_for_timeout(240)
        assert page.locator(".timeline time").first.inner_text() > before
        if number == 1:
            stop.click()
        stop.wait_for(state="hidden")
        expect(page.locator(".toast")).to_have_text(SAVED[dest])
        page.locator("header nav button").last.click()
        expect(page.locator("dialog .record")).to_have_count(number)
        expect(page.locator(".record strong").first).to_have_text(SUSTAINED[dest])
        page.keyboard.press("Escape")
    page.reload()
    expect(page.locator("html")).to_have_attribute("lang", LANGS[dest])
    page.locator("header nav button").last.click()
    expect(page.locator("dialog .record")).to_have_count(2)
    page.locator("dialog .record .active").first.click()
    expect(page.locator(".now strong")).to_have_text(SUSTAINED[dest])
    assert not errors, errors
    page.close()
    print(lang, "manual and automatic stop, two takes after reload, recall OK")


def check_content(page, lang):
    # Check visible UI, hidden option labels and accessible control names, but
    # exclude autonyms and the transcription exercise's Hangul reading.
    text, clipped = page.evaluate("""() => {
      const root=document.querySelector('dialog[open]')||document.querySelector('.studio')
      let copy=root.cloneNode(true)
      copy.querySelectorAll('[lang=ko],#ui-language').forEach(e=>e.remove())
      let text=copy.textContent
      for(const el of copy.querySelectorAll('*'))
        text+=['title','aria-label','placeholder','alt'].map(a=>el.getAttribute(a)||'').join(' ')
      const bad=[...root.querySelectorAll('button, h1, h2, h3, .coach-tabs, .dialog-body, header, footer')]
        .filter(e=>e.clientWidth && e.scrollWidth>e.clientWidth+2)
        .map(e=>[e.tagName,e.className,e.innerText.slice(0,35),e.scrollWidth-e.clientWidth])
      if (document.body.scrollWidth>innerWidth) bad.push('page')
      return [text,bad]
    }""")
    if lang != "ko":
        assert not re.findall("[가-힣]+", text), re.findall("[가-힣]+", text)[:12]
    assert not clipped, (lang, page.viewport_size, clipped)


def reports(page, lang):
    index = LANGS.index(lang)
    heading = ["시각 (초)", "時刻（秒）", "Time (s)"][index]
    goal = ["목표", "目標", "Goal"][index]
    for extension in ["CSV", "TXT"]:
        with page.expect_download() as result:
            page.locator("dialog button.list-row").filter(has_text=extension).click()
        download = result.value
        assert download.suggested_filename.endswith("." + extension.lower())
        lines = download.path().read_text(encoding="utf-8-sig").splitlines()
        if extension == "CSV":
            header, *rows = csv.reader(lines)
            assert header[0] == heading and len(header) == 18, header
            assert rows and all(len(row) == len(header) for row in rows)
            if lang != "ko":
                assert not re.search("[가-힣]", "".join(lines))
        else:
            assert lines[1].startswith(goal), lines[:2]


def surfaces(browser):
    page = open_page(browser, "en-US")
    page.locator("header nav button").nth(1).click()
    page.locator("dialog .list-row").first.click()
    page.evaluate("document.fonts.ready")
    for lang in LANGS:
        change(page, lang)
        for width, height in [(360, 740), (389, 844), (390, 844), (412, 915), (844, 390), (1380, 910)]:
            page.set_viewport_size(dict(width=width, height=height))
            for view in [1, 2, 0]:
                page.locator(".view-tabs button").nth(view).click()
                check_content(page, lang)
        page.set_viewport_size(dict(width=360, height=780))
        for selector in [".settings", ".help", ".profile", "header nav button:nth-child(2)",
                         "header nav button:nth-child(3)", "header nav button:nth-child(4)",
                         ".outputs button:first-child", ".outputs button:last-child",
                         "button.speed", ".summary button", "header nav button:first-child"]:
            page.locator(selector).first.click()
            if page.locator(".coach-tabs").count():
                for i in range(5):
                    page.locator(".coach-tabs > button").nth(i).click()
                    check_content(page, lang)
            else:
                check_content(page, lang)
            if selector == ".outputs button:last-child":
                reports(page, lang)
            page.keyboard.press("Escape")
    page.locator("header nav button").first.click()
    page.locator(".coach-hero").wait_for()
    expand(page, "Studio controls")
    page.locator(".coach-box").get_by_text("Large text and high contrast", exact=True).first.click()
    page.keyboard.press("Escape")
    expect(page.locator(".studio.large")).to_be_visible()
    for lang in LANGS:
        change(page, lang)
        for width, height in [(320, 640), (390, 844), (844, 390), (1380, 910)]:
            page.set_viewport_size(dict(width=width, height=height))
            for view in [1, 2, 0]:
                page.locator(".view-tabs button").nth(view).click()
                check_content(page, lang)
    page.close()
    print("All locales, layouts, menus, lesson tabs and CSV/TXT downloads OK")


def independence(browser):
    context = browser.new_context(locale="de-DE", service_workers="block")
    page = context.new_page()
    page.goto(URL)
    expect(page.locator("html")).to_have_attribute("lang", "ko")
    other = page.context.new_page()
    other.goto(URL)
    page.locator(".actions .primary").click()
    page.locator("#import-method").select_option("solo")
    page.locator("dialog input[type=checkbox]").last.check()
    picker = page.locator(".lyric-picker button")
    picker.nth(1).click()
    change(other, "ja")
    expect(page.locator("html")).to_have_attribute("lang", "ja")
    expect(picker.nth(1)).to_have_attribute("aria-pressed", "true")
    expect(page.locator("#import-method")).to_have_value("solo")
    page.keyboard.press("Escape")
    page.locator(".summary button").first.click()
    note = page.locator("dialog textarea")
    note.fill("가이드 · 私のメモ · my note")
    change(other, "en")
    expect(page.locator("html")).to_have_attribute("lang", "en")
    expect(note).to_be_focused()
    expect(note).to_have_value("가이드 · 私のメモ · my note")
    change(other, "auto")
    expect(page.locator("html")).to_have_attribute("lang", "ko")
    page.evaluate("""() => {Object.defineProperty(navigator,'languages',{value:['de','ja-JP','en']})
        window.dispatchEvent(new Event('languagechange'))}""")
    expect(page.locator("html")).to_have_attribute("lang", "ja")
    other.close()
    page.close()
    context.close()
    print("Preference, system changes, guide language, unsaved notes and focus OK")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
            args=["--use-fake-device-for-media-stream", "--mute-audio"],
        )
        independence(browser)
        for start in range(3):
            exercise(browser, start)
        surfaces(browser)
        browser.close()
