import { ui, format, term } from '../i18n/index.ts'
import { title } from './tools/catalog.ts'
import { useState } from 'react'
import { modes, paths, drone, type Drone } from './drone.ts'
import { noteName, freq, clamp } from '../audio/core.ts'
import { Box, Check, Num, Pick, type Props } from './fields.tsx'
import { single } from './session.ts'
export function Tanpura({ s }: Props) {
  const c = s.coach
  const [o, set] = useState<Drone>({
    mode: 0,
    root: clamp(c.book.comfort?.[0] ?? 55, 36, 77),
    fine: 0,
    bpm: 72,
    cycles: 2,
    fifth: true,
    path: 0,
    pulse: false,
    amount: 0.55,
  })
  const edit = (v: Partial<Drone>) => set({ ...o, ...v })
  const m = modes[o.mode]
  const run = (record: boolean) => {
    try {
      const song = drone(o, s.prefs.a4)
      c.practice(song, o.bpm)
      s.mix.backing = 0.58
      s.mix.guide = 0.6
      if (record) c.start({ ...single, intent: '기준음과 프레이즈' })
      else s.play()
    } catch (e) {
      s.error(e)
    }
  }
  return (
    <Box
      title={ui('탄푸라와 스와라')}
      detail={ui(
        '네 현을 합성한 지속음입니다. 음계는 고정 주파수 비율로 만든 입문 예시로, 지역과 연주자에 따른 억양은 강사와 비교하세요.',
      )}
    >
      <div className="fields">
        <Pick
          title={ui('음악 전통과 음계')}
          items={modes.map((m) => m.name)}
          value={m.name}
          set={(v) => edit({ mode: modes.findIndex((m) => m.name === v) })}
        />
        <Pick
          title={ui('연습 단계')}
          items={paths}
          value={paths[o.path]}
          set={(v) => edit({ path: paths.indexOf(v) })}
        />
        <Num
          title={'Sa · ' + noteName(o.root)}
          value={o.root}
          set={(root) => edit({ root })}
          min={36}
          max={77}
        />
        <Num title={ui('미세 조정 (ct)')} value={o.fine} set={(fine) => edit({ fine })} min={-50} max={50} />
        <Num title={ui('주기 속도 (BPM)')} min={48} max={180} value={o.bpm} set={(bpm) => edit({ bpm })} />
        <Num title={ui('주기 수')} min={1} max={10} value={o.cycles} set={(cycles) => edit({ cycles })} />
        <Num
          title={ui('현 울림 (%)')}
          min={0}
          max={100}
          value={100 * o.amount}
          set={(v) => edit({ amount: v / 100 })}
        />
        <Pick
          title={ui('첫 현')}
          items={['Pa', 'Ma']}
          value={o.fifth ? 'Pa' : 'Ma'}
          set={(v) => edit({ fifth: v === 'Pa' })}
        />
      </div>
      <p>
        {m.notes.join('　')}　·　Sa {freq(o.root + o.fine / 100, s.prefs.a4).toFixed(1)} Hz
      </p>
      <p>{term(m.hint)}</p>
      <Check
        title={term(m.cycle) + ' · ' + format('{}박의 묶음 표시음', m.beats)}
        value={o.pulse}
        set={(pulse) => edit({ pulse })}
      />
      <div className="tools">
        <button onClick={() => void c.tones([o.root + o.fine / 100]).catch(s.error)}>{ui('Sa 듣기')}</button>
        <button onClick={() => run(false)}>{ui('탄푸라 연습 열고 듣기')}</button>
        <button className="primary" onClick={() => run(true)}>
          {ui('탄푸라와 녹음')}
        </button>
      </div>
      <button onClick={() => c.browse('N140')}>{title('N140')} →</button>
      <small>{ui('시범은 합성음입니다. 자유 선율과 음계 연습 모두 반음 일치율은 매기지 않습니다.')}</small>
    </Box>
  )
}
