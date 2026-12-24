"""Spoken and sung Japanese, using a generated microphone signal only."""
from next_driver import demo, expect
from next_lessons import local
from next_plan import wait_record


def speak():
    with demo() as a:
        p,t=a.p,a.tool
        a.practice()
        source=t.locator(".jp-sheet strong").inner_text()
        a.open("N033")
        t.get_by_label('비교할 소리').select_option("1")
        t.get_by_label("이 단어만 연습").check()
        t.get_by_label('바꿔 볼 위치').select_option("0")
        a.button("きゃ").click()
        a.field("한 음 ·",62)
        t.get_by_label("착용·도구").fill("test")
        expect(t).to_contain_text("きみに → きゃみに")
        a.shot("alternate-mora")
        go="원래 소절로 돌아가서 다음 단계"
        for n,label in enumerate(["말하기","한 음에 얹기","원래 선율"]):
            wait_record(a,"● "+label,go)
            expect(t).to_contain_text("きゃみに · test")
            a.button(go).click()
            expect(t.get_by_label('비교할 소리')).to_have_value("1")
            expect(t.get_by_label('바꿔 볼 위치')).to_have_value("0")
            expect(t.get_by_label("한 음 ·")).to_have_value("62")
            expect(t.get_by_label("이 단어만 연습")).to_be_checked()
            expect(t.get_by_label("착용·도구")).to_have_value("test")
            expect(t.locator('.tool-line')).to_have_count(n+1)
        a.button("▶ 말하기 → 한 음 → 선율").click()
        expect(t.locator(".tool-stop")).to_contain_text("말하기 → 한 음 → 선율")
        a.shot("three-stages")
        a.button("단계별 모음 진입 비교").click()
        expect(t.locator(".tool-line").first).to_contain_text("きゃ · 시차 미확인")
        rows=local(p)['entries']
        takes={x['id']:x for x in a.takes()}
        segments=[x for x in rows if x['tool']=='N033'][::-1]
        assert [x['value'] for x in segments]==[0,1,2]
        assert len({x['link'] for x in segments})==1
        first=takes[segments[0]["take"]]
        assert first["role"]=="낭독" and first["cond"]["guide"]==0 and first['match'] is None,first
        t.get_by_label('비교할 소리').select_option("2")
        expect(t.locator(".tool-line")).to_have_count(0)
        a.open("JP")
        expect(t.locator('.jp-sheet strong')).to_have_text(source)
        a.open("N142")
        t.get_by_label("이 단어만 연습").check()
        for n,label in enumerate(["말하기","한 음에 얹기","원래 선율"]):
            wait_record(a,"● "+label,go if n==1 else "단계별 모음 진입 비교")
            if n==1:
                a.button(go).click()
        a.button("▶ 말하기 → 한 음 → 선율").click()
        expect(t.locator(".tool-stop")).to_be_visible()
        print("N033 N142 target and equipment retained, same melody, original reading restored, unscored speech, chained playback OK",flush=True)


def blanks():
    with demo(320,640) as a:
        t,p=a.tool,a.p
        a.practice()
        a.open("N034")
        a.button("단어").click()
        hidden=t.locator(".jp-units button")
        reached=set()
        for i in range(3):
            names=hidden.all_inner_texts()
            reached.update(names)
            if i==0:
                hidden.first.click()
                a.button("놓침").click()
            if i==1:
                assert len(names)==2,names
                hidden.first.click()
                a.button("기억함").click()
                expect(hidden).to_have_count(2)
            a.button("다음 빈칸").click()
        assert len(reached)==3
        t.get_by_label("같은 과제로 고정").check()
        t.get_by_label("과제 식별자").fill("demo-a")
        first=hidden.all_inner_texts()
        a.button("같은 문제 다시").click()
        assert first==hidden.all_inner_texts()
        a.shot('same-task')
        a.open("N034")
        expect(a.button("단어")).to_have_attribute('aria-pressed','true')
        a.open("N035")
        expect(t).not_to_contain_text("君に")
        pos=t.get_by_label("진입 위치")
        pos.select_option('1')
        a.button("앞 구절 힌트").click()
        expect(t).to_contain_text("앞 구절 도움 기록")
        wait_record(a,"여기서 부르기","기억함")
        expect(pos).to_have_value('1')
        a.button("기억함").click()
        expect(a.button("기억함")).to_have_attribute('aria-pressed','true')
        pos.select_option("0")
        expect(a.button("기억함")).to_have_count(0)
        a.button("가사 힌트").click()
        wait_record(a,"여기서 부르기","기억함")
        a.button("다시 연습").click()
        rows=[e for e in local(p)['entries'] if e['tool']=='N035']
        assert len(rows)==2 and rows[0]['values'][0]==0 and rows[1]['values'][0]==1
        assert rows[1]['done'] and not rows[0]['done'] and rows[1]['tag']=='앞 구절' and '가사' in rows[0]['tag']
        print("N034 N035 rotate blanks, same task holds, no answer in entry picker, past and written hints logged per cue OK",flush=True)


def cue():
    with demo() as a:
        t,p=a.tool,a.p
        a.practice(1)
        entry=a.takes()[0]
        a.open("N036")
        t.get_by_label("진입 위치").select_option('1')
        a.field("앞당길 박",.5)
        a.field("첫말 길이",.7)
        expect(t).to_contain_text("313 ms")
        expect(t).to_contain_text("309 ms")
        a.shot("ear-cue")
        p.evaluate("""()=>{
            window.buffers=[]
            const start=AudioBufferSourceNode.prototype.start
            AudioBufferSourceNode.prototype.start=function(when,...args){
              buffers.push({when,length:this.buffer.duration})
              return start.call(this,when,...args)
            }
        }""")
        wait_record(a,"여기서 부르기","기억함")
        audio=p.evaluate("buffers")
        cue=next(x for x in audio if .307<x["length"]<.309)
        assert any(abs(x["when"]-cue["when"]-.3125)<.0002 and x["length"]>1 for x in audio),audio
        row=local(p)['entries'][0]
        assert row['link']==entry['id'] and row['tag']=='첫말 0.5',row
        take=next(v for v in a.takes() if v['id']==row['take'])
        assert abs(take['cond']['range'][0]-1.72625)<.002
        assert take['cond']['guide']==0 and take['cond']['aid']=='첫말 0.5'
        t.get_by_label("연습 힌트 켜기").uncheck()
        p.evaluate("buffers=[]")
        wait_record(a,"여기서 부르기","기억함")
        assert not any(.306<x["length"]<.31 for x in p.evaluate("buffers"))
        row=local(p)['entries'][0]
        assert not row.get('link') and row['tag']=='무힌트'
        expect(t.get_by_label("연습 힌트 켜기")).not_to_be_checked()
        print("N036 selected take begins exactly 0.5 beats early, ends before capture, no hint when switched off OK",flush=True)


def rapid():
    with demo() as a:
        t,p=a.tool,a.p
        a.practice()
        a.open("N042")
        a.field("비교 창",1.5)
        for i,rate in enumerate((65,85,100)):
            if i:
                a.button("다음 단계 →").click()
            a.field("이 단계 속도",rate)
            wait_record(a,"모라/초","방금 녹음",32000)
            expect(t.get_by_label("비교 창")).to_have_value("1.5")
            expect(t.get_by_label("이 단계 속도")).to_have_value(str(rate))
        rows=[e for e in local(p)["entries"] if e["tool"]=="N042" and e.get('take')][::-1]
        assert len(rows)==3 and len({e['text'] for e in rows})==1,rows
        takes={e['id']:e for e in a.takes()}
        assert [e["tempo"] for e in rows]==[.65,.85,1]
        assert [takes[e["take"]]['cond']['intent'] for e in rows]==["낭독 재현","리듬만","따라 부르기"]
        assert all(takes[e["take"]]['match'] is None for e in rows[:2])
        a.shot("rapid-steps")
        print("N042 same mora group at 65, 85 and 100%, separate pacing and roles, only singing has pitch targets OK",flush=True)


def layers():
    from next_repertoire import library,open_library
    with demo() as a:
        p,t=a.p,a.tool
        library(a)
        open_library(a)
        a.open('N037')
        t.get_by_text('두 언어로 줄 나누기').click()
        a.field("앞 단어","あ")
        a.field("뒤 단어","A")
        a.field("언어가 바뀌는 초",1)
        a.button('확인한 시각에서 나누기').click()
        pos=t.get_by_label('가사 위치')
        expect(pos.locator('option')).to_have_count(4)
        pos.select_option("1")
        t.get_by_label('이 단어의 언어').select_option("en")
        t.get_by_label("발음",exact=True).fill('A')
        t.get_by_label("IPA",exact=True).fill('eɪ')
        t.get_by_label("한글 독음 수정").fill("에이")
        t.get_by_label('이 단어와 경계 잠금').check()
        a.button('이 위치에 저장').click()
        expect(t).to_contain_text("원문과 시각이 잠겨 있습니다")
        expect(t.locator('.jp-layers')).to_contain_text("에이")
        expect(t.locator('.jp-layers')).to_contain_text("eɪ")
        a.shot("word-language")
        a.open("N039")
        a.field("핵모음 시작",.45)
        a.field("모음 전환",.76)
        a.field("마지막 자음",.92)
        a.field("유지 → 전환할 모음","あ → い")
        a.button("이 위치에 저장").click()
        expect(t).to_contain_text("00:00.48 – 00:00.73")
        a.button("직전 편집 취소").click()
        expect(t.get_by_label("핵모음 시작")).to_have_value('0.4')
        expect(t.get_by_label("유지 → 전환할 모음")).to_have_value("")
        a.open("N040")
        pos.select_option('2')
        a.field("최대 횟수",3)
        a.field("최소 횟수",2)
        a.button("이 위치에 저장").click()
        pos.select_option('3')
        t.get_by_label("선택어·애드리브").check()
        a.button("이 위치에 저장").click()
        expect(t.get_by_label("최소 횟수")).to_have_count(0)
        t.get_by_label("선택어·애드리브").uncheck()
        expect(t.get_by_label("최소 횟수")).to_have_value("1")
        expect(a.button('이 위치에 저장')).to_be_enabled()
        rows=p.evaluate("""async()=>{
          const db=await new Promise(r=>{const q=indexedDB.open('stvorhy-library');q.onsuccess=()=>r(q.result)})
          const q=db.transaction("songs").objectStore('songs').get('s0')
          const song=await new Promise(r=>q.onsuccess=()=>r(q.result));db.close()
          return song.lyrics
        }""")
        assert rows['language']=='multi' and len(rows["cues"])==4,rows
        words=rows["cues"]
        assert words[1]["locked"] and words[1]["lang"]=="en" and words[1]["ipa"]=="eɪ" and words[1]["t"]==1
        assert words[2]["repeat"]==[2,3] and words[2]["t"]==1.6 and words[3]["adlib"]
        a.open("N037")
        pos.select_option("1")
        expect(t).to_contain_text("잠겨 있습니다")
        a.shot("word-locked")
        print("N037 N039 N040 language split, locked IPA and Korean reading, stable vowel span and undo, repeats and ad-lib toggling in local storage OK",flush=True)


def emphasis():
    with demo() as a:
        p,t=a.p,a.tool
        a.practice()
        a.open('N142')
        wait_record(a,'● 말하기','단계별 모음 진입 비교')
        a.open('JP')
        expect(a.button("▶ 낭독 녹음")).to_be_visible()
        expect(t.locator(".jp-review")).to_have_count(0)
        a.textbutton('소절 녹음').click()
        expect(p.locator('.record-btn.recording')).to_be_visible()
        expect(t).to_contain_text("다시 부르기",timeout=19000)
        a.open("N038")
        a.field("말할 때의 높낮이","LHH")
        t.get_by_label("문장 안에서 이 단어 강조").check()
        t.get_by_label("음악의 강박").select_option('0')
        a.button("이 위치에 저장").click()
        a.open("N038")
        expect(t.get_by_label("말할 때의 높낮이")).to_have_value("LHH")
        expect(t.get_by_label("문장 안에서 이 단어 강조")).to_be_checked()
        expect(t.get_by_label("음악의 강박")).to_have_value("0")
        a.button("▶ 시범 → 내 녹음").click()
        expect(t.locator(".tool-stop")).to_contain_text("A → B")
        takes=a.takes()
        if all(x['cond'].get('input',{}).get('agc') is False for x in takes):
            expect(t).to_contain_text("dB")
        else:
            expect(t).to_contain_text("크기 비교 보류")
        a.shot("speech-accent")
        print("N038 weak beat and emphasis independent, paired speech and melody playback, input gain check OK",flush=True)


def hearings():
    with demo() as a:
        p,t=a.p,a.tool
        a.practice(1)
        a.open("N041")
        for index,(key,sound,word) in enumerate([('A','っ','もっと'),('B','き','きみ'),('A','っ','もっと')]):
            t.get_by_role('button').filter(has_text=key+" · "+str(index//2)).first.click()
            a.field('예시 끝',1+index)
            a.field("예시 시작",index+.4)
            t.get_by_label("소리",exact=True).fill(sound)
            t.get_by_label("단어",exact=True).fill(word)
            t.get_by_label("화자 별명").fill("fake-"+str(index))
            a.textbutton("+ "+key).click()
            expect(t).to_contain_text("이 구간은 추가했습니다")
        a.button("문제 섞기").click()
        expect(a.button("A")).to_be_disabled()
        p.evaluate("""()=>{window.lengths=[];const start=AudioBufferSourceNode.prototype.start
          AudioBufferSourceNode.prototype.start=function(...args){lengths.push(this.buffer.duration);return start.apply(this,args)}}""")
        a.button("▶ ?").click()
        expect(t.locator(".tool-stop")).to_contain_text("?")
        a.button("B").click()
        expect(t).to_contain_text("단어 0/0")
        a.button("문제 섞기").click()
        a.button("▶ ?").click()
        t.get_by_label("들은 단어").fill("きみ")
        a.button("A").click()
        expect(t).to_contain_text("st")
        lengths=p.evaluate("lengths")
        assert len(lengths)==2 and max(lengths)-min(lengths)<.0001,lengths
        a.shot("mora-quiz")
        a.button("예시 편집").click()
        t.get_by_label("다음 날").check()
        expect(a.button("문제 섞기")).to_be_disabled()
        print("N041 custom A/B from bounded clips, quiz starts after listening, equal output duration, word answer optional, spaced review OK",flush=True)


if __name__=="__main__":
    speak()
    blanks()
    cue()
    rapid()
    layers()
    emphasis()
    hearings()
