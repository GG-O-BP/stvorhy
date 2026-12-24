"""N125-126. A temporary two-tone microphone, route changes and reference-only EQ."""
from next_driver import demo, expect
from next_lessons import local


def cases():
    with demo(390,844) as a:
        p,t=a.p,a.tool
        p.set_default_timeout(13000)
        p.add_init_script("""{
        const media=navigator.mediaDevices
        window.devices=[{kind:'audioinput',groupId:'A',deviceId:'in'},{kind:'audiooutput',groupId:'B',deviceId:'out'}]
        media.enumerateDevices=async()=>devices
        window.sources=[]
        window.AudioContext=class extends AudioContext{
          constructor(opts){ super({...opts,sampleRate:48000}) }
        }
        window.vol=[.13,.1]
        window.newPath=()=>{
          devices[1].groupId+='x'
          media.dispatchEvent(new Event('devicechange'))
        }
        media.getUserMedia=async()=>{
          const ctx=window.testClock??=new AudioContext()
          await ctx.resume()
          const out=ctx.createMediaStreamDestination()
          for(const [i,hz] of [250,1000].entries()){
            const g=ctx.createGain(),osc=ctx.createOscillator()
            osc.frequency.value=hz
            g.gain.value=vol[i]
            osc.connect(g).connect(out)
            osc.start()
          }
          sources.push(out)
          return out.stream
        }
        }""")
        p.evaluate("localStorage['studio-v1']=JSON.stringify({latency:73})")
        p.reload()
        p.locator(".studio").wait_for()
        a.open("N125")
        a.textbutton("말소리 확인").click()
        expect(a.textbutton("방금 확인한 소리")).to_be_visible()
        t.get_by_label("겹쳐 들리는 곳").select_option("2")
        expect(t).to_contain_text("루프백")
        p.evaluate("newPath()")
        expect(a.textbutton("방금 확인한 소리")).to_have_count(0)
        expect(a.button("관찰만 기록")).to_be_disabled()
        expect(t).to_contain_text("이전 경로 · 참고만 73 ms")
        a.open("N126")
        quiet="A 무음·배경"
        tone="B 기준 소리"
        def collect(name,vol):
            p.evaluate("v=>{vol=v}",vol)
            a.textbutton("● 2.5 s · "+name).click()
            expect(a.textbutton("▶ "+name)).to_be_visible(timeout=14000)
        collect(quiet,[0,0])
        a.textbutton("● 2.5 s · "+tone).click()
        p.wait_for_function("sources.length===3")
        expect(a.textbutton("▶ "+quiet)).to_have_count(0)
        p.evaluate("newPath()")
        expect(a.textbutton("● 2.5 s · "+tone)).to_be_enabled()
        expect(a.textbutton("▶ "+quiet)).to_have_count(0)
        expect(a.textbutton("▶ "+tone)).to_have_count(0)
        assert p.evaluate("sources.every(out=>out.stream.getAudioTracks()[0].readyState==='ended')")
        assert not a.takes()
        collect(quiet,[0,0])
        collect(tone,[.13,.1])
        t.get_by_label("새 기준 장소",exact=True).fill("quiet booth")
        a.button("이 기기에 두 표본 저장").click()
        mark=t.get_by_label("다음 녹음 조건에 이 장소 표시")
        mark.check()
        entry=local(p)['entries'][0]
        assert entry['tool']=='N126'
        def stored():
            return p.evaluate("""async id=>{
                const db=await new Promise(r=>{const q=indexedDB.open('stvorhy');q.onsuccess=()=>r(q.result)})
                const s=db.transaction('audio').objectStore('audio')
                const item=await new Promise(r=>{const q=s.get('coach/'+encodeURIComponent('내 연습')+'/'+id);q.onsuccess=()=>r(q.result)})
                db.close()
                return item?[item.quiet,item.tone].map(x=>[x.length,x.reduce((s,v,i)=>s+v*i,0)]):null
            }""",entry['media'])
        base=stored()
        assert all(x[0]==110250 for x in base)
        collect(tone,[.13,.02])
        expect(t).to_contain_text("1000 Hz")
        bands=t.locator(".tool-line b").filter(has_text="Hz").all_inner_texts()
        assert bands==["1000 Hz"],bands
        a.textbutton("청취용 보정").click()
        expect(t.locator(".tool-stop")).to_contain_text("EQ")
        assert stored()==base and not a.takes()
        a.shot("preview-eq")
        collect(quiet,[.13,.02])
        expect(t).to_contain_text("배경과 구분되는 기준음 대역이 없습니다")
        expect(a.textbutton("청취용 보정")).to_have_count(0)
        a.shot("no-usable-bands")
        t.locator("summary").filter(has_text="장소 관리").click()
        a.button("이 기준 표본 삭제").click()
        expect(mark).to_have_count(0)
        assert not stored() and not local(p)['inputSetup'].get('room')
        print("N125 N126 lost device clears both samples and prior answer, 1 kHz change, EQ keeps original, overlap held, removed reference OK")


if __name__ == "__main__":
    cases()
