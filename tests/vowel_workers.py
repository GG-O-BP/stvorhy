"""Compare the built seven-ceiling worker, serial fallback and Praat on one synthetic vowel."""

import hashlib
import json
import shutil
from argparse import ArgumentParser
from pathlib import Path

from playwright.sync_api import sync_playwright

parser = ArgumentParser(description=__doc__)
parser.add_argument("--port", type=int, default=1421)
parser.add_argument("--runs", type=int, default=4)
parser.add_argument("--seconds", type=int, default=6)
parser.add_argument(
    "--pair", action="store_true", help="Analyze two identical tracks in one request"
)
parser.add_argument(
    "--before", type=Path, help="Also run the earlier build, alternating order"
)
parser.add_argument("--old-port", type=int, default=1426)
parser.add_argument(
    "--rounds", type=int, default=1, help="Fresh Ngan sessions per build"
)
args = parser.parse_args()
if args.rounds < 1 or args.runs < 1 or args.seconds not in range(1, 13):
    parser.error("Use at least one round and one run with a 1–12 second selection")


def schedule():
    builds = [("after", Path.cwd(), args.port)]
    if args.before:
        if args.before.samefile(Path.cwd()) or args.old_port == args.port:
            parser.error("Use separate before/after builds and ports")
        builds.insert(0, ("before", args.before, args.old_port))
    for trial in range(args.rounds):
        for mode in ("serial", "parallel"):
            for build in builds:
                yield trial, mode, build
        builds.reverse()
    for mode in ("fail", "praat"):
        for build in builds:
            yield 0, mode, build
        builds.reverse()


with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium")
    )
    references = {}
    for trial, mode, (side, root, port) in schedule():
        (script,) = (root / "dist/assets").glob("expert.worker-*.js")
        url = f"http://127.0.0.1:{port}"
        page = browser.new_page(service_workers="block")
        try:
            # Force the two device classes in the outer worker only. Track
            # dispatches so a silent switch to serial cannot pass this test.
            prefix = f"""
            Object.defineProperties(navigator,{{hardwareConcurrency:{{value:{2 if mode == "serial" else 8}}},deviceMemory:{{value:8}}}})
            const load=self.fetch.bind(self)
            self.fetch=(u,...args)=>'{mode}'==='praat' && String(u).endsWith('/ngan.wasm')
              ?Promise.reject(Error('offline')):load(u,...args)
            const sendResult=self.postMessage.bind(self)
            let launched=0, returned=0
            self.Worker=class extends Worker{{
              constructor(...args){{
                if ('{mode}' === 'fail') args[0]='/unavailable-burg.js'
                super(...args)
                launched++
                this.addEventListener("message",e=>{{if(e.data) returned++}})
              }}
            }}
            self.postMessage=(msg,...rest)=>sendResult({{...msg,launched,returned}},...rest)
            """
            page.route(
                "**/" + script.name,
                lambda r, _request, prefix=prefix, script=script: r.fulfill(
                    body=prefix + script.read_text(),
                    headers={
                        "Cross-Origin-Embedder-Policy": "require-corp",
                        "Cross-Origin-Resource-Policy": "same-origin",
                        "Content-Type": "text/javascript",
                    },
                ),
            )
            page.goto(url + "/processing.html")
            assert page.evaluate("crossOriginIsolated")
            result = page.evaluate(
                """async ([path,seconds,count,pair])=>{
              const worker=new Worker(path,{type:'module'})
              const samples=Float32Array.from({length:44100*seconds},(_,i)=>{
                const p=2*Math.PI*220*i/44100+.32*Math.sin(2*Math.PI*5*i/44100)
                return .2*Math.sin(p)+.09*Math.sin(3*p)+.07*Math.sin(7*p)+.03*Math.sin(13*p)
              })
              const frames=Array.from({length:Math.ceil(seconds/.016)},(_,i)=>({t:i*.016,level:-20,hz:220}))
              const times=[]
              let last
              try{
                for(let i=0;i<count;i++){
                  const start=performance.now()
                  const data=await new Promise((resolve,reject)=>{
                    const timer=setTimeout(()=>reject(Error('timeout')),90000)
                    worker.onmessage=({data})=>{clearTimeout(timer);data.error?reject(Error(data.error)):resolve(data)}
                    worker.onerror=e=>reject(Error(e.message))
                    const input={samples,frames,start:0,gate:-55}
                    worker.postMessage({vowels:[input,pair?{...input,samples:samples.slice()}:null]})
                  })
                  times.push(performance.now()-start)
                  if(last && JSON.stringify(last.paths)!==JSON.stringify(data.paths))throw Error('Unstable path')
                  last=data
                }
                return {...last,times}
              }finally{worker.terminate()}
            }""",
                [
                    "/assets/" + script.name,
                    args.seconds,
                    args.runs if mode in ("serial", "parallel") else 1,
                    args.pair,
                ],
            )
            paths = result.pop("paths")
            assert (
                len(paths) == 2
                and paths[0]
                and paths[1] == (paths[0] if args.pair else [])
            ), mode
            assert paths == references.setdefault(result["engine"], paths), (
                side,
                trial,
                mode,
            )
            if mode == "praat":
                assert result["engine"] == "Praat"
            else:
                assert result["engine"] == "Ngan"
                if mode == "parallel":
                    # Every request still dispatches all three lanes. Reuse
                    # the same compiled workers between changes of selection.
                    expected = 3 * args.runs if side == "before" else 3
                    assert result["launched"] == expected, result
                    assert result["returned"] == 3 * args.runs * (
                        2 if args.pair else 1
                    ), result
                if mode == "fail":
                    assert result["launched"] and not result["returned"], result
                if mode == "serial":
                    assert result["launched"] == 0
            print(
                json.dumps(
                    dict(
                        mode=mode,
                        side=side,
                        trial=trial,
                        count=len(paths[0]),
                        sha=hashlib.sha256(json.dumps(paths).encode()).hexdigest(),
                        **result,
                    )
                ),
                flush=True,
            )
        finally:
            page.close()
    browser.close()
