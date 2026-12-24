"""Play the eight readings and filmed diction lesson, record and test drone practice."""

import os
import shutil
import tempfile
from pathlib import Path

from coach_sections import expand
from playwright.sync_api import expect, sync_playwright

with tempfile.TemporaryDirectory() as td, sync_playwright() as pw:
    b = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--mute-audio", "--use-fake-device-for-media-stream"],
    )
    shots = Path(os.getenv("STVORHY_SHOTS", td))
    p = b.new_page(
        locale="ko-KR",
        viewport=dict(width=390, height=844),
        permissions=["microphone"],
        service_workers="block",
    )
    p.set_default_timeout(10000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.goto(os.getenv("STVORHY_URL", "http://127.0.0.1:1421"))

    def btn(n):
        return p.get_by_role("button", name=n, exact=True)

    def field(n):
        return p.get_by_label(n, exact=True)

    def summary(n):
        p.locator("summary").filter(has_text=n).click()

    btn("구간·반복").click()
    stage = p.locator(".coach-box").filter(has_text="원문과 낭독")
    expand(p, "원문과 낭독")
    languages = field("낭독 언어").locator("option").all_text_contents()
    assert len(languages) == 7 and "일본어" in languages and "한국어" not in languages, languages
    for i in range(len(languages)):
        field("낭독 언어").select_option(index=i)
        btn("느린 재생 · 0.68×").click()
        p.wait_for_function(
            "document.querySelector('.reading-text+audio')?.currentTime>.04"
        )
        assert stage.locator("audio").evaluate(
            "e=>e.playbackRate===.68 && e.duration>=3"
        )
        btn("원속도 낭독").click()
        assert stage.locator("audio").evaluate("e=>e.playbackRate===1")
    stage.locator(".reading-text").evaluate("e=>e.scrollIntoView({block:'center'})")
    p.screenshot(path=shots / "reading.png")
    field("낭독 언어").select_option(label="이탈리아어")
    summary("성악가의 말과 노래")
    vid = stage.locator("video")
    expect(vid).to_be_visible()
    btn("수업 영상 재생").click()
    p.wait_for_function(
        "document.querySelector('.workshop-film video').currentTime>261.3"
    )
    vid.evaluate("e=>e.currentTime=266.9")
    p.wait_for_function("document.querySelector('.workshop-film video').paused")
    assert vid.evaluate("e=>267<=e.currentTime<=267.5")
    field("시범 대목").select_option(label="첫 모음을 노래할 때")
    btn("수업 영상 재생").click()
    p.wait_for_function(
        "document.querySelector('.workshop-film video').currentTime>267.2"
    )
    summary("성악가의 말과 노래")
    expect(vid).to_have_count(0)
    summary("이 곡에 강사 낭독")
    field("직접 읽은 방식").select_option(label="천천히 또박또박")
    stage.locator("input[type=file]").set_input_files(Path("public/readings/it_it.wav"))
    expect(stage.get_by_text("it_it.wav · 천천히 또박또박", exact=True)).to_be_visible()
    field("비교할 낭독").select_option(index=0)
    btn("낭독 열기").click()
    expect(p.locator(".now strong")).to_contain_text("이탈리아어", timeout=45000)
    btn("구간·반복").click()
    expand(p, "가사·발음과 프레이징")
    assert "ap" in field("국제음성기호 (IPA)").input_value()
    assert "물살" in field("뜻").input_value()
    btn("닫기").click()
    print(
        "Eight examples, normal and slow, local coach attachment and annotated listening OK",
        flush=True,
    )
    btn("음형·청음").click()
    expand(p, "청음과 따라 부르기")
    field("문제").select_option(label="화성 간격")
    btn("새 문제 듣기").click()
    btn("12반음").click()
    expand(p, "탄푸라와 스와라")
    field("음악 전통과 음계").select_option(index=1)
    field("연습 단계").select_option(index=1)
    for n, v in [("주기 속도 (BPM)", "164"), ("주기 수", "1")]:
        field(n).fill(v)
        p.keyboard.press("Tab")
    btn("탄푸라와 녹음").click()
    expect(p.locator(".coach-tabs")).to_be_visible(timeout=14000)
    items = p.evaluate(
        """async()=>{const db=await new Promise(ok=>{const r=indexedDB.open('stvorhy');r.onsuccess=()=>ok(r.result)});const q=db.transaction('index').objectStore('index').getAll();return new Promise(ok=>q.onsuccess=()=>ok(q.result))}"""
    )
    assert (
        len(items) == 1 and items[0]["match"] == None and "모하남" in items[0]["title"]
    ), items
    print("Drone saved ungraded", items[0]["conditions"]["intent"])
    assert not errors, errors
    b.close()
