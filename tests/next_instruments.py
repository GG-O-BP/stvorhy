"""Synthetic belt and two-channel fixtures. Tests the clocks and local-only annotation."""
import csv
import math
import struct
import wave
from next_driver import demo, expect, signal
from next_lessons import local

def upload(t,name,path):
    t.get_by_label(name,exact=True).set_input_files(str(path))

def instruments():
    with demo(390,844) as a:
        p,t=a.p,a.tool
        a.practice()
        a.open("N061")
        source=a.folder/"belt.tsv"
        source.write_text("time_ms\tbelt[V]\n0\t.125\n10\t.25\n20\t\n30\t.26\n80\t.33\n90\t")
        upload(t,"CSV / TSV",source)
        expect(t).to_contain_text("Δt ≈ 10 ms")
        ch=t.locator("[data-channel]")
        expect(ch).to_contain_text("누락 3")
        expect(ch).to_contain_text("표기 단위 V")
        expect(ch.get_by_label("CH 1")).to_have_value("belt")
        a.field("소리 B",.05)
        a.field("소리 A",.1)
        expect(t).to_contain_text("B가 A보다 뒤")
        expect(ch).to_have_count(0)
        a.field("소리 B",.28)
        expect(t).to_contain_text("2.000000×")
        ch.locator("summary").filter(has_text="소리 시각").click()
        expect(ch).to_contain_text("0.14 – 0.16 s")
        a.button("계측 구간 보기").click()
        path=ch.locator('path[data-series]')
        assert path.evaluate('el=>el.getTotalLength()>0 && el.getAttribute("d").startsWith("M")')
        assert path.get_attribute("d").count("M")==3
        expect(ch.locator("svg circle")).to_have_count(4)
        a.shot("belt")
        a.button("동기점과 설정 저장").click()
        upload(t,"CSV / TSV",source)
        a.button("설정 불러오기").click()
        expect(t.get_by_label("소리 B")).to_have_value("0.28")
        source.write_text(source.read_text().replace(".125",".126"))
        upload(t,"CSV / TSV",source)
        expect(t).to_contain_text("1.000000×")
        expect(a.button("설정 불러오기")).to_have_count(0)
        print("N061 missing samples and timestamps, two anchors, recover only the same file OK",flush=True)
        a.open("N062")
        source=a.folder/"nasal.csv"
        source.write_text('time_s,"X[L/s]",Y[Pa]\n'+'\n'.join(f'{i/100},{.1*i},2' for i in range(901)))
        upload(t,"CSV / TSV",source)
        first,second=ch.nth(0),ch.nth(1)
        first.get_by_label("CH 1").select_option("oral")
        second.get_by_label("CH 2").select_option("nasal")
        first.get_by_label("CH 1").select_option("nasal")
        expect(second.get_by_label("CH 2")).to_have_value("oral")
        first.locator("summary").filter(has_text="교정 정보").click()
        first.get_by_label("영점").fill("1")
        first.get_by_label("배율").fill("2.5")
        expect(first.locator('strong')).to_have_text('CH 1 · X · L/s')
        expect(second.locator('strong')).to_contain_text("원신호")
        t.get_by_label("발음 구간").select_option(index=2)
        a.field("선택한 발음","=fixture")
        with p.expect_download() as dl:
            a.textbutton("주석 내보내기").click()
        with dl.value.path().open(encoding="utf-8-sig") as f:
            x,y=list(csv.DictReader(f))
        assert x["annotation"]=="'=fixture" and x["role"]=="nasal" and x["calibrated"]=="1" and x["unit"]=="L/s"
        assert x["zero"]=="1" and x["gain"]=="2.5" and float(x["audio_from_s"])>0
        assert y["role"]=="oral" and y["unit"]=="raw" and y["declared_unit"]=="Pa" and y["calibrated"]=="0"
        assert int(y["samples"])>10
        a.shot("airflow")
        print("N062 swap, calibrated and uncalibrated units, lyric segment in CSV without formula evaluation OK",flush=True)

def electrode():
    with demo() as a:
        p,t=a.p,a.tool
        a.open("N072")
        picker=t.get_by_label("Mic + EGG",exact=True)
        expect(picker).to_be_disabled()
        t.get_by_label("실제 전극").check()
        path=a.folder/"pair.wav"
        signal(path,(220,),1)
        picker.set_input_files(str(path))
        expect(t.get_by_role("alert")).to_be_visible()
        expect(t.locator("svg.tool-trace")).to_have_count(0)
        def stereo(hz):
            data=[]
            for j in range(44100):
                time=j/44100
                mic=0 if .6<=time<.8 else 7000*math.sin(time*math.tau*hz)
                sensor=0 if .2<=time<.4 or .6<=time<.8 else 4000*math.sin(time*math.tau*205)
                data.append(struct.pack("<hh",int(mic),int(sensor)))
            with wave.open(str(path),"wb") as f:
                f.setnchannels(2)
                f.setsampwidth(2)
                f.setframerate(44100)
                f.writeframes(b"".join(data))
        stereo(220)
        picker.set_input_files(str(path))
        expect(t.locator("svg.tool-trace")).to_have_count(3)
        expect(t).to_contain_text("두 채널 약함")
        a.textbutton("전극 감쇠").click()
        expect(t.get_by_label("t (s)",exact=True)).to_have_value("0.15")
        t.get_by_label("EGG × −1").check()
        a.field("소리 B",1.05)
        expect(t).to_contain_text("Δ B−A +50 ms")
        t.get_by_label("Mic L").check()
        expect(t.get_by_label("센서 B")).to_have_value("1.05")
        expect(t).to_contain_text("Δ B−A -50 ms")
        a.button("조건 저장").click()
        picker.set_input_files(str(path))
        a.button("조건 다시 적용").click()
        expect(t.get_by_label("Mic R")).to_be_checked()
        expect(t.get_by_label("EGG × −1")).to_be_checked()
        expect(t.get_by_label("센서 B")).to_have_value("1.05")
        t.locator("svg.tool-trace").last.scroll_into_view_if_needed()
        assert t.locator('svg.tool-trace path[data-series]').evaluate_all("paths=>paths.length===3 && paths.every(v=>v.getTotalLength()>30)")
        a.shot("egg-drift")
        stereo(200)
        picker.set_input_files(str(path))
        expect(t.get_by_label("Mic L")).to_be_visible()
        expect(a.button("조건 다시 적용")).to_have_count(0)
        t.get_by_label("실제 전극").uncheck()
        expect(t.locator("svg.tool-trace")).to_have_count(0)
        assert not a.takes()
        assert all(not e.get('media') for e in local(p)['entries'] if e['tool']=='N072')
        print("N072 mono rejected, separate dropouts and quiet, swapped clocks and same-file-only conditions OK",flush=True)
if __name__=="__main__":
    instruments()
    electrode()
