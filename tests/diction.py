"""Check local Korean transcription, vowel grounding, source preservation and abstention."""

import json
import os
import shutil
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("chromium"),
        args=["--mute-audio"],
    )
    p = browser.new_page(service_workers="block")
    p.route(
        "**/diction-test",
        lambda r: r.fulfill(content_type="text/html", body='<input type="file">'),
    )
    p.goto(
        os.getenv("STVORHY_URL", "http://127.0.0.1:1420").rstrip("/") + "/diction-test"
    )
    p.locator("input").set_input_files(Path(sys.argv[1]).resolve())
    result = p.evaluate("""async()=>{
      const {recognizeLyrics,alignDiction,mono}=await import('/src/audio/io.ts')
      const signal=new AbortController().signal, log=()=>{}
      const samples=await mono(await document.querySelector('input').files[0].arrayBuffer(),signal)
      const {cues}=await recognizeLyrics(samples,'ko',signal,log)
      const origin=JSON.stringify(cues)
      const marks=await alignDiction({samples,start:0},cues,signal,log)
      const silent=await alignDiction({samples:new Float32Array(44100*2),start:0},cues,signal,log)
      const used=marks.filter(Boolean)
      return {total:cues.length,identified:used.length,consonants:used.filter(d=>d.consonant!=null).length,
       codas:used.filter(d=>d.coda!=null).length,silence:silent.filter(Boolean).length,source:origin===JSON.stringify(cues),
       ordered:used.every(d=>(d.consonant==null||d.consonant<d.vowel)&&(d.coda==null||d.vowel<d.coda)&&d.vowel>=0&&d.vowel<samples.length/44100)}
    }""")
    print(json.dumps(result))
    assert result["source"] and result["ordered"] and result["silence"] == 0
    assert result["identified"] >= 4 and result["consonants"] > 0
    browser.close()
