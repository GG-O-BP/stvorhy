"""Reopen guide, backing and timed Hangul after a full browser restart."""

import math
import os
import shutil
import struct
import tempfile
import wave
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def tone(path, hz):
    with wave.open(str(path), "wb") as audio:
        audio.setparams((1, 2, 44100, 0, "NONE", "PCM"))
        audio.writeframes(
            b"".join(
                struct.pack("<h", int(9500 * math.sin(i * 2 * math.pi * hz / 44100)))
                for i in range(44100 * 4)
            )
        )


def launch(pw, directory, width):
    browser = pw.chromium.launch_persistent_context(
        directory / "profile",
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--disable-gpu"],
        viewport={"width": width, "height": 844},
        has_touch=width < 600,
        is_mobile=width < 600,
    )
    p = browser.pages[0]
    p.on("pageerror", lambda error: errors.append(str(error)))
    p.goto(os.environ.get("STVORHY_URL", "http://127.0.0.1:1421"))
    return browser, p


def button(name):
    return page.get_by_role("button", name=name, exact=True)


def close():
    page.get_by_title("닫기", exact=True).click()


def load(mode, filename, bed=None):
    button("곡 불러오기").click()
    page.locator("dialog select").select_option(mode)
    inputs = page.locator("dialog input[type=file]")
    inputs.first.set_input_files(folder / filename)
    if bed:
        page.get_by_text("별도 반주 파일 사용").click()
        inputs.last.set_input_files(folder / bed)
    button("불러오기").click()
    expect(page.locator(".overlay")).to_have_count(0, timeout=120000)


def waves():
    page.get_by_title("내보내기").click()
    files = []
    for track in ["가이드 보컬", "반주"]:
        with page.expect_download() as download:
            page.locator("dialog button.list-row").filter(has_text=track).last.click()
        files.append(download.value.path().read_bytes())
    close()
    return files


expect.set_options(timeout=30000)
with sync_playwright() as pw:
    for width in (1280, 390):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            errors = []
            for filename, hz in [
                ("guide.wav", 330),
                ("bed.wav", 107),
                ("new.wav", 160),
            ]:
                tone(folder / filename, hz)
            browser, page = launch(pw, folder, width)
            load("solo", "guide.wav", "bed.wav")
            expect(page.locator(".now small")).to_contain_text("보관됨")
            button("한글 발음 추가").click()
            page.locator("dialog button").filter(has_text="에 추가").click()
            page.get_by_label("1번 발음", exact=True).fill("아리가토")
            page.get_by_label("1번 시작 시간(초)").fill("0.60")
            button("발음 적용").click()
            expect(page.locator(".now small")).to_contain_text("보관됨")
            original = waves()
            load("bed", "new.wav")
            guide, backing = waves()
            assert guide == original[0] and backing != original[1]
            page.get_by_title("트랙 믹서").click()
            page.locator("dialog input[type=number]").fill("0.18")
            page.locator("dialog input[type=range]").first.fill("0.45")
            button("완료").click()
            button("곡 보관함").click()
            expect(page.locator(".saved-song")).to_have_count(1)
            button("이름 변경").click()
            page.get_by_label("곡 이름", exact=True).fill("다시 부를 곡")
            button("이름 저장").click()
            expect(page.locator(".saved-song strong")).to_have_text("다시 부를 곡")
            close()
            page.get_by_title("속도와 키").click()
            page.locator("dialog input").first.fill("0.75")
            page.locator("dialog input").last.fill("2")
            button("적용하기").click()
            expect(page.locator(".overlay")).to_have_count(0)
            adjusted = waves()
            assert adjusted[0] != guide and adjusted[1] != backing
            button("레슨 기록").click()
            expect(page.locator("article.record")).to_have_count(0)
            browser.close()
            for f in folder.glob("*.wav"):
                f.unlink()

            browser, page = launch(pw, folder, width)
            workers = []
            page.on(
                "worker", lambda worker, workers=workers: workers.append(worker.url)
            )
            button("곡 보관함").click()
            saved = page.locator(".saved-song")
            expect(saved).to_have_count(1)
            expect(saved).to_contain_text("가이드 · 반주 · 한글 발음")
            button("열기").click()
            expect(page.locator(".now strong")).to_have_text("다시 부를 곡")
            expect(page.locator(".phrase")).to_have_text("아리가토")
            assert not workers, workers
            assert waves() == adjusted
            page.get_by_title("트랙 믹서").click()
            expect(page.locator("dialog input[type=number]")).to_have_value("0.24")
            expect(page.locator("dialog input[type=range]").first).to_have_value("0.45")
            expect(page.locator("dialog")).to_contain_text("new.wav")
            close()
            button("발음 편집").click()
            expect(page.get_by_label("1번 시작 시간(초)")).to_have_value("0.80")
            close()
            page.get_by_title("속도와 키").click()
            button("초기화").click()
            button("적용하기").click()
            expect(page.locator(".overlay")).to_have_count(0)
            assert waves() == [guide, backing]
            page.get_by_title("수강생 관리").click()
            page.locator("dialog input").fill("다른 수강생")
            button("추가").click()
            button("곡 보관함").click()
            expect(page.get_by_text("아직 저장한 곡이 없어요")).to_be_visible()
            close()
            page.get_by_title("수강생 관리").click()
            page.locator("dialog .list-row").first.click()
            button("곡 보관함").click()
            button("열기").click()
            expect(page.locator(".phrase")).to_have_text("아리가토")
            button("곡 보관함").click()
            page.get_by_title("곡 삭제").click()
            button("삭제 확인").click()
            expect(page.get_by_text("아직 저장한 곡이 없어요")).to_be_visible()
            close()
            # Simulate quota exhaustion after the audio write but before the
            # list entry is written. Neither record may survive the abort.
            page.evaluate("""() => {
                const put = IDBObjectStore.prototype.put
                IDBObjectStore.prototype.put = function(...args) {
                  if (this.name === 'songs') {
                    IDBObjectStore.prototype.put = put
                    throw new DOMException('Quota', 'QuotaExceededError')
                  }
                  return put.apply(this, args)
                }
            }""")
            tone(folder / "extra.wav", 120)
            load("bed", "extra.wav")
            expect(page.locator(".now small")).to_contain_text("저장 실패")
            expect(page.locator(".phrase")).to_have_text("아리가토")
            counts = """async () => {
                const db = await new Promise((resolve,reject) => {
                  const req = indexedDB.open('stvorhy-library')
                  req.onsuccess = () => resolve(req.result)
                  req.onerror = () => reject(req.error)
                })
                const tx = db.transaction(['songs','tracks'])
                const results = ['songs','tracks'].map(store => tx.objectStore(store).count())
                db.close()
                await new Promise(resolve => tx.oncomplete = resolve)
                return results.map(r => r.result)
            }"""
            assert page.evaluate(counts) == [0, 0]
            button("곡 보관함").click()
            button("현재 곡 다시 저장").click()
            expect(saved).to_have_count(1)
            assert page.evaluate(counts) == [1, 1]
            browser.close()
            assert not errors, errors
            print(
                width,
                "px restart, exact WAVs, lyrics, mix, tempo, profiles, deletion and quota retry OK",
                flush=True,
            )
