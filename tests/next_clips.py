"""User-visible checks on a local fake camera and optional two-audio-track test made with ffmpeg."""
import os,shutil,subprocess,struct,wave
from next_driver import demo,expect

ffmpeg=os.getenv("FFMPEG") or shutil.which("ffmpeg")
if ffmpeg:
    with demo(640,850) as a:
        p,t=a.p,a.tool
        media=a.folder/"original.webm"
        subprocess.run([ffmpeg,"-loglevel","error","-f","lavfi","-i",
        "color=c=blue:s=160x100:r=5:d=91,drawbox=c=red:w=160:h=100:t=fill:enable='between(t,1,3)'",
        "-f","lavfi","-i","sine=frequency=220:sample_rate=48000:duration=91",
        "-f","lavfi","-i","aevalsrc='0.3*sin(2*PI*if(between(t,1,3),660,330)*t)':s=48000:d=91",
        "-map","0","-map","1","-map","2","-c:v","libvpx","-c:a","libopus",str(media)],check=True)
        a.open("N104")
        a.field("제한 시간 (초)",90)
        t.locator('input[type=file]').first.set_input_files(media)
        expect(t).to_contain_text("시간 초과")
        expect(t.locator("img")).to_have_count(2)
        t.get_by_label("소개 처리").select_option("omit")
        expect(t).to_contain_text("본곡 시작 확인 필요")
        t.get_by_label("본곡 시작 확인 ·").check()
        a.field("본곡 시작 (초)",3)
        expect(t).not_to_contain_text("시간 초과")
        t.get_by_label("화면 방향").select_option("tall")
        expect(t).to_contain_text("화면 방향 다름")
        a.button("시작 소리 3초 듣기").click()
        p.wait_for_function("document.querySelector('.tool-detail video').currentTime>0.01")
        a.shot("audition")
        a.open("N116")
        t.locator('input[type=file]').first.set_input_files(media)
        a.field("자를 시작 (초)",1.1)
        a.field("자를 끝 (초)",2.6)
        expect(t.get_by_label("포함할 음성").locator("option")).to_have_count(3)
        t.get_by_label("포함할 음성").select_option("1")
        t.get_by_label("화면 포함 ·").uncheck()
        a.button("선택 범위만 만들기").click()
        expect(a.button("↓ Stvorhy-clip.wav")).to_be_disabled()
        t.get_by_label("앞뒤와 포함된 음성").check()
        # Download the existing File directly, even on a memory-constrained browser.
        p.evaluate("""() => {
          const read = File.prototype.arrayBuffer
          File.prototype.arrayBuffer = function () {
            if (this.name.startsWith("Stvorhy-clip.")) throw Error("full copy during save")
            return read.call(this)
          }
        }""")
        with p.expect_download() as out: a.button("↓ Stvorhy-clip.wav").click()
        with wave.open(str(out.value.path())) as f:
            assert f.getnchannels()==1 and f.getframerate()==44100 and abs(f.getnframes()-66150)<=2
            pcm=struct.unpack("<"+"h"*f.getnframes(),f.readframes(f.getnframes()))
            for n in range(0,len(pcm)-4410,4410):
                z=sum(1 for i in range(n,n+4409) if pcm[i]<0<=pcm[i+1])
                assert abs(z-66)<=1,z
        t.get_by_label("화면 포함 ·").check()
        expect(a.button("↓ Stvorhy-clip.wav")).to_have_count(0)
        a.button("선택 범위만 만들기").click()
        expect(t).to_contain_text("공유할 파일",timeout=16000)
        t.get_by_label("앞뒤와 포함된 음성").check()
        with p.expect_download() as out: a.button("↓ Stvorhy-clip.webm").click()
        clip=a.folder/"trimmed.webm"
        out.value.save_as(clip)
        assert clip.stat().st_size<media.stat().st_size
        a.open("N104")
        t.locator('input[type=file]').first.set_input_files(clip)
        expect(t.locator("img")).to_have_count(2)
        expect(t).to_contain_text("trimmed.webm")
        assert t.inner_text().count('♪ opus')==1
        # Only neutral padding or the red excerpt is allowed, never the excluded blue opening / ending.
        rgb=subprocess.check_output([ffmpeg,"-loglevel","error","-i",str(clip),"-map","0:v","-pix_fmt","rgb24","-f","rawvideo","-"])
        pixels=rgb[0::3]
        assert max(rgb[2::3])<32 and max(pixels)>220
        assert 5<=len(pixels)/(160*100)<=10
        t.locator('input[type=file]').first.set_input_files({"name":"bad.mp4","mimeType":"video/mp4","buffer":b"invalid"})
        expect(t).to_contain_text("원본은 유지됩니다.")
        expect(t.locator("img")).to_have_count(0)
        print("91s limit and intro rules OK; second audio only and WebM excerpt re-opened and decoded",flush=True)
else: print("Optional FFMPEG not provided, using fake camera only")
with demo(640,850,permissions=["microphone","camera"]) as a:
    t,p=a.tool,a.p
    a.practice()
    a.open("N103")
    a.button("90 s").click()
    expect(t.get_by_label("제한 시간에 소개 포함")).to_be_checked()
    a.button("이 제한으로 촬영 준비").click()
    expect(t.get_by_label("전체 제한")).to_have_value("90")
    for s in ["음성 녹음 및 기기 보관 동의","카메라 촬영 및 기기 보관 동의"]:t.get_by_label(s).check()
    a.textbutton("촬영 시작").click()
    a.textbutton("곡 시작").wait_for()
    p.wait_for_timeout(460)
    a.textbutton("곡 시작").click()
    p.wait_for_timeout(1300)
    a.textbutton("■").click()
    a.textbutton("제출 요건 점검").click()
    expect(t).to_have_attribute("data-tool","N104")
    expect(t).to_contain_text("앱에서 중단이 기록되지 않음")
    expect(t.locator("img")).to_have_count(2)
    a.textbutton("공유 범위 자르기").click()
    expect(t).to_have_attribute("data-tool","N116")
    a.button("선택 범위만 만들기").click()
    expect(t).to_contain_text("공유할 파일")
    print("N104 Prepared cut → filmed local rehearsal → integrity log → reopened clip OK")
