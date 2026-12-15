"""Exercise the local model worker on a known mixture of two public vocal examples."""

import json
import os
import shutil
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

url = os.getenv("STVORHY_URL", "http://127.0.0.1:1420").rstrip("/")
with sync_playwright() as pw:
    b = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--disable-gpu"],
    )
    p = b.new_page(service_workers="block")
    p.on("console", lambda m: print(m.type, m.text[:180], flush=True))
    p.route(
        "**/ensemble-host",
        lambda r: r.fulfill(
            content_type="text/html", body='<html lang="ko"><input type="file"></html>'
        ),
    )
    p.goto(url + "/ensemble-host")
    p.locator("input").set_input_files(Path(sys.argv[1]).resolve())
    data = p.evaluate("""async()=>{
      const {separateChoir,mono}=await import('/src/audio/io.ts')
      const pack=document.querySelector('input').files[0]
      const signal=new AbortController().signal
      const load=async name=>mono(await (await fetch('/vocalset/'+name+'.wav')).arrayBuffer(),signal)
      const a=(await load('f1_scales_straight_a')).slice(44100,44100*4)
      const b=(await load('m5_arpeggios_straight_u')).slice(44100,44100*4)
      const mix=a.map((x,i)=>x*0.5+b[i]*0.5)
      const before=performance.now()
      const parts=await separateChoir(pack,mix.slice(),0,signal,v=>console.log(v.stage))
      function ratio(x,y){
        let xx=0,yy=0,xy=0
        for(let i=0;i<x.length;i++){xx+=x[i]*x[i];yy+=y[i]*y[i];xy+=x[i]*y[i]}
        return 10*Math.log10(xy*xy/(xx*yy-xy*xy))
      }
      const score=x=>[ratio(x,a),ratio(x,b)]
      return {ms:performance.now()-before,input:score(mix),voices:parts.map(({samples,frames})=>({
       ratios:score(samples),length:samples.length,voiced:frames.filter(f=>f.hz).length,mean:frames.reduce((a,f)=>a+f.hz,0)/frames.length
      }))}
    }""")
    print(json.dumps(data))
    assert len(data["voices"]) >= 2
    assert all(v["length"] == 3 * 44100 and v["voiced"] > 8 for v in data["voices"])
    best = [
        max(range(len(data["voices"])), key=lambda i: data["voices"][i]["ratios"][j])
        for j in range(2)
    ]
    assert best[0] != best[1]
    for j, i in enumerate(best):
        assert data["voices"][i]["ratios"][j] > data["input"][j] + 5
    b.close()
