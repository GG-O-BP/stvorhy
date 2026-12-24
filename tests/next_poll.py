"""Live direct-channel poll. Eight seats, same-browser duplicate, one missing, no captures."""
from next_driver import demo, UI, expect, url

with demo(860,900,permissions=[]) as a:
    p=a.p
    obs="""{
      window.captures=0;window.payloads=[];
      const api=navigator.mediaDevices
      if(api) api.getUserMedia=()=>{window.captures++; throw Error("capture unexpected")}
      const send=RTCDataChannel.prototype.send
      RTCDataChannel.prototype.send=function(s){window.payloads.push(JSON.parse(s));return send.call(this,s)}
    }"""
    p.add_init_script(obs)
    p.reload()
    a.open("N120")
    a.button("그룹 수업 열기").click()
    clients=[]
    for i in range(8):
        other=clients[0].p.context if i==6 else p.context.browser.new_context(locale='ko-KR',permissions=[],viewport={"width":390 if i else 320,"height":844},service_workers="block")
        q=other.new_page()
        q.set_default_timeout(14000)
        q.add_init_script(obs)
        q.on("pageerror",lambda e:a.errors.append(str(e)))
        q.on("request",lambda r:a.errors.append(r.url) if r.url.startswith("http") and not r.url.startswith(url) else None)
        q.goto(url)
        b=UI(q,a.folder,a.errors)
        clients.append(b)
        if not i:b.open("N120")
        else:b.button("과제·레슨").click()
        b.button("학생으로 참가").click()
        a.button("＋ 학생 한 명 초대").click()
        offer=p.get_by_label("학생 초대 코드",exact=True).input_value(timeout=14000)
        q.get_by_label("강사 초대 코드",exact=True).fill(offer)
        b.button("응답 만들기").click()
        answer=q.get_by_label("강사용 응답 코드",exact=True).input_value()
        p.get_by_label("학생 응답 코드",exact=True).fill(answer)
        a.button("입장 수락").click()
        expect(p.locator(".seats [role=listitem]")).to_have_count(i+1,timeout=15000)
        expect(q.locator(".room-head")).to_contain_text("연결됨")
    for n in range(2):
        p.get_by_label("보낼 질문",exact=True).select_option(str(n))
        a.button("전원에게 질문 보내기").click()
        for i,b in enumerate(clients):
            pane=b.p.locator(".class-poll")
            expect(pane).to_contain_text("어느 박" if n==0 else "어떤 리듬")
            option=pane.get_by_role("button").nth(i%2)
            expect(option).to_be_disabled()
            if i==7 or (n and i>=4): continue
            pane.get_by_label("익명 집계에 참여").check()
            if i==0:b.shot("class-poll")
            option.click()
            expect(pane).to_contain_text("보냈습니다")
        result=p.locator('.class-poll')
        expect(result).to_contain_text("응답 4 · 중복 0 · 미응답 4" if n else "응답 6 · 중복 1 · 미응답 1")
        expect(result.locator("meter")).to_have_count(0)
        a.button('응답 마감·분포 보기').click()
        for b in [a,*clients]:
            graph=b.p.locator(".class-poll .distribution")
            if n:expect(graph).to_contain_text("표본 보호")
            else:
                expect(graph.locator("meter")).to_have_count(2)
                assert graph.locator("b").all_inner_texts()==["3","3"]
            assert b.p.evaluate("captures")==0
            assert not b.p.evaluate("Object.keys(localStorage).some(k=>k.startsWith('stvorhy-poll:'))")
        if not n:a.shot("class-results")
    for i,b in enumerate(clients):
        rows=b.p.evaluate("payloads.filter(r=>r[0]!==1)")
        assert len(rows)==(0 if i==7 else 1 if i>=4 else 2),rows
        assert all(row[0]==12 and len(row)==4 and all(isinstance(v,int) for v in row) for row in rows)
    a.button('수업 종료').click()
    expect(a.tool).to_have_attribute("data-tool","N120")
    print("N120 real eight-seat local WebRTC, duplicate tab excluded, one missing, 3+3 shared, 4 withheld, no clocks used or media capture OK")
