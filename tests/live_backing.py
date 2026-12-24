"""Free practice with a synthetic mic. Optional real models, never fetch external assets."""

import argparse
import json
import struct
from pathlib import Path

from next_driver import demo, expect

ENDPOINT = "ws://127.0.0.1:1437/stvorhy/mrt3/v1"
METER = """() => {
  // Observe the actual Web Audio destination, leaving its routing intact.
  const connect = AudioNode.prototype.connect
  window.levels = []
  window.strikes = 0
  window.blocks = 0
  const start = OscillatorNode.prototype.start
  OscillatorNode.prototype.start = function(...args) {
    if (this.type === 'custom') window.strikes++
    return start.apply(this, args)
  }
  AudioNode.prototype.connect = function(dest, ...args) {
    if (dest === this.context.destination && this instanceof GainNode) {
      const meter = this.context.createAnalyser()
      connect.call(this, meter)
      const buffer = new Float32Array(meter.fftSize)
      setInterval(() => {
        meter.getFloatTimeDomainData(buffer)
        levels.push(Math.max(...buffer))
      }, 25)
    }
    if (this instanceof AudioBufferSourceNode && this.buffer?.sampleRate === 48000 &&
        this.buffer.length === 1920 && this.buffer.numberOfChannels === 2) window.blocks++
    return connect.call(this, dest, ...args)
  }
}"""


def dry_take(a):
    expect(a.p.locator(".toast")).to_contain_text("레슨 기록에 저장", timeout=18000)
    rows = a.takes()
    assert len(rows) == 1
    info = a.p.evaluate("""async id => {
      const db=await new Promise(r=>{const q=indexedDB.open('stvorhy');q.onsuccess=()=>r(q.result)})
      const song=await new Promise(r=>{
        const req=db.transaction('audio').objectStore('audio').get(id)
        req.onsuccess=()=>r(req.result)
      })
      db.close()
      return [!!song.guide,!!song.backing,song.student.samples.length,song.student.frames.filter(f=>Math.abs(f.hz-220)<3).length]
    }""", rows[0]["id"])
    assert info[:2] == [False, False] and info[2] > 22050 and info[3] > 5, info


def selection():
    with demo(320, 640, permissions=[], reduced_motion="reduce") as a:
        p = a.p
        commands = []

        def inventory(ws):
            def packet(msg):
                commands.append(msg)
                ws.send("models test q4")
            ws.on_message(packet)

        p.route_web_socket(ENDPOINT, inventory)
        a.button("실시간 반주").press("Enter")
        models = p.locator(".band-models button")
        expect(models).to_have_count(4)
        box = [b.bounding_box() for b in models.all()]
        assert all(b["width"] >= 48 and b["y"] == box[0]["y"] for b in box)
        density = [b.locator("path").count() for b in models.all()]
        assert all(a < b for a, b in zip(density, density[1:]))
        a.button("NanoMaestro RT Light").press("ArrowLeft")
        expect(a.button("MRT3 Q8_0")).to_be_focused()
        expect(a.button("MRT3 Q8_0")).to_have_attribute("aria-pressed", "true")
        expect(a.button("다시 확인")).to_be_visible()
        expect(a.button("반주와 연습")).to_have_count(0)
        p.keyboard.press("ArrowLeft")
        expect(a.button("MRT3 Q4_K_M")).to_be_focused()
        expect(a.button("반주와 연습")).to_be_in_viewport(ratio=1)
        a.button("반주와 연습").click()
        expect(p.locator(".toast")).to_contain_text("마이크 권한")
        assert commands == ["models"] and not a.takes()
        print("Four model choices, keyboard, missing weights and denied microphone OK")


def mrt_fixture():
    # This is a transport fixture. PCM playback, clock and microphone are real.
    with demo(320, 640) as a:
        p = a.p
        p.evaluate(METER)
        requests, samples = [], []
        stalled = False

        def connect(ws):
            def packet(msg):
                if msg == "models":
                    ws.send("models test q4 q8")
                elif isinstance(msg, str):
                    requests.append(msg)
                    ws.send("ready " + msg[:2] + " 5")
                else:
                    assert len(msg) == 3840
                    samples.append(max(struct.unpack("<1920h", msg)))
                    if not stalled:
                        ws.send(b"".join(msg[i:i+2] * 2 for i in range(0, len(msg), 2)))
            ws.on_message(packet)

        p.route_web_socket(ENDPOINT, connect)
        a.button("실시간 반주").click()
        p.locator(".band-models button").nth(2).click()
        p.locator(".live-backing select").select_option("3")
        assert not requests
        a.button("반주와 연습").click()
        expect(p.locator(".band-control")).to_have_text("Q4")
        p.wait_for_function("blocks > 15 && Math.max(...levels) > .01")
        assert requests == ["q4 3"] and max(samples) > 1000
        a.button("실시간 반주").click()
        p.get_by_label("반주 음량").fill("0")
        p.wait_for_timeout(430)
        assert p.evaluate("Math.max(...levels.slice(-4)) < .001")
        p.get_by_label("반주 음량").fill("60")
        p.locator(".band-models button").nth(3).click()
        p.locator(".live-backing select").select_option("1")
        a.button("반주 바꾸기").click()
        expect(p.locator(".band-control")).to_have_text("Q8")
        p.wait_for_function("Math.max(...levels.slice(-6)) > .01")
        assert requests == ["q4 3", "q8 1"]
        assert not a.takes()
        a.button("녹음 시작").click()
        expect(p.locator(".band-control")).to_have_text("Q8")
        p.wait_for_timeout(1050)
        stalled = True
        expect(p.locator(".toast")).to_contain_text("반주 생성이 늦어")
        expect(a.button("녹음 중지")).to_be_visible()
        count = len(samples)
        p.wait_for_timeout(400)
        assert len(samples) == count
        a.button("녹음 중지").click()
        dry_take(a)
        print("MRT3 fixture: Q4/Q8 selection, PCM, live volume, overload and mic-only take OK")


MOBILE = dict(
    device_scale_factor=2.75, is_mobile=True, has_touch=True,
    user_agent="Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/133.0.0.0 Mobile Safari/537.36",
)

WORKERS = """() => {
  Object.defineProperty(navigator, 'hardwareConcurrency', {value: 4})
  Object.defineProperty(navigator, 'deviceMemory', {value: 2})
  window.jobs = []
  window.Worker = class extends Worker {
    constructor(url, opts) {
      const name = new URL(url).pathname.split('/').pop().split('-')[0]
      if (window.rejectWorker === name) throw new Error('Unavailable worker')
      super(url, opts)
      const job = {name, worker: this, count: 0, closed: false}
      jobs.push(job)
      this.addEventListener('message', event => {
        job.count++
        if (name === 'nano.worker' && event.data?.notes && window.delayPiano) {
          // The worker only gets a request within 460 ms of its deadline.
          // Hold one complete response beyond that horizon plus 180 ms.
          window.delayPiano = false
          event.stopImmediatePropagation()
          const data = event.data
          setTimeout(() => {
            window.heldAt = strikes
            this.dispatchEvent(new MessageEvent('message', {data}))
            window.scheduledOnReply = strikes === heldAt + data.notes.length
          }, 800)
        }
      })
    }
    terminate() {
      jobs.find(job => job.worker === this).closed = true
      super.terminate()
    }
  }
}"""


def install_light(a, root):
    p = a.p
    pack = json.loads(Path("tools/engine-packs.json").read_text())["nano-light"]
    files = {pack["url"] + name: root / "nano-light" / name for name in pack["files"]}
    p.route("https://huggingface.co/**", lambda r: r.fulfill(
        path=files[r.request.url], headers={"Access-Control-Allow-Origin": "*"}))
    a.button("실시간 반주").tap()
    a.button("모델 설치").tap()
    expect(a.button("반주와 녹음")).to_be_enabled(timeout=45000)
    assert sorted(a.errors) == sorted(files), a.errors
    a.errors.clear()
    p.unroute("https://huggingface.co/**")


def mobile_light(root):
    # Cold start directly into a take. Load the pinned Light files locally,
    # exercise the real inference workers and keep system animations enabled.
    with demo(390, 844, **MOBILE) as a:
        p = a.p
        p.set_default_timeout(20000)
        p.evaluate(METER)
        p.evaluate(WORKERS)
        install_light(a, root)
        a.button("반주와 녹음").tap()
        expect(p.locator(".band-control")).to_have_text("Light", timeout=20000)
        p.wait_for_function("strikes >= 4 && Math.max(...levels) > .003")
        p.evaluate("window.delayPiano = true")
        p.wait_for_timeout(10500)
        expect(p.locator(".band-control")).to_have_text("Light")
        assert p.evaluate("window.scheduledOnReply && strikes > heldAt"), "Delayed chord missed the audio queue"
        names = p.evaluate("jobs.map(j => j.name)")
        assert names.count("inference.worker") == 1 and "nano.worker" in names, names
        assert "beat.worker" not in names and "movie.worker" not in names, names
        a.shot("light-mobile-record")
        # A lost backing worker must release only its own resources.
        p.evaluate("""() => {
          const piano = jobs.find(j => j.name === 'nano.worker')
          piano.worker.dispatchEvent(new MessageEvent('message', {data: null}))
          if (!piano.closed) throw Error('piano still active')
        }""")
        expect(a.button("녹음 중지")).to_be_visible()
        p.wait_for_timeout(750)
        a.button("녹음 중지").tap()
        dry_take(a)
        stats = p.evaluate("""async id => {
          const db = await new Promise(r => {const q=indexedDB.open('stvorhy');q.onsuccess=()=>r(q.result)})
          const song = await new Promise(r => {
            const req = db.transaction('audio').objectStore('audio').get(id)
            req.onsuccess=()=>r(req.result)
          })
          db.close()
          const {samples, frames} = song.student
          return [samples.length / 44100, frames.filter(f => f.confidence != null && f.ai).length,
                  frames.at(-1).t, jobs.every(j => j.closed), strikes]
        }""", a.takes()[0]["id"])
        assert stats[0] > 11 and stats[1] > 50 and stats[2] > stats[0]-1 and stats[3], stats
        print("Mobile Light, 800 ms stall, piano loss, mic-only take, corrected pitch and timbre, seconds/frames/end/closed/notes", stats)


def mobile_monitor():
    with demo(390, 844, **MOBILE) as a:
        p = a.p
        p.evaluate(WORKERS)
        p.get_by_title("마이크 모니터링", exact=True).tap()
        expect(a.button("모니터 중지")).to_be_visible()
        p.wait_for_timeout(11100)
        p.get_by_role("tab", name="스펙트로그램-파형", exact=True).tap()
        a.shot("monitor-portrait")
        # The 12 ms scope is shown only on wider screens.
        p.set_viewport_size({"width":844, "height":390})
        # After the first PCM window rolls, the 12 ms scope must still
        # contain signal away from its single horizontal centre line.
        p.wait_for_function("""() => {
          const c = document.querySelector('.cycles canvas')
          return c && c.width && c.height && c.getContext('2d')
            .getImageData(0, 0, c.width, Math.floor(c.height * .35)).data
            .some((v, i) => i%4 === 3 && v > 30)
        }""", timeout=12000)
        p.wait_for_function("jobs.some(j => j.name === 'beat.worker' && j.count >= 2)", timeout=20000)
        a.shot("monitor-rolling")
        p.locator(".view-tabs button").first.tap()
        p.wait_for_function("jobs.some(j => j.name === 'beat.worker' && j.closed)")
        a.button("모니터 중지").tap()
        p.set_viewport_size({"width":390, "height":844})
        assert not a.takes()
        # Failure to allocate the optional inference worker leaves DSP and
        # the original audio clock running.
        p.evaluate("window.rejectWorker = 'inference.worker'")
        a.button("녹음 시작").tap()
        expect(p.locator(".monitor .hz")).to_contain_text("220.")
        p.wait_for_timeout(900)
        a.button("녹음 중지").tap()
        dry_take(a)
        print("Mobile rolling scope, tempo subscription, inference allocation failure and dry take OK")


def piano(root):
    packs = json.loads(Path("tools/engine-packs.json").read_text())
    with demo(390, 844, service_workers="allow") as a:
        p = a.p
        p.set_default_timeout(16000)
        # Supply pinned files from the local cache to the install buttons.
        # No user audio or tests are sent to the model publisher.
        files = {packs[k]["url"] + name: root / k / name
                 for k in ["nano-light", "nano-pro"] for name in packs[k]["files"]}
        p.route("https://huggingface.co/**", lambda r: r.fulfill(
            path=files[r.request.url], headers={"Access-Control-Allow-Origin": "*"}))
        a.button("실시간 반주").click()
        for i in [0, 1]:
            p.locator(".band-models button").nth(i).click()
            a.button("모델 설치").click()
            expect(a.button("반주와 연습")).to_be_enabled(timeout=90000)
        assert sorted(a.errors) == sorted(files), a.errors
        a.errors.clear()
        p.unroute("https://huggingface.co/**")
        p.evaluate("navigator.serviceWorker.register('/sw.js').then(()=>true)")
        p.wait_for_function("!!navigator.serviceWorker.controller", timeout=150000)
        p.context.set_offline(True)
        p.reload()
        p.evaluate(METER)
        a.button("실시간 반주").click()
        a.button("반주와 연습").click()
        expect(p.locator(".band-control")).to_have_text("Light", timeout=15000)
        p.wait_for_function("strikes >= 4 && Math.max(...levels) > .003")
        p.wait_for_timeout(2500)
        expect(p.locator(".band-control")).to_have_text("Light")
        a.shot("light-live")
        assert not a.takes()
        a.button("실시간 반주").click()
        p.locator(".band-models button").nth(1).click()
        before = p.evaluate("strikes")
        a.button("반주 바꾸기").click()
        expect(p.locator(".band-control")).to_have_text("Pro", timeout=18000)
        p.wait_for_function("n => strikes >= n+4 && Math.max(...levels.slice(-15)) > .003", arg=before)
        a.shot("pro-live")
        a.button("실시간 반주").click()
        a.button("반주만 중지").click()
        p.keyboard.press("Escape")
        expect(a.button("모니터 중지")).to_be_visible()
        p.wait_for_timeout(450)
        assert p.evaluate("Math.max(...levels.slice(-5)) < .001")
        a.button("모니터 중지").click()
        assert not a.takes()
        a.button("실시간 반주").click()
        a.button("반주와 녹음").click()
        expect(p.locator(".band-control")).to_have_text("Pro", timeout=18000)
        p.wait_for_timeout(2400)
        a.shot("pro-take")
        a.button("녹음 중지").click()
        dry_take(a)
        a.button("실시간 반주").click()
        a.button("모델 삭제").click()
        expect(a.button("모델 설치")).to_be_visible()
        a.button("NanoMaestro RT Light").click()
        expect(a.button("반주와 연습")).to_be_visible()
        print("Actual NanoMaestro Light and Pro offline, speaker peak and notes",
              p.evaluate("[Math.max(...levels), strikes]"))


def native():
    for i in (2, 3):
        with demo() as a:
            p = a.p
            p.evaluate(METER)
            a.button("실시간 반주").click()
            p.locator(".band-models button").nth(i).click()
            a.button("반주와 연습").click()
            p.wait_for_function("blocks > 0", timeout=90000)
            p.wait_for_timeout(2400)
            info = p.evaluate("[blocks, Math.max(...levels)]")
            assert info[1] > 0, info
            if info[0] < 45:
                expect(p.locator(".toast")).to_contain_text("반주 생성이 늦어")
            print(["Q4_K_M", "Q8_0"][i-2], "played blocks, peak", info, flush=True)
            a.button("모니터 중지").click()
            assert not a.takes()


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--nano", type=Path, help="engine-packs.py --from-dir tree, standard unbundled build")
    cli.add_argument("--native", action="store_true", help="Also probe tools/mrt.py with both weights")
    args = cli.parse_args()
    selection()
    mrt_fixture()
    mobile_monitor()
    if args.nano:
        mobile_light(args.nano)
        piano(args.nano)
    if args.native:
        native()
