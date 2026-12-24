"""Monitor-only PCM cannot be replayed, promoted to a take or retained after cancellation."""
from next_driver import demo,expect
from next_lessons import local
import re
def keys(p):
    return p.evaluate("""async()=>{
     const db=await new Promise(res=>{const q=indexedDB.open("stvorhy");q.onsuccess=()=>res(q.result)})
     const q=db.transaction("audio").objectStore("audio").getAllKeys()
     const keys=await new Promise(res=>q.onsuccess=()=>res(q.result))
     db.close()
     return keys
    }""")
with demo() as a:
    p,t=a.p,a.tool
    a.open('N132')
    def freeze(ms):
        a.button('모니터 시작').click()
        a.button('피치 되감기').wait_for()
        p.wait_for_timeout(ms)
        a.button('피치 되감기').click()
        a.button('멈추고 연습할 음형 고르기 →').click()
        expect(t).to_contain_text("모니터 종료")
        expect(t).to_contain_text("A3")
        a.field("음형 시작 (초)",.13)
        a.field("음형 끝 (초)",1.2)
        a.button("▶ 합성 기준음").click()
        expect(t.locator(".tool-stop")).to_be_visible()
        assert not keys(p)
    freeze(14500)
    a.shot("monitor-copy")
    a.button("취소하고 음형 지우기").click()
    a.open("N132")
    expect(t).not_to_contain_text("모니터 종료")
    assert not a.takes()
    freeze(2200)
    a.textbutton("이 음형으로 새로 녹음").click()
    expect(p.locator(".record-btn.recording")).to_be_visible()
    expect(t).to_contain_text('새로 녹음한 내 소리',timeout=16000)
    take=a.takes()
    assert len(take)==1 and take[0]["source"].startswith("monitor-pattern/") and len(keys(p))==1,take
    a.button("모니터 시작").click()
    a.button("피치 되감기").wait_for()
    p.wait_for_timeout(640)
    a.button('모니터 중지').click()
    a.open("N132")
    a.button("▶ 새로 녹음한 내 소리").click()
    expect(t.locator(".tool-stop")).to_be_visible()
    assert take==a.takes()
    print("N132 14.5s rolling monitor, review/cancel, no stored PCM, synth pattern and one new take. Previous take preserved OK",flush=True)
with demo() as a:
    p,t=a.p,a.tool
    for i in range(2):
        if i:
            p.evaluate("""()=>{
              const prior=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
              navigator.mediaDevices.getUserMedia=async cfg=>{
               const stream=await prior(cfg)
               const track=stream.getAudioTracks()[0],settings=track.getSettings()
               track.getSettings=()=>({...settings,autoGainControl:true})
               return stream
              }
            }""")
        a.open('N135')
        a.field('최대 크기',-5 if not i else -34)
        a.button('두 조건 모니터 시작').click()
        live=p.locator('.zone-live')
        expect(live).to_contain_text('유지 중')
        p.wait_for_timeout(1600)
        assert float(live.locator('b').inner_text().split()[0])>1
        a.shot('zone'+str(i))
        live.locator("button").click()
        expect(t).to_contain_text('자동 게인 · 높이만' if i else '둘 다 맞은 시간')
        expect(t).to_contain_text("가장 길게 유지")
        assert not keys(p)
        a.button("시간만 기록").click()
        row=local(p)['entries'][0]
        assert row['tool']=='N135' and row['values'][0]>1 and row['tag']==('pitch' if i else 'both'),row
        assert not a.takes()
    print("N135 pitch and level together and AGC fallback, no audio kept OK")
