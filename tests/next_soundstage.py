"""Optional local Demucs test accepts a pinned ONNX file. Does not download a model."""
from next_driver import demo,expect,signal
import os, wave, time
from pathlib import Path
with demo(615,862) as a:
    p,tool=a.p,a.tool
    p.add_init_script("""const NativeWorker=window.Worker
    window.Worker=class extends NativeWorker{
     constructor(...args){super(...args)
       if(String(args[0]).includes('stems.worker')){
         this.addEventListener('message',e=>console.log('Demucs',e.data.error??e.data.n??'OK'))
         this.addEventListener('error',e=>console.log('stem error',e.message))
       }
     }
    }""")
    p.reload()
    p.locator(".studio").wait_for()
    p.on("console",lambda m:print(m.text[:200],flush=True) if m.type=="error" or m.text.startswith(("Demucs","stem error")) else None)
    a.open("N093")
    a.button('Cmaj7/B').click()
    expect(tool).to_contain_text("베이스 B2")
    tool.get_by_label("부를 음",exact=True).select_option(index=2)
    a.button("▶ 부를 음 E5").click()
    expect(tool.locator('.tool-stop')).to_be_visible()
    a.button("C/E").first.click()
    expect(tool.locator('.tool-stop')).to_have_count(0)
    expect(tool).to_contain_text("베이스 E2")
    a.button("한 음으로 연습").click()
    a.open("N094")
    expect(tool).to_contain_text("예상 시간")
    a.button("이 기기에서 분리").click()
    expect(tool).to_contain_text("분리 초안",timeout=30000)
    a.button("▶ 믹스").click()
    expect(tool.locator(".tool-stop")).to_be_visible()
    a.field("타격 성분 ×",.6)
    expect(tool.locator(".tool-stop")).to_have_count(0)
    with p.expect_download() as out:a.button("↓ 저역 성분 WAV").click()
    with wave.open(str(out.value.path())) as f:duration=f.getnframes()
    assert duration>44100*2
    a.button("기본 2트랙 유지").click()
    tool.locator("summary").filter(has_text="HT-Demucs").click()
    inp=tool.locator('input[type=file]')
    inp.set_input_files({"name":"unexpected.onnx","mimeType":"application/octet-stream","buffer":b"bad"})
    expect(tool).to_contain_text("일치하지")
    assert a.button("이 기기에서 분리").is_enabled()
    if os.getenv("STVORHY_DEMUCS"):
        inp.set_input_files(Path(os.environ["STVORHY_DEMUCS"]).resolve(),timeout=60000)
        expect(tool).to_contain_text("설치됨",timeout=30000)
        print("model ready",flush=True)
        t=time.time()
        a.button("이 기기에서 분리").click()
        tool.get_by_text("분리 초안").or_(tool.get_by_role("alert")).wait_for(timeout=180000)
        expect(tool).to_contain_text("분리 초안")
        print(time.time()-t,flush=True)
        a.shot("six-stems")
        for name in ["드럼","베이스","기타 악기","보컬","기타","피아노"]:
            with p.expect_download() as out:a.button("↓ "+name+" WAV").click()
            with wave.open(str(out.value.path())) as f:
                assert f.getnframes()==duration
                assert any(f.readframes(duration)),name
        a.button("기본 2트랙 유지").click()
        a.button("선택 모델 제거").click()
        expect(tool).to_contain_text("선택 설치")
    a.open("N095")
    extra=tool.locator('input[type=file]')
    short=a.folder/"short.wav"
    signal(short,(440,),1.1)
    extra.set_input_files(short)
    expect(tool).to_contain_text("길이가 달라")
    expect(a.button("복사본으로 연습")).to_be_disabled()
    full=a.folder/"chorus.wav"
    signal(full,(440,),duration/44100)
    extra.set_input_files(full)
    expect(a.button("복사본으로 연습")).to_be_enabled()
    for label in ['▶ 리드','▶ 코러스','▶ Δ','▶ 교체 후 추정']:
        a.button(label).click()
        expect(tool.locator(".tool-stop")).to_contain_text(label.replace('▶ ',''))
    a.shot('compare-swap')
    a.button("복사본으로 연습").click()
    expect(p.locator(".studio")).to_contain_text("성부 교체")
    a.button("곡으로 복귀").first.click()
    expect(p.locator(".studio")).not_to_contain_text("성부 교체")
    a.open("N095")
    tool.get_by_label("변경",exact=True).select_option("exclude")
    a.button("복사본으로 연습").click()
    expect(p.locator(".studio")).to_contain_text("평가 제외")
    a.button("곡으로 복귀").first.click()
    expect(p.locator(".studio")).not_to_contain_text("평가 제외")
    print("N093 N094 N095 bass and inversion, local separation, WAV export and chorus swap OK")
    if os.getenv("STVORHY_DEMUCS"):
        print("N094 optional six-track model OK")
