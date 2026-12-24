"""Alternate production workers on identical local PCM. Include a failed model fetch."""

import argparse
import json
import shutil
from pathlib import Path

from playwright.sync_api import sync_playwright

RUN = """async workerPath=>{
  const hash=async data=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),
    b=>b.toString(16).padStart(2,'0')).join('')
  const run=async input=>{
    const w=new Worker(workerPath,{type:'module'})
    let timer
    try {
      return await new Promise((resolve,reject)=>{
        timer=setTimeout(()=>reject(Error('analysis timeout')),240000)
        w.onerror=e=>reject(Error(e.message))
        w.onmessage=({data})=>{
          if (data.error||data.warning||data.retry) return reject(Error(JSON.stringify([data.error,data.warning,data.retry])))
          if (data.done) resolve(data)
        }
        const transfer=[input.left.buffer]
        if(input.pitch)transfer.push(input.pitch.hz.buffer,input.pitch.confidence.buffer)
        w.postMessage(input,transfer)
      })
    } finally {clearTimeout(timer);w.terminate()}
  }
  const left=Float32Array.from({length:44100*6},(_,i)=>{
    const phase=2*Math.PI*i*220/44100+.4*Math.sin(i*.0007)
    return .2*Math.sin(phase)+.09*Math.sin(phase*2)+.035*Math.sin(3*phase)+.045*Math.sin(.055*i)
  })
  const start=performance.now()
  const first=await run({left,mode:'fcpe',threads:4})
  const middle=performance.now()
  const second=await run({left:first.guide,pitch:first.pitch,separated:true,gate:-55,mode:'fcpe'})
  const end=performance.now()
  const {guide,pitch,frames}=second
  const hashes=await Promise.all([guide,first.backing,pitch.hz,pitch.confidence,
    new TextEncoder().encode(JSON.stringify(frames))].map(hash))
  return {total:end-start,first:middle-start,second:end-middle,parallel:!!first.pitch,
    samples:guide.length,frames:frames.length,pitch:pitch.hz.length,hashes}
}"""


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("before", type=Path, help="Directory with the previous dist/")
    p.add_argument("--old-port", type=int, default=1426)
    p.add_argument("--new-port", type=int, default=1421)
    p.add_argument("--pairs", type=int, default=4)
    p.add_argument(
        "--vulkan",
        action="store_true",
        help="Require a non-fallback Linux GPU and loading the WebGPU runtime",
    )
    args = p.parse_args()
    cases = [
        ("before", args.before, args.old_port),
        ("after", Path.cwd(), args.new_port),
    ]
    reference = None
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
            args=[
                "--enable-features=Vulkan",
                "--use-angle=vulkan",
                "--use-vulkan=native",
                "--disable-vulkan-surface",
                "--mute-audio",
            ]
            if args.vulkan
            else ["--disable-gpu", "--mute-audio"],
        )
        for pair in range(args.pairs + 1):
            retry = pair == args.pairs
            for side, root, port in cases:
                if retry and side != "after":
                    continue
                [path] = (root / "dist/assets").glob("analyze.worker-*.js")
                page = browser.new_page(service_workers="block")
                page.goto(f"http://127.0.0.1:{port}/processing.html")
                assert page.evaluate(
                    "crossOriginIsolated && typeof SharedArrayBuffer==='function'"
                )
                gpu_assets = []
                details = {}
                if args.vulkan:
                    adapter = page.evaluate("""async()=>{
                        const a=await navigator.gpu?.requestAdapter()
                        return a && [a.info.vendor, a.info.architecture, a.info.isFallbackAdapter]
                    }""")
                    assert adapter and adapter[2] is False
                    details["adapter"] = adapter
                    page.on(
                        "request",
                        lambda r, seen=gpu_assets: (
                            seen.append(r.url)
                            if "ort-wasm-simd-threaded.asyncify" in r.url
                            else None
                        ),
                    )
                if retry:
                    # With a GPU, the first worker tries GPU then CPU before
                    # giving the stems to a fresh worker for serial retry.
                    page.route(
                        "**/models/fcpe.onnx",
                        lambda r: r.abort(),
                        times=2 if args.vulkan else 1,
                    )
                result = page.evaluate(RUN, "/assets/" + path.name)
                if args.vulkan:
                    assert gpu_assets, (
                        "The production worker did not load the WebGPU runtime"
                    )
                    details["webgpuFetches"] = len(gpu_assets)
                print(
                    json.dumps(
                        dict(pair=pair, side=side, retry=retry, **details, **result)
                    ),
                    flush=True,
                )
                assert result["parallel"] == (side == "after" and not retry)
                assert (result["pitch"], result["samples"], result["frames"]) == (
                    600,
                    264600,
                    375,
                )
                reference = reference or result["hashes"]
                assert reference == result["hashes"]
                page.close()
            cases.reverse()
        browser.close()


if __name__ == "__main__":
    main()
