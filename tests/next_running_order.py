"""Verify part isolation from exported samples and selective transfer to a new accompaniment."""
from next_driver import demo,expect,signal
from next_lessons import local
from next_editing import audio,original
from next_alignment import xml
from next_research import select
import wave,zipfile,io,math,json

def score_order():
    with demo() as a:
        p,t=a.p,a.tool
        a.open('N099')
        material=xml('CC')
        raw=material['buffer'].decode()
        other=raw.split('</part-list>')[1].split('</score-partwise>')[0].replace('id="M"','id="A"').replace('<step>C','<step>A').replace('</duration>','</duration><lyric><text>あ</text></lyric>')
        raw=raw.replace('</part-list>', '<score-part id="A"><part-name>alto</part-name></score-part></part-list>').replace('</score-partwise>',other+'</score-partwise>')
        t.get_by_label('악보 열기').set_input_files(dict(material,buffer=raw.encode()))
        t.locator("summary").filter(has_text="악보 고치기").click()
        a.button("내 성부 강조").click()
        a.open("N101")
        select(a,0,2)
        a.field("구간 이름","A")
        a.button("+ 순서에 넣기").click()
        select(a,2,4)
        a.field("구간 이름","B")
        a.button("+ 순서에 넣기").click()
        a.button('↑ 2').click()
        a.button('복제 1').click()
        t.get_by_label("강조할 성부").select_option(label='alto')
        bed=t.get_by_label('성부 믹스에 원래 반주도 포함')
        expect(bed).not_to_be_checked()
        a.button('순서 저장').click()
        a.button('편곡 미리 듣기 준비').click()
        a.button('▶ 성부 제외').click()
        expect(t.locator('.tool-stop')).to_be_visible()
        bed.check()
        expect(a.button('이 순서로 연습')).to_have_count(0)
        a.textbutton('↩ B → A → B').click()
        expect(bed).not_to_be_checked()
        with p.expect_download() as dl:a.button('↓ ZIP').click()
        with zipfile.ZipFile(dl.value.path()) as z:
            assert len(z.namelist())==6
            def track(name):
                with wave.open(io.BytesIO(z.read(name))) as f:
                    assert f.getnframes()==6*44100
                    return memoryview(f.readframes(f.getnframes())).cast("h")
            focused,minus,backing,cues=[track(x) for x in ['01-focus.wav','03-minus.wav','06-backing.wav','02-entries.wav']]
            def level(x,hz,start):
                w=2*math.pi*hz/44100
                return math.hypot(*(sum(f(w*i)*v for i,v in enumerate(x[start:start+11025])) for f in (math.sin,math.cos)))
            for i in [0,88200,176400]:
                assert level(focused,440,i)>level(focused,261.63,i)
                assert level(minus,261.63,i)>level(minus,440,i)*8
                assert level(backing,440,i)>level(backing,261.63,i)*8
                assert level(cues,440,i)>level(cues,261.63,i)*8
            lines=z.read('05-lyrics.lrc').decode().splitlines()
            assert [x.split(']')[0] for x in lines]==['[00:00.000','[00:02.000','[00:04.000']
        a.shot('arrangement-voice')
        a.button("이 순서로 연습").click()
        expect(p.locator(".studio")).to_contain_text("alto")
        a.button("곡으로 복귀").first.click()
        assert not a.takes()
        print("N101 B-A-B, restored mix, isolated C4 and A4 in WAVs, repeated cues and LRC OK",flush=True)

def version_marks():
    with demo() as a:
        p,t=a.p,a.tool
        audio(a)
        p.evaluate("""()=>{
          const key='stvorhy-coach-v1/내 연습',b=JSON.parse(localStorage[key]||'{}'),source='piano-fixture'
          const base={source,title:'Four notes',tempo:1,key:0,bpm:100,count:1,mix:{guide:.4,backing:.8,student:1},offset:0}
          b.sections=[{...base,id:'a',label:'first time',range:[.2,1],lead:0,tail:0}]
          b.tasks=[{...base,id:'b',goal:'test prompt',criteria:'test criteria',prompt:'lock',repeats:1,submission:'old-only',due:'',range:[.3,1.2]}]
          b.holds=[.4,1.1,6.4].map(t=>({source,t}))
          localStorage[key]=JSON.stringify(b)
        }""")
        p.reload()
        p.locator('.studio').wait_for()
        a.button('레슨 기록').click()
        p.locator('article.record').first.get_by_role("button",name="열기",exact=True).click()
        expect(p.locator('article.record')).to_have_count(0)
        old=original(p)
        takes=a.takes()
        a.open('N102')
        f=a.folder/'longer.wav'
        signal(f,(196,),13)
        t.get_by_label('새 반주 파일').set_input_files(f)
        expect(a.button("직접 맞추기")).to_be_enabled(timeout=18000)
        a.field("새 전주 차이",1.5)
        a.button("직접 맞추기").click()
        a.button("겹치지 않는 가사").click()
        t.get_by_label('first time').check()
        t.get_by_label('test prompt').check()
        t.get_by_label("대기 신호 ·").nth(1).uncheck()
        expect(t).to_contain_text("복사할 가사 4/4 · 구간 2/2 · 대기 신호 2/3")
        a.shot("copy-selection")
        a.button("새 버전 저장하고 열기").click()
        expect(p.locator(".studio")).to_contain_text(f.name)
        book=local(p)
        saved=next(x for x in book['entries'] if x['tool']=='N102')
        assert saved['values']==[4,2,2]
        assert [round(x['t'],1) for x in book['holds'] if x['source']==saved['link']]==[1.9,7.9]
        assert [x['range'] for x in book['sections'] if x['source']==saved['link']]==[[1.7,2.5],[1.8,2.7]]
        assert len(book['tasks'])==1 and book['tasks'][0]['submission']=='old-only'
        result=p.evaluate("""async id=>{
            const db=await new Promise(r=>{const q=indexedDB.open('stvorhy');q.onsuccess=()=>r(q.result)})
            const q=db.transaction('audio').objectStore('audio').get('coach/'+encodeURIComponent('내 연습')+'/'+id)
            const {song}=await new Promise(r=>q.onsuccess=()=>r(q.result))
            db.close()
            return {cues:song.lyrics.cues, start:song.guide.start,student:!!song.student}
        }""",saved['media'])
        assert result['start']==1.5 and not result['student']
        assert [round(x['marks'][0],2) for x in result['cues']]==[1.7,3.7,5.7,7.7]
        assert original(p)==old and a.takes()==takes
        a.button('곡으로 복귀').first.click()
        a.open('N102')
        t.get_by_label('새 반주 파일').set_input_files(f)
        expect(a.button("직접 맞추기")).to_be_enabled(timeout=18000)
        a.field("새 전주 차이",1.5)
        a.button("직접 맞추기").click()
        section=t.locator('details').filter(has_text='공통 마디 후보')
        if not section.evaluate('e=>e.open'):section.locator('summary').first.click()
        t.get_by_label('대응 마디 있음').first.uncheck()
        expect(t.get_by_label('first time')).to_be_disabled()
        expect(t.get_by_label('test prompt')).to_be_disabled()
        expect(t.get_by_label("대기 신호 ·").first).to_be_disabled()
        expect(t).to_contain_text("이전 버전에 남김")
        assert original(p)==old and a.takes()==takes
        print("N102 shifts, independent waits, instructions, sections, song and take immutability, missing bar OK",flush=True)

if __name__=='__main__':
    score_order()
    version_marks()
