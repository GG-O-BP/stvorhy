"""Interleaved parts, rests, unknown symbols and an external MusicXML revision."""
from next_driver import demo,expect
from next_scores import png
from next_alignment import xml,change

def photo():
    with demo(390,844) as a:
        p,t=a.p,a.tool
        a.open("N098")
        source=t.locator("input[accept*=image]")
        source.set_input_files({"name":"empty.png","mimeType":"image/png","buffer":png(True)})
        a.button("이 오선에서 찾기").click()
        expect(t).to_contain_text("읽힌 음표가 없습니다")
        expect(a.button("직접 입력")).to_be_enabled()
        expect(t.get_by_label("악보 열기")).to_have_count(1)
        a.button("+ 다음 기호").click()
        expect(a.button('확인하고 다음')).to_be_disabled()
        a.button('후보 제거').click()
        source.set_input_files({"name":"pair.png","mimeType":"image/png","buffer":png()})
        a.button("이 오선에서 찾기").click()
        mark=t.get_by_label("확인할 기호")
        mark.select_option(index=3)
        def field(key,value):
            change(t.get_by_label(key,exact=True),value)
        def accept():
            a.button('확인하고 다음').click()
        field('성부',2)
        field('마디',2)
        field('박 수',4)
        accept()
        field('박 수',2)
        for _ in range(3):accept()
        missing=t.get_by_role("button").filter(has_text="빠진 마디")
        expect(missing).to_have_count(2)
        a.shot("missing-rest")
        check=t.get_by_label("조표·쉼표와 빠진 기호 확인")
        check.check()
        expect(a.button("악보 편집으로")).to_have_count(0)
        for _ in range(2):
            missing.first.click()
            expect(check).not_to_be_checked()
            expect(a.button("확인하고 다음")).to_be_disabled()
            t.get_by_label("종류",exact=True).select_option('rest')
            field("박 수",4)
            accept()
        expect(missing).to_have_count(0)
        check.check()
        a.button('▶ #1').click()
        expect(t.locator('.tool-stop')).to_contain_text('#1')
        a.button('▶ #2').click()
        expect(t.locator('.tool-stop')).to_contain_text('#2')
        a.shot("parts-preview")
        a.button('악보 편집으로').click()
        a.button('내보내기 전 비교').click()
        a.button('MusicXML').click()
        expect(t).to_contain_text("바뀐 곳 · 0")
        print('N098 blank image, manual entry, missing whole measures, two separate parts, rests, export OK',flush=True)

def compare():
    with demo() as a:
        t=a.tool
        a.open("N099")
        original=xml()
        t.get_by_label("악보 열기").set_input_files(original)
        expect(t).to_contain_text('60 BPM')
        a.button('MusicXML').click()
        expect(t).to_contain_text("바뀐 곳 · 0")
        data=original['buffer'].decode().replace('tempo="60"','tempo="90"')
        for key in 'DG':
            data=data.replace(f'<pitch><step>{key}</step><octave>4</octave></pitch>','<rest/>')
        data=data.replace('<step>A</step><octave>4</octave></pitch>','<step>A</step><octave>4</octave></pitch><lyric><text>あ</text></lyric>')
        t.get_by_label("저장한 파일과 비교").set_input_files(dict(original,name="revision.musicxml",buffer=data.encode()))
        result=t.locator('.tool-line').filter(has_text="revision.musicxml")
        expect(result).to_contain_text("90 BPM")
        expect(result).to_contain_text('5 → 3')
        expect(result).to_contain_text('♪5 가사')
        expect(result).not_to_contain_text('높이')
        expect(result).not_to_contain_text('시작')
        expect(result).to_contain_text('템포')
        a.shot("outside-revision")
        print('N099 changed tempo and lyric, two skipped notes, unaffected pitches and starts OK',flush=True)

if __name__=='__main__':
    photo()
    compare()
