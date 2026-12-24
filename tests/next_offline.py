"""N128. Cold offline start and real PDF, clip, demo, audio and ONNX checks."""
from base64 import b64encode
from next_driver import demo, expect, signal
from next_lessons import assign, local


def single_page():
    result=bytearray(b"%PDF-1.4\n")
    content=b"1 w 20 20 m 90 90 l S"
    sections=[
        b"<</Type/Catalog/Pages 2 0 R>>",
        b"<</Type/Pages/Count 1/Kids[3 0 R]>>",
        b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 140 140]/Resources<<>>/Contents 4 0 R>>",
        b"<</Length %d>>\nstream\n"%len(content)+content+b"\nendstream",
    ]
    table=b"xref\n0 5\n0000000000 65535 f \n"
    for n,section in enumerate(sections):
        table+=b"%010d 00000 n \n"%len(result)
        result+=b"%d 0 obj\n"%(n+1)+section+b"\nendobj\n"
    return bytes(result)+table+b"trailer<</Root 1 0 R/Size 5>>\nstartxref\n%d\n%%%%EOF\n"%len(result)


def lesson():
    with demo(390,844,service_workers="allow",permissions=[]) as a:
        p,t=a.p,a.tool
        p.set_default_timeout(18000)
        p.evaluate("navigator.serviceWorker.register('/sw.js').then(()=>true)")
        p.wait_for_function("!!navigator.serviceWorker.controller",timeout=150000)
        assign(a)
        wav=a.folder/"voice.wav"
        signal(wav,(330,),1)
        p.evaluate("""async ([pdf,clip])=>{
            const key='stvorhy-coach-v1/내 연습', b=JSON.parse(localStorage[key]),task=b.tasks[0]
            b.sheets.push({source:task.source,name:'notes',id:'pdf',t:0,page:1})
            task.paper='pdf'
            task.clip={type:'audio',id:'clip',name:'teacher'}
            task.demo='practice-0-0'
            task.prompt='https://lesson.invalid/private-link'
            const db=await new Promise(r=>{const q=indexedDB.open('stvorhy');q.onsuccess=()=>r(q.result)})
            const tx=db.transaction(['audio','index'],'readwrite'),index=tx.objectStore('index'),media=tx.objectStore('audio')
            const row=index.get(task.demo)
            row.onsuccess=()=>index.put({...row.result,role:'강사 시범'},task.demo)
            for (const [id,data,type] of [['pdf',pdf,'application/pdf'],['clip',clip,'audio/wav']]){
              const raw=Uint8Array.from(atob(data),x=>x.charCodeAt(0))
              media.put(new Blob([raw],{type}),'coach/'+encodeURIComponent('내 연습')+'/'+id)
            }
            await new Promise((ok,no)=>{tx.oncomplete=ok;tx.onerror=no})
            db.close()
            localStorage[key]=JSON.stringify(b)
        }""",[b64encode(v).decode() for v in [single_page(),wav.read_bytes()]])
        p.add_init_script("window.micCalls=0;navigator.mediaDevices.getUserMedia=()=>{micCalls++;throw Error('No input expected')}")
        p.context.set_offline(True)
        p.reload()
        p.locator(".studio").wait_for()
        a.button('과제·레슨').click()
        p.locator("dialog button").filter(has_text="오프라인 자료 점검").first.click()
        expect(t).to_have_attribute("data-tool","N128")
        expect(t).to_contain_text("온라인에서만")
        expect(t).to_contain_text("lesson.invalid")
        expect(t).not_to_contain_text("private-link")
        def check(missing, japanese=False):
            a.button("오프라인 자료 열어 보기").click()
            expect(t.get_by_role("status").filter(has_text="준비 완료")).to_be_visible(timeout=55000)
            states=t.locator("[data-check]").evaluate_all("els=>Object.fromEntries(els.map(x=>[x.dataset.check,x.dataset.state]))")
            print(states,flush=True)
            assert set(states)==({"app","song","paper","demo","clip","dsp"}|({"zipa","romaji"} if japanese else {"swift-f0"})),states
            assert [key for key,state in states.items() if state!="ready"]==missing
            assert p.evaluate("micCalls")==0
        check([])
        a.shot("cold-offline")
        # The tab is already warm. Probe the next launch after evicting just
        # one shared entry script, then put it back before the missing-PDF case.
        p.evaluate("""async()=>{
            const cache=await caches.open('stvorhy-content-v1')
            const r=(await cache.keys()).find(v=>v.url.includes('/assets/startup-'))
            window.evicted=[r,await cache.match(r)]
            if(!await cache.delete(r))throw Error('No startup fixture')
        }""")
        check(["app"])
        p.evaluate("""async()=>{
            const cache=await caches.open('stvorhy-content-v1')
            await cache.put(...window.evicted)
            delete window.evicted
        }""")
        p.evaluate("""async()=>{
           const db=await new Promise(r=>{const q=indexedDB.open('stvorhy');q.onsuccess=()=>r(q.result)})
           const tx=db.transaction('audio','readwrite')
           tx.objectStore('audio').delete('coach/'+encodeURIComponent('내 연습')+'/pdf')
           await new Promise((ok,no)=>{tx.oncomplete=ok;tx.onerror=no})
           db.close()
        }""")
        check(["paper"])
        t.get_by_label("대체 연습 · PDF").select_option("JP")
        a.shot("missing-paper")
        assert any(x["tool"]=="N128" and x["text"]=="JP" and x["tag"]=="paper" for x in local(p)["entries"])
        t.locator('[data-check="paper"] button').filter(has_text="일본어 가창").click()
        expect(t.locator(".jp-studio")).to_be_visible()
        a.open("N128")
        expect(t.get_by_label("대체 연습 · PDF")).to_have_value("JP")
        p.evaluate("""async()=>{
            const cache=await caches.open('stvorhy-content-v1')
            const r=(await cache.keys()).find(v=>v.url.includes('/models/swift-f0.onnx'))
            if(!r||!await cache.delete(r))throw Error('Missing model fixture')
        }""")
        check(["paper","swift-f0"])
        t.get_by_label('추가로 열 분석 엔진').select_option("ja")
        check(["paper"],True)
        p.evaluate("""async()=>{
            const cache=await caches.open('stvorhy-content-v1')
            const r=(await cache.keys()).find(v=>v.url.includes('/models/romaji.txt'))
            if(!r||!await cache.delete(r))throw Error('Missing vocabulary fixture')
        }""")
        check(["paper","romaji"],True)
        expect(t.locator('[data-check="romaji"]')).to_contain_text("romaji.txt")
        a.shot("missing-vocabulary")
        print("N128 cold offline lesson, app, demo, PDF, clip, DSP and SwiftF0; missing stages isolated, fallback retained OK")


if __name__ == "__main__":
    lesson()
