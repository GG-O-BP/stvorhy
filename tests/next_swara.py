"""Teacher-assigned movement labels and non-scoring drone practice."""
from next_driver import demo,expect
import re
with demo() as a:
    p,t=a.p,a.tool
    a.open('N140')
    deg=t.locator('[data-degree="2"]')
    def freq():
        return float(re.search(r'([\d.]+) Hz',deg.inner_text()).group(1))
    lo=freq()
    a.field('Sa ·',67)
    assert abs(freq()-lo*2)<.2
    deg.click()
    a.field('선택한 음 이름','R2')
    t.get_by_label("허용할 움직임").select_option('slide')
    expect(deg).to_contain_text("R2 · 2")
    a.field("지속음 (%)",0)
    a.field("리듬 반주 (%)",29)
    a.field("틴탈",155)
    a.shot('swara-settings')
    a.button('▶ 연습 합성음').click()
    t.locator(".tool-stop").click()
    a.button("● 도수로 녹음").click()
    expect(p.locator(".record-btn.recording")).to_be_visible()
    p.set_default_timeout(18000)
    expect(p.locator(".monitor .cent")).to_have_text("미끄러지기",timeout=12000)
    assert not re.search("낮음|높음|[0-9] ct",p.locator(".monitor").inner_text())
    a.shot('swara-live')
    expect(t).to_contain_text("실제 음의 움직임",timeout=16000)
    t.get_by_text("도수별 움직임과 청취",exact=True).click()
    expect(t).to_contain_text("R2 · 2 · 미끄러지기")
    row=a.takes()[0]
    assert row['match']==None and row["cond"]["intent"]=='기준음과 프레이즈',row
    print("N140 Sa shift, custom labels, motion during recording, no equal-tempered grade OK")
