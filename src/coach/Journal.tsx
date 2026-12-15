import { useState } from 'react'
import { seconds } from '../audio/core.ts'
import { isModel } from './book.ts'
import { Field, Num, type Props } from './fields.tsx'
import { Clip } from './MediaNotes.tsx'
const pad = (n: number) => String(n).padStart(2, '0')
const day = (d: Date) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
export function Journal({ s }: Props) {
  const c = s.coach,
    b = c.book,
    entries = b.journal ?? []
  const [when, open] = useState(() => day(new Date()))
  const [year, month] = when.split('-').map(Number)
  const [compare, select] = useState('')
  const monthKey = when.slice(0, 7)
  const days = new Date(year, month, 0).getDate()
  const offset = new Date(year, month - 1, 1).getDay()
  const selected = entries.find((e) => e.date === when)
  const latest = entries.filter((e) => e.note || e.next).sort((a, z) => z.date.localeCompare(a.date))[0]
  const grouped = new Map<string, typeof c.records>()
  for (const rec of c.records) {
    const key = day(new Date(rec.created))
    if (!grouped.has(key)) grouped.set(key, [])
    grouped.get(key)!.push(rec)
  }
  const rows = grouped.get(when) ?? [],
    practice = rows.filter((r) => !isModel(r))
  const total = practice.reduce((n, r) => n + r.seconds, 0)
  const voiced = practice.reduce((n, r) => n + (r.voicedSeconds ?? 0), 0)
  const edit = (change: Partial<NonNullable<typeof selected>>) => {
    const next = { date: when, minutes: 0, next: '', note: '', ...selected, ...change }
    const other = entries
      .filter((x) => x.date !== when)
      .map((x) => (change.take && x.date.startsWith(monthKey) ? { ...x, take: undefined } : x))
    c.update({ journal: [...other, next] })
  }
  const shift = (v: number) => open(day(new Date(year, month - 1 + v, 1)))
  const clips = b.comments.filter((x) => x.media === 'video')
  const name = (id: string) => c.records.find((r) => r.id === id)?.title
  return (
    <details className="journal">
      <summary>
        연습 달력　
        {latest?.next ||
          latest?.note ||
          '이번 달 ' + [...grouped.keys()].filter((d) => d.startsWith(monthKey)).length + '일 녹음'}
      </summary>
      <div className="tools">
        <button onClick={() => shift(-1)}>이전 달</button>
        <strong>
          {year}년 {month}월
        </strong>
        <button onClick={() => shift(1)}>다음 달</button>
        <button onClick={() => open(day(new Date()))}>오늘 날짜</button>
      </div>
      <div className="month">
        {[...'일월화수목금토'].map((x) => (
          <small key={x}>{x}</small>
        ))}
        {Array.from({ length: days }, (_, i) => {
          const date = monthKey + '-' + pad(i + 1),
            count = grouped.get(date)?.length,
            entry = entries.find((x) => x.date === date)
          return (
            <button
              key={date}
              style={i ? undefined : { gridColumnStart: offset + 1 }}
              aria-label={date + ' 녹음 ' + (count ?? 0) + '개'}
              aria-pressed={when === date}
              onClick={() => open(date)}
            >
              {i + 1}
              <small>
                {entry?.take ? '★' : entry?.note ? '✎' : ''}
                {count}
              </small>
            </button>
          )
        })}
      </div>
      <div key={when}>
        <p>
          {when}　·　학생 녹음 {seconds(total)}　·　음높이 검출 {seconds(voiced)}　·　시범·낭독{' '}
          {seconds(rows.filter(isModel).reduce((n, r) => n + r.seconds, 0))}
        </p>
        <small>검출 시간은 신뢰도가 충분한 녹음 프레임의 합입니다. 말소리도 포함될 수 있습니다.</small>
        <div className="fields">
          <Num
            title="실제 연습 시간 (분)"
            min={0}
            max={1440}
            value={selected?.minutes ?? 0}
            set={(minutes) => edit({ minutes })}
          />
          <Field
            title="오늘 들린 차이와 질문"
            value={selected?.note ?? ''}
            set={(note) => edit({ note })}
            multi
          />
          <Field title="다음에 부를 대목" value={selected?.next ?? ''} set={(next) => edit({ next })} />
        </div>
        {rows.map((r) => (
          <div className="coach-item" key={r.id}>
            <button onClick={() => s.recall(r)}>
              {r.alias || r.title}　{new Date(r.created).toLocaleTimeString('ko-KR')} · {r.goal}
            </button>
            <button
              aria-pressed={selected?.take === r.id}
              onClick={() => edit({ take: selected?.take === r.id ? undefined : r.id })}
            >
              월 대표
            </button>
          </div>
        ))}
      </div>
      {entries.some((e) => e.take) && (
        <details>
          <summary>월별 대표 녹음과 공연 영상</summary>
          {entries
            .filter((e) => e.take)
            .sort((x, y) => y.date.localeCompare(x.date))
            .map((e) => (
              <div className="coach-item" key={e.date}>
                <button onClick={() => open(e.date)}>
                  {e.date}　{name(e.take!)}
                </button>
                <button
                  aria-pressed={compare === e.take}
                  onClick={() => select(e.take === compare ? '' : e.take!)}
                >
                  비교 대상
                </button>
              </div>
            ))}
          <div className="movie-pair">
            {[...new Set([selected?.take, compare])].filter(Boolean).map((t) => (
              <div key={t}>
                <strong>{name(t!)}</strong>
                {clips
                  .filter((x) => x.take === t)
                  .map((m) => (
                    <Clip key={m.id} s={s} note={m} compact />
                  ))}
                {!clips.some((x) => x.take === t) && <small>첨부 영상 없음</small>}
              </div>
            ))}
          </div>
        </details>
      )}
    </details>
  )
}
