"""Opt-in paid browser test. Use a freshly built app at 127.0.0.1:1421."""

import argparse
import asyncio
import os
from pathlib import Path
import shutil
from time import monotonic

from playwright.async_api import async_playwright, expect

GPU = "NVIDIA GeForce RTX 4090"

# Read only the test browser's committed library. Check the actual samples,
# both pitch series and reverb residual before deleting through the UI.
VERIFY = """async empty => {
    const get = req => new Promise((resolve,reject) => {
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
    })
    const db = await get(indexedDB.open('stvorhy-library'))
    try {
        const rows = await get(db.transaction('songs').objectStore('songs').getAll())
        const tracks = await get(db.transaction('tracks').objectStore('tracks').count())
        if (rows.length !== (empty ? 0 : 1) || tracks !== rows.length) throw Error('Unexpected library count')
        if (empty) return
        const [info] = rows
        if (!info.hasDuet || !info.hasBgv || !info.hasReverb || !info.separated) throw Error('Missing stem')
        const t = await get(db.transaction('tracks').objectStore('tracks').get(info.id))
        const n = Math.round(info.duration * 44100)
        const rms = []
        let dry
        for (const file of [t.guide.samples, t.duet.samples, t.bgv, t.wetGuide, t.backing]) {
            if (n <= 0 || file.size !== 4*n) throw Error('Truncated audio')
            const pcm = new Float32Array(await file.arrayBuffer())
            if (file === t.guide.samples) dry = pcm
            let sum = 0
            for (let j = 0; j < n; j++) {
                const v = file === t.wetGuide ? pcm[j] - dry[j] : pcm[j]
                sum += v*v
            }
            if (!Number.isFinite(sum) || !sum) throw Error('Invalid or silent track')
            rms.push(+Math.sqrt(sum/n).toFixed(6))
        }
        const voiced = [t.guide, t.duet].map(x => {
            const p = x.pitch
            const count = p.hz.filter(hz => hz > 0).length
            if (!count || !p.afterSeparation || p.method !== 'rmvpe' ||
                p.hz.length !== Math.ceil(n/441) || x.frames.length !== Math.floor(n/(44100*.016)))
                throw Error('Invalid pitch')
            return count
        })
        return {seconds: n/44100, rms, voiced}
    } finally {
        db.close()
    }
}"""


async def check(page, key, samples, runs):
    """Drive the import dialog and delete only each newly saved test song."""
    await page.goto("http://127.0.0.1:1421")
    select = page.locator

    def button(name):
        return page.get_by_role("button", name=name, exact=True).first

    last_failure = None
    for index in range(runs):
        sample = index % len(samples)
        await button("곡 불러오기").click()
        await select("#import-method").select_option("rmvpe")
        await select("#import-separator").select_option("v1-Large")
        await select("#import-effort").select_option("highest")
        for option in ("runpod", "unmixx", "bgv", "dereverb"):
            await select("#import-" + option).check()
        await select("#runpod-gpu").select_option(GPU)
        await expect(select("#runpod-cloud")).to_have_text("Community")
        password = select("#runpod-key")
        if not index:
            await password.fill(key)
            await select(".runpod-key button").first.click()
        await expect(password).to_have_attribute("placeholder", "••••••••")
        await select("input[type=file]").first.set_input_files(samples[sample])
        start = monotonic()

        def log(*message):
            print(index + 1, round(monotonic() - start, 2), *message, flush=True)

        log("start sample", sample + 1)
        await select(".import-action .primary").click()
        await expect(select(".loading")).to_be_visible()
        previous, changed = "", 0
        while await select(".loading").count():
            phase, reading, failure = await page.evaluate("""() => {
                const [last] = JSON.parse(localStorage.getItem('stvorhy-runpod-failures-v1') || '[]')
                return [document.querySelector('.loading h2')?.innerText || '',
                        document.querySelector('.pod-timing span')?.innerText || '',
                        last && [last.time, last.phase, last.reason, last.hostCuda, last.cleanup]]
            }""")
            if failure and failure != last_failure:
                log("host", *failure[1:])
                last_failure = failure
            if phase != previous or monotonic() - changed >= 15:
                log(phase, reading)
                previous, changed = phase, monotonic()
            await asyncio.sleep(0.4)
        await expect(select(".now .saved")).to_be_visible(timeout=15000)
        log("saved", await page.evaluate(VERIFY, False))
        await button("곡 보관함").click()
        await page.get_by_title("곡 삭제").click()
        await button("삭제 확인").click()
        await expect(page.get_by_text("아직 저장한 곡이 없어요")).to_be_visible()
        await page.get_by_title("닫기", exact=True).click()
        await page.evaluate(VERIFY, True)
        log("PASS songs+tracks deleted")


async def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", action="store_true", required=True, help="Allow paid Pods and sample uploads")
    parser.add_argument("samples", type=Path, nargs=2)
    args = parser.parse_args()
    key = os.environ.pop("RUNPOD_API_KEY", "").strip()
    if not key or not all(path.is_file() for path in args.samples):
        parser.error("Set RUNPOD_API_KEY and specify two sample files")
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(
            executable_path=shutil.which("google-chrome") or shutil.which("chromium"), args=["--disable-gpu"]
        )
        page = await browser.new_page(locale="ko-KR", service_workers="block")
        try:
            await check(page, key, args.samples, 5)
        finally:
            await browser.close()


if __name__ == "__main__":
    asyncio.run(main())
