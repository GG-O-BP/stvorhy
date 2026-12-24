"""Draw over exactly one guide note then return without touching the stored recording."""
from next_driver import demo,expect
from next_review import seed
def previous(p):
    return p.evaluate("""async()=>{
     const query=q=>new Promise(res=>q.onsuccess=()=>res(q.result))
     const db=await query(indexedDB.open('stvorhy'))
     const tx=db.transaction(['index','audio'],'readonly')
     const [summary,song]=await Promise.all(['index','audio'].map(k=>query(tx.objectStore(k).get('four-notes-5'))))
     db.close()
     return {summary,measure:song.guide.frames.map(x=>[x.t,x.hz]),wave:song.guide.samples.reduce((s,v,i)=>s+v*i,0)}
    }""")
with demo() as a:
    p,t=a.p,a.tool
    seed(a)
    original=previous(p)
    a.open("N144")
    t.get_by_label('고칠 음').select_option('1')
    roll=t.locator('svg.note-roll')
    expect(roll).to_have_attribute('aria-valuenow','62')
    roll.press('Shift+ArrowUp')
    expect(roll).to_have_attribute('aria-valuenow','63')
    a.textbutton('한 획 취소').click()
    expect(roll).to_have_attribute('aria-valuenow','62')
    button=a.textbutton('합성 시범 복사본으로 녹음')
    expect(button).to_be_disabled()
    roll.scroll_into_view_if_needed()
    box=roll.bounding_box()
    p.mouse.move(box['x']+box['width']*.72,box['y']+76)
    p.mouse.down()
    p.mouse.move(box['x']+box['width']*.4,box['y']+134,steps=14)
    p.mouse.up()
    expect(button).to_be_enabled()
    a.shot("sketch")
    for name in ('원래 추정','그린 목표','내 소리'):
        t.get_by_role("button").filter(has_text='▶ '+name).first.click()
        expect(t.locator(".tool-stop")).to_contain_text(name)
    assert previous(p)==original
    button.click()
    expect(p.locator(".record-btn.recording")).to_be_visible()
    expect(t).to_contain_text("원곡과 이전 결과로 복귀",timeout=18000)
    expect(t).to_contain_text("복사본에서 새로 녹음")
    rows=a.takes()
    assert len(rows)==7 and len([v for v in rows if v["source"].startswith('drawn-')])==1,rows
    a.textbutton("원곡과 이전 결과로 복귀").click()
    expect(t.locator('.tool-range')).to_contain_text("내 녹음 · Four notes")
    assert previous(p)==original
    a.open("N131")
    p.keyboard.press("ArrowDown")
    expect(t.locator("div[aria-live]")).to_contain_text("낮음 80")
    print("N144 pointer, keyboard, undo and three audition modes, new take, intact guide PCM, frames and score OK")
