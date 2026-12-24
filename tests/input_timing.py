"""Synthetic speaker returns, route changes and two microphone inputs. No hardware requested."""

import os
import re
import shutil
import tempfile
from pathlib import Path

from coach_sections import expand
from playwright.sync_api import expect, sync_playwright

with tempfile.TemporaryDirectory() as td, sync_playwright() as pw:
    url = os.getenv("STVORHY_URL", "http://127.0.0.1:1421")
    shots = Path(os.getenv("STVORHY_SHOTS", td))
    b = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--mute-audio", "--use-fake-device-for-media-stream"],
    )
    p = b.new_page(locale="ko-KR", viewport={"width": 390, "height": 844}, service_workers="block")
    p.set_default_timeout(9500)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.add_init_script("""{
      window.devices = [{kind:'audioinput',deviceId:'first',label:'Mic A',groupId:'a'},
        {kind:'audiooutput',deviceId:'out',label:'Speaker',groupId:'out'}]
      navigator.mediaDevices.enumerateDevices=async()=>devices
      window.tracks=[]
      window.AudioContext=class extends AudioContext {
        constructor(opts){super(opts); window.engine=this}
        get outputLatency(){return 0}
        createMediaStreamSource(stream){
          if(window.duo) return super.createMediaStreamSource(stream)
          return this.returnPath=this.createGain()
        }
      }
      const link=AudioBufferSourceNode.prototype.connect
      AudioBufferSourceNode.prototype.connect=function(target,...args){
        if(this.buffer?.duration===4 && this.context.returnPath){
          for(const [lag,amount] of window.paths){
            const line=this.context.createDelay(), volume=this.context.createGain()
            line.delayTime.value=lag;volume.gain.value=amount
            link.call(this,line)
            line.connect(volume).connect(this.context.returnPath)
          }
        }
        return link.call(this,target,...args)
      }
      navigator.mediaDevices.getUserMedia=async(options)=>{
        const stream=(window.duo || engine.createMediaStreamDestination()).stream.clone()
        tracks.push(stream.getAudioTracks()[0])
        return stream
      }
      window.paths=[[.08,-.25],[.112,1]]
    }""")
    p.goto(url)

    def btn(title):
        return p.get_by_role("button", name=title, exact=True)

    def shot(name):
        p.wait_for_timeout(320)
        p.screenshot(path=shots / (name + ".png"))
        assert p.evaluate("""[...document.querySelectorAll('dialog,.sheet,.return-trace,.duo-monitor')]
           .every(e=>e.scrollWidth<=e.clientWidth+1)""")

    def prefs():
        return p.evaluate("JSON.parse(localStorage.getItem('studio-v1'))")

    btn("오늘").click()
    expand(p, "입력 점검")
    measure = btn("4초 지연 측정")
    adjust = btn("측정값 80 ms 적용")
    check = p.get_by_label(
        re.compile("메트로놈과 녹음 위치를 듣고|측정한 보정값으로 박자 판정 사용")
    )
    measure.click()
    trace = p.locator(".return-trace")
    # The four-second probe runs on the audio clock, which can lag wall time under load.
    expect(trace).to_be_visible(timeout=12000)
    print(trace.inner_text(), flush=True)
    expect(adjust).to_be_in_viewport()
    expect(trace.locator("i.late")).to_have_count(3)
    shot("timing")
    p.set_viewport_size({"width": 320, "height": 640})
    adjust.evaluate("el=>el.scrollIntoView({block:'center'})")
    shot("timing-narrow")
    p.set_viewport_size({"width": 390, "height": 844})
    adjust.click()
    expect(check).to_be_checked()
    assert prefs()["latency"] == 80
    p.evaluate("""devices.push({kind:'videoinput',deviceId:'newCamera'});
        navigator.mediaDevices.dispatchEvent(new Event('devicechange'))""")
    p.wait_for_timeout(180)
    expect(check).to_be_checked()
    p.evaluate("""devices[1].groupId='cable';
        navigator.mediaDevices.dispatchEvent(new Event('devicechange'))""")
    expect(check).not_to_be_checked()
    expect(trace).to_have_count(0)
    assert prefs()["latency"] == 0
    expect(p.get_by_text("오디오 연결이 바뀌어", exact=False).first).to_be_visible()
    check.check()
    p.evaluate("engine.dispatchEvent(new Event('sinkchange'))")
    expect(check).not_to_be_checked()
    check.check()
    p.evaluate("window.paths=[]")
    measure.click()
    expect(trace).to_contain_text("세 신호를 다 듣지 못했습니다",timeout=12000)
    expect(trace.get_by_role("button")).to_have_count(0)
    expect(check).not_to_be_checked()
    shot("timing-hold")
    p.evaluate("window.paths=[[.08,1]]")
    measure.click()
    p.wait_for_timeout(1250)
    p.evaluate("engine.dispatchEvent(new Event('sinkchange'))")
    expect(measure).to_be_visible()
    expect(trace).to_have_count(0)
    assert p.evaluate("tracks.length===3 && tracks.every(t=>t.readyState==='ended')")
    assert not errors, errors
    print(
        "Echo, recheck, camera change, audio port, sink and mid-sweep invalidation OK"
    )
    p.get_by_title("닫기", exact=True).click()
    p.evaluate("""async()=>{
        await engine.resume()
        window.duo=engine.createMediaStreamDestination()
        const merge=engine.createChannelMerger(2)
        merge.connect(duo)
        const a=engine.createOscillator(), b=engine.createOscillator()
        const source=engine.createGain(), second=engine.createGain(), copy=engine.createGain()
        source.gain.value=.4;second.gain.value=.3;copy.gain.value=0
        a.frequency.value=220;b.frequency.value=329.6276
        a.connect(source);source.connect(merge,0,0)
        b.connect(second);second.connect(merge,0,1)
        const echo=engine.createDelay()
        echo.delayTime.value=.008
        source.connect(echo);echo.connect(copy);copy.connect(merge,0,1)
        a.start();b.start()
        window.sameVoice=()=>{second.gain.value=0;copy.gain.value=-.2}
        window.commonNoise=()=>{
          const noise=engine.createBuffer(1,engine.sampleRate,engine.sampleRate)
          let seed=7
          const samples=noise.getChannelData(0)
          for(let i=0;i<samples.length;i++){
            seed=seed*16807%2147483647
            samples[i]=(seed/2147483647-.5)*.8
          }
          const s=engine.createBufferSource();s.loop=true;s.buffer=noise
          s.connect(source);s.start();a.stop()
        }
    }""")
    btn("음형·청음").click()
    expand(p, "두 사람의 실시간 화음")
    btn("저장 없이 두 성부 듣기").click()
    monitor = p.locator(".duo-monitor")
    delta = monitor.locator(".duo-delta")
    expect(delta).to_contain_text("7.00 반음")
    p.wait_for_timeout(1800)
    await_render = """() => document.querySelector('.duo-monitor').scrollIntoView({block:'center'})"""
    p.evaluate(await_render)
    shot("duo")
    p.evaluate("sameVoice()")
    expect(delta).to_contain_text("간격 보류")
    expect(delta).not_to_contain_text("ct")
    p.wait_for_timeout(750)
    shot("copy")
    p.set_viewport_size({"width": 320, "height": 640})
    shot("copy-narrow")
    assert p.locator(".duo-head").evaluate(
        "e=>e.getBoundingClientRect().top>=document.querySelector('.coach-tabs').getBoundingClientRect().bottom"
    )
    p.set_viewport_size({"width": 390, "height": 844})
    monitor.get_by_text("분리 점검", exact=True).click()
    expect(monitor).to_contain_text("입력 1이 14 dB 큼")
    shot("separation")
    btn("성부 2만 노래").click()
    expect(monitor).to_contain_text("입력 2가 14 dB 작음")
    monitor.get_by_text("시차 점검", exact=True).click()
    p.wait_for_timeout(500)
    expect(monitor).to_contain_text("0회 감지")
    p.evaluate("commonNoise()")
    expect(monitor).to_contain_text("8.0 ms 늦음")
    expect(monitor).to_contain_text("시차 변화 0 ms", timeout=11000)
    shot("lag")
    p.set_viewport_size({"width": 1380, "height": 910})
    p.evaluate(await_render)
    shot("lag-wide")
    p.set_viewport_size({"width": 844, "height": 390})
    stop = btn("화음 측정 중지")
    shot("duo-wide-short")
    assert stop.evaluate(
        "e=>e.getBoundingClientRect().top>=document.querySelector('.coach-tabs').getBoundingClientRect().bottom && e.getBoundingClientRect().bottom<innerHeight"
    )
    stop.focus()
    p.keyboard.press("Enter")
    expect(btn("저장 없이 두 성부 듣기")).to_be_visible()
    assert p.evaluate("tracks.every(t=>t.readyState==='ended')")
    p.get_by_title("닫기", exact=True).click()
    p.set_viewport_size({"width": 390, "height": 844})
    p.evaluate("""() => {
       const s=JSON.parse(localStorage.getItem('studio-v1'))
       localStorage.setItem('studio-v1',JSON.stringify({...s,latency:83,checked:true}))
    }""")
    p.reload()
    btn("오늘").click()
    expand(p, "입력 점검")
    expect(check).not_to_be_checked()
    expect(p.get_by_text("저장한 보정값입니다.", exact=False)).to_be_visible()
    btn("입력과 지연 조정").click()
    mic = p.get_by_role("dialog").get_by_role("combobox", name=re.compile("^마이크"))
    expect(mic.locator("option", has_text="Mic A")).to_have_count(1)
    mic.select_option(value="first")
    assert prefs()["latency"] == 0
    p.evaluate(
        """devices.shift(); navigator.mediaDevices.dispatchEvent(new Event('devicechange'))"""
    )
    expect(mic.locator("option", has_text="연결되지 않은 마이크")).to_have_count(1)
    assert not errors, errors
    print(
        "Two parts, same delayed inverted signal, channel level difference, ambiguous and unique lags OK"
    )
    b.close()
