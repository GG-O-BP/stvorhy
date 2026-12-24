"""N122. Export real .stv files with synthetic audio, deliver them out of sequence."""
from next_lessons import assign, local, header
from next_driver import demo, expect


def cases():
    with demo(390, 844) as a:
        p, t = a.p, a.tool
        assign(a)
        a.button("과제·레슨").click()
        def field(label):
            return p.locator("dialog").get_by_role("combobox" if label == "대표본 선택" else "textbox", name=label, exact=True)
        def save(name, action):
            with p.expect_download() as dl:
                a.button(action+" 파일 저장").click()
            path = a.folder/(name+".stv")
            dl.value.save_as(path)
            return path
        def submit(i):
            field("대표본 선택").select_option("practice-0-"+str(i))
            field("학생 질문").fill("질문"+str(i))
            a.button("이 기기에 제출").click()
            return save("take-"+str(i), "제출")
        def answer(i):
            field("강사 피드백").fill(str(i)+"번째 안내")
            a.button("답변 저장").click()
            return save("answer-"+str(i), "피드백")
        original = local(p)
        take1 = submit(0)
        one, two = answer(1), answer(2)
        take2 = submit(1)
        three = answer(3)
        assert header(one.read_bytes())["feedback"]["at"] < header(two.read_bytes())["feedback"]["at"]
        p.evaluate("b=>localStorage.setItem('stvorhy-coach-v1/내 연습', JSON.stringify(b))", original)
        p.reload()
        p.locator(".studio").wait_for()
        a.open("N122")
        def task():
            return local(p)["tasks"][0]
        def bring(path):
            t.locator('input[accept=".stv"]').set_input_files(path)
            expect(a.button("별도 보관")).to_be_visible()
        def link(action="답장 추가"):
            a.button(action).click()
            expect(a.button("별도 보관")).not_to_be_visible()
        bring(two)
        expect(a.button("답장 추가")).to_be_disabled()
        link("별도 보관")
        bring(take1)
        link("새 제출 추가")
        assert task()["question"] == "질문0"
        a.button("다시 대조").click()
        link()
        assert task()["reply"]=="2번째 안내"
        bring(one)
        expect(t).to_contain_text("구판입니다")
        a.shot("reply-late")
        link()
        assert task()["reply"]=="2번째 안내"
        assert sorted(x["reply"] for x in task()["replies"])==["1번째 안내","2번째 안내"]
        bring(two)
        expect(a.button("답장 추가")).to_be_disabled()
        expect(a.button("별도 보관")).to_be_disabled()
        link("중복 건너뛰기")
        bring(take2)
        link("새 제출 추가")
        assert task()["question"] == "질문1"
        bring(three)
        link()
        before = task()
        assert before["reply"] == "3번째 안내" and len(before["prior"]) == 1
        bring(take1)
        expect(a.button("새 제출 추가")).to_be_disabled()
        link("중복 건너뛰기")
        a.button("별도 사본 지우기").click()
        expect(a.button("다시 대조")).to_have_count(0)
        assert before == task()
        print("N122 missing receipt, kept file, older and duplicate feedback, two submissions OK")


if __name__ == "__main__":
    cases()
