"""A cancelled microphone request must not lose a JP phrase, local note, or selected unit."""
from next_driver import demo, expect
from next_trainer import visible_controls


def verify(w, h, locale, title, label):
    with demo(w,h,locale=locale,permissions=[]) as a:
        p,t=a.p,a.tool
        a.open('JP')
        a.button(title).click()
        units=t.locator(".jp-units button")
        selected = units.nth(4)
        selected.click()
        note=t.get_by_label(label, exact=True)
        summary=note.locator('xpath=ancestor::details[1]/summary')
        summary.click()
        note.fill('keep this note')
        summary.click()
        sing=t.locator(".jp-primary button.primary").first
        expect(selected).to_have_attribute('aria-pressed','true')
        sing.click()
        warning=t.locator(".jp-mic-notice")
        expect(warning).to_be_visible(timeout=12000)
        expect(t).to_have_attribute('data-tool','JP')
        expect(t.locator(".jp-origin")).to_contain_text("スキスキ星人")
        expect(selected).to_have_attribute('aria-pressed','true')
        visible_controls(p, ".jp-studio > .jp-primary button")
        visible_controls(p, ".jp-mic-notice", 1)
        assert not a.takes()
        assert not p.locator('.record-btn.recording').count()
        a.shot('mic-denied-'+locale)
        prompt = t.locator(".jp-primary button:not(.primary)").first
        prompt.click()
        expect(t.locator(".jp-units [aria-current=step]")).not_to_have_count(0,timeout=4200)
        summary.click()
        expect(note).to_have_value('keep this note')
        summary.click()
        p.context.grant_permissions(["microphone"])
        sing.click()
        expect(p.locator(".record-btn.recording")).to_be_visible()
        expect(t.locator('.jp-review')).to_be_visible(timeout=24000)
        expect(warning).to_have_count(0)
        expect(selected).to_have_attribute('aria-pressed','true')
        summary.click()
        expect(note).to_have_value('')
        assert len(a.takes())==1
        assert p.evaluate("Object.values(localStorage).join('').includes('keep this note')")
        print(locale,w,h,'JP denied, kept selection and note, guide, retry after grant, exactly one recording OK', flush=True)


if __name__=='__main__':
    verify(320,568,"ko-KR","이 소절로 시작","다음 녹음에 남길 메모")
    verify(568,320,"ko-KR","이 소절로 시작","다음 녹음에 남길 메모")
    verify(390,844,"ja-JP","この一節で開始","次の録音のメモ")
    verify(640,320,"en-US","Use this phrase","Note for next take")
