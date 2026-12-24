import { Command } from '../Command.tsx'
import { ui, term } from '../i18n/index.ts'
import { useState } from 'react'
import { groove, type Groove } from './groove.ts'
import { Box, Field, Num, type Props } from './fields.tsx'
import { single } from './session.ts'
export function GroovePanel({ s }: Props) {
  const c = s.coach
  const [chart, set] = useState<Groove>(
    s.song.groove ?? {
      text: 'Dm7 G7 Cmaj7 Am7',
      pattern: [2, 0, 1, 1, 0, 2, 1, 0],
      bpm: s.prefs.bpm,
      swing: 56,
      late: 0,
      root: c.book.comfort?.[0] ?? 60,
    },
  )
  const edit = (v: Partial<Groove>) => set({ ...chart, ...v })
  const [bar, first] = useState(1),
    [reps, repeat] = useState(3),
    [shift, key] = useState(1)
  const length = chart.text.trim().split(/\s+/).length
  const begin = (intent?: string) => {
    try {
      const song = groove(chart, s.prefs.a4)
      c.practice(song, chart.bpm)
      if (intent === '스캣') {
        s.setLoop([0.3 + ((Math.min(bar, length) - 1) * 240) / chart.bpm, song.duration - 0.28], true)
        s.mix.guide = 0
        c.start({ ...single, rounds: reps, moveKey: shift, rest: 2, intent: '즉흥 변주' })
      } else if (intent) c.start({ ...single, echo: true, replay: true, intent })
      else s.play()
    } catch (e) {
      s.error(e)
    }
  }
  return (
    <Box
      title={ui('리듬 모사와 즉흥')}
      detail={ui(
        '코드 하나는 4박입니다. 여덟 칸에서 쉼, 일반음, 강세를 바꿔 보세요. 숫자는 정박, +는 그 사이입니다.',
      )}
    >
      <div className="tools">
        <button onClick={() => edit({ text: 'C G Am F', swing: 50, pattern: [2, 0, 1, 0, 2, 0, 1, 0] })}>
          {ui('팝')}
        </button>
        <button
          onClick={() => edit({ text: 'Dm7 G7 Cmaj7 Am7', swing: 66, pattern: [0, 1, 2, 1, 0, 1, 2, 0] })}
        >
          {ui('재즈')}
        </button>
        <button
          onClick={() => edit({ text: 'Fm9 Bb9 Ebmaj7 Cm7', swing: 57, pattern: [1, 1, 0, 2, 0, 1, 2, 1] })}
        >
          R&amp;B
        </button>
      </div>
      <Field title={ui('코드 진행')} value={chart.text} set={(text) => edit({ text })} />
      <div className="beats">
        {chart.pattern.map((v, i) => (
          <button
            key={i}
            aria-label={i + 1 + ui('번 칸') + ' ' + term(['쉼', '일반', '강세'][v])}
            aria-pressed={!!v}
            onClick={() => edit({ pattern: chart.pattern.map((n, j) => (i === j ? (n + 1) % 3 : n)) })}
          >
            <span>{i % 2 ? '+' : 1 + i / 2}</span>
            <b>{['–', '●', '▶'][v]}</b>
          </button>
        ))}
      </div>
      <div className="fields">
        <Num title={ui('반주 BPM')} min={40} max={200} value={chart.bpm} set={(bpm) => edit({ bpm })} />
        <Num
          title={ui('스윙 비율 (%)')}
          min={50}
          max={72}
          value={chart.swing}
          set={(swing) => edit({ swing })}
        />
        <Num
          title={ui('의도한 앞박·뒷박 (ms)')}
          min={-140}
          max={140}
          value={chart.late}
          set={(late) => edit({ late })}
        />
        <Num
          title={ui('중심 음 (MIDI)')}
          min={40}
          max={80}
          value={chart.root}
          set={(root) => edit({ root })}
        />
      </div>
      <p>
        {ui(
          '반주는 정박에 두고 가이드만 이동합니다. 리듬 모사와 즉흥에서는 다른 음을 불러도 음정 일치율을 매기지 않습니다.',
        )}
      </p>
      <div className="tools">
        <Command symbol="play" label={ui('그루브 듣기')} onClick={() => begin()} />
        <button onClick={() => begin('리듬만')}>{ui('듣고 리듬 모사')}</button>
        <button onClick={() => begin('즉흥 변주')}>{ui('반주 위에 즉흥 녹음')}</button>
      </div>
      <details>
        <summary>{ui('마디부터 스캣과 조옮김')}</summary>
        <div className="fields">
          <Num
            title={ui('스캣 시작 마디')}
            value={Math.min(bar, length)}
            min={1}
            max={Math.min(length, 16)}
            set={first}
          />
          <Num title={ui('스캣 반복')} min={1} max={12} value={reps} set={repeat} />
          <Num title={ui('스캣 회당 키 이동')} value={shift} min={-12} max={12} set={key} />
        </div>
        <button disabled={Math.abs(shift) * (reps - 1) > 12} onClick={() => begin('스캣')}>
          {ui('스캣 반복 녹음')}
        </button>
        <small>{ui('두 번 사이에 2초 쉽니다. 총 이동은 12반음까지 가능합니다.')}</small>
      </details>
    </Box>
  )
}
