import { csvHeader } from '../i18n/csv.ts'
import { songTitle } from '../i18n/display.ts'
import { ui } from '../i18n/index.ts'
import { useEffect, useState } from 'react'
import { SR, seconds, type Track } from '../audio/core.ts'
import { saveFile, separateChoir } from '../audio/io.ts'
import { wave } from '../audio/mix.ts'
import { readAsset, putAsset } from '../history.ts'
import { Box, type Props } from './fields.tsx'
import { Plot } from './Plot.tsx'

const key = 'model/M0TET-VESPA-1'
export function Separate({ s }: Props) {
  const c = s.coach,
    p = c.profile
  const [available, set] = useState(false)
  const tr = s.song.student
  useEffect(() => {
    let live = true
    void readAsset<Blob>(p, key)
      .then((blob) => {
        if (live) set(!!blob)
      })
      .catch(s.error)
    return () => {
      live = false
    }
  }, [p])
  if (!tr || s.demo) return null
  const load = async (file?: File) => {
    if (file && file.size > 115 * 1024 * 1024) throw Error('변환된 ONNX 모델 묶음을 선택하세요.')
    await putAsset(p, key, file ?? null)
    if (p === c.profile) set(!!file)
  }
  const from = Math.max(tr.start, c.range[0]),
    to = Math.min(c.range[1], tr.start + tr.samples.length / SR)
  const analyze = () =>
    s.task(async (signal) => {
      const file = await readAsset<Blob>(p, key)
      if (!file) throw Error('성부 분석 모델을 선택하세요.')
      if (to - from > 90 || to - from < 0.5) throw Error('0.5초~90초 사이를 선택하세요.')
      const samples = tr.samples.slice(Math.round((from - tr.start) * SR), Math.round((to - tr.start) * SR))
      const result = await separateChoir(file, samples, from, signal, s.progress)
      if (signal.aborted || p !== c.profile || tr !== s.song.student) return
      tr.parts = result
      if (!(await s.save(true))) return
      c.show('복습')
    }, '성부 분석')
  const listen = (part: Track, i: number) => {
    s.stop()
    s.coach.referenceId = undefined
    s.coach.comparisonName = ui('추정 성부') + ' ' + (i + 1)
    s.comparison = part
    s.setLoop([part.start, Math.min(s.duration, part.start + part.samples.length / SR)], true)
    s.auditionTrack('reference')
  }
  return (
    <Box
      title={ui('한 마이크로 녹음한 합창')}
      detail={ui(
        '반주 없는 합창에서 최대 다섯 성부를 추정합니다. 겹친 음·비슷한 음색은 서로 바뀔 수 있어 개인 평가는 보류합니다.',
      )}
    >
      <details open={available || !!tr.parts}>
        <summary>{ui('M0TET와 VESPA · 기기 내 선택 모델')}</summary>
        <p>
          {ui(
            '분리하면 녹음을 합창으로 저장하고 개인 점수는 비웁니다. 비상업용 가중치입니다. 연구자 공개본을 로컬에서 변환한 ZIP을 직접 선택하세요. 음원은 외부로 전송하지 않습니다.',
          )}
        </p>
        <label>
          {ui('변환한 합창 모델 ZIP')}
          <input
            type="file"
            accept=".zip"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) void load(file).catch(s.error)
              e.target.value = ''
            }}
          />
        </label>
        {available && (
          <div className="tools">
            <button className="primary" onClick={() => void analyze()}>
              {ui('선택 구간 성부 분리')}
            </button>
            <button onClick={() => void load().catch(s.error)}>{ui('저장한 모델 제거')}</button>
          </div>
        )}
        {tr.parts && (
          <>
            <Plot
              data={tr.parts.map((t, i) => [ui('추정 성부') + ' ' + (i + 1), t.frames])}
              range={c.range}
            />
            {tr.parts.map((track, i) => (
              <div key={i} className="coach-item">
                <span>
                  {ui('성부')} {i + 1} · {seconds(track.start, true)}
                </span>
                <button onClick={() => listen(track, i)}>{ui('분리음 듣기')}</button>
                <button
                  onClick={() =>
                    void saveFile(
                      songTitle(s.song) + ui('-성부') + (i + 1) + '.wav',
                      wave(track.samples),
                      'audio/wav',
                    ).catch(s.error)
                  }
                >
                  WAV
                </button>
                <button
                  onClick={() =>
                    void saveFile(
                      songTitle(s.song) + ui('-성부') + (i + 1) + '.csv',
                      new TextEncoder().encode(
                        csvHeader('time_s,f0_Hz,voicing', s.prefs.technicalCsv) +
                          '\n' +
                          track.frames.map((f) => [f.t, f.hz, f.confidence].join(',')).join('\n'),
                      ),
                      'text/csv',
                    ).catch(s.error)
                  }
                >
                  F0
                </button>
              </div>
            ))}
          </>
        )}
      </details>
    </Box>
  )
}
