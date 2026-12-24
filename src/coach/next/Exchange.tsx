import { useState, useMemo, useRef } from 'react'
import { SR, type Segment, type Track } from '../../audio/core.ts'
import { wave } from '../../audio/mix.ts'
import { saveFile } from '../../audio/io.ts'
import { Num, Field, Check } from '../fields.tsx'
import { context, span, type ToolProps } from '../tools/shared.tsx'
import { tr } from '../tools/catalog.ts'
import { record } from '../tools/Next.tsx'
import {
  encodeDuet,
  decodeDuet,
  compatible,
  validTicket,
  clipPart,
  readTicket,
  lineUp,
  anchorPair,
  relativeTempo,
  mixParts,
  type Parcel,
  type Ticket,
} from './exchange.ts'

function Badge({ x }: { x: Ticket }) {
  return (
    <b>
      {x.rev} · {x.part} · {span(x.range)} · ♩ {x.bpm} · {x.key > 0 ? '+' : ''}
      {x.key} st · {x.tempo}× · {tr('기준 박', 'Beat at', '基準拍')} {x.beat.toFixed(2)} s
    </b>
  )
}
async function save(p: Parcel, allowed: boolean) {
  const bytes = await encodeDuet(p, allowed)
  await saveFile('Stvorhy-' + p.kind + '.zip', bytes, 'application/zip')
}
function Send({ p, guide }: { p: ToolProps; guide: Track }) {
  const { r, s } = p,
    { c, listen, add } = context(p)
  const [part, empty] = useState('B'),
    [rev, change] = useState('1'),
    [beat, mark] = useState(0)
  const [approved, grant] = useState('')
  const x: Ticket = {
    id: useMemo(() => crypto.randomUUID(), [r[0], r[1], guide, c.key, c.tempo, part, rev, beat, s.prefs.bpm]),
    part,
    rev,
    key: c.key,
    bpm: s.prefs.bpm,
    tempo: c.tempo,
    range: r,
    beat,
  }
  const consent = approved === x.id
  const agree = (ok: boolean) => grant(ok ? x.id : '')
  const allowed = validTicket(x)
  const send = async () => {
    if (!allowed || !consent) return
    const pcm = clipPart(guide, x)
    // A local receipt is needed to match any reply, even after reopening the app.
    if (
      !add({
        tag: 'sent',
        link: x.id,
        text: x.part + ' · ' + x.rev,
        data: JSON.stringify(x),
        take: undefined,
      })
    )
      return
    await save({ kind: 'guide', ticket: x, pcm, mix: false }, consent)
    agree(false)
  }
  return (
    <>
      <div className="fields">
        <Field
          title={tr('편곡 버전', 'Arrangement version', '編曲の版')}
          value={rev}
          set={(v) => change(v.slice(0, 80))}
        />
        <Field
          title={tr('비워 둘 파트', 'Open part', '空きパート')}
          value={part}
          set={(v) => empty(v.slice(0, 80))}
        />
        <Num
          title={tr('구간 시작부터 기준 박 (초)', 'Reference beat from start (s)', '範囲開始から基準拍 (秒)')}
          min={0}
          max={r[1] - r[0]}
          step={0.001}
          value={beat}
          set={mark}
        />
      </div>
      <Badge x={x} />
      {listen(guide, r, '▶ ' + tr('가이드 발췌만', 'Guide only', 'ガイド抜粋のみ'))}
      <Check
        title={tr(
          '이 가이드 구간의 사용과 전달을 허락받았습니다.',
          'I have permission to use and share this guide excerpt.',
          'このガイド範囲の使用と共有許可があります。',
        )}
        value={consent}
        set={agree}
      />
      {!allowed && (
        <small>
          {tr(
            '버전과 파트를 적고 0.25초~10분을 선택하세요.',
            'Enter version and part, select 0.25 s to 10 min.',
            '版とパートを入力し0.25秒〜10分を選択。',
          )}
        </small>
      )}
      <button disabled={!allowed || !consent} onClick={() => void send().catch(s.error)}>
        ↓ {tr('가이드와 빈 파트 저장', 'Save guide and open part', 'ガイドと空きパートを保存')} · ZIP
      </button>
    </>
  )
}
function Answer({ p, x }: { p: ToolProps; x: Ticket }) {
  const { s } = p,
    { c, voice, listen, take, song } = context(p)
  const [consent, agree] = useState(false),
    [mix, allow] = useState(false)
  const original =
    c.key === 0 &&
    c.backingKey === 0 &&
    c.tempo === 1 &&
    s.offset === 0 &&
    Math.abs(song.duration - (x.range[1] - x.range[0])) < 0.001
  const ready =
    original &&
    take?.conditions?.intent === '레이어' &&
    take.conditions.tempo === 1 &&
    take.conditions.key === 0 &&
    take.conditions.backingKey === 0 &&
    !take.conditions.mixed &&
    take.conditions.range[0] < 0.001 &&
    take.conditions.range[1] >= song.duration - 0.01
  return (
    <>
      <Badge x={x} />
      {voice && listen(voice, [0, song.duration], '▶ ' + tr('답변 트랙만', 'Reply solo', '返信のみ'))}
      {voice && ready ? (
        <>
          <Check
            title={tr(
              '내 답변 트랙 전달에 동의합니다.',
              'I agree to share my reply track.',
              '自分の返信音声を共有します。',
            )}
            value={consent}
            set={agree}
          />
          <Check
            title={tr(
              '이 편곡에서 내 답변을 합쳐 다시 공유해도 됩니다.',
              'Allow redistribution in this arrangement mix.',
              'この編曲のミックス内で再共有を許可。',
            )}
            value={mix}
            set={allow}
          />
          <button
            disabled={!consent}
            onClick={() => {
              try {
                void save({ kind: 'answer', ticket: x, pcm: clipPart(voice, x, true), mix }, consent).catch(
                  s.error,
                )
              } catch (e) {
                s.error(e)
              }
            }}
          >
            ↓ {tr('답변만 저장', 'Save reply only', '返信のみ保存')} · ZIP
          </button>
        </>
      ) : (
        <small>
          {tr(
            '받은 가이드의 조와 속도를 유지하고 처음부터 다시 녹음하세요.',
            'Record again with the original guide key and speed.',
            '受け取ったガイドのキーと速度で録り直してください。',
          )}
        </small>
      )}
      {original && (
        <button
          onClick={() =>
            record(
              p,
              { tag: 'reply', data: JSON.stringify(x), text: x.part },
              { intent: '레이어', backingLevel: 0.75 },
              [0, song.duration],
            )
          }
        >
          ● {tr('답변 다시 녹음', 'Record reply again', '返信を録り直す')}
        </button>
      )}
    </>
  )
}
function Received({ p, pack }: { p: ToolProps; pack: Parcel }) {
  const { c, here, listen, voice, take } = context(p),
    { s } = p,
    x = pack.ticket
  const [base, setBase] = useState<Segment>(() => anchorPair(x)),
    [reply, setReply] = useState<Segment>(() => anchorPair(x))
  const [active, use] = useState([!!voice, true]),
    [approved, agree] = useState(false),
    [aligned, set] = useState<Float32Array>()
  const [busy, wait] = useState(false)
  const prior = here.find((e) => e.tag === 'sent' && e.link === x.id)
  const source = readTicket(prior?.data)
  const valid =
    source &&
    compatible(source, x) &&
    c.key === x.key &&
    c.tempo === x.tempo &&
    (!voice || (take?.conditions?.tempo === x.tempo && take?.conditions?.key === x.key))
  const duration = pack.pcm.length / SR
  const speed = relativeTempo(base, reply, duration)
  const attach = () => {
    c.practice(
      { name: '♪ ' + x.rev + ' · ' + x.part, kind: '듀엣', backing: pack.pcm, duration },
      x.bpm,
      true,
    )
    record(
      p,
      { tag: 'reply', data: JSON.stringify(x), text: x.part },
      { intent: '레이어', backingLevel: 0.75 },
      [0, duration],
    )
  }
  const own = useMemo(() => {
    if (voice && valid)
      try {
        return clipPart(voice, x)
      } catch {
        return
      }
  }, [voice, valid, x])
  const parts = useMemo(
    () => [
      ...(active[0] && own ? [{ samples: own, consent: approved }] : []),
      ...(active[1] && aligned ? [{ samples: aligned, consent: pack.mix && approved }] : []),
    ],
    [own, aligned, active, approved, pack.mix],
  )
  const together = useMemo(() => mixParts(parts), [parts])
  const correct = async () => {
    if (!valid || !speed || busy) return
    p.player.stop()
    wait(true)
    try {
      set(await lineUp(pack, source, base, reply))
      agree(false)
    } catch (e) {
      s.error(e)
    } finally {
      wait(false)
    }
  }
  const hearPoint = (orig: boolean, i: number) => {
    const samples = orig ? own : pack.pcm
    if (!samples) return
    const t = (orig ? base : reply)[i]
    const label = (orig ? tr('기준', 'Base', '基準') : tr('답변', 'Reply', '返信')) + ' ' + (i + 1)
    return listen(
      samples.slice(Math.max(0, Math.round((t - 0.35) * SR)), Math.round((t + 0.35) * SR)),
      undefined,
      '▶ ' + label,
    )
  }
  const point = (orig: boolean, i: number) => {
    const pos = orig ? base : reply
    return (
      <Num
        title={(orig ? tr('기준', 'Base', '基準') : tr('답변', 'Reply', '返信')) + ' ' + (i + 1) + ' (s)'}
        min={0}
        max={duration}
        step={0.001}
        value={pos[i]}
        set={(v) => {
          set(undefined)
          agree(false)
          p.player.stop()
          const next: Segment = [...pos]
          next[i] = v
          if (orig) setBase(next)
          else setReply(next)
        }}
      />
    )
  }
  return (
    <>
      <Badge x={x} />
      {listen(
        pack.pcm,
        undefined,
        '▶ ' +
          (pack.kind === 'guide'
            ? tr('받은 가이드', 'Received guide', '受信ガイド')
            : tr('받은 답변', 'Received reply', '受信した返信')),
      )}
      {pack.kind === 'guide' ? (
        <>
          <p>
            {tr(
              '가이드는 반주로 재생하고 기기에 함께 보관합니다. 답변 파일에는 내 마이크만 들어갑니다. 헤드폰으로 확인하세요.',
              'Guide plays as backing and stays with the take locally. Only your mic is in the reply. Use headphones.',
              'ガイドを伴奏として再生し端末に保存。返信はマイク音だけです。ヘッドホンを使用。',
            )}
          </p>
          <button onClick={attach}>● {tr('빈 파트 녹음', 'Record open part', '空きパートを録音')}</button>
        </>
      ) : !valid ? (
        <p role="alert">
          {tr(
            '요청 기록·편곡·조·속도·구간이 일치하지 않아 합칠 수 없습니다. 처음 요청한 곡에서 여세요.',
            'Request, arrangement, key, speed or range mismatch. Open in the requesting song.',
            '依頼記録・編曲・キー・速度・範囲が一致しません。依頼元の曲で開いてください。',
          )}
        </p>
      ) : (
        <>
          <p>
            {tr(
              '같은 두 소리가 들리는 지점을 파일 시작부터 초로 맞추세요. 자동으로 합치지 않습니다.',
              'Match two shared events in seconds from the start. No automatic merge.',
              '同じ2つの音の位置を先頭から秒で合わせます。',
            )}
          </p>
          {own ? (
            listen(own, undefined, '▶ ' + tr('내 성부', 'Own part', '自分のパート'))
          ) : (
            <small>
              {tr(
                '같은 구간의 내 녹음을 열면 두 파트를 함께 들을 수 있습니다.',
                'Open a local take of this range to hear both.',
                '同じ範囲の録音を開くと両方を聞けます。',
              )}
            </small>
          )}
          <fieldset disabled={busy} className="fields">
            {point(true, 0)}
            {point(false, 0)}
            {point(true, 1)}
            {point(false, 1)}
          </fieldset>
          <div className="tools">
            {hearPoint(true, 0)}
            {hearPoint(false, 0)}
            {hearPoint(true, 1)}
            {hearPoint(false, 1)}
          </div>
          {speed ? (
            <small>{speed.toFixed(3)}×</small>
          ) : (
            <p role="alert">
              {tr(
                '두 지점을 25 ms 이상 떨어뜨리고 두 간격의 비를 0.90~1.10배로 맞추세요.',
                'Use points at least 25 ms apart with an interval ratio of 0.90–1.10.',
                '2点を25 ms以上離して、間隔比を0.90〜1.10倍にします。',
              )}
            </p>
          )}
          <button disabled={busy || !speed} onClick={() => void correct()}>
            {tr('두 지점 맞춰 보기', 'Align by both points', '2点で合わせる')}
          </button>
          {aligned && (
            <>
              {[own, aligned].map(
                (v, i) =>
                  v && (
                    <Check
                      key={i}
                      title={
                        i
                          ? tr('받은 답변 포함', 'Include reply', '返信を含む')
                          : tr('내 성부 포함', 'Include my part', '自分の声部を含む')
                      }
                      value={active[i]}
                      set={(b) => {
                        p.player.stop()
                        use(active.map((a, j) => (j === i ? b : a)))
                        agree(false)
                      }}
                    />
                  ),
              )}
              {listen(together, undefined, '▶ ' + tr('선택한 조합', 'Current mix', '選択した組合せ'))}
              {active[1] && !pack.mix ? (
                <strong>
                  {tr(
                    '답변자가 합본 공유를 허용하지 않았습니다. 기기에서만 들으세요.',
                    'No permission to redistribute the reply. Local preview only.',
                    '返信の再共有は許可されていません。端末での試聴のみ。',
                  )}
                </strong>
              ) : (
                <>
                  <Check
                    title={tr(
                      '선택한 모든 사람의 합본 공유 동의를 확인했습니다.',
                      'I confirmed permission from everyone in the mix.',
                      '選択した全員のミックス共有同意を確認。',
                    )}
                    value={approved}
                    set={agree}
                  />
                  <button
                    disabled={!together || !approved}
                    onClick={() => {
                      const out = mixParts(parts, true)
                      if (out) void saveFile('Stvorhy-duet.wav', wave(out), 'audio/wav').catch(s.error)
                    }}
                  >
                    ↓ WAV
                  </button>
                </>
              )}
            </>
          )}
        </>
      )}
    </>
  )
}
export default function Exchange(p: ToolProps) {
  const { guide, take, here, go } = context(p)
  const [pack, load] = useState<Parcel>(),
    [error, warn] = useState(false),
    token = useRef(0)
  const x = take && readTicket(here.find((v) => v.take === take.id && v.tag === 'reply')?.data)
  return (
    <>
      <p>
        {tr(
          '권한이 있는 구간만 파일로 주고받습니다. 이름·장치·다른 녹음은 보내지 않습니다.',
          'Exchange only an authorized passage as files. No names, devices or other takes.',
          '許可された範囲をファイルで交換。名前・端末・他の録音は含みません。',
        )}
      </p>
      {x ? (
        <Answer key={take?.id} p={p} x={x} />
      ) : guide ? (
        <Send key={p.r.join()} p={p} guide={guide} />
      ) : (
        <div className="tools">
          {go('JP')}
          {go('N105')}
        </div>
      )}
      <label>
        {tr('가이드나 답변 열기', 'Open guide or reply', 'ガイド・返信を開く')} · ZIP
        <input
          type="file"
          accept=".zip"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (!f) return
            e.target.value = ''
            p.player.stop()
            warn(false)
            load(undefined)
            const n = ++token.current
            if (f.size > 54e6) return warn(true)
            void f
              .arrayBuffer()
              .then((b) => decodeDuet(new Uint8Array(b)))
              .then((z) => {
                if (n === token.current) load(z)
              })
              .catch(() => {
                if (n === token.current) warn(true)
              })
          }}
        />
      </label>
      {error && (
        <p role="alert">
          {tr(
            '듀엣 파일의 형식과 크기를 확인하세요.',
            'Check duet file format and size.',
            'デュエットファイルの形式・容量を確認。',
          )}
        </p>
      )}
      {pack && (
        <>
          <Received key={token.current} p={p} pack={pack} />
          <button
            onClick={() => {
              p.player.stop()
              load(undefined)
            }}
          >
            {tr('받은 파트 비우기', 'Remove received part', '受信パートを外す')}
          </button>
        </>
      )}
    </>
  )
}
