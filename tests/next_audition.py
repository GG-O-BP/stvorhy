"""Audition versions on an empty desk. No personal score, voice or video."""
import csv,io,zipfile
from xml.etree import ElementTree
from next_alignment import xml
from next_driver import demo,expect
from next_lessons import local


def material():
    f=xml("CDE"+"FGABCD"*5)
    prefix,rest=f["buffer"].decode().split('<measure number="4">')
    f["buffer"]=(prefix.replace("<duration>2","<duration>1",1)
        +'<measure number="4"><attributes><time><beats>3</beats><beat-type>4</beat-type></time></attributes>'
        +rest.replace("<duration>2","<duration>3")).encode()
    return f


def packet(a):
    with a.p.expect_download() as out:
        a.textbutton("반주자용 악보와 지시").click()
    with zipfile.ZipFile(out.value.path()) as z:
        assert set(z.namelist())=={"accompanist.musicxml","instructions.csv"}
        bars=ElementTree.fromstring(z.read("accompanist.musicxml")).findall("./part/measure")
        row=next(csv.DictReader(io.StringIO(z.read("instructions.csv").decode('utf-8-sig'))))
    return bars,row


def versions():
    with demo(360,808) as a:
        p,t=a.p,a.tool
        a.open("N103")
        t.locator('input[type=file]').first.set_input_files(material())
        expect(t).to_contain_text("#1 → #16 · 16/16")
        t.get_by_label("못갖춘마디도 한 마디로 계산").uncheck()
        expect(t).to_contain_text("#1 → #17 · 16/16")
        expect(t).to_contain_text("Σ 00:52.00")
        a.button('판본 저장').click()
        expect(a.textbutton('↩ 60 s')).to_be_visible()
        a.button('32 마디').click()
        a.button('90 s').click()
        t.get_by_label('제한 시간에 소개 포함').uncheck()
        a.field('시작 마디',2)
        a.field("악보 이조",2)
        a.field("전주 (초)",1)
        a.field("마지막 정지",2)
        expect(t).to_contain_text("Σ 01:37.00")
        expect(t).to_contain_text("초과 7.00 s")
        a.button('판본 저장').click()
        expect(a.textbutton('↩ 90 s')).to_be_visible()
        entries=[x for x in local(p)['entries'] if x['tool']=='N103']
        assert len(set(x['media'] for x in entries))==2
        p.reload()
        p.locator(".studio").wait_for()
        a.open("N103")
        a.textbutton('↩ 90 s').click()
        expect(t).to_contain_text("#2 → #33 · 32/32")
        expect(t.get_by_label('제한 시간에 소개 포함')).not_to_be_checked()
        bars,row=packet(a)
        assert len(bars)==32 and bars[0].findtext("./note/pitch/step")=="E"
        assert bars[2].findtext("./attributes/time/beats")=="3"
        assert [row[k] for k in ('bars','first_bar','last_bar','include_intro','duration_s','hold_s','prelude_s','transpose')]==['32','2','33','false','97','2','1','2'],row
        a.textbutton('↩ 60 s').click()
        expect(t).to_contain_text("#1 → #17 · 16/16")
        bars,row=packet(a)
        assert len(bars)==17 and bars[0].findtext("./note/pitch/step")=="C"
        assert [row[k] for k in ('bars','first_bar','last_bar','include_intro','duration_s','pickup','pickup_counted','transpose')]==['16','1','17','true','52','true','false','0'],row
        a.shot("audition-cuts")
        a.button("악보 발췌 연습").click()
        expect(t).not_to_be_visible()
        assert not a.takes()
        print("N103 pickup, meter change, two cut versions after reload, score, timing and playback source OK")

if __name__=='__main__':versions()
