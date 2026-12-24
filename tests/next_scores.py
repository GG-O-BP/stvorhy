"""Exercise live pause/resume, image review and actual MIDI / MusicXML / engraving."""
import struct,zlib
from next_driver import demo,expect

def png(blank=False):
    def part(name,data):
        return struct.pack(">I",len(data))+name+data+struct.pack(">I",zlib.crc32(name+data))
    w,h=420,140
    raw=bytearray()
    for y in range(h):
        raw.append(0)
        for x in range(w):
            dark=30<=y<=70 and y%10==0 or any((x-i)**2+(y-70)**2<=36 for i in (95,155,215,275))
            raw.append(0 if dark and not blank else 255)
    return b"\x89PNG\r\n\x1a\n"+part(b"IHDR",struct.pack(">IIBBBBB",w,h,8,0,0,0,0))+part(b"IDAT",zlib.compress(raw))+part(b"IEND",b"")

if __name__=='__main__':
    with demo(640,870) as a:
        p,tool=a.p,a.tool
        a.open("N098")
        tool.locator("input[accept*=image]").set_input_files({"name":"treble.png","mimeType":"image/png","buffer":png()})
        a.button("이 오선에서 찾기").click()
        expect(tool.get_by_label("확인할 기호").locator("option")).to_have_count(4)
        a.shot("read-staff")
        for i in range(4):
            a.button("확인하고 다음").click()
        tool.get_by_label("조표·쉼표와 빠진 기호 확인").check()
        a.button("악보 편집으로").click()
        a.button("내보내기 전 비교").click()
        expect(tool).to_have_attribute("data-tool","N099")
        for key in ["MusicXML","MIDI"]:
            a.button(key).click()
            expect(tool).to_contain_text("바뀐 곳 · 0")
            with p.expect_download() as out:a.button("↓ "+key).click()
            file=out.value.path().read_bytes()
            assert file.startswith(b"<?xml" if key=="MusicXML" else b"MThd")
        a.button("인쇄본 만들기").click()
        expect(tool.locator('img').first).to_be_visible(timeout=15000)
        expect(tool).to_contain_text("4 ♪")
        with p.expect_download() as out:a.button("↓ 인쇄본").click()
        assert b"data:image/svg+xml" in out.value.path().read_bytes()
        tool.locator("summary").filter(has_text="악보 고치기").click()
        a.button("내 성부 강조").click()
        a.open("N096")
        a.button("마디 위치 제안").click()
        expect(a.button("연결한 연습본 열기")).to_be_enabled()
        a.button("연결한 연습본 열기").click()
        a.open("N100")
        a.textbutton("+ 늘임표").click()
        a.textbutton("재진입 연습 녹음").click()
        expect(a.button("이어가기")).to_be_visible(timeout=18000)
        p.keyboard.press("f")
        expect(a.button("추종 끄기")).to_be_visible()
        a.button("추종 끄기").click()
        expect(a.button("추종 켜기")).to_be_visible()
        expect(p.locator(".record-btn.recording")).to_have_count(0,timeout=20000)
        assert a.takes()[0]["cond"]["freeTime"]
        print("Score OCR + verification + timing lock + follow keyboard OK")
    with demo() as a:
        a.open("N093")
        a.button("한 음으로 연습").click()
        a.open("N097")
        a.button("정렬 후 다시 측정").click()
        expect(a.tool).to_contain_text("실제 재측정")
        a.button("새 위치표로 연습").click()
        expect(a.button("곡으로 복귀").first).to_be_visible()
        print("Before/after remeasured")
