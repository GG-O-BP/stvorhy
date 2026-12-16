import { takeTitle } from '../i18n/display.ts'
import { ui, format, takeCount, locale, calendar, localDay } from '../i18n/index.ts'
import { useState } from 'react'
import { seconds } from '../audio/core.ts'
import { isModel } from './book.ts'
import { Field, Num, type Props } from './fields.tsx'
import { Clip } from './MediaNotes.tsx'
const pad = (n: number) => String(n).padStart(2, '0')
const day = localDay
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
  const name = (id: string) => {
    const take = c.records.find((r) => r.id === id)
    return take && takeTitle(take)
  }
  return (
    <details className="journal">
      <summary>
        {ui('연습 달력')} ·{' '}
        {latest?.next ||
          latest?.note ||
          format('이번 달 {}일 녹음', [...grouped.keys()].filter((d) => d.startsWith(monthKey)).length)}
      </summary>
      <div className="tools">
        <button onClick={() => shift(-1)}>{ui('이전 달')}</button>
        <strong>
          {new Date(year, month - 1, 1).toLocaleDateString(locale, { month: 'long', year: 'numeric' })}
        </strong>
        <button onClick={() => shift(1)}>{ui('다음 달')}</button>
        <button onClick={() => open(day(new Date()))}>{ui('오늘 날짜')}</button>
      </div>
      <div className="month">
        {Array.from({ length: 7 }, (_, i) =>
          new Date(2023, 0, 1 + i).toLocaleDateString(locale, {
            weekday: locale === 'en' ? 'short' : 'narrow',
          }),
        ).map((x) => (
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
              aria-label={calendar(date) + ' · ' + takeCount(count ?? 0)}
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
          {calendar(when)}
          {'　'}
          {ui('·　학생 녹음')} {seconds(total)}
          {'　'}
          {ui('·　음높이 검출')} {seconds(voiced)}
          {'　'}
          {ui('·　시범·낭독')} {seconds(rows.filter(isModel).reduce((n, r) => n + r.seconds, 0))}
        </p>
        <small>
          {ui('검출 시간은 신뢰도가 충분한 녹음 프레임의 합입니다. 말소리도 포함될 수 있습니다.')}
        </small>
        <div className="fields">
          <Num
            title={ui('실제 연습 시간 (분)')}
            min={0}
            max={1440}
            value={selected?.minutes ?? 0}
            set={(minutes) => edit({ minutes })}
          />
          <Field
            title={ui('오늘 들린 차이와 질문')}
            value={selected?.note ?? ''}
            set={(note) => edit({ note })}
            multi
          />
          <Field title={ui('다음에 부를 대목')} value={selected?.next ?? ''} set={(next) => edit({ next })} />
        </div>
        {rows.map((r) => (
          <div className="coach-item" key={r.id}>
            <button onClick={() => s.recall(r)}>
              {r.alias || takeTitle(r)}　{new Date(r.created).toLocaleTimeString(locale)} · {r.goal}
            </button>
            <button
              aria-pressed={selected?.take === r.id}
              onClick={() => edit({ take: selected?.take === r.id ? undefined : r.id })}
            >
              {ui('월 대표')}
            </button>
          </div>
        ))}
      </div>
      {entries.some((e) => e.take) && (
        <details>
          <summary>{ui('월별 대표 녹음과 공연 영상')}</summary>
          {entries
            .filter((e) => e.take)
            .sort((x, y) => y.date.localeCompare(x.date))
            .map((e) => (
              <div className="coach-item" key={calendar(e.date)}>
                <button onClick={() => open(e.date)}>
                  {calendar(e.date)}　{name(e.take!)}
                </button>
                <button
                  aria-pressed={compare === e.take}
                  onClick={() => select(e.take === compare ? '' : e.take!)}
                >
                  {ui('비교 대상')}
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
                {!clips.some((x) => x.take === t) && <small>{ui('첨부 영상 없음')}</small>}
              </div>
            ))}
          </div>
        </details>
      )}
    </details>
  )
}
