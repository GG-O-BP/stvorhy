"""One Chrome worker per model/provider. No network beyond the loopback build."""

import argparse
import json
import shutil
from pathlib import Path

from playwright.sync_api import Error as PlaywrightError
from playwright.sync_api import sync_playwright

RUN = """async ([model,provider,reps,opt])=>{
  const gpu=provider==='webgpu'
  const ort=await import(location.origin+'/runtime/ort.'+(gpu?'webgpu':'wasm')+'.min.mjs')
  ort.env.wasm.numThreads=gpu ? 1 : Number(provider)
  ort.env.wasm.wasmPaths=location.origin+'/runtime/'
  const adapter=gpu?await navigator.gpu?.requestAdapter():null
  if(gpu && !adapter) return {error:'no adapter'}
  const start=performance.now()
  const session=await ort.InferenceSession.create(location.origin+'/models/'+model+'.onnx',{
    executionProviders:gpu?['webgpu','wasm']:['wasm'],graphOptimizationLevel:opt, executionMode:'sequential'})
  const init=performance.now()-start
  try {
    const feeds={}
    for(const input of session.inputMetadata) {
      const shape=input.shape.map(s=>typeof s==='number'?s:({samples:16000,frames:128,T:128,num_samples:16000,N:model==='linkseg'?16:1})[s]??1)
      const length=shape.reduce((x,y)=>x*y,1)
      const v=input.type==='int64'?new BigInt64Array(length).fill(input.name==='y'?0n:128n)
       :Float32Array.from({length},(_,i)=>input.name==='fmin'?46.875:input.name==='fmax'?2093.75:0.25*Math.sin(i*.08639))
      feeds[input.name]=new ort.Tensor(input.type,v,shape)
    }
    const times=[],hashes=[]
    let sample
    for(let i=0;i<=reps;i++){
      const t=performance.now()
      const outputs=await session.run(feeds)
      times.push(performance.now()-t)
      for(const y of Object.values(outputs)) {
        if(!i) {
          if(y.type.startsWith('float') && !y.data.every(Number.isFinite)) throw Error('nonfinite')
          hashes.push(Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',y.data))).map(b=>b.toString(16).padStart(2,'0')).join(''))
          sample??=Array.from(y.data.slice(0,4),Number)
        }
        y.dispose()
      }
    }
    return {init,times,hashes,sample,threads:ort.env.wasm.numThreads,adapter:adapter&&[adapter.info.vendor,adapter.info.architecture,adapter.info.isFallbackAdapter]}
  } finally {await session.release()}
}"""
parser = argparse.ArgumentParser(description=__doc__)
graphics = parser.add_mutually_exclusive_group()
graphics.add_argument(
    "--vulkan",
    action="store_true",
    help="Require a non-fallback WebGPU adapter via native Vulkan on Linux",
)
graphics.add_argument(
    "--swiftshader", action="store_true", help="Software compatibility only"
)
parser.add_argument("--port", default=1421, type=int)
parser.add_argument("--providers", default="1,4,webgpu")
parser.add_argument("--runs", type=int, default=3)
parser.add_argument("--opt", default="all")
parser.add_argument("models", nargs="*")
a = parser.parse_args()
base = f"http://127.0.0.1:{a.port}"
with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--enable-unsafe-webgpu", "--use-angle=swiftshader"]
        if a.swiftshader
        else [
            "--enable-features=Vulkan",
            "--use-angle=vulkan",
            "--use-vulkan=native",
            "--disable-vulkan-surface",
        ]
        if a.vulkan
        else [],
    )
    if a.vulkan:
        check = browser.new_page(service_workers="block")
        check.goto(base + "/processing.html")
        adapter = check.evaluate("""async () => {
            const device = await navigator.gpu?.requestAdapter()
            if (!device || device.info.isFallbackAdapter !== false) return null
            return [device.info.vendor, device.info.architecture]
        }""")
        check.close()
        if not adapter:
            raise RuntimeError("No non-fallback WebGPU adapter")
    for model in a.models or sorted(
        p.stem for p in Path("public/models").glob("*.onnx")
    ):
        assert model in [p.stem for p in Path("public/models").glob("*.onnx")]
        for provider in a.providers.split(","):
            page = browser.new_page(service_workers="block")
            try:
                for ep in ["wasm", "webgpu"]:
                    script = "ort." + ep + ".min.mjs"
                    page.route(
                        base + "/runtime/" + script,
                        lambda r: r.fulfill(
                            path="node_modules/onnxruntime-web/dist/"
                            + r.request.url.split("/")[-1],
                            content_type="application/javascript",
                        ),
                    )
                page.goto(base + "/processing.html")
                assert page.evaluate(
                    "crossOriginIsolated && typeof SharedArrayBuffer==='function'"
                )
                result = page.evaluate(
                    """async ([script,args])=>{
                  const url=URL.createObjectURL(new Blob(['('+script +')('+JSON.stringify(args)+').then(r=>postMessage(r),e=>postMessage({error:String(e).slice(0,350)}))'],{type:'text/javascript'}))
                  const w=new Worker(url,{type:'module'})
                  try {return await new Promise((resolve,reject)=>{
                    w.onmessage=e=>resolve(e.data)
                    w.onerror=e=>reject(Error(e.message))
                    setTimeout(()=>reject(Error('timeout')),150000)
                  })}finally {w.terminate();URL.revokeObjectURL(url)}
                }""",
                    [RUN, [model, provider, a.runs, a.opt]],
                )
            except PlaywrightError as exc:
                result = {"error": str(exc)[:300]}
            finally:
                page.close()
            if a.vulkan and provider == "webgpu":
                result["requestedAdapter"] = adapter
                if "error" not in result and result.get("adapter") != [*adapter, False]:
                    raise RuntimeError("Unexpected or software adapter")
            print(
                json.dumps(dict(model=model, provider=provider, opt=a.opt, **result)),
                flush=True,
            )
    browser.close()
