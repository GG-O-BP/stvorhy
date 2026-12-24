"""In an isolated local context, write actual parts, withhold one and restore into a different profile."""
from next_driver import demo,expect
import os, math

amount=int(os.getenv("STVORHY_TEST_MB", "700"))
assert 1<=amount<=1000
with demo(390,900) as a:
    p,t=a.p,a.tool
    p.set_default_timeout(40000)
    a.practice(1)
    original=a.takes()
    assert len(original)==1
    p.evaluate("""async n=>{
      const req=q=>new Promise((ok,fail)=>{q.onsuccess=()=>ok(q.result);q.onerror=fail})
      const done=t=>new Promise((ok,fail)=>{t.oncomplete=ok;t.onabort=fail})
      const db=await req(indexedDB.open("stvorhy"))
      const profile="내 연습",id=crypto.randomUUID(),key='stvorhy-coach-v1/'+profile
      const book=JSON.parse(localStorage[key])
      const unit=new Blob([new Uint8Array(1000000).fill(72)])
      const video=new Blob(Array(n).fill(unit),{type:"video/webm"})
      const tx=db.transaction('audio','readwrite')
      tx.objectStore('audio').put(video,'coach/'+encodeURIComponent(profile)+'/'+id)
      await done(tx);db.close()
      book.entries=[...book.entries,{id:crypto.randomUUID(),text:'offline-sample',at:Date.now(),key:0,tempo:1,tool:'K07',media:id,range:[0,2],tag:''}]
      localStorage[key]=JSON.stringify(book)
      const q=indexedDB.open("stvorhy-library",1)
      q.onupgradeneeded=()=>{q.result.createObjectStore("songs",{keyPath:"id"}).createIndex("profile","profile");q.result.createObjectStore("tracks")}
      const lib=await req(q)
      const w=lib.transaction(["songs","tracks"],"readwrite")
      for(const title of ['selected-A','excluded-B']){
       const id=crypto.randomUUID()
       w.objectStore("songs").add({id,uid:id,name:title,profile,kind:'트레이닝',duration:2,updated:Date.now(),mix:{guide:0,backing:.9},tempo:1,key:0,offset:0,hasGuide:false,hasBacking:true})
       w.objectStore("tracks").add({backing:new Blob([Float32Array.from({length:88200},(_,i)=>.12*Math.sin(i*.04))])},id)
      }
      await done(w)
      lib.close()
    }""",amount)
    p.reload()
    a.open('N129')
    mode=t.locator(".scope-table")
    expect(mode).to_have_attribute('data-mode','protected')
    expect(t.locator('.backup-scope')).to_contain_text('도구 원본 1')
    a.button('일반 .stv').click()
    expect(t.locator('.backup-scope')).to_contain_text('도구 원본 0')
    expect(t.locator('.backup-scope')).to_contain_text('암호화되지 않습니다')
    a.shot("scope-plain")
    a.button('보호 .stv1').click()
    expect(a.button('보호 백업 저장')).to_be_disabled()
    a.textbutton('이 선택으로 나눠 백업').click()
    expect(t).to_have_attribute('data-tool','N130')
    a.tool.get_by_label('selected-A').check()
    expect(t.locator('.backup-scope')).to_contain_text('별도 보관곡 1')
    expect(a.button('묶음 만들기')).to_be_disabled()
    password="temporary local test"
    for v in [0,1]:t.locator("input[type=password]").nth(v).fill(password)
    t.get_by_label('묶음별 최대 용량').select_option('64' if amount>50 else '8')
    a.button('묶음 만들기').click()
    t.locator('[data-part="1"]').wait_for()
    count=t.locator('[data-part]').count()
    assert count>=math.ceil(amount/67) and count>1,count
    a.shot("scope-split")
    print("N129 format-specific scope and explicit library selection, N130 prepared",count,"parts",flush=True)
    paths=[]
    for i in range(count):
        with p.expect_download(timeout=50000) as dl:
            t.locator('[data-part]').nth(i).click()
        f=a.folder/dl.value.suggested_filename
        dl.value.save_as(f)
        dl.value.delete()
        assert f.suffix=='.stvp1' and f.stat().st_size<=64*1024*1024
        with f.open("rb") as fh:
            raw=fh.read(68)
            assert raw[:6]==b'STVP\1\1' and raw[64:]==b'STV1'
        paths.append(f)
    print("N130 exported bytes",sum(f.stat().st_size for f in paths),flush=True)
    a.button('묶음 목록 닫기').click()
    groups=t.locator('input[type=file]')
    skip=count//2
    groups.set_input_files(paths[:skip]+paths[skip+1:])
    expect(t).to_contain_text("빠진 묶음 · "+str(skip+1)+" / "+str(count),timeout=10000)
    expect(a.textbutton("새 프로필로 복원")).to_have_count(0)
    assert a.takes()==original
    assert not p.evaluate("localStorage['stvorhy-coach-v1/복원한 연습']")
    a.shot("split-missing")
    print("N130 missing volume prevented changes",flush=True)
    groups.set_input_files(paths[::-1])
    expect(t).to_contain_text("참조 확인 완료",timeout=100000)
    expect(t).to_contain_text("selected-A")
    assert not p.evaluate("localStorage['stvorhy-coach-v1/복원한 연습']")
    a.button('새 프로필로 복원 · 1').click()
    listen=a.textbutton('새 프로필에서 표본 듣기')
    expect(listen).to_be_visible(timeout=40000)
    listen.click()
    expect(t.locator('.tool-stop')).to_contain_text('복원한 연습')
    t.get_by_label("복원한 표본").select_option(index=1)
    listen.click()
    expect(t.locator('.tool-stop')).to_contain_text('복원한 연습')
    a.shot("restore-sample")
    after=p.evaluate("""async()=>{
       const req=q=>new Promise((ok,fail)=>{q.onsuccess=()=>ok(q.result);q.onerror=fail})
       const db=await req(indexedDB.open('stvorhy'))
       const lib=await req(indexedDB.open('stvorhy-library'))
       const list=await req(lib.transaction('songs').objectStore('songs').getAll())
       const name='복원한 연습'
       const media=JSON.parse(localStorage['stvorhy-coach-v1/'+name]).entries.find(x=>x.tool==='K07').media
       const copy=await req(db.transaction('audio').objectStore('audio').get('coach/'+encodeURIComponent(name)+'/'+media))
       const takes=await req(db.transaction('index').objectStore('index').getAll())
       db.close();lib.close()
       return {new:list.filter(x=>x.profile===name).map(x=>x.name),size:copy.size,end:(new Uint8Array(await copy.slice(-1).arrayBuffer()))[0],total:list.length,recordings:takes.map(x=>x.profile).sort()}
    }""")
    assert after=={'new':['selected-A'],'size':amount*1000000,'end':72,'total':3,'recordings':['내 연습','복원한 연습']},after
    assert any(x==original[0] for x in a.takes())
    print("N130 complete protected volume restore, new profile, only requested song and real player OK",after)
