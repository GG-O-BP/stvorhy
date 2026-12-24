"""Score omissions, locked bar matches and backing alignment on independent synthetic clocks."""
from next_driver import demo,expect
from next_editing import audio, original
from next_lessons import local
import json

def xml(letters='CDGEA'):
    prefix="""<score-partwise version="4.0">
      <part-list><score-part id="M"><part-name>solo</part-name></score-part></part-list>
      <part id="M">"""
    bars=[]
    for i,letter in enumerate(letters):
        init='<attributes><divisions>1</divisions><time><beats>2</beats><beat-type>4</beat-type></time></attributes><sound tempo="60"/>' if not i else ''
        bars.append(f'<measure number="{i+1}">{init}<note><pitch><step>{letter}</step><octave>4</octave></pitch><duration>2</duration></note></measure>')
    return {"name":"part.musicxml","mimeType":"application/vnd.recordare.musicxml+xml","buffer":(prefix+''.join(bars)+'</part></score-partwise>').encode()}

def change(el,v):
    el.fill(str(v))
    el.press("Tab")

def score():
    with demo() as a:
        p,t=a.p,a.tool
        audio(a)
        src=original(p)
        a.open("N096")
        t.locator('input[type=file]').set_input_files(xml())
        t.get_by_label("비교 대상").select_option("g")
        a.button("마디 위치 제안").click()
        expect(t.locator('[data-bar]')).to_have_count(6)
        def bar(i):return t.locator(f'[data-bar="{i}"]')
        expect(bar(3).get_by_label('마디 생략')).to_be_checked()
        change(bar(1).get_by_label("곡 시각"),.24)
        bar(1).get_by_label('잠금').check()
        a.button("마디 위치 제안").click()
        expect(bar(1)).to_contain_text("00:00.24")
        expect(bar(1).get_by_label('잠금')).to_be_checked()
        expect(bar(3).get_by_label('마디 생략')).to_be_checked()
        a.button("♪ 마디 2").click()
        expect(t.locator(".tool-stop")).to_be_visible()
        bar(3).get_by_label('마디 생략').uncheck()
        expect(bar(3).get_by_label('곡 시각')).to_have_value("3.2")
        change(bar(3).get_by_label("곡 시각"),6.3)
        expect(a.button('연결한 연습본 열기')).to_be_disabled()
        expect(t.locator('p[role=alert]')).to_contain_text("25ms")
        bar(3).get_by_label("마디 생략").check()
        expect(a.button('연결한 연습본 열기')).to_be_enabled()
        t.get_by_label("불확실·생략만 보기").check()
        expect(bar(1)).to_have_count(0)
        expect(bar(3)).to_be_visible()
        a.shot("omit-measure")
        a.button("연결한 연습본 열기").click()
        a.open("N096")
        a.button("마디 위치 제안").click()
        expect(bar(1).get_by_label("잠금")).to_be_disabled()
        expect(bar(1)).to_contain_text("00:00.24")
        assert original(p)==src
        print("N096 MusicXML to 4 notes with extra bar, omit/restore, reject inversion, rerun and persist pin OK",flush=True)

def backing():
    with demo(653,853) as a:
        p,t=a.p,a.tool
        audio(a)
        src=original(p)
        a.open("N097")
        a.field("추가 위치",4)
        a.button("+ 대응점").click()
        def pair(i):return t.locator(f'[data-anchor="{i}"]')
        expect(pair(2).get_by_label("곡 (초)")).to_have_value('4')
        render=a.button("정렬 후 다시 측정")
        for bad in [.005,10.99,8.5]:
            change(pair(2).get_by_label("반주 (초)"),bad)
            expect(render).to_be_disabled()
        change(pair(2).get_by_label("반주 (초)"),5)
        expect(t).to_contain_text("1.250×")
        expect(t).to_contain_text("0.857×")
        t.get_by_label("점검 기준").select_option("2")
        a.field("BPM",100)
        render.click()
        expect(t).to_contain_text("후 · 실제 재측정",timeout=18000)
        a.textbutton('전 ▶ #1').click()
        expect(t.locator('.tool-stop')).to_contain_text("전")
        a.textbutton('후 ▶ #1').click()
        expect(t.locator('.tool-stop')).to_contain_text("후")
        t.locator("summary").filter(has_text="박별 차이").first.click()
        a.shot("new-map")
        a.button("새 위치표로 연습").click()
        entry=next(x for x in local(p)['entries'] if x['tool']=='N097')
        assert json.loads(entry['data'])[1]=={'bar':4,'audio':5}
        a.open("N097")
        t.locator("summary").filter(has_text="이 버전에 적용된 위치표").click()
        expect(t).to_contain_text("00:04.00 ← 00:05.00")
        a.shot("applied-map")
        p.keyboard.press("Escape")
        a.button("곡으로 복귀").first.click()
        a.open("N097")
        old=t.locator("details").filter(has_text="이전 위치표 불러오기")
        old.locator("summary").click()
        old.locator("button").first.click()
        expect(pair(2).get_by_label('반주 (초)')).to_have_value("5")
        assert original(p)==src
        print("N097 25ms spacing, rate limits, measured vs estimated, earlier map and immutable source OK",flush=True)

if __name__=='__main__':
    score()
    backing()
