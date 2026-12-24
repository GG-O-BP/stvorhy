"""Explicit reference clips, signal routing and actual worklet stereo with generated PCM."""
import re
from next_driver import demo,expect,signal
from next_lessons import local

with demo(390,844) as a:
    p,t=a.p,a.tool
    p.evaluate("localStorage['studio-v1']=JSON.stringify({latency:58})")
    p.reload()
    a.open("N125")
    t.get_by_label("현재 입력 경로",exact=True).select_option("usb")
    t.get_by_label("듣는 장치·이어폰 이름").fill("USB-1")
    t.get_by_label("장비에서 직접 모니터 중").check()
    a.textbutton("경로 변경 기록").click()
    expect(t).to_contain_text("이전 경로 · 참고만 58 ms")
    assert p.evaluate("JSON.parse(localStorage['studio-v1']).latency===0&&!JSON.parse(localStorage['studio-v1']).checked")
    a.textbutton('말소리 확인').click()
    a.textbutton('방금 확인한 소리').click()
    t.get_by_label('겹쳐 들리는 곳').select_option("1")
    a.button('관찰만 기록').click()
    assert local(p)['entries'][0]['text']=="듣는 동안만 두 번"
    a.open("N126")
    for name in ["A 무음·배경","B 기준 소리"]:
        a.textbutton('● 2.5 s · '+name).click()
        a.textbutton('▶ '+name).wait_for()
    t.get_by_label("새 기준 장소",exact=True).fill("booth")
    t.get_by_label("위치·거리 메모").fill("25 cm")
    a.textbutton("이 기기에 두 표본 저장").click()
    t.get_by_label('다음 녹음 조건에 이 장소 표시').check()
    assert local(p)['inputSetup']['room']
    a.shot('booth')
    a.open("N136")
    for name in ["A 무음·배경","B 발성"]:
        a.textbutton('● 2.5 s · '+name).click()
        a.textbutton('▶ '+name).wait_for()
    expect(t).to_contain_text(re.compile(r'2(19|20)\.\d Hz'))
    a.textbutton("▶ A ·").click()
    expect(t.locator('.tool-stop')).to_be_visible()
    a.shot("room-noise")
    a.textbutton("현재 표본 버리기").click()
    assert not a.takes()
    assert not any(v['tool']=="N136" for v in local(p)['entries'])
    print("N125 N126 N136 prior 58ms cleared, temporary mic checks, one explicitly saved paired reference, isolated 220Hz and no saved monitor audio OK",flush=True)
    a.practice()
    a.open("N141")
    t.get_by_label("외장 이펙트 이름").fill("doubler")
    t.get_by_label("화음·더블러 켜짐").check()
    t.get_by_label("원음이 들어오는 쪽").select_option('left')
    pair=a.folder/"channels.wav"
    signal(pair,(220,330),2)
    t.locator('input[type=file]').set_input_files(pair)
    expect(t).to_contain_text(re.compile(r'2(19|20)\.\d Hz'))
    t.get_by_label("원음이 들어오는 쪽").select_option('right')
    expect(t).to_contain_text(re.compile(r'3(29|30)\.\d Hz'))
    a.button("다음 녹음에 적용").click()
    p.evaluate("""async()=>{
        const ctx=new AudioContext()
        await ctx.resume()
        const merger=ctx.createChannelMerger(2)
        const out=ctx.createMediaStreamDestination()
        merger.connect(out)
        for (const [i,hz] of [220,330].entries()) {
          const x=ctx.createOscillator(),g=ctx.createGain();g.gain.value=.2;x.frequency.value=hz
          x.connect(g).connect(merger,0,i);x.start()
        }
        window.inputPair={ctx,merger,out}
        navigator.mediaDevices.getUserMedia=async opt=>out.stream.clone()
    }""")
    a.textbutton("이 입력으로 녹음").click()
    expect(p.locator(".record-btn.recording")).to_be_visible()
    expect(a.button("▶ 처리음만 듣기")).to_be_visible(timeout=19000)
    a.button("▶ 처리음만 듣기").click()
    a.shot('dry-wet')
    values=p.evaluate("""async()=>{
      const db=await new Promise(res=>{const q=indexedDB.open('stvorhy');q.onsuccess=()=>res(q.result)})
      const get=store=>new Promise(res=>{const q=db.transaction(store).objectStore(store).getAll();q.onsuccess=()=>res(q.result)})
      const take=(await get('index'))[0]
      const x=(await new Promise(res=>{const q=db.transaction('audio').objectStore('audio').get(take.id);q.onsuccess=()=>res(q.result)})).student
      db.close()
      const hz=s=>s.slice(44100,88200).filter((v,i,a)=>v>0&&a[i-1]<=0).length
      return {dry:hz(x.samples),wet:hz(x.effectReturn),same:x.samples.length===x.effectReturn.length,fx:take.conditions.input.effects,mixed:take.conditions.mixed}
    }""")
    assert values["same"] and abs(values["dry"]-330)<=2 and abs(values["wet"]-220)<=2,values
    assert values["fx"]["mode"]=="right" and not values["mixed"]
    t.get_by_label("원음이 들어오는 쪽").select_option("mix")
    a.button("다음 녹음에 적용").click()
    a.textbutton("이 입력으로 녹음").click()
    expect(p.locator(".record-btn.recording")).to_be_visible()
    expect(t).to_contain_text("개인 평가 보류",timeout=19000)
    rows=a.takes()
    assert len(rows)==2 and [x["match"] for x in rows if x["cond"]["mixed"]]==[None],rows
    print("N141 stereo file preview, live 330Hz dry, 220Hz listen-only, mixed channel assessment held OK",flush=True)
