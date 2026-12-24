import { wave } from './audio/mix.ts'

// Both WAV files live inside the document. No file name, lyrics, profile,
// database identifier, network dependency or executable input from the song.
function encodeAudio(signal: Float32Array) {
  const data = wave(signal)
  let raw = ''
  for (let j = 0; j < data.length; j += 8192) raw += String.fromCharCode(...data.subarray(j, j + 8192))
  return 'data:audio/wav;base64,' + btoa(raw)
}

export function earExercise(sounds: Float32Array[], amount: number, pitch: boolean, demo: boolean) {
  const direction = pitch ? (amount > 0 ? '높게' : '낮게') : amount > 0 ? '크게' : '작게'
  const delta = (amount > 0 ? '+' : '') + Number(amount) + (pitch ? ' ct' : ' dB')
  return new Blob(
    [
      `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; media-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>Stvorhy · 가려 듣기</title>
<style>
*{box-sizing:border-box}body{margin:0;padding:6vw;background:#0e1011;color:#f4f6f3;font:600 18px/1.5 system-ui,sans-serif;display:grid;min-height:100dvh;place-items:center;word-break:keep-all}
main{max-width:760px;width:100%}small{color:#bac4be}h1{font-size:clamp(31px,6vw,72px);letter-spacing:-.06em;line-height:1.18}
section{display:flex;gap:2vw;border-block:1px solid #343b39;padding-block:3vh}
div{display:grid;flex:1}button{background:none;border:none;color:#dbff78;font:inherit;min-height:54px;cursor:pointer}
button:first-child{font-size:clamp(30px,5vw,72px);padding:3vh 0}button[aria-pressed=true]{background:#dbff78;color:#0e1011}
button:disabled{opacity:.4;cursor:default}button:focus-visible{outline:2px solid white}p{min-height:2em}strong{color:#dbff78}
</style><main><small>Stvorhy　/　${demo ? '합성 예시' : '녹음 발췌'}</small><h1>어느 쪽이 더<br><strong>${direction}</strong> 들리나요?</h1>
<section><div><button aria-label="A 듣기">▶ A</button><button disabled>A 선택</button></div><div><button aria-label="B 듣기">▶ B</button><button disabled>B 선택</button></div></section>
<p role="status">두 소리를 끝까지 들어 보세요.</p><button id="again">↻ 다시 섞기</button></main>
<script>
const tracks=[new Audio('${encodeAudio(sounds[0])}'),new Audio('${encodeAudio(sounds[1])}')];
const result=document.querySelector('p'),keys=[...document.querySelectorAll('div button:first-child')],votes=[...document.querySelectorAll('div button:last-child')];
let right,mask,done,active;
function stop(){
 active=-1;
 for(const sound of tracks){sound.onended=null;sound.pause();sound.currentTime=0}
 keys.forEach((k,i)=>{k.setAttribute('aria-pressed','false');k.textContent='▶ '+'AB'[i]})
}
function shuffle(){stop();right=Math.random()<.5?0:1;mask=0;done=false;votes.forEach(k=>k.disabled=true);result.textContent='두 소리를 끝까지 들어 보세요.'}
keys.forEach((k,i)=>k.onclick=()=>{
 const same=active===i;stop();if(same)return;active=i;
 const sound=tracks[i===right?1:0];
 sound.onended=()=>{stop();mask|=1<<i;if(mask===3&&!done){votes.forEach(v=>v.disabled=false);result.textContent='A 또는 B를 고르세요.'}};
 k.setAttribute('aria-pressed','true');k.textContent='■ '+'AB'[i];sound.play().catch(e=>{if(e.name!=='AbortError'){stop();result.textContent='오디오를 재생할 수 없습니다.'}})
});
votes.forEach((v,i)=>v.onclick=()=>{if(mask!==3||done)return;stop();done=true;votes.forEach(k=>k.disabled=true);result.textContent=(i===right?'맞았어요. ':'다시 들어 보세요. ')+'AB'[right]+' 쪽을 ${delta} 바꿨습니다.'});
document.querySelector('#again').onclick=shuffle;shuffle()
</script></html>`,
    ],
    { type: 'text/html;charset=utf-8' },
  )
}
