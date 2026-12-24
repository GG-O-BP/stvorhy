"""The lesson enclosure follows the verified excerpt and is cleared on a new submission."""
from next_driver import demo,expect
from next_lessons import assign,header
from next_alignment import change
import io,wave


def reply(a):
    with a.p.expect_download() as out:a.button("제출 파일 저장").click()
    raw=out.value.path().read_bytes()
    h=header(raw)
    if not h.get('response'):
        assert len(h['assets'])==1 and set(h['assets'][0][1]['song'])=={'name','uid','duration','kind'}
        assert not h.get('media') and b'RIFF' not in raw
        return
    asset=next(v for k,v in h['assets'] if k==h['response']['id'])
    begin=36+int.from_bytes(raw[32:36],'big')+asset['binary']
    return raw[begin:begin+asset['bytes']]


def attachment():
    with demo(390,844) as a:
        p=a.p
        assign(a)
        a.button('과제·레슨').click()
        panel=p.locator('dialog')
        def field(name):return panel.get_by_label(name,exact=True)
        field('대표본 선택').select_option("practice-0-0")
        a.button("이 기기에 제출").click()
        def add():field("제출 파일에만 붙일 음성·영상").set_input_files(a.folder/'input.wav')
        add()
        field("첨부 범위 자르기").check()
        change(field("자를 시작 (초)"),1)
        change(field("자를 끝 (초)"),4)
        a.button('선택 범위만 만들기').click()
        expect(a.button("이 범위만 첨부")).to_be_disabled(timeout=14000)
        a.button("끝 2초 확인").click()
        expect(field("공유 파일 미리 듣기")).to_be_visible()
        p.wait_for_function("document.querySelector('audio[aria-label=\"공유 파일 미리 듣기\"]').currentTime>=1")
        field("앞뒤와 포함된 음성을 확인했습니다.").check()
        a.button("이 범위만 첨부").click()
        with wave.open(io.BytesIO(reply(a))) as f:
            assert f.getframerate()==44100 and f.getnframes()==132300
        change(field("자를 끝 (초)"),.75)
        expect(a.button("선택 범위만 만들기")).to_be_disabled()
        assert reply(a) is None
        a.button("첨부 빼기").click()
        assert reply(a) is None
        add()
        field("첨부 범위 자르기").uncheck()
        field('대표본 선택').select_option("practice-0-2")
        a.button("이 기기에 제출").click()
        expect(panel).not_to_contain_text("선택한 원본 전체 포함")
        assert reply(a) is None
        print("N116 three exact WAV seconds in a real submission, no original after edit, detach or replacement")


if __name__=='__main__':attachment()
