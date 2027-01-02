"""Compare STVS archive size and worker times on one or more local Vite ports."""

import argparse
import shutil
from statistics import median

from playwright.sync_api import sync_playwright

# The five equal-duration stems have different predictability and precision.
# Generate once per origin, outside the timed section. Each run creates a
# fresh worker pool just as the library does, including for the readback.
SETUP = """async () => {
    const {writeSongFile, inspectSongFile} = await import('/src/song-file.ts')
    const {withSongCodec} = await import('/src/song-worker.ts')
    let seed = 1, phase = 0, low = 0
    const noise = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0
        return seed / 4294967296 - .5
    }
    const stems = []
    for (let j = 0; j < 5; j++) {
        const f = new Float32Array(11530240)
        for (let i = 0; i < f.length; i++) {
            const t = i / 44100
            phase += .031 + .006 * Math.sin(3*t) + .001 * Math.sin(25*t)
            const tone = .35 * Math.sin(phase) + .08 * Math.sin(2*phase) + .035 * Math.sin(4*phase)
            const v = tone * (.5 + .4 * Math.sin(10*t)) + noise() * .003
            low = low * .84 + noise() * .14
            f[i] = [v, low * .3 + v * .5, Math.round(v*32768)/32768, i%12000 < 6800 ? v : 0, low][j]
        }
        stems.push(f)
    }
    async function* rows() {
        yield {stems}
        yield {name: 'index'}
    }
    window.measureArchive = async () => {
        const signal = new AbortController().signal
        const start = performance.now()
        const blob = await withSongCodec(signal, c => writeSongFile(['song'], 0, rows(), signal, c))
        const saved = performance.now()
        const info = await inspectSongFile(blob)
        const restored = await withSongCodec(signal, async c => {
            const read = info.reader(signal, c)
            await read(1)
            return read(0)
        })
        const end = performance.now()
        for (const [i, stem] of stems.entries()) {
            const a = new Uint8Array(stem.buffer), b = new Uint8Array(restored.stems[i].buffer)
            if (a.length !== b.length) throw Error('length mismatch')
            for (let k = 0; k < a.length; k++)
                if (a[k] !== b[k]) throw Error('byte mismatch at ' + i + '/' + k)
        }
        return [blob.size, Math.round(saved - start), Math.round(end - saved)]
    }
}"""


def run(rounds, ports):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=shutil.which("google-chrome") or shutil.which("chromium")
        )
        pages, samples = {}, {port: [] for port in ports}
        for port in ports:
            page = pages[port] = browser.new_page(service_workers="block")
            url = f"http://127.0.0.1:{port}/bench"
            page.route(url, lambda route: route.fulfill(body="<html></html>", content_type="text/html"))
            page.goto(url)
            page.evaluate(SETUP)
        print("port  round  bytes  write_ms  read_ms")
        for i in range(rounds + 1):
            for port in ports if i % 2 == 0 else reversed(ports):
                result = pages[port].evaluate("measureArchive()")
                print(port, i or "warmup", *result, flush=True)
                if i:
                    samples[port].append(result)
        for port, values in samples.items():
            print(port, "median", *map(median, zip(*values)))
        browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("rounds", type=int)
    parser.add_argument("ports", type=int, nargs="+")
    args = parser.parse_args()
    if args.rounds < 1 or len(set(args.ports)) != len(args.ports) or not all(0 < p < 65536 for p in args.ports):
        parser.error("Use at least one round and distinct local ports")
    run(args.rounds, args.ports)
