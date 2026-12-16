"""Two independent browsers. No captures, audio files, accounts or signaling server."""

import base64
import json
import os
import shutil
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

url = os.getenv("STVORHY_URL", "http://127.0.0.1:1421")
shots = os.getenv("STVORHY_SHOTS")
instrument = """
window.sent=[]; window.starts=[]; window.blockReplies=false;
const start=AudioBufferSourceNode.prototype.start;
AudioBufferSourceNode.prototype.start=function(when,...rest){
 if(when!=null && this.buffer?.duration<0.1)
 starts.push(performance.timeOrigin+performance.now()+1000*(when-this.context.currentTime));
 return start.call(this,when,...rest)
};
const send=RTCDataChannel.prototype.send;
RTCDataChannel.prototype.send=function(bytes){
 if(this.label!=='stvorhy-keys'||typeof bytes==='string')return send.call(this,bytes)
 const data=Uint8Array.from(bytes);
 sent.push([...data])
 if(data[0]===249&&blockReplies)return;
 // Delay the release of a note and the acceptance of a class independently.
 let lag=0;
 if(data.length===6&&!data[1]&&window.lateOff)lag=410;
 if(data[0]===253&&data.length===8)lag=window.acceptLag??200;
 const now=performance.now();
 const next=this.later=Math.max(this.later||0,now+lag);
 if(next>now)setTimeout(()=>{if(this.readyState==='open')send.call(this,data)},next-now)
 else send.call(this,data)
}
const inputs=window.ports=new Map(['Stage','Desk'].map(id=>[id,{id,name:id,close:async()=>{}}]));
Object.defineProperty(navigator,'requestMIDIAccess',{value:async()=>window.midi={inputs}});
window.note=(id,...data)=>ports.get(id).onmidimessage({data:Uint8Array.from(data),timeStamp:performance.now()});
"""


def btn(page, name):
    return page.get_by_role("button", name=name, exact=True)


def field(page, name):
    return page.locator("dialog").get_by_label(name, exact=True)


def shot(page, name, anchor):
    page.locator(anchor).first.evaluate('el=>el.scrollIntoView({block:"center"})')
    page.wait_for_timeout(260)
    assert page.locator("dialog").evaluate("el=>el.scrollWidth<=el.clientWidth+1")
    if shots:
        page.screenshot(path=Path(shots) / (name + ".png"))


def connect(a, z, legacy=False):
    btn(a, "초대 코드 만들기").click()
    for p, r in [(a, z), (z, a)]:
        code = field(p, "내 건반 코드").input_value()
        desc = json.loads(base64.b64decode(code[4:]))
        if legacy:
            if p == a:
                desc.pop("keyboard")
                code = code[:4] + base64.b64encode(json.dumps(desc).encode()).decode()
            else:
                assert "keyboard" not in desc
        else:
            assert desc.get("keyboard") == 2
        field(r, "상대 건반 코드").fill(code)
        btn(r, "코드 연결").click()
    for p in (a, z):
        expect(p.locator(".key-link")).to_contain_text(
            "기본 연결" if legacy else "왕복"
        )


with sync_playwright() as pw:
    errors = []

    def open_page(width, exe):
        browser = pw.chromium.launch(
            executable_path=shutil.which(exe)
            or shutil.which("google-chrome")
            or shutil.which("chromium"),
            args=["--use-fake-device-for-media-stream", "--mute-audio"],
        )
        p = browser.new_page(
            locale="ko-KR",
            viewport={"width": width, "height": 820}, service_workers="block"
        )
        p.set_default_timeout(9000)
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.add_init_script(instrument)
        p.goto(url)
        btn(p, "음형·청음").click()
        btn(p, "이 화면의 도구 찾기").click()
        p.locator(".coach-index").get_by_text("건반으로 음형 만들기").click()
        p.locator(".concert summary").click()
        field(p, "빠르기 (BPM)").fill("120")
        p.keyboard.press("Tab")
        return browser, p

    b, a = open_page(390, "chromium")
    c, z = open_page(1280, "google-chrome")
    connect(a, z)
    pattern = "!0 2:0.5 -:0.5 4 !7:1.5 4:0.5 2 0:2"
    field(z, "음형 이름").fill("PRIVATE")
    field(z, "모음 또는 가사").fill("PRIVATE")
    field(z, "음형").fill(pattern)
    original = field(a, "음형").input_value()
    btn(z, "현재 음형 보내기").click()
    expect(z.locator(".share-score")).to_contain_text("상대 기기에 도착")
    expect(a.locator(".received-score")).to_contain_text("8박")
    assert (
        field(a, "음형").input_value() == original
        and "PRIVATE" not in a.locator("dialog").inner_text()
    )
    assert a.locator(".coach-item").filter(has_text="받은 음형").count() == 0
    assert a.locator(".phrase-scroll svg").evaluate(
        "el => el.clientWidth>=300 && el.clientHeight>=110"
    ), "score collapsed"
    btn(a, "미리 듣기").click()
    a.wait_for_timeout(610)
    shot(a, "phrase-phone", ".received-score")
    field(z, "음형").fill("0 1 0")
    btn(z, "현재 음형 보내기").click()
    expect(a.locator(".received-score")).to_contain_text("다음 1개")
    expect(a.locator(".received-score")).to_contain_text("8박")
    btn(a, "미리 듣기 중지").click()
    btn(a, "내 음형에 적용").click()
    expect(field(a, "음형")).to_have_value(pattern)
    btn(a, "현재 음형 보내기").click()
    expect(z.locator(".received-score")).to_contain_text("8박")
    shot(z, "phrase-wide", ".received-score")
    a.set_viewport_size({"width": 320, "height": 760})
    shot(a, "phrase-small", ".received-score")
    a.set_viewport_size({"width": 390, "height": 820})
    # A delayed acceptance should still schedule the same first tick on both clocks.
    btn(a, "교대 연습 제안").click()
    btn(z, "수락하고 함께 시작").click()
    for p in (a, z):
        p.wait_for_function("starts.length>=4")
    delta = abs(a.evaluate("starts[0]") - z.evaluate("starts[0]"))
    assert delta < 80, delta
    print(
        "Simulated 200 ms acceptance delay, first scheduled tick difference (ms)",
        round(delta, 1),
        flush=True,
    )
    btn(z, "양쪽 재생 중지").click()
    expect(a.locator(".cue-stage")).to_contain_text("수업 연습 중지")
    z.evaluate("window.acceptLag=850")
    btn(a, "교대 연습 제안").click()
    btn(z, "수락하고 함께 시작").click()
    for p in (a, z):
        expect(p.locator(".cue-stage")).to_contain_text("수업 연습 중지")
    assert len(a.evaluate("starts")) == 4
    print("Expired acceptance rejected", flush=True)
    field(z, "88건반").select_option(label="자유 연주")
    btn(z, "MIDI 건반 연결").click()
    expect(btn(z, "MIDI 입력 2개 · 해제")).to_be_visible()
    btn(a, "연주 길이와 쉼 기록").click()
    z.evaluate(
        """async()=>{window.lateOff=true;note('Stage',144,64,90);await new Promise(ok=>setTimeout(ok,250));note('Stage',128,64,0)}"""
    )
    a.wait_for_timeout(580)
    btn(a, "연주를 음형에 적용").click()
    expect(field(a, "음형")).to_have_value("4:0.5")
    print("Additional 410 ms note-off delay preserved 0.5 beat", flush=True)
    z.evaluate("window.lateOff=false;note('Stage',144,60,85);window.blockReplies=true")
    expect(a.locator('.grand [data-note="60"]')).to_have_attribute(
        "data-playing", "true"
    )
    expect(a.locator(".key-link")).to_contain_text("확인 중")
    expect(a.locator('.grand [data-note="60"]')).to_have_attribute(
        "data-playing", "false"
    )
    z.evaluate("note('Stage',128,60,0);window.blockReplies=false")
    expect(a.locator(".key-link")).to_contain_text("왕복")
    btn(a, "시범 듣기 전달").click()
    expect(z.locator(".live-cues strong")).to_contain_text("상대 · 시범 듣기")
    btn(a, "MIDI 건반 연결").click()
    btn(a, "MIDI 설정").click()
    field(a, "입력 건반").select_option(value="Stage")
    field(a, "MIDI 채널").select_option(value="2")
    field(a, "페달 극성 반전").check()
    a.evaluate(
        "note('Desk',145,72,100);note('Stage',144,74,70);note('Stage',177,64,0);note('Stage',145,60,85);note('Stage',145,67,85);note('Stage',129,60,0)"
    )
    active = a.locator(".grand [data-playing=true]")
    expect(active).to_have_count(2)
    expect(a.locator(".key-voices")).to_contain_text("7반음")
    shot(a, "midi-route", ".key-voices")
    btn(z, "건반 연결 해제").click()
    expect(a.locator(".key-link")).to_contain_text("종료")
    expect(active).to_have_count(2)
    a.evaluate("note('Stage',177,64,127)")
    expect(active).to_have_count(1)
    a.evaluate("ports.delete('Stage');midi.onstatechange();note('Desk',145,72,100)")
    expect(active).to_have_count(0)
    expect(a.locator(".concert")).to_contain_text("선택한 건반이 분리")
    btn(a, "MIDI 입력 1개 · 해제").click()
    expect(btn(a, "초대 코드 만들기")).to_be_visible()
    shot(a, "key-retry", ".concert summary")
    btn(a, "교재로 저장").click()
    expect(btn(a, "교재에 저장됨")).to_be_disabled()
    expect(a.locator(".coach-item").filter(has_text="받은 음형")).to_have_count(1)
    btn(a, "받은 음형 닫고 다음 보기").click()
    expect(a.locator(".received-score")).to_contain_text("3박")
    connect(a, z)
    print(
        "Liveness, local sustain, port selection, unplug, post-disconnect save and new invitation OK",
        flush=True,
    )
    z.evaluate("window.blockReplies=true")
    expect(a.locator(".key-link")).to_contain_text("종료", timeout=13500)
    expect(btn(a, "초대 코드 만들기")).to_be_visible()
    expect(z.locator(".key-link")).to_contain_text("종료")
    z.evaluate("window.blockReplies=false")
    connect(z, a, legacy=True)
    z.evaluate("note('Stage',144,62,95)")
    expect(a.locator('.grand [data-note="62"]')).to_have_attribute(
        "data-playing", "true"
    )
    z.evaluate("note('Stage',128,62,0)")
    expect(a.locator('.grand [data-note="62"]')).to_have_attribute(
        "data-playing", "false"
    )
    assert btn(z, "현재 음형 보내기").count() == 0
    btn(z, "건반 연결 해제").click()
    a.reload()
    btn(a, "음형·청음").click()
    expect(a.locator(".coach-item").filter(has_text="받은 음형")).to_have_count(1)
    assert not errors, errors
    print(
        "Long interruption timeout, legacy messages and saved material after reload OK"
    )
    c.close()
    b.close()
