"""Compare single-thread inference, parallel inference and failed WASM startup in Chrome."""

import os
import shutil

from native_separation import native_separation
from playwright.sync_api import sync_playwright


ANALYZE = """async mode => {
    const { analyze, decode } = await import('/src/audio/io.ts')
    const { SR } = await import('/src/audio/core.ts')
    const wav = await fetch('/vocalset/f1_arpeggios_straight_a.wav')
    const { left } = await decode(await wav.arrayBuffer())
    const l = left.slice(SR, SR * 3.5)
    const r = l.map((_, i) => 0.7 * l[(i + 130) % l.length])
    const warnings = []
    const start = performance.now()
    const {guide, backing, pitch, frames} = await analyze(l, r, mode, -55,
        new AbortController().signal, () => {}, msg => warnings.push(msg))
    const ms = Math.round(performance.now() - start)
    if (warnings.length || !frames.length || !pitch.hz.some(hz => hz > 0))
        throw Error(warnings.join(', ') || 'missing analysis')
    const digest = async bytes =>
        Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))
    const metadata = new TextEncoder().encode(JSON.stringify({frames, pitch}))
    return {ms, guide: await digest(guide), backing: await digest(backing), analysis: await digest(metadata)}
}"""

FEATURES = """async parallel => {
    const { featureQueue, featureStride } = await import('/src/audio/featureQueue.ts')
    const { features, framesPerBlock, hop } = await import('/src/audio/cfp.ts')
    // Two full windows and a partial tail. Impulses straddle block and
    // normalization boundaries. Empty columns must clear recycled buffers.
    const length = (32 * framesPerBlock + 23) * hop - 7
    const pcm = new Float32Array(length)
    for (let i = 0; i <= 32; i++) {
        const pos = i * framesPerBlock * hop
        if (i % 4 === 1) continue
        if (pos) pcm[pos - 2] = 0.05 + i * 0.003
        pcm[pos + 27] = 1 / (i + 2)
    }
    const queue = featureQueue(pcm, parallel)
    let transferred = 0
    const hashes = []
    try {
        for (let first = 0; first * hop < length; first += featureStride) {
            const count = Math.min(featureStride, Math.ceil(length / hop) - first)
            const blocks = queue && first ? await queue.read(first) : features(pcm, first, count)
            for (const [i, block] of blocks.entries()) {
                const digest = await crypto.subtle.digest('SHA-256', block)
                hashes.push(Array.from(new Uint8Array(digest)))
                if (queue) await queue.recycle(first + i * framesPerBlock, block)
                if (!block.byteLength) transferred++
            }
        }
    } finally {
        queue?.close()
    }
    return { hashes, transferred }
}"""

with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--disable-gpu", "--mute-audio"],
    )
    page = browser.new_page(service_workers="block")
    native_separation(page)
    page.goto(os.getenv("STVORHY_URL", "http://127.0.0.1:1420"))
    assert page.evaluate("crossOriginIsolated && typeof SharedArrayBuffer === 'function'")
    cdp = page.context.new_cdp_session(page)
    workers = []
    page.on("worker", lambda worker: workers.append(worker.url))

    # A partial block after the first 20.48 s stays on the analysis worker.
    assert page.evaluate("""async () => {
        const { featureQueue } = await import('/src/audio/featureQueue.ts')
        const { hop, framesPerBlock } = await import('/src/audio/cfp.ts')
        const samples = new Float32Array((17 * framesPerBlock - 1) * hop)
        return featureQueue(samples, true) === undefined
    }""")
    plain = page.evaluate(FEATURES, False)
    assert len(plain["hashes"]) == 33 and plain["transferred"] == 0
    prepared = page.evaluate(FEATURES, True)
    assert prepared["transferred"] == 17
    assert prepared["hashes"] == plain["hashes"]
    assert sum("cfp.worker" in url for url in workers) == 1
    blocked_features = []

    def block_features(route):
        blocked_features.append(route.request.url)
        route.abort()

    page.route("**/cfp.worker.ts*", block_features, times=1)
    assert page.evaluate(FEATURES, True)["hashes"] == plain["hashes"]
    assert len(blocked_features) == 1
    print("All 33 CFP blocks match with prefetch and blocked helper")

    def run(mode, cores):
        workers.clear()
        cdp.send("Emulation.setHardwareConcurrencyOverride", {"hardwareConcurrency": cores})
        result = page.evaluate(ANALYZE, mode)
        count = sum("analyze.worker" in url for url in workers)
        assert count == (3 if blocked else 2), workers
        print(mode, cores, "logical cores,", result.pop("ms"), "ms")
        return result

    blocked = []
    for method in ("rmvpe", "split"):
        reference = run(method, 2)
        assert run(method, 8) == reference, method

    # Original-song pitch startup fails before Neri. Preserve both channels
    # for the serial replacement and still run separation only once.

    def block_runtime(route):
        blocked.append(route.request.url)
        route.abort()

    page.route("**/runtime/ort-wasm-simd-threaded.mjs", block_runtime, times=1)
    assert run("split", 8) == reference
    assert len(blocked) == 1
    browser.close()
