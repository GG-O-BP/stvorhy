"""Listen on the guide word and recorded stroke without losing the loop."""
from next_driver import demo, expect
from views import FIXTURE, TRACE


def run(width, height):
    with demo(width, height, reduced_motion="reduce", has_touch=True) as app:
        p = app.p
        p.add_init_script(TRACE)
        p.evaluate(FIXTURE, 6.4)
        p.reload()
        app.button('레슨 기록').click()
        app.button('열기').click()
        timeline = p.locator('.timeline input')
        timeline.fill("2.28")
        app.button("이 음절 반복").click()
        timeline.fill("2.28")
        loop = p.locator('.loopbar').inner_text()
        p.wait_for_function("window.pitchDots.length>0")
        p.wait_for_timeout(150)
        app.shot("cue-"+str(width))
        xy = p.evaluate("pitchDots.slice().sort((a,b)=>a[1]-b[1])[0]")
        canvas = p.locator(".plot canvas")
        canvas.tap(position={"x":xy[0],"y":xy[1]})
        for guide in (False, True):
            if guide:
                p.locator('.phrase button').filter(has_text="에").first.tap()
            expect(app.button("일시 정지")).to_be_visible()
            expect(app.button("재생")).to_be_visible()
            assert abs(float(timeline.input_value()) - 2.03)<.001
            assert p.locator('.loopbar').inner_text()==loop
        timeline.fill("2.28")
        button=p.locator(".ink-key")
        for name in ["폭","입자","선","번짐"]:
            button.tap()
            assert button.get_attribute('aria-label').endswith(name)
            app.shot("cue-"+name+"-"+str(width))
        expect(timeline).to_have_value("2.28")
        print(width,"voice, guide, repeat, display changes and clock OK")


if __name__=="__main__":
    for size in [(390,844),(1380,910)]:
        run(*size)
