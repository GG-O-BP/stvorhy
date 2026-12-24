"""Recover a real interrupted worklet session without promoting any piece to a take."""
from next_driver import demo,expect

parts = """async(remove=false)=>{
 const db=await new Promise(res=>{const q=indexedDB.open('stvorhy');q.onsuccess=()=>res(q.result)})
 const result=q=>new Promise((resolve,reject)=>{q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)})
 const keys=(await result(db.transaction('audio').objectStore('audio').getAllKeys()))
  .filter(x=>String(x).includes('/recover/'))
 const items=keys.filter(k=>!k.endsWith('timing')).sort((a,b)=>Number(a.split('/').pop())-Number(b.split('/').pop()))
 if(remove&&items.length>=3) await result(db.transaction('audio','readwrite').objectStore('audio').delete(items[1]))
 db.close()
 return {size:items.length,timing:keys.some(k=>k.endsWith('timing')),offsets:items.map(k=>Number(k.split('/').pop())/44100)}
}"""

with demo() as a:
    p,t=a.p,a.tool
    a.practice()
    a.button('● 소절 녹음').click()
    expect(p.locator('.record-btn.recording')).to_be_visible()
    for i in range(60):
        if p.evaluate(parts)["size"]>=3:
            break
        p.wait_for_timeout(105)
    p.evaluate("window.addEventListener('pagehide',e=>e.stopImmediatePropagation(),{capture:true,once:true})")
    p.reload()
    p.locator('.recover-now').wait_for()
    raw=p.evaluate(parts,True)
    assert raw["size"]>=3 and raw["timing"],raw
    assert not a.takes()
    p.locator('.recover-now').click()
    a.button('복구본 미리 듣기').click()
    expect(p.locator('.tool-stop')).to_be_visible()
    a.button('복원').click()
    expect(t).to_have_attribute('data-tool','N127')
    expect(t).to_contain_text('빈 구간')
    a.shot('recovered')
    assert not a.takes()
    assert not p.evaluate(parts)["timing"] and not p.evaluate(parts)["size"]
    p.reload()
    a.practice()
    a.open("N127")
    expect(t).to_contain_text('원곡에서 빈 구간')
    expect(a.button("▶ 둘 함께")).to_have_count(0)
    a.field('A 복구본 (초)',round((raw['offsets'][1]+raw['offsets'][2])/2,3))
    expect(t).to_contain_text('두 점의 순서와 간격')
    a.field('A 복구본 (초)',0.02)
    a.field('A 원곡 (초)',0.05)
    t.get_by_label("원곡 버전과 두 위치 확인").check()
    a.button("▶ 둘 함께").click()
    expect(p.locator('.tool-stop')).to_be_visible()
    a.button('두 점만 저장').click()
    expect(t).to_contain_text('두 점만 저장 ✓')
    assert not a.takes()
    a.shot("recovery-align")
    a.open('N127')
    expect(t.get_by_label('A 원곡 (초)')).to_have_value('0.05')
    a.button('참고 사본 삭제').click()
    a.button('사본 삭제 확인').click()
    expect(t).to_contain_text("복구 대기 목록")
    assert not a.takes()
    print("N127 interrupted explicitly armed recording, absent middle chunk, hidden gap rejected, reloaded two anchors, listen-only copy, no take before and after deletion OK")
