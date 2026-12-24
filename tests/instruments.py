"""Virtual MIDI and two independent microphone streams, including an interrupted device."""

import os
import shutil

from coach_sections import expand
from playwright.sync_api import expect, sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--mute-audio"],
    )
    p = browser.new_page(
        locale="ko-KR",
        viewport={"width": 390, "height": 844}, service_workers="block"
    )
    p.set_default_timeout(12000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.add_init_script("""{
    const keyboard=window.port={id:'portable',onmidimessage:null,closed:0,
      async close(){this.closed++;return this}
    };
    Object.defineProperty(navigator,'requestMIDIAccess',{value:async options=>{
      if(options.sysex!==false)throw Error('expected a basic MIDI connection');
      return window.access={inputs:new Map([['portable',keyboard]])}
    }});
    window.tracks=[];
    const devices=['first','second'].map((deviceId,i)=>({deviceId,label:'Input '+i,kind:'audioinput'}));
    navigator.mediaDevices.enumerateDevices=async()=>devices;
    navigator.mediaDevices.getUserMedia=async({audio})=>{
      const id=audio.deviceId.exact;
      if(id==='second'&&window.failSecond)throw new DOMException('Unavailable','NotAllowedError');
      const ctx=(window.toneCtx??=new AudioContext());
      await ctx.resume();
      const out=ctx.createMediaStreamDestination();
      const o=ctx.createOscillator();
      o.frequency.value=id==='first'?220:440;
      o.connect(out);o.start();
      const t=out.stream.getAudioTracks()[0];
      t.getSettings=()=>({channelCount:1,deviceId:id,groupId:window.shared?'loopback':id});
      tracks.push(t);
      return out.stream
    };
    }""")
    p.goto(os.getenv("STVORHY_URL", "http://127.0.0.1:1421"))

    def btn(n):
        return p.get_by_role("button", name=n, exact=True)

    def field(n):
        return p.locator("dialog").get_by_label(n, exact=True)

    btn("음형·청음").click()
    expand(p, "건반으로 음형 만들기")
    btn("MIDI 건반 연결").click()
    expect(btn("MIDI 입력 1개 · 해제")).to_be_visible()
    field("88건반").select_option(label="자유 연주")

    def midi(status, n, v):
        p.evaluate(
            "data=>port.onmidimessage({data:Uint8Array.from(data)})", [status, n, v]
        )

    key = p.locator(".grand button[data-playing=true]")
    midi(144, 60, 40)
    midi(146, 67, 100)
    expect(key).to_have_count(2)
    expect(p.locator(".key-voices")).to_contain_text("7반음")
    midi(176, 64, 127)
    midi(144, 60, 0)
    expect(p.locator(".key-voices")).to_contain_text("페달 밟음")
    expect(key).to_have_count(2)
    midi(176, 64, 0)
    expect(p.locator(".key-voices")).to_contain_text("페달 뗌")
    expect(key).to_have_attribute("aria-label", "G4 건반")
    midi(130, 67, 5)
    expect(key).to_have_count(0)
    midi(144, 60, 90)
    expect(key).to_have_count(1)
    p.evaluate("access.inputs.clear(); access.onstatechange()")
    expect(key).to_have_count(0)
    assert p.evaluate("port.onmidimessage===null&&port.closed===1")
    p.evaluate("access.inputs.set('portable',port); access.onstatechange()")
    midi(144, 64, 90)
    expect(key).to_have_count(1)
    btn("MIDI 입력 1개 · 해제").click()
    expect(key).to_have_count(0)
    assert p.evaluate("port.onmidimessage===null&&port.closed===2")
    expand(p, "두 사람의 실시간 화음")
    field("동시 입력").select_option(label="두 장치")
    field("입력 1").select_option(value="first")
    field("입력 2").select_option(value="first")
    begin = btn("저장 없이 두 성부 듣기")
    expect(begin).to_be_disabled()
    field("입력 2").select_option(value="second")
    p.evaluate("window.shared=true")
    begin.click()
    expect(p.get_by_text("같은 입력입니다.", exact=False)).to_be_visible()
    assert p.evaluate("tracks.length===2 && tracks.every(t=>t.readyState==='ended')")
    p.evaluate("window.shared=false;window.failSecond=true")
    begin.click()
    expect(p.get_by_text("두 채널을 열지 못했습니다.", exact=False)).to_be_visible()
    assert p.evaluate("tracks.length===3 && tracks.every(t=>t.readyState==='ended')")
    p.evaluate("window.failSecond=false")
    begin.click()
    expect(p.locator(".duo-values")).to_contain_text("A4")
    expect(p.locator(".duo-values")).to_contain_text("A3")
    p.evaluate("tracks.at(-1).dispatchEvent(new Event('ended'))")
    expect(begin).to_be_visible()
    assert p.evaluate("tracks.length===5 && tracks.every(t=>t.readyState==='ended')")
    assert not errors, errors
    print(
        "MIDI chord/release, duplicate groups, denied second input, two separate pitches and track shutdown OK"
    )
    browser.close()
