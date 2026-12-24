"""Only run through linux_ports.sh. Use the temporary Pulse server and an isolated test device."""

import ctypes as c
import os
import re
import shutil
import subprocess

from coach_sections import expand
from playwright.sync_api import expect, sync_playwright

assert (
    os.environ["PULSE_SERVER"].startswith("unix:/")
    and os.environ["PULSE_SERVER"]
    == "unix:" + os.environ["PULSE_RUNTIME_PATH"] + "/pulse"
)
assert re.fullmatch(
    r"http://(127\.0\.0\.1|localhost):[0-9]+/?", os.environ["STVORHY_URL"]
)
seq = c.c_void_p()
lib = c.CDLL("libasound.so.2")
assert lib.snd_seq_open(c.byref(seq), b"default", 1, 0) == 0
lib.snd_seq_set_client_name(seq, b"Stvorhy Checks")
port = lib.snd_seq_create_simple_port(seq, b"VirtualKeys", 33, 2 | (1 << 17))
assert port >= 0
with sync_playwright() as engine:
    b = engine.chromium.launch(
        executable_path=shutil.which("google-chrome"),
        ignore_default_args=["--mute-audio"],
    )
    p = b.new_page(
        locale="ko-KR",
        permissions=["midi", "midi-sysex", "microphone"], service_workers="block"
    )
    p.set_default_timeout(7000)
    p.goto(os.environ["STVORHY_URL"])

    def btn(n):
        return p.get_by_role("button", name=n, exact=True)

    def field(n):
        return p.locator("dialog").get_by_label(n, exact=True)

    btn("음형·청음").click()
    expand(p, "건반으로 음형 만들기")
    btn("MIDI 건반 연결").click()
    p.wait_for_timeout(700)
    print(p.get_by_role("button", name=re.compile("MIDI.*해제")).all_text_contents())
    assert p.evaluate(
        """async()=>[...(await navigator.requestMIDIAccess({sysex:false})).inputs.values()].some(p=>p.name==='VirtualKeys')"""
    )
    field("88건반").select_option(label="자유 연주")
    routes = subprocess.check_output(["aconnect", "-l"], text=True)
    dest = re.search(
        r"Stvorhy Checks[^\n]*\n[^\n]*VirtualKeys.*\n\s+Connecting To: (\d+):(\d+)",
        routes,
    )
    assert dest

    def key(typ, n, v):
        data = bytearray(28)
        data[0], data[3], data[13], data[14], data[15] = (
            typ,
            253,
            port,
            int(dest[1]),
            int(dest[2]),
        )
        data[17], data[18] = n, v
        assert lib.snd_seq_event_output_direct(seq, bytes(data)) >= 0

    active = p.locator(".grand button[data-playing=true]")
    key(6, 60, 75)
    key(6, 64, 95)
    expect(active).to_have_count(2)
    key(7, 60, 0)
    # ALSA queues the release asynchronously. Wait for the chord to resolve
    # before checking the single remaining key with a strict locator.
    expect(active).to_have_count(1)
    expect(active).to_have_attribute("aria-label", "E4 건반")
    key(6, 64, 0)
    expect(active).to_have_count(0)
    print("ALSA -> Web MIDI note-on, chord, note-off and note-on velocity 0 OK")
    p.get_by_role("button", name=re.compile("MIDI 입력 .*해제")).click()
    expand(p, "두 사람의 실시간 화음")
    choices = field("입력 1").locator("option").all_text_contents()
    print([x if "Check" in x else "-" for x in choices])
    assert all(x in choices for x in ["CheckLoop", "CheckPrimo", "CheckSecondo"])
    field("동시 입력").select_option(label="두 장치")
    field("입력 1").select_option(label="CheckPrimo")
    field("입력 2").select_option(label="CheckSecondo")
    btn("저장 없이 두 성부 듣기").click()
    expect(p.locator(".duo-values")).to_contain_text("A3")
    expect(p.locator(".duo-values")).to_contain_text("A4")
    print("Two voices:", p.locator(".duo-values").all_text_contents())
    btn("화음 측정 중지").click()
    btn("오늘").last.click()
    expand(p, "입력 점검")
    with open(os.devnull, "wb") as out:
        rec = subprocess.Popen(
            [
                "parec",
                "--raw",
                "--device=CheckLoop",
                "--rate=44100",
                "--channels=1",
                "--format=float32le",
            ],
            stdout=out,
        )
    btn("4초 지연 측정").click()
    expect(p.locator(".coach-tabs")).to_be_visible(timeout=12000)
    rec.terminate()
    rec.wait()
    print(
        "sweep",
        p.get_by_role("button", name=re.compile("측정값")).all_text_contents(),
        p.locator(".inline-message").all_text_contents(),
    )
    adjust = p.get_by_role("button", name=re.compile("측정값"))
    if adjust.count() == 0:
        btn("4초 지연 측정").click()
        expect(p.locator(".coach-tabs")).to_be_visible(timeout=12000)
    expect(adjust).to_be_visible()
    print("Round trip estimate", adjust.inner_text())
    subprocess.run(["pactl", "set-default-source", "CheckSinger"], check=True)
    p.reload()
    btn("음형·청음").click()
    expand(p, "건반으로 음형 만들기")
    field("음형").fill("0 4 7 12 7 4 0")
    field("빠르기 (BPM)").fill("75")
    p.keyboard.press("Tab")
    btn("건반 연습 열기").click()
    btn("구간·반복").click()
    expand(p, "가창 추종 반주")
    btn("이 구간 추종 녹음").click()
    p.wait_for_function(
        "document.querySelector('.run-status')?.innerText.includes('%')"
    )
    player = subprocess.Popen(
        [
            "paplay",
            "--device=Singer",
            "--latency-msec=30",
            "public/vocalset/f1_arpeggios_breathy_a.wav",
        ]
    )
    positions = []
    try:
        for _ in range(76):
            p.wait_for_timeout(110)
            line = p.locator(".run-status [role=status]").all_text_contents()
            if not line:
                break
            if "추종 중" in line[0]:
                positions.append(line[0])
        print(
            "Real singing through PulseAudio, live accompaniment",
            len(positions),
            sorted(set(positions)),
        )
        assert len(set(positions)) > 1
        expect(p.locator("dialog")).to_contain_text("추종", timeout=20000)
    finally:
        if player.poll() is None:
            player.terminate()
        player.wait()
    b.close()
lib.snd_seq_close(seq)
