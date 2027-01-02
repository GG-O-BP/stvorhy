"""Graph placement, recording and exported captions with a synthetic local lesson."""

import os
import shutil
import tempfile
import zipfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

URL = os.getenv("STVORHY_URL", "http://127.0.0.1:1421")
VIEWS = ("피치-볼륨", "스펙트로그램-파형", "통합")
TABLE = " + 음향 분석(수치표)"
HARMONICS = " + 주파수 스펙트럼·배음 레벨"
MOVIES = (VIEWS[0], *(view + suffix for view in VIEWS[1:] for suffix in ("", TABLE, TABLE + HARMONICS)))
SIZES = [
    (1380, 910),
    (390, 844),
    (370, 580),
    (320, 640),
    (844, 390),
    (834, 1112),
    (1280, 720),
    (568, 320),
    (360, 640),
]
# Non-zero recording start, soft attack, harmonics, rests, clipping and a pitch gap.
FIXTURE = """async options => {
    const duration = options.duration ?? options
    const tone = options.tone
    const db=await new Promise((resolve,reject)=>{
      const q=indexedDB.open('stvorhy',1)
      q.onsuccess=()=>resolve(q.result)
      q.onerror=reject
    })
    const tx=db.transaction(['audio','index'],'readwrite')
    const id='practice', name='가나 발음 · 합성 검사'
    const notes=[60,62,64,67,67,65,64,62,60,60]
    const cues=Array.from('아이우에오카키쿠케코',(text,i)=>({t:.35+i*.56,text}))
    function signal(voice, frequency=tone) {
      const start=voice?.32:0, samples=new Float32Array(Math.round((duration-start)*44100)),frames=[]
      let phase=0
      for(let j=0;j<Math.round(duration/.016);j++){
        const t=j*.016, n=(t-.35)/.56,i=Math.floor(n),u=n-i
        if(t<start)continue
        const delta=voice?-.18+.18*Math.sin(34*t)-(i===3?.52:0)+.33*u:0
        const [cents,db]=(voice && j*16%1000>=800 && options.steps?.[Math.floor(t)]) || [0,0]
        const hz=tone ? frequency * 2**(cents/1200) : (i>=0 && i<notes.length && u<.95 ? 440*2**((notes[i]+delta-69)/12) : 0)
        const gain=tone ? .2 * 10**(db/20) : hz?(.24+.14*Math.sin(7*t))*(Math.sin(Math.PI*u)**.55)*(1+.15*Math.sin(78*t)):0
        const level=gain?20*Math.log10(gain/Math.SQRT2):-110
        frames.push({t,hz:voice&&t>=1.58&&t<1.75?0:hz,confidence:1,clarity:1,level,peak:level+3,air:0,ring:0,center:hz*2})
        for(let k=Math.round((t-start)*44100);k<Math.round((t+.016-start)*44100);k++){
          phase+=2*Math.PI*hz/44100
          samples[k]=gain*(Math.sin(phase)+.35*Math.sin(phase*2)+.23*Math.sin(phase*3)+.12*Math.sin(phase*5)+.092*Math.sin(13*phase)+.07*Math.sin(17*phase))
        }
      }
      if(voice)samples[44100]=1
      return {samples,frames,start}
    }
    const song={id,name,uid:id,kind:'내 파일',duration,student:signal(true),guide:signal(false),lyrics:tone?undefined:{language:'ko',cues}}
    if(options.duet) song.duet=signal(false, options.duet)
    const summary={id,profile:'내 연습',role:'수강생',title:name,source:id,goal:'',created:Date.now(),seconds:duration-.32,match:null,notes:[]}
    tx.objectStore('index').put(summary,id)
    tx.objectStore('audio').put(song,id)
    await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject})
    db.close()
}"""
TRACE = """
window.words=[]
window.pitchRows=[]
window.pitchDots=[]
window.pitchMarks=[]
window.pitchHead=null
window.differences=[]
window.cents={}
const clear=CanvasRenderingContext2D.prototype.clearRect
CanvasRenderingContext2D.prototype.clearRect=function(...args){
  if(this.canvas.closest('.plot') && !args[0] && !args[1]) {
    window.pitchRows=[]
    window.pitchDots=[]
    window.pitchMarks=[]
    window.pitchHead=null
    window.differences=[]
  }
  return clear.apply(this,args)
}
const arc=CanvasRenderingContext2D.prototype.arc
CanvasRenderingContext2D.prototype.arc=function(x,y,...args){
  if(this.canvas.closest('.plot')) pitchDots.push([x,y])
  return arc.call(this,x,y,...args)
}
const roundRect=CanvasRenderingContext2D.prototype.roundRect
CanvasRenderingContext2D.prototype.roundRect=function(x,y,w,h,...rest){
  if(this.canvas.closest('.plot')) pitchMarks.push([x,y,w,h])
  return roundRect.call(this,x,y,w,h,...rest)
}
const move=CanvasRenderingContext2D.prototype.moveTo
CanvasRenderingContext2D.prototype.moveTo=function(x,y){
  if(!pitchHead && Math.abs(this.lineWidth-1.4)<.001 && this.canvas.closest('.plot')) window.pitchHead=[x,y]
  return move.call(this,x,y)
}
// Read the singer's centre line and the outer edges of its green fill
// beside the playhead. These fixtures use one CSS pixel per canvas pixel.
window.pitchStroke=(offset=-2)=>{
  if(!pitchHead) return null
  const c=document.querySelector('.plot canvas'), [x,top]=pitchHead
  const data=c.getContext('2d').getImageData(Math.floor(x)+offset,0,1,c.height).data
  const line=[], fill=[]
  // The optional deviation strip repeats this colour below the melody.
  const bottom=pitchDots.length ? pitchDots[0][1]-6 : c.height-4
  for(let y=Math.ceil(top)+10; y<bottom; y++){
    const i=4*y, r=data[i], g=data[i+1], b=data[i+2], a=data[i+3]
    if(a>220 && r>180 && g>120 && b<155 && r-b>45) line.push(y)
    if(a>120 && g>150 && g-r>25 && g-b>15 && b>100) fill.push(y)
  }
  if(!line.length) return null
  const y=(line[0]+line.at(-1)+1)/2
  // The dark pitch gap can cover the inner half, so use the exposed radius.
  const radius=fill.length ? Math.max(y-fill[0],fill.at(-1)+1-y) : 0
  return [x,y,2*radius]
}
const bar=CanvasRenderingContext2D.prototype.fillRect
CanvasRenderingContext2D.prototype.fillRect=function(x,y,w,h){
  if(this.canvas.closest('.plot') && x+w===48 && (w===5||w===9) && h===1) pitchRows.push(y)
  return bar.call(this,x,y,w,h)
}
const fill=CanvasRenderingContext2D.prototype.fillText
CanvasRenderingContext2D.prototype.fillText=function(text,x,y,...rest){
  if(this.canvas.closest('.plot')){
    if (x<48 && ['0 ct','−100'].includes(text)) cents[text]=y
    if (x>=48 && (text.endsWith(' ct') || text.endsWith(' dB'))) differences.push(text)
  }
  if(this.canvas.closest('.plot,.sonogram') && [...'아이우에오카키쿠케코'].includes(text))
    words.push([this.canvas.getAttribute('aria-label'), text,x,y])
  return fill.call(this,text,x,y,...rest)
}
"""
GEOMETRY = """() => {
    const main=document.querySelector('main'), footer=document.querySelector('footer')
    const shape=[...main.querySelectorAll('canvas')].map(el=>{
      const {left,top,right,bottom,width,height}=el.getBoundingClientRect()
      return [left,top,right,bottom,width,height]
    })
    const visible=shape.every(([l,t,r,b,w,h])=>l>=0&&t>=0&&r<=innerWidth+.6&&
      b<=footer.getBoundingClientRect().top+.6&&h>=12&&Math.abs(l-shape[0][0])<.6&&Math.abs(r-shape[0][2])<.6)
    const rec=document.querySelector('.record-btn'), box=rec.getBoundingClientRect()
    const hit=rec.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2))
    return {shape, visible, hit, scroll:main.scrollHeight-main.clientHeight,overflow:document.body.scrollWidth-innerWidth}
}"""


def run(browser, out):
    page = browser.new_page(
        locale="ko-KR",
        viewport={"width": 1380, "height": 910},
        service_workers="block",
        permissions=["microphone"],
        has_touch=True,
    )
    page.set_default_timeout(12000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on(
        "request",
        lambda req: (
            errors.append(req.url)
            if req.url.startswith("http") and not req.url.startswith(URL)
            else None
        ),
    )
    page.add_init_script(TRACE)
    page.goto(URL)

    def button(name):
        return page.get_by_role("button", name=name, exact=True)

    def title(name):
        return page.get_by_title(name, exact=True)

    def tab(i):
        return page.get_by_role("tab", name=VIEWS[i], exact=True)

    def shot(name):
        page.evaluate("document.fonts.ready")
        page.mouse.move(1, 1)
        page.wait_for_timeout(180)
        page.screenshot(path=out / f"{name}.png")

    def check(n=5):
        info = page.evaluate(GEOMETRY)
        assert info["hit"] and info["visible"] and len(info["shape"]) == n, info
        assert max(info["scroll"], info["overflow"]) <= 1, info

    def words(expected):
        labels = page.evaluate("words")
        assert (
            any(text == "에" for graph, text, x, y in labels)
            if expected
            else not labels
        ), labels
        assert all(graph == "음정과 볼륨 시간 그래프" for graph, *_ in labels), labels
        page.evaluate("words=[]")

    def chart_pixels():
        # Compare the complete canvases, including any old playhead left behind.
        return page.locator(".plot canvas, .sonogram > canvas").evaluate_all("""async canvases =>
            Promise.all(canvases.map(async c => {
                const pixels = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
                return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', pixels)))
            }))""")

    def open_lesson(seconds):
        page.evaluate(FIXTURE, seconds)
        page.reload()
        button("레슨 기록").click()
        button("열기").click()
        expect(page.locator(".now strong")).to_have_text("가나 발음 · 합성 검사")

    expect(tab(0)).to_have_attribute("aria-selected", "true")
    open_lesson(6.4)
    page.locator(".timeline input").fill("2.28")
    shot("pitch")
    words(True)
    # '에' is 38 cents low. Only the separate deviation strip has a dot.
    pitch, [delta], marks = page.evaluate("[pitchStroke(), pitchDots, pitchMarks]")
    assert pitch and not marks
    assert page.evaluate("differences") == ["−38 ct", "0.0 dB"]
    zero, low = page.evaluate("[cents['0 ct'],cents['−100']]")
    assert pitch[0] == delta[0] and pitch[1] < zero < delta[1] < low
    assert abs((delta[1] - zero) / (low - zero) - 0.38) < 0.001
    page.locator(".timeline input").fill("1.66")
    assert page.evaluate("[pitchDots, pitchMarks, differences]") == [[], [], []]  # the input drops out
    page.locator(".timeline input").fill("2.28")
    # Horizontal zoom, a rest and a jump to another register leave the
    # spacing and position of every semitone in the song unchanged.
    for _ in range(4):
        title("확대").click()
        assert page.evaluate("pitchDots[0][1]") == delta[1]
    ruler = page.evaluate("pitchRows")
    assert len(ruler) >= 13
    for t in ("0.08", "0.53", "2.28", "4.40", "6.20"):
        page.locator(".timeline input").fill(t)
        assert page.evaluate("pitchRows") == ruler
    page.locator(".timeline input").fill("2.28")
    for _ in range(4):
        title("축소").click()
        assert page.evaluate("pitchRows") == ruler
    button("가이드").click()
    assert page.evaluate("pitchStroke()")
    assert page.evaluate("[pitchDots, pitchMarks, differences]") == [[], [], []]
    assert page.locator(".plot canvas").get_attribute("aria-description") is None
    title("꽉 찬 화면").click()
    check(1)
    expect(page.locator(".phrase")).to_have_count(0)
    page.keyboard.press("Escape")
    expect(title("꽉 찬 화면")).to_be_focused()
    expect(button("가이드")).to_have_attribute("aria-pressed", "false")
    button("가이드").click()
    words(True)
    tab(0).focus()
    page.keyboard.press("ArrowRight")
    expect(tab(1)).to_be_focused()
    shot("spectrum")
    page.locator(".waveform").last.hover()
    expect(page.locator(".sonogram").first).to_contain_text("RMS")
    expect(page.locator(".sonogram").last).to_contain_text("RMS")
    expect(page.locator(".signal-probe")).to_be_visible()
    title("파형을 선형 진폭으로 보기").click()
    shot("linear")
    for _ in range(16):
        title("확대").click()
    expect(title("확대")).to_be_disabled()
    shot("samples")
    for _ in range(16):
        title("축소").click()
    title("파형을 데시벨로 보기").click()
    words(False)
    expect(page.locator(".cue-strip,.phrase")).to_have_count(0)
    title("꽉 찬 화면").click()
    shot("spectrum-full")
    check(4)
    words(False)
    title("꽉 찬 화면 닫기").click()
    tab(2).click()
    shot("combined")
    words(True)
    original = chart_pixels()
    assert len(original) == 5
    # Move within the same note, then cross a label boundary.
    page.locator(".timeline input").fill("2.30")
    assert all(a != b for a, b in zip(original, chart_pixels(), strict=True))
    page.locator(".timeline input").fill("2.28")
    assert chart_pixels() == original
    # A different pitch invalidates the highlighted row but leaves the
    # volume plot reusable. Returning must restore the full original image.
    page.locator(".timeline input").fill("3.35")
    assert chart_pixels()[0] != original[0]
    page.locator(".timeline input").fill("2.28")
    assert chart_pixels() == original
    page.locator(".plot").get_by_role("button", name="에", exact=True).click()
    # A syllable plays the guide once, then rewinds. Compare pixels and
    # caption draws at a stationary playhead, including on slower devices.
    expect(button("일시 정지")).to_be_visible()
    expect(button("재생")).to_be_visible(timeout=12000)
    assert abs(float(page.locator(".timeline input").input_value()) - 2.03) < 0.01
    assert all(a != b for a, b in zip(original, chart_pixels(), strict=True))
    page.locator(".timeline input").fill("2.28")
    assert chart_pixels() == original
    words(True)
    button("발음").click()
    words(False)
    button("발음").click()
    words(True)
    for w, h in SIZES:
        page.set_viewport_size(dict(width=w, height=h))
        shot(f"combined-{w}")
        check()
        title("꽉 찬 화면").click()
        shot(f"full-{w}")
        check()
        title("꽉 찬 화면 닫기").click()
        expect(tab(2)).to_have_attribute("aria-selected", "true")
    print("Pitch-only Hangul and aligned plots verified at", SIZES, flush=True)
    page.set_viewport_size(dict(width=1380, height=910))
    wave = page.locator(".waveform").last
    box = wave.bounding_box()

    def point(frac):
        return box["x"] + 48 + (box["width"] - 58) * frac, box["y"] + 12

    page.mouse.click(*point(0.25))
    assert abs(float(page.locator(".timeline input").input_value()) - 1.6) < 0.01
    page.mouse.move(*point(0.25))
    page.mouse.down()
    page.mouse.move(*point(0.75), steps=4)
    page.mouse.up()
    expect(page.locator(".loopbar")).to_contain_text("00:01.60")
    button("구간 확대").click()
    shot("loop")
    check()
    page.set_viewport_size(dict(width=568, height=320))
    shot("loop-small")
    check()
    title("꽉 찬 화면").click()
    page.set_viewport_size(dict(width=320, height=640))
    check()
    title("반복 해제").click()
    title("꽉 찬 화면 닫기").click()
    page.set_viewport_size(dict(width=1380, height=910))
    page.locator(".timeline input").fill("2.28")
    title("내보내기").click()
    for label in VIEWS:
        page.get_by_role("checkbox", name=label + " 영상", exact=True).check()
    shot("formats")
    with page.expect_download(timeout=90000) as info:
        page.locator(".take-export button.primary").click()
    archive = out / "analysis.zip"
    info.value.save_as(archive)
    with zipfile.ZipFile(archive) as z:
        assert len(z.namelist()) == 4
        z.extractall(out)
    decoder = browser.new_page()
    decoder.set_content(
        '<style>*{margin:0}canvas{display:block}</style><input type="file"><canvas></canvas>'
    )
    for i, label in enumerate(VIEWS):
        decoder.locator("input").set_input_files(next(out.glob(f"*-{label}.webm")))
        decoder.locator("input").evaluate("""async el=>{
            const v=window.v=document.createElement('video')
            v.muted=true
            v.src=URL.createObjectURL(el.files[0])
            await new Promise((ok,fail)=>{v.onloadeddata=ok;v.onerror=fail})
        }""")
        for j, position in enumerate([0.13, 1.96, 2.52, 5.45]):
            result = decoder.evaluate(
                """async t=>{
                await new Promise((ok,fail)=>{v.onseeked=ok;v.onerror=fail;v.currentTime=t})
                const c=document.querySelector('canvas'), ctx=c.getContext('2d')
                c.width=v.videoWidth;c.height=v.videoHeight
                ctx.drawImage(v,0,0)
                const data=ctx.getImageData(c.width/2-18,c.height-58,36,34).data
                let bright=0
                for(let k=0;k<data.length;k+=4) if(data[k+1]>160&&data[k+1]-data[k+2]>35)bright++
                return [bright,c.width,c.height,v.duration]
            }""",
                position,
            )
            decoder.locator("canvas").screenshot(path=out / f"movie-{i}-{j}.png")
            assert (
                result[0] > 35
                and result[1:3] == [960, 1080 if i == 2 else 540]
                and abs(result[3] - 6.08) < 0.06
            ), result
    print("All decoded caption strips including non-zero take origin OK", flush=True)
    # Leave a silent tail for the manual stop. On a busy machine the two
    # screenshots and view switches can outlast the original 6.4 s lesson.
    open_lesson(24)
    tab(2).click()
    page.set_viewport_size(dict(width=390, height=844))
    page.locator(".timeline input").fill("0.35")
    title("녹음 시작").click()
    expect(title("녹음 중지")).to_be_visible()
    page.wait_for_timeout(520)
    check()
    shot("microphone")
    tab(1).click()
    page.evaluate("words=[]")
    page.wait_for_timeout(120)
    words(False)
    expect(page.locator(".cue-strip,.phrase")).to_have_count(0)
    tab(2).click()
    title("꽉 찬 화면").click()
    check()
    shot("microphone-full")
    title("녹음 중지").click()
    expect(page.locator(".toast")).to_contain_text("저장했습니다")
    check()
    title("꽉 찬 화면 닫기").click()
    button("레슨 기록").click()
    expect(page.locator("article.record")).to_have_count(2)
    assert not errors, errors
    print("Recording across views and full screen, single new history item OK")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        out = Path(os.getenv("STVORHY_SHOTS", tmp))
        out.mkdir(exist_ok=True, parents=True)
        browser = pw.chromium.launch(
            executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
            args=["--use-fake-device-for-media-stream", "--mute-audio"],
        )
        run(browser, out)
        browser.close()
