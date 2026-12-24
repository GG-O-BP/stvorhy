import { useState, useRef } from 'react'
import { putAsset } from '../../history.ts'
import { Field } from '../fields.tsx'
import { tr } from './catalog.ts'
import { useBlob } from './Film.tsx'
import { amend } from './log.ts'
import { record } from './Next.tsx'
import { context, History, Choose, type ToolProps } from './shared.tsx'
export function VideoLesson(p: ToolProps) {
  const { s } = p,
    { c, logs, add, b } = context(p)
  const files = logs.filter((e) => e.media)
  const [id, select] = useState(''),
    [text, write] = useState(''),
    [mode, pick] = useState('0'),
    [paused, ask] = useState('')
  const film = files.find((e) => e.id === id) ?? files[0]
  const data = useBlob(c.profile, film?.media)
  const player = useRef<HTMLVideoElement>(null),
    prior = useRef(0)
  const prompts = logs.filter((e) => e.link === film?.id && e.tag === '?').sort((a, b) => a.value! - b.value!)
  const question = prompts.find((e) => e.id === paused)
  const load = async (file: File) => {
    const media = crypto.randomUUID(),
      profile = c.profile
    await putAsset(profile, media, file)
    if (c.profile === profile) {
      const entry = add({ media, text: file.name, tag: '▶', value: 0, take: undefined })
      if (entry) select(entry.id)
    }
  }
  return (
    <>
      <input
        type="file"
        accept="video/*"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) void load(f).catch(s.error)
        }}
      />
      {!!files.length && (
        <Choose
          name={tr('수업', 'Lesson', '授業')}
          items={files.map((e) => [e.id, e.text])}
          value={film.id}
          set={(value) => {
            select(value)
            ask('')
            prior.current = 0
          }}
        />
      )}
      {data && film && (
        <>
          <video
            controls
            playsInline
            ref={player}
            src={data.url}
            onLoadedMetadata={(e) => {
              prior.current = film.value ?? 0
              e.currentTarget.currentTime = prior.current
            }}
            onTimeUpdate={(e) => {
              const v = e.currentTarget,
                t = v.currentTime
              const q = prompts.find((x) => x.value! >= prior.current && x.value! < t)
              if (q && !v.paused) {
                v.pause()
                ask(q.id)
              }
              prior.current = t
            }}
            onPause={(e) => amend(s, film, { value: e.currentTarget.currentTime })}
          />
          {b.teacher && (
            <>
              <Field title={tr('질문 또는 동작', 'Prompt', '質問・動作')} value={text} set={write} />
              <Choose
                name={tr('방식', 'Action', '方法')}
                items={[
                  ['0', tr('질문', 'Question', '質問')],
                  ['1', tr('따라 하기', 'Imitate', 'まねる')],
                  ['2', tr('응답 녹음', 'Record answer', '回答録音')],
                ]}
                value={mode}
                set={pick}
              />
              <button
                disabled={!text}
                onClick={() => {
                  add({
                    tag: '?',
                    text,
                    value: player.current?.currentTime ?? 0,
                    values: [+mode],
                    link: film.id,
                  })
                  write('')
                }}
              >
                + ?
              </button>
            </>
          )}
          {prompts.map((q) => (
            <button
              key={q.id}
              onClick={() => {
                if (player.current) {
                  player.current.pause()
                  player.current.currentTime = q.value!
                  ask(q.id)
                }
              }}
            >
              {q.value?.toFixed(2)} s · {q.text}
            </button>
          ))}
          {question && (
            <div className="tool-line">
              <strong>{question.text}</strong>
              <button
                onClick={() => {
                  c.drafts.set('video-prompt', question.id)
                  c.browse('N114')
                }}
              >
                {tr('이 질문 반복하고 연습', 'Loop and practice prompt', '質問を反復練習')} →
              </button>
              {question.values?.[0] === 2 ? (
                <button
                  onClick={() => record(p, { tag: '●', link: question.id }, { intent: '낭독 재현' }, p.r)}
                >
                  ● {tr('응답', 'Answer', '回答')}
                </button>
              ) : (
                <>
                  <Field title={tr('답변', 'Answer', '回答')} value={text} set={write} />
                  <button
                    onClick={() => {
                      add({ tag: '✓', text, link: question.id })
                      ask('')
                      write('')
                      void player.current?.play()
                    }}
                  >
                    {tr('저장하고 계속', 'Save and continue', '保存して続行')}
                  </button>
                </>
              )}
            </div>
          )}
          <History p={p} rows={logs.filter((e) => prompts.some((q) => q.id === e.link))} />
        </>
      )}
    </>
  )
}
