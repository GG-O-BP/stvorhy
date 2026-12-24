"""Record independent practice scales for each of the twelve JP presets.

The sound is generated locally. It contains neither lyrics nor recorded music.
The gap variants diagnose short voicing and the separation of repeated pitches.
"""
import argparse
import re

from jp_phrase_audio import SCALE, on_cue, write_scale
from next_driver import demo, expect


# Initial practice tempo, beats per mora, MIDI pitches (None is a silent closure).
SCALES = (
    (96, 0.75, SCALE),
    (104, 0.5, (60, None, 64, 65, 67, 65, 64, 62)),
    (96, 0.5, (60, 62, 60, 62, 64, 65, 64, 62, 64, 62)),
    (76, 1, (60, 60, 62, 64, 65, 64, 62, 60, 60)),
    (92, 0.75, (60, 62, 64, 65, 67, 65, 64, 62)),
    (88, 0.75, (60, 62, 60, 62, 64, 65, 64, 62, 64, 62)),
    (136, 0.5, (60, 60, 62, 64, 65, 64, 62, 60)),
    (102, 0.5, (60, 62, 64, 65, 67, 65, 64, 62, 60)),
    (100, 0.75, (60, 62, 60, None, 64, 65)),
    (92, 0.75, (60, 60, 62, 64, 65, 64, 62, 60, 60, 60, 62)),
    (154, 0.5, (60, None, 64, 65, 67, 65, 64, 62, 60, 60, 60)),
    (112, 0.5, (60, 62, 60, 62, 64, 65)),
)


def inspect_frames(page, notes, duration):
    # Inspect newly recorded frames between the guide edges. This is
    # independent from the UI grouping of repeated pitches into single notes.
    measures, covered, available = page.evaluate("""async ([length, count]) => {
        const db = await new Promise((resolve, reject) => {
            const r = indexedDB.open('stvorhy')
            r.onsuccess = () => resolve(r.result)
            r.onerror = () => reject(r.error)
        })
        const request = db.transaction('audio').objectStore('audio').getAll()
        const records = await new Promise((resolve, reject) => {
            request.onsuccess = () => resolve(request.result)
            request.onerror = () => reject(request.error)
        })
        db.close()
        const take = records.find(record => record.student)
        // Count reliable time samples separately from the per-note median.
        // A few estimates can place the pitch without supporting a grade.
        const voiced = f => f && Number.isFinite(f.hz) && f.hz > 0 && !f.harmonic
            && (f.confidence ?? 1) >= 0.5
        const guide = take.guide.frames.filter(voiced)
        const covered = guide.filter(g => {
            const nearest = take.student.frames.reduce((p, q) =>
                Math.abs(q.t - g.t) <= Math.abs(p.t - g.t) ? q : p)
            return voiced(nearest) && Math.abs(g.t - nearest.t) <= 0.016 * 0.65
        })
        const measures = Array.from({length: count}, (_, i) => {
            const left = 0.32 + i * length
            const median = track => {
                const hz = track.frames
                    .filter(q => q.t >= left + 0.1 * length && q.t < left + 0.87 * length && q.hz > 0)
                    .map(q => q.hz).sort((a, b) => a - b)
                return hz[Math.floor(hz.length / 2)] || 0
            }
            return [median(take.guide), median(take.student)]
        })
        return [measures, covered.length, guide.length]
    }""", [duration, len(notes)])
    for index, (pitch, (target, actual)) in enumerate(zip(notes, measures, strict=True), 1):
        if pitch is None:
            assert not target, (index, target)
            continue
        frequency = 440 * 2 ** ((pitch - 69) / 12)
        # The window can include some of the release or the next onset.
        assert abs(target / frequency - 1) < 0.001, (index, target, frequency)
        assert abs(actual / frequency - 1) < 0.012, (index, actual, frequency)
    assert 0 < covered <= available
    return covered, available


def record(number, gap, wait_for_piano, slower):
    bpm, beats, notes = SCALES[number - 1]
    if slower:
        bpm = min(120, bpm)
    duration = 60 * beats / bpm
    rest = min(0.086, duration * {'short': 0.238, 'compact': 0.37, 'separated': 0.40, 'staccato': 0.44}[gap])
    targets = len(notes) - notes.count(None)

    def microphone(filename, _):
        write_scale(filename, notes, duration, rest, attack=720, release=1120)

    with demo(mic_source=microphone) as app:
        app.open("JP")
        tool = app.tool
        tool.locator(".jp-songs select").select_option(str(number - 1))
        expect(tool.locator(".jp-preview button")).to_have_count(len(notes))
        expect(tool.locator(".jp-preview button[data-kind=stop]")).to_have_count(notes.count(None))
        if bpm != SCALES[number - 1][0]:
            summary = tool.locator("summary").filter(has_text="높이·속도 조절")
            summary.click()
            rate = tool.get_by_role("spinbutton", name="BPM")
            rate.fill(str(bpm))
            rate.press("Tab")
            expect(summary).to_contain_text(f"{bpm} BPM")
        app.button("이 소절로 시작").click()
        if wait_for_piano:
            on_cue(app)
        app.button("● 소절 녹음").click()
        expect(app.p.locator(".record-btn.recording")).to_be_visible(timeout=8500)
        review = tool.locator(".jp-review")
        expect(review).to_be_visible(timeout=24000)
        expect(tool.locator(".jp-units button")).to_have_count(len(notes))
        expect(review).to_contain_text("입력 지연 미확인 · 리듬 보류")
        if wait_for_piano:
            assert app.p.evaluate("window.syntheticCueStarted")
        match = re.search(r"음정 확인\s+(\d+)/(\d+)\b", review.inner_text())
        assert match and int(match.group(2)) == targets, review.inner_text()
        heard = int(match.group(1))
        print(f"JP {number:02}, {bpm} bpm, rest {rest * 1000:.1f} ms, {heard}/{targets} checked", flush=True)
        app.shot(f"jp-{gap}-{number:02}-{bpm}")
        covered, available = inspect_frames(app.p, notes, duration)
        print(f"Reliable frame pairs {covered}/{available} ({100*covered/available:.1f}%)", flush=True)
        held = tool.locator(".jp-units [data-unverified]")
        expect(held).to_have_count(targets - heard)
        expect(tool.locator(".jp-units [data-kind=stop][data-unverified]")).to_have_count(0)
        if heard < targets:
            expect(review.locator("button.jp-held")).to_contain_text(f"미확인 {targets - heard}")
            review.locator("button.jp-held").click()
            reason = tool.locator(".jp-unverified [role=status]")
            next_mora = tool.locator(".jp-unverified button").filter(has_text="다음 미확인")
            slow = tool.locator(".jp-unverified button").filter(has_text="느리게 준비")
            for n in range(targets - heard):
                mark = held.nth(n)
                expect(mark).to_have_attribute("aria-pressed", "true")
                expect(reason).to_contain_text("미확인")
                expect(slow).to_have_count(int(bpm > 120))
                print("Hold", n + 1, mark.inner_text(), reason.inner_text(), flush=True)
                if targets - heard > 1:
                    next_mora.click()
                else:
                    expect(next_mora).to_have_count(0)
            expect(held.first).to_have_attribute("aria-pressed", "true")
        check = review.locator('.phrase-check')
        if 100 * covered < 55 * available or covered < 5:
            expect(check).to_have_count(1)
            expect(check.locator("p").first).to_contain_text(f"{available}개 시점")
            expect(check.locator("p").first).to_contain_text(f"잡힌 곳은 {covered}개")
            expect(check.locator("p").last).to_contain_text(f"{max(5,(55*available+99)//100)}개 이상")
            assert heard == 0, "Sparse material must not be graded"
            expect(tool.locator(".jp-units [data-revisit]")).to_have_count(0)
        else:
            expect(check).to_have_count(0)
        assert 0 <= heard <= targets, (covered, available, review.inner_text())
        return heard, targets


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--on-cue", action="store_true", help="test with Web Audio input tied to the piano start")
    gaps = parser.add_mutually_exclusive_group()
    gaps.add_argument("--short", dest="gap", action="store_const", const="short",
                      help="keep only 23.8 percent of each step silent, up to 86 ms")
    gaps.add_argument("--compact-rest", dest="gap", action="store_const", const="compact",
                      help="keep 37 percent of each step silent, up to 86 ms")
    gaps.add_argument("--staccato", dest="gap", action="store_const", const="staccato",
                      help="keep 44 percent of each step silent, up to 86 ms")
    parser.add_argument("--slower", action="store_true", help="set practice tempo to at most 120 BPM")
    parser.set_defaults(gap="separated")
    parser.add_argument("numbers", nargs="*", type=int, metavar="N", help="song positions from 1 to 12")
    args = parser.parse_args()
    numbers = args.numbers or range(1, len(SCALES) + 1)
    if not all(1 <= n <= len(SCALES) for n in numbers):
        parser.error("each song number must be between 1 and 12")
    results = [record(n, args.gap, args.on_cue, args.slower) for n in numbers]
    print("Recorded", len(results), "scales,", sum(v for v, _ in results),
          "pitches checked out of", sum(t for _, t in results))
    # Measure all presets before applying the strict sensitivity checks.
    # This keeps the final scale in the report even if a faster one was held.
    strict = args.gap == "separated" or (args.slower and args.gap == "staccato")
    missed = [
        (n, heard, targets) for n, (heard, targets) in zip(numbers, results, strict=True)
        if heard == 0 or (strict and heard != targets)
    ]
    if missed:
        raise AssertionError(f"Sensitivity below target (preset, heard, expected): {missed}")
