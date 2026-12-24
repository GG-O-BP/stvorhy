"""Render local Stvorhy builds or compare standalone proposals. No model calls."""

import argparse
import json
import math
import random
import re
import shutil
import struct
import subprocess
import tempfile
import time
import wave
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.sync_api import Error as PlaywrightError
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[4]
DIST = ROOT / "dist"
ORIGIN = "http://127.0.0.1:1421"
PRIMARY = [(1380, 910), (390, 844)]
EDGES = [(320, 640), (370, 580), (844, 390), (834, 1112), (1280, 720)]
DEFAULT_STATES = ("free", "mix", "review", "lesson")


def scene(state):
    """Use the same synthetic inputs for each proposal, scoped to its task."""
    if state == "free":
        return dict(
            id=state, title="자유 연습", recording=True, time=36,
            backing="NanoMaestro RT Light", bpm=96, levelDb=-18,
        )
    if state == "mix":
        return dict(
            id=state, title="공연 리허설", time=46, end=193, loop=[42, 66],
            tracks=[
                dict(name="가이드", gain=0.35, offsetMs=0),
                dict(name="반주", gain=0.8, offsetMs=-140),
                dict(name="내 보컬", gain=1, offsetMs=0),
            ],
        )
    if state == "lesson":
        return dict(
            id=state, title="레슨 기록", profile="합성 예시",
            takes=[dict(title="첫 연습", seconds=65), dict(title="리허설", seconds=114)],
            notes=[dict(time=25, text="후렴에서 반주와 균형 확인")],
            assignment="다음 수업까지 두 버전 비교하기",
        )
    if state not in ("sing", "review"):
        # A logo, empty library or other custom study needs no audio model.
        return {"id": state}
    singing = state == "sing"
    notes = [60, 62, 64, 67, 69, 67, 65, 62, 60]
    cursor = 4.2 if singing else 6.0
    points = []
    for i in range(160):
        t = i / 20
        target = notes[i // 16] if t < 7.2 and not 3.76 < t < 4 else None
        voice = previous = None
        if target is not None:
            if (not singing or t <= cursor) and not 1.75 <= t < 1.95:
                voice = round(target + 0.12 * math.sin(t * 30) + 0.18 * math.sin(t * 2), 2)
            if not singing:
                previous = round(target + 0.16 * math.cos(t * 29) + 0.32 * math.cos(t * 2), 2)
        points.append([t, target, voice, previous])
    return {
        "id": state,
        "title": "가이드와 연습" if singing else "녹음 비교",
        "time": cursor,
        "end": 8,
        "loop": [0.8, 7.2],
        "cues": [[i * 2, s] for i, s in enumerate(["어제보다", "멀리", "노래해"])] if singing else [],
        "points": points,
    }


def tone(path):
    with wave.open(str(path), "wb") as f:
        f.setparams((1, 2, 44100, 0, "NONE", "PCM"))
        for second in range(6):
            hz = [330, 330, 392, 440, 392, 330][second]
            samples = (int(7000 * math.sin(math.tau * hz * i / 44100)) for i in range(44100))
            f.writeframes(struct.pack("<44100h", *samples))


def local_route(route, prototype, errors):
    url = urlsplit(route.request.url)
    path = unquote(url.path)
    if f"{url.scheme}://{url.netloc}" != ORIGIN:
        errors.append(f"Blocked external request to {url.hostname}")
        return route.abort()
    if prototype and not path.startswith("/assets/"):
        if path == "/":
            return route.fulfill(path=prototype, content_type="text/html; charset=utf-8")
        if path == "/favicon.ico":
            return route.fulfill(status=204)
    else:
        file = (DIST / ("index.html" if path == "/" else path.lstrip("/"))).resolve()
        if (
            file.is_relative_to(DIST.resolve())
            and file.is_file()
            and (not prototype or file.suffix == ".woff2")
        ):
            return route.fulfill(path=file)
    errors.append(f"Missing local asset {path}")
    return route.fulfill(status=404, body="Missing local asset")


# Report geometry separately from aesthetic judgment. Offscreen items may be intentional.
GEOMETRY = """() => {
  const box = el => {
    const {x,y,width:w,height:h} = el.getBoundingClientRect()
    return [x,y,w,h].map(Math.round)
  }
  const surface = document.querySelector('dialog[open],[role=dialog][aria-modal=true]') || document
  const messages = [...document.querySelectorAll('[role=status],[role=alert]')]
    .filter(el => getComputedStyle(el).position === 'fixed').map(box)
  const controls = [...surface.querySelectorAll('a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button]')]
    .filter(el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden')
    .map(el => {
      const [x,y,w,h] = box(el)
      const name = (el.getAttribute('aria-label') || el.title || el.innerText ||
        el.querySelector('img')?.alt || el.labels?.[0]?.innerText || '').trim().slice(0,50)
      const seen = x>=-1 && y>=-1 && x+w<=innerWidth+1 && y+h<=innerHeight+1
      const hit = seen && el.contains(document.elementFromPoint(x+w/2,y+h/2))
      const covered = messages.some(([a,b,c,d])=>x<a+c && a<x+w && y<b+d && b<y+h)
      return {name,box:[x,y,w,h],seen,hit,covered,disabled:!!el.disabled,small:w<24 || h<24}
    })
  return {overflow:Math.max(0,document.documentElement.scrollWidth-innerWidth),
    viewport:[innerWidth,innerHeight], scrollY, controls, canvases:[...document.querySelectorAll('canvas')].map(box),
    focus:document.activeElement?.tagName, reduced:matchMedia('(prefers-reduced-motion: reduce)').matches}
}"""


def capture(page, folder, name, report, settle=True, *, app=True):
    page.evaluate("() => document.fonts.ready")
    if settle:
        page.wait_for_timeout(320)
    page.screenshot(path=folder / f"{name}.png", animations="allow")
    result = page.evaluate(GEOMETRY)
    report["states"][name] = result
    if result["overflow"] > 1:
        report["errors"].append(f"{name} overflow {result['overflow']}px")
    if result["viewport"][0] > page.viewport_size["width"] + 1:
        report["errors"].append(f"{name} viewport wider than device")
    if app and name in ("ready", "spectrum", "combined", "focus-combined", "recording", "compare", "saved", "permission-denied"):
        action = "녹음 중지" if name == "recording" else "녹음 시작"
        targets = [c for c in result["controls"] if c["name"] == action]
        if not targets:
            report["review"].append(f"{name} · {action} 버튼 이름이나 진입 경로 확인 필요")
        elif not any(c["hit"] and not c["disabled"] for c in targets):
            report["review"].append(f"{name} · {action} 버튼이 화면 밖에 있거나 가려짐")
        overlap = [c["name"] for c in result["controls"] if c["covered"] and c["seen"]]
        if overlap:
            report["review"].append(f"{name} · 고정 알림과 겹침 {overlap}")


def button(page, name):
    return (
        page.get_by_role("button", name=name, exact=True)
        .or_(page.get_by_title(name, exact=True))
        .filter(visible=True)
        .first
    )


def training_transition(page, shot, report, started):
    """Sample a live transition, then let it finish. Never seek the audio clock."""
    report["menu_at"] = round(time.monotonic() - started, 3)
    button(page, "트레이닝").click()
    page.get_by_role("button", name="연습 시작", exact=True).wait_for()
    report["training_motion"] = page.evaluate("""() => document.getAnimations().map(a => ({
        effect:a.animationName || a.transitionProperty || 'WAAPI',
        ms:a.effect.getTiming().duration, delay:a.effect.getTiming().delay
    }))""")
    shot("training-early", False)
    shot("training")
    page.keyboard.press("Escape")
    button(page, "연습 시작").wait_for(state="hidden")


def studio_entry(page, shot):
    """Check the starting tools before the session has audio or a guide."""
    button(page, "실시간 반주").click()
    button(page, "닫기").wait_for()
    shot("backing")
    page.keyboard.press("Escape")
    button(page, "닫기").wait_for(state="hidden")
    page.keyboard.press("Control+k")
    search = page.locator(".tool-search input")
    search.wait_for()
    shot("tools")
    page.keyboard.press("Escape")
    search.wait_for(state="hidden")


def walkthrough(page, shot, audio):
    # Keep the tasks when adapting the controls to a new navigation model.
    for name, key in [
        ("곡 보관함", "library-empty"),
        ("레슨 기록", "history-empty"),
        ("환경 설정", "settings"),
        ("수강생 관리", "profiles"),
        ("사용 안내", "help"),
        ("속도와 키", "tempo"),
        ("구간 반복", "loop"),
        ("트랙 믹서", "mixer"),
        ("내보내기", "export"),
        ("레슨 노트", "notes"),
    ]:
        if key == "tempo":
            button(page, "트레이닝").click()
            button(page, "합성 예시 열기").click()
            shot("example")
        if key == "help" and not button(page, name).is_visible():
            name = "음색 분석 도움말"
        button(page, name).click()
        button(page, "닫기").wait_for()
        shot(key)
        page.keyboard.press("Escape")
        button(page, "닫기").wait_for(state="hidden")
    button(page, "꽉 찬 화면").click()
    shot("focus")
    button(page, "꽉 찬 화면 닫기").click()
    button(page, "트레이닝").click()
    button(page, "롱톤").click()
    button(page, "연습 시작").click()
    button(page, "일시 정지").wait_for()
    shot("playing")
    button(page, "일시 정지").click()
    button(page, "구간 반복").click()
    page.get_by_role("spinbutton").first.fill("0.25")
    page.get_by_role("spinbutton").last.fill("12.75")
    button(page, "반복 재생").click()
    button(page, "구간 확대").wait_for()
    shot("loop-active")
    button(page, "일시 정지").click()
    button(page, "녹음 시작").click()
    button(page, "녹음 중지").wait_for()
    page.wait_for_timeout(1150)
    shot("recording")
    button(page, "녹음 중지").click()
    page.get_by_text("레슨 기록에 저장했습니다.", exact=True).wait_for()
    shot("saved")
    # A second, longer take makes the comparison visibly different.
    button(page, "녹음 시작").click()
    button(page, "녹음 중지").wait_for()
    page.wait_for_timeout(2450)
    button(page, "녹음 중지").click()
    button(page, "레슨 기록").click()
    takes = page.get_by_role("button", name="비교", exact=True)
    takes.nth(1).wait_for()
    shot("history")
    takes.nth(1).click()
    page.get_by_role("tab", name="스펙트로그램-파형", exact=True).click()
    button(page, "이전 녹음 듣기").wait_for()
    shot("compare")
    button(page, "FFT 설정").click()
    shot("fft")
    page.get_by_role("tab", name="피치-볼륨", exact=True).click()
    button(page, "곡 불러오기").click()
    page.locator("input[type=file]").first.set_input_files(audio)
    page.locator("dialog select").first.select_option("solo")
    shot("import")
    button(page, "불러오기").click()
    shot("processing", False)
    button(page, "한글 발음 추가").wait_for(timeout=120000)
    button(page, "한글 발음 추가").click()
    page.get_by_role("button", name="에 추가", exact=False).click()
    page.get_by_label("1번 발음", exact=True).fill("하늘을")
    shot("lyrics-edit")
    button(page, "발음 적용").click()
    button(page, "발음 편집").wait_for()
    shot("lyrics")
    button(page, "곡 보관함").click()
    button(page, "열기").wait_for()
    shot("library")


def menu_frames(folder, video_path, report):
    """Keep individual frames around opening, including any skipped/identical frames."""
    ffmpeg = shutil.which("ffmpeg") or max(
        (Path.home() / ".cache/ms-playwright").glob("ffmpeg-*/ffmpeg-linux"), default=None
    )
    if ffmpeg is None:
        report["review"].append("FFmpeg가 없어 전환 프레임은 WebM에서 직접 확인")
        return
    # Playwright starts its video clock after page creation begins. Keep pre-roll.
    start = max(0, report["menu_at"] - 0.65)
    process = subprocess.run(
        [
            ffmpeg,
            "-nostdin",
            "-loglevel",
            "error",
            "-ss",
            str(start),
            "-i",
            video_path,
            "-frames:v",
            "36",
            folder / "menu-%02d.png",
        ],
        check=False,
        capture_output=True,
        text=True,
        timeout=25,
    )
    if process.returncode or not (folder / "menu-01.png").exists():
        report["review"].append(f"전환 프레임 추출 실패 {process.stderr[:180]}")


def render(
    browser, size, out, *, prototype=None, states=DEFAULT_STATES, full=False, reduced=False,
    video=False, audio=None
):
    w, h = size
    folder = out / (f"{w}x{h}" + ("-reduced" if reduced else ""))
    folder.mkdir(parents=True)
    report = {"states": {}, "errors": [], "review": []}
    errors = report["errors"]
    context = browser.new_context(
        viewport={"width": w, "height": h},
        device_scale_factor=1,
        has_touch=w < 900,
        is_mobile=w < 900,
        locale="ko-KR",
        reduced_motion="reduce" if reduced else "no-preference",
        service_workers="block",
        permissions=["microphone"] if full else [],
        record_video_dir=folder if video else None,
        record_video_size={"width": w, "height": h} if video else None,
    )
    context.route("**/*", lambda r: local_route(r, prototype, errors))
    if prototype:
        scenes = {state: scene(state) for state in states}
        # Install the active scenario before inline prototype code runs.
        context.add_init_script("""(() => {
            const key = new URLSearchParams(location.search).get('state')
            window.scene = %s[key]
            if (window.scene?.points) window.phrase = window.scene
        })()""" % json.dumps(scenes))
    started = time.monotonic()
    page = context.new_page()
    page.set_default_timeout(8000)
    page.on("pageerror", lambda e: errors.append(str(e)[:350]))

    def shot(name, settle=True):
        capture(page, folder, name, report, settle, app=not prototype)

    try:
        if prototype:
            for state in states:
                page.goto(f"{ORIGIN}/?state={state}")
                shot(state)
        else:
            page.goto(ORIGIN)
            button(page, "트레이닝").wait_for()
            shot("ready")
            if not reduced:
                studio_entry(page, shot)
            if full or reduced:
                training_transition(page, shot, report, started)
            if reduced:
                # Empty permission set simulates a denied device in an isolated context.
                page.get_by_role("button", name="자유 연습", exact=True).click()
                page.get_by_text("마이크 권한", exact=False).first.wait_for()
                shot("permission-denied")
            elif full:
                walkthrough(page, shot, audio)
            else:
                button(page, "예시로 보기").click()
                button(page, "재생").wait_for()
                shot("example")
                page.get_by_role("tab", name="스펙트로그램-파형", exact=True).click()
                button(page, "FFT 설정").wait_for()
                shot("spectrum")
                page.get_by_role("tab", name="통합", exact=True).click()
                shot("combined")
                button(page, "꽉 찬 화면").click()
                shot("focus-combined")
    except PlaywrightError as e:
        errors.append(str(e)[:600])
        if not page.is_closed():
            page.screenshot(path=folder / "error.png", timeout=3000)
    finally:
        context.close()
        if video and "menu_at" in report:
            menu_frames(folder, page.video.path(), report)
        (folder / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))
    print(
        folder.relative_to(out.parent),
        len(report["states"]),
        "states",
        errors or "OK",
        *report["review"],
        flush=True,
    )
    return len(errors)


def arguments(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--ideas", type=Path, nargs="+", help="2–5 standalone HTML studies")
    mode.add_argument("--full", action="store_true", help="exercise dialogs and synthetic audio")
    parser.add_argument(
        "--states", nargs="+", metavar="NAME",
        help=f"with --ideas: choose scenes (default: {' '.join(DEFAULT_STATES)}), sing or custom names",
    )
    parser.add_argument(
        "--video", action="store_true", help="record local silent WebM in full mode"
    )
    args = parser.parse_args(argv)
    if args.video and not args.full:
        parser.error("--video requires --full")
    if args.states:
        if not args.ideas:
            parser.error("--states requires --ideas")
        if len(set(args.states)) != len(args.states) or any(
            not re.fullmatch(r"[a-z][a-z0-9_-]{0,47}", state) for state in args.states
        ):
            parser.error("Use distinct state names starting with a-z, followed by a-z, 0-9, - or _")
    else:
        args.states = DEFAULT_STATES
    if args.ideas:
        if not 2 <= len(args.ideas) <= 5 or any(not p.is_file() for p in args.ideas):
            parser.error("Provide 2–5 existing HTML files")
    elif not (DIST / "index.html").is_file():
        parser.error(
            "Missing dist/index.html. Use an existing local build or build when authorized."
        )
    else:
        sources = [ROOT / f for f in ("styles.css", "index.html", "package.json", "vite.config.ts")]
        sources.extend(p for p in (ROOT / "src").rglob("*") if p.is_file())
        if any(
            p.is_file() and p.stat().st_mtime > (DIST / "index.html").stat().st_mtime
            for p in sources
        ):
            print("Warning: dist predates some source files. Capture represents dist only.")
    return args


def main():
    args = arguments()
    base = ROOT / ".dev" / "vocal-design"
    base.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix="ideas-" if args.ideas else "run-", dir=base))
    print(out, flush=True)
    failures = 0
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        flags = ["--mute-audio", "--disable-background-networking"]
        audio = None
        if args.full:
            audio = Path(tmp) / "하늘을 건너는 긴 멜로디 · 후렴 두 번째 연습.wav"
            tone(audio)
            flags.extend(["--use-fake-device-for-media-stream", f"--use-file-for-fake-audio-capture={audio}"])
        browser = pw.chromium.launch(
            executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
            args=flags,
        )
        if args.ideas:
            (out / "scenes.json").write_text(json.dumps(
                [scene(state) for state in args.states], ensure_ascii=False, indent=2
            ))
            order = list(args.ideas)
            random.SystemRandom().shuffle(order)
            key = dict(zip("ABCDE", order))
            (out / "key.json").write_text(
                json.dumps(key, default=str, ensure_ascii=False, indent=2)
            )
            for code, proto in key.items():
                for size in PRIMARY:
                    failures += render(browser, size, out / code, prototype=proto, states=args.states)
        else:
            for size in PRIMARY + EDGES:
                primary = args.full and size in PRIMARY
                failures += render(
                    browser, size, out, full=primary, video=primary and args.video, audio=audio
                )
            if args.full:
                failures += render(browser, PRIMARY[1], out, reduced=True, video=args.video)
        browser.close()
    raise SystemExit(int(failures > 0))


if __name__ == "__main__":
    main()
