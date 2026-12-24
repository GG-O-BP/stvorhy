import { ui, format, term } from '../i18n/index.ts'
import { useMemo, useState } from 'react'
import { seconds } from '../audio/core.ts'
import { groups, context, label, performChain } from './chain.ts'
import { Box, Field, Num, Pick, type Props } from './fields.tsx'
export function Breakdown({ s }: Props) {
  const [size, split] = useState('세 음'),
    [speed, set] = useState(70),
    [vowel, text] = useState('あ'),
    [mode, choose] = useState('모음')
  const c = s.coach,
    [from, to] = c.range,
    rhythm = mode === '리듬'
  const list = useMemo(
    () => groups(s.song, [from, to], s.prefs.a4, size === '세 음' ? 3 : 2, speed / 100, vowel, rhythm),
    [s.song.guide, from, to, s.prefs.a4, size, speed, vowel, rhythm],
  )
  if (!s.song.guide) return null
  const begin = () =>
    performChain(
      c,
      {
        id: crypto.randomUUID(),
        source: s.song.uid!,
        index: 0,
        groups: list,
        phrase: [from, to],
        context: context(s.song, [from, to], s.prefs.bpm),
        tempo: speed / 100,
        rhythm,
      },
      0,
    )
  return (
    <Box
      title={ui('리프와 도약 나눠 부르기')}
      detail={ui('원하는 구간을 지정하세요. 느린 건반을 듣고 답한 뒤, 원래 가사와 속도로 이어 부릅니다.')}
    >
      <div className="tools">
        <Pick title={ui('나누는 길이')} value={size} set={split} items={['두 음', '세 음']} />
        <Pick title={ui('모사')} value={mode} set={choose} items={['모음', '리듬']} />
        <Num title={ui('나눠 부르기 속도 (%)')} value={speed} set={set} min={50} max={100} />
        {!rhythm && <Field title={ui('따라 할 모음')} value={vowel} set={text} />}
      </div>
      {!list.length ? (
        <p>{ui('45초 안에 목표음이 2~24개 있는 구간을 골라 주세요.')}</p>
      ) : (
        <>
          <div className="tools">
            {list.map((v, i) => (
              <button
                key={i}
                onClick={() => {
                  s.setLoop(v.range, true)
                  s.auditionTrack('model')
                }}
              >
                {i + 1}　{v.name}
              </button>
            ))}
          </div>
          <p>
            {seconds(from, true)} – {seconds(to, true)} ·{' '}
            {format('{}묶음 → 가사 → 앞뒤 연결 → 무가이드', list.length)}
          </p>
          <button className="primary" onClick={begin}>
            {ui('첫 묶음부터 따라 부르기')}
          </button>
        </>
      )}
    </Box>
  )
}
export function ChainReview({ s }: Props) {
  const c = s.coach,
    record = s.current,
    link = record?.link,
    chain = c.chain
  const [saving, busy] = useState(false)
  if (!link || !record) return null
  const active = chain && chain.id === link.id && chain.index === link.index
  const more = active && chain.index < chain.groups.length + 2
  const mark = async (passed: boolean) => {
    busy(true)
    const profile = c.profile
    record.link = { ...link, passed }
    try {
      if (
        !(await s.save(true)) ||
        c.profile !== profile ||
        s.current?.id !== record.id ||
        !active ||
        c.chain !== chain
      )
        return
      if (passed && !more) {
        c.chain = undefined
        s.emit()
        return
      }
      performChain(c, chain, link.index + (passed ? 1 : 0))
    } finally {
      busy(false)
    }
  }
  return (
    <Box title={ui('나눠 부르기') + '　' + (link.index + 1) + '　/　' + term(link.label)}>
      {active && (
        <div className="tools">
          <button disabled={saving} onClick={() => void mark(false)}>
            {ui('같은 단계 다시')}
          </button>
          <button disabled={saving} className="primary" onClick={() => void mark(true)}>
            {more ? ui('통과 ·') + ' ' + term(label(chain, link.index + 1)) : ui('통과 · 연습 완료')}
          </button>
        </div>
      )}
      <details>
        <summary>{ui('이 연습의 녹음 모아 듣기')}</summary>
        {c.records
          .filter((x) => x.link?.id === link.id)
          .reverse()
          .map((x) => (
            <button
              key={x.id}
              onClick={async () => {
                await s.recall(x, false, true)
                if (s.current?.id === x.id) s.auditionTrack('student')
              }}
            >
              {x.link!.index + 1}　{term(x.link!.label)}　
              {x.link!.passed == null ? ui('미확인') : x.link!.passed ? ui('통과') : ui('다시 시도')}
            </button>
          ))}
      </details>
    </Box>
  )
}
