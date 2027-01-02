"""Move analyzed songs and lesson snapshots between isolated desktop and phone profiles."""

import json
import os
import tempfile
from pathlib import Path

from next_driver import demo, expect
from views import FIXTURE

DB = """async () => {
    const get = req => new Promise((ok, fail) => {
        req.onsuccess = () => ok(req.result)
        req.onerror = () => fail(req.error)
    })
    const history = await get(indexedDB.open('stvorhy'))
    const library = await get(indexedDB.open('stvorhy-library'))
    const profile = '내 연습', bookKey = 'stvorhy-coach-v1/' + profile
"""
SEED = DB + """
    const tx = history.transaction(['index','audio'], 'readwrite')
    const index = tx.objectStore('index'), audio = tx.objectStore('audio')
    const song = await get(audio.get('practice'))
    const r = await get(index.get('practice'))
    song.guide.frames[2].stars = .92
    song.guide.engine = 'Saved model'
    song.guide.pitch = {hz:new Float32Array([333,334]), confidence:new Float32Array([1,.5]),solo:true}
    song.lyrics.cues[0].alignment = {phones:'a',vowel:.36,evidence:.94}
    song.student.originalFrames = song.student.frames.slice(4,10)
    song.student.diction = [{phones:'a',vowel:.41,evidence:.8}]
    song.backing = new Float32Array(song.guide.samples.length).fill(.05)
    song.bgv = new Float32Array(song.guide.samples.length).fill(.0625)
    song.wetGuide = new Float32Array(song.guide.samples.length).fill(.15)
    song.backingVocals = new Float32Array([.125,.25])
    song.reference = {samples:882, leadingZeros:0, onsets:new Float32Array(1), chroma:new Float32Array(12),
                      attack:new Float32Array([3]), tuning:1, concentration:.6}
    const first = {...r, alias:'첫 녹음', folder:'여름/레슨', notes:[{t:.7,text:'모음 길게'}],
                   edits:[{range:[0,1],action:'제외',value:0}], goal:'길이 확인', offset:.12, taskId:'task'}
    for (const v of [first, {...first,id:'again',alias:'두 번째'}, {...first,id:'other',profile:'다른 수강생',
                     goal:'private-other-profile'}, {...first,id:'unrelated',source:'unrelated',goal:'unrelated-title'}]) {
        index.put(v, v.id)
        audio.put({...song,uid:v.source}, v.id)
    }
    const key = 'coach/' + encodeURIComponent(profile) + '/'
    const {student, ...material} = song
    audio.put({song:material}, key + 'task')
    audio.put(new Blob(['comment-audio'],{type:'audio/wav'}),key + 'comment')
    const mix = {guide:.6,backing:.7,student:.8}
    const lesson = {id:'task',source:'practice',title:song.name,range:[0,2],key:0,tempo:1,
                    offset:.12,bpm:96,count:2,mix,goal:'목표',criteria:'기준',repeats:2,due:'',submission:r.id}
    localStorage[bookKey] = JSON.stringify({
        privateNote:'private-teacher-note', tasks:[lesson],
        comments:[{id:'comment',take:r.id,range:[0,.8],text:'피드백',author:'강사',media:'audio'}],
        entries:[{id:'alias',source:'practice',tool:'N023',text:'별칭',range:[0,1],key:0,tempo:1,at:1,tag:''}],
        journal:[{date:'2026-01-01',note:'일지',take:'again',minutes:1,next:'복습'}],
    })
    const t = library.transaction(['songs','tracks'],'readwrite')
    const songs = t.objectStore('songs'), tracks = t.objectStore('tracks')
    const original = {id:'practice',name:song.name,uid:song.uid,kind:song.kind,duration:song.duration,
        profile,updated:Date.now(),hasGuide:true,hasBacking:true,mix:{guide:.6,backing:.7},offset:0,tempo:1,key:0}
    const info = {...original,id:'saved',name:'새 곡명',lyrics:song.lyrics,tempo:.75,key:2,backingKey:-1,offset:.16,
                  catalog:{가수:'연습용'},separated:true,hasReverb:true,hasBgv:true,mix:{guide:.6,backing:.7,reverb:.45,bgv:.23}}
    songs.add(info)
    const samples = new Blob([song.guide.samples])
    tracks.add({guide:{...song.guide,samples},wetGuide:new Blob([song.wetGuide]),bgv:new Blob([song.bgv]),
                backing:new Blob([song.backing]),reference:song.reference,backingVocals:new Blob([song.backingVocals]),
                original:{guide:samples,bgv:new Blob([song.bgv.map(x=>3*x)]),wetGuide:new Blob([song.wetGuide.map(x=>2*x)]),
                backing:new Blob([song.student.samples]),rate:.99,cents:-3}},'saved')
    songs.add({...original,id:'only',uid:'backing',name:'반주만',hasGuide:false})
    tracks.add({backing:new Blob([song.backing])},'only')
    const photo = document.createElement('canvas')
    photo.width = 60
    photo.height = 40
    photo.getContext('2d').fillRect(10, 8, 30, 22)
    const png = Uint8Array.from(atob(photo.toDataURL().split(',')[1]), c => c.charCodeAt(0))
    tracks.add({file:new Blob([png], {type:'image/png'}), start:0, image:true}, ['saved','video'])
    await new Promise((ok,fail)=>{t.oncomplete=ok;t.onabort=fail})
    history.close()
    library.close()
}"""
VERIFY = DB + """
    const infos = await get(library.transaction('songs').objectStore('songs').getAll())
    const info = infos.find(x => x.name === '새 곡명')
    const tracks = await get(library.transaction('tracks').objectStore('tracks').get(info.id))
    const picture = await get(library.transaction('tracks').objectStore('tracks').get([info.id,'video']))
    const rows = await get(history.transaction('index').objectStore('index').getAll())
    const take = rows.find(x=>x.alias==='첫 녹음' && x.source===info.uid && x.profile===info.profile)
    const read = id => get(history.transaction('audio').objectStore('audio').get(id))
    const song = await read(take.id)
    const b = JSON.parse(localStorage[bookKey])
    const key = 'coach/' + encodeURIComponent(profile) + '/'
    const task = await read(key + b.tasks[0].id)
    const clip = await read(key + b.comments[0].id)
    const hash = async v => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',
        v instanceof Blob ? await v.arrayBuffer() : v))).join(',')
    history.close()
    library.close()
    return {
        count:infos.length, takes:rows.length,
        background:[picture.image,picture.start,picture.file.type,await hash(picture.file)],
        linked:info.uid !== 'practice' && info.id !== 'saved' && song.uid===info.uid &&
           rows.every(r=>r.source===info.uid && r.profile===info.profile && r.id!=='practice') &&
           b.tasks[0].id===take.taskId && b.tasks[0].submission===take.id && task.song.uid===info.uid &&
           b.entries[0].source===info.uid && b.comments[0].take===take.id &&
           b.journal[0].take===rows.find(r=>r.alias==='두 번째').id,
        audio:await Promise.all([tracks.guide.samples,tracks.backing,tracks.backingVocals,tracks.original.backing,
             tracks.bgv,tracks.original.bgv,song.bgv,tracks.wetGuide,tracks.original.wetGuide,song.guide.samples,song.wetGuide,song.student.samples].map(hash)),
        stored:[info.key,info.backingKey,info.tempo,info.offset,info.mix,info.hasReverb,info.hasBgv,info.lyrics,info.catalog,tracks.original.rate,
            tracks.original.cents,tracks.guide.engine,tracks.guide.pitch,tracks.guide.frames,tracks.reference,
            song.student.originalFrames,song.student.diction,take.edits,take.notes,take.goal,take.folder,take.offset,
            await clip.text(),b.comments[0].text,b.journal[0].note,b.entries[0].text]
    }
}"""


def save(a, action, path, lessons=True):
    assert a.button(action).inner_text().strip() == ""
    assert a.button(action).get_attribute("title") == action
    a.button(action).click()
    box = a.p.get_by_role("checkbox", name="레슨 기록 포함")
    expect(box).to_be_checked()
    expect(a.p.locator(".song-transfer")).to_contain_text("레슨 기록 포함 · 2")
    if not lessons:
        box.uncheck()
    pictures = a.p.get_by_role("checkbox", name="배경 영상·이미지 포함")
    expect(pictures).to_be_checked()
    if not lessons:
        pictures.uncheck()
    a.shot("save-" + path.stem)
    with a.p.expect_download(timeout=20000) as download:
        a.button("파일로 저장").click()
    assert download.value.suggested_filename.endswith(".stvs")
    download.value.save_as(path)
    raw = path.read_bytes()
    assert raw[:5] == b"STVS\x02"
    meta = json.loads(raw[41:41 + int.from_bytes(raw[5:9], "big")])
    assert meta["takes"] == (2 if lessons else 0)
    assert {b[3] for b in meta["blocks"]} == {"raw", "dpa", "zstd"}
    assert sum(b[1] for b in meta["blocks"]) > 2 * len(raw)
    for text in ("private-other-profile", "private-teacher-note", "unrelated-title"):
        assert text.encode() not in raw
    if not lessons:
        assert "모음 길게".encode() not in raw and b"comment-audio" not in raw


def choose(a, path):
    assert a.button("곡 파일 불러오기").inner_text().strip() == ""
    assert a.button("곡 파일 불러오기").get_attribute("title") == "곡 파일 불러오기"
    with a.p.expect_file_chooser() as picker:
        a.button("곡 파일 불러오기").click()
    picker.value.set_files(path)
    expect(a.button("보관함에 추가")).to_be_visible()


def accept(a, path, count):
    choose(a, path)
    a.shot("load-" + path.stem)
    a.button("보관함에 추가").click()
    expect(a.p.locator(".saved-song")).to_have_count(count, timeout=20000)


def run(folder):
    single, all_songs, clean, back = [folder / (name + ".stvs") for name in ("one", "all", "clean", "back")]
    with demo(1380, 910) as a:
        p = a.p
        p.evaluate(FIXTURE, 7)
        a.button("곡 보관함").click()
        expect(p.locator("dialog .empty")).to_be_visible()
        p.keyboard.press("Escape")
        p.evaluate(SEED)
        p.reload()
        a.button("곡 보관함").click()
        expect(p.locator(".saved-song")).to_have_count(2)
        expected = p.evaluate(VERIFY)
        save(a, "전체 저장", all_songs)
        p.get_by_role("searchbox").fill("새 곡명")
        save(a, "파일 저장", clean, False)
        save(a, "파일 저장", single)
        assert all_songs.stat().st_size < 2_000_000, "failed compression or repeated audio"
        print("Desktop export, optional lesson exclusion and deduplication", single.stat().st_size, flush=True)
    with demo(390, 844, is_mobile=True, has_touch=True) as a:
        p = a.p
        jobs = []
        p.on("worker", lambda w: jobs.append(w.url))
        p.on("request", lambda req: jobs.append(req.url) if "/models/" in req.url else None)
        a.button("곡 보관함").click()
        choose(a, all_songs)
        a.button("취소").click()
        expect(a.button("곡 파일 불러오기")).to_be_focused()
        expect(p.locator("dialog .empty")).to_be_visible()
        broken = folder / "broken.stvs"
        raw = bytearray(all_songs.read_bytes())
        raw[len(raw) // 2] ^= 1  # the second song, after the first one was inserted
        broken.write_bytes(raw)
        choose(a, broken)
        a.button("보관함에 추가").click()
        expect(p.locator(".song-transfer [role=alert]")).to_be_visible()
        a.button("취소").click()
        expect(p.locator("dialog .empty")).to_be_visible()
        assert not a.takes()
        choose(a, all_songs)
        p.evaluate("""() => {
          const old = Storage.prototype.setItem
          Storage.prototype.setItem = function(k,v){
            if (k.startsWith('stvorhy-coach-v1/')) {
              Storage.prototype.setItem = old
              throw new DOMException('test','QuotaExceededError')
            }
            return old.apply(this,arguments)
          }
        }""")
        a.button("보관함에 추가").click()
        expect(p.locator(".song-transfer [role=alert]")).to_be_visible()
        a.button("취소").click()
        p.reload()
        a.button("곡 보관함").click()
        expect(p.locator("dialog .empty")).to_be_visible()
        assert not a.takes()
        assert p.evaluate(DB + """
            const keys=await get(library.transaction('tracks').objectStore('tracks').getAllKeys())
            history.close()
            library.close()
            return keys.length
        }""") == 0
        accept(a, all_songs, 2)
        p.reload()
        a.button("곡 보관함").click()
        expect(p.locator(".saved-song")).to_have_count(2)
        result = p.evaluate(VERIFY)
        assert result == {**expected, "linked": True, "takes": 2}
        p.wait_for_timeout(360)
        assert "private-teacher-note" not in p.evaluate("JSON.stringify(localStorage)")
        a.shot("mobile-songs")
        p.locator(".saved-song").filter(has_text="새 곡명").get_by_role("button", name="열기", exact=True).tap()
        expect(p.locator(".now strong")).to_have_text("새 곡명")
        expect(p.locator(".pitch-video img")).to_be_visible()
        expect(p.locator(".speed small")).to_contain_text("+2/-1")
        a.button("레슨 기록").click()
        expect(p.locator("article.record")).to_have_count(2)
        p.wait_for_timeout(360)
        a.shot("mobile-takes")
        p.locator("article.record").filter(has_text="첫 녹음").get_by_role("button", name="열기", exact=True).tap()
        expect(p.locator(".now strong")).to_have_text("가나 발음 · 합성 검사")
        assert jobs and all("song-codec.worker" in url for url in jobs), jobs
        a.button("곡 보관함").click()
        save(a, "전체 저장", back)
        print("Phone restore, re-open without inference, rollback and re-export OK", flush=True)
    with demo(1280, 720) as a:
        a.button("곡 보관함").click()
        accept(a, back, 2)
        assert a.p.evaluate(VERIFY) == {**expected, "linked": True, "takes": 2}
        accept(a, clean, 3)
        assert len(a.takes()) == 2
        assert a.p.evaluate(DB + """
           const keys=await get(library.transaction('tracks').objectStore('tracks').getAllKeys())
           history.close()
           library.close()
           return keys.filter(k=>Array.isArray(k)&&k[1]==='video').length
        }""") == 1
        accept(a, single, 4)
        rows = a.takes()
        assert len(rows) == 4 and len({x["source"] for x in rows}) == 2
        print("Phone → desktop, same-title copies and lesson links OK")


if __name__ == "__main__":
    if os.getenv("STVORHY_SHOTS"):
        run(Path(os.environ["STVORHY_SHOTS"]))
    else:
        with tempfile.TemporaryDirectory() as tmp:
            run(Path(tmp))
