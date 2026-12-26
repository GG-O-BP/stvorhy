import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import {
  AudioLines,
  ChevronRight,
  EqualApproximately,
  LockKeyhole,
  Mic,
  MicOff,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { tr } from '../coach/tools/catalog.ts'
import { Expand } from '../graphs.tsx'
import type { Studio } from '../studio.ts'
import { Section, type Detail } from './Section.tsx'
import { inactive, uncertain, watchTract } from './live.ts'
import './tract.css'

export function Tract({ s }: { s: Studio }) {
  const box = useRef<HTMLElement>(null)
  const [portrait, setPortrait] = useState(false)
  const [zoom, setZoom] = useState<Detail>(null)
  const [inspect, setInspect] = useState(false)
  const [frame, setFrame] = useState(inactive)
  useLayoutEffect(() => {
    const element = box.current!
    const measure = () => setPortrait(element.clientWidth < element.clientHeight * 1.1)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => watchTract(s, setFrame), [s, s.live, s.anchor])
  const active = s.liveOn && frame.engine !== 'reference'
  const blocked = s.microphoneDenied && !s.liveOn
  const state = active
    ? 'live'
    : blocked
      ? 'denied'
      : !s.liveOn
        ? 'idle'
        : frame === uncertain
          ? 'uncertain'
          : 'quiet'
  const source =
    frame.engine === 'tensortract2'
      ? 'TensorTract2 · VocalTractLab'
      : tr('모음 대조', 'Vowel matching', '母音照合')
  const status = active
    ? tr(
        '목소리로 추정한 혀와 입술 모양',
        'Tongue and lip shapes estimated from your voice',
        '音声から推定した舌と唇の形',
      ) +
      ' · ' +
      source +
      (frame.strength < 0.4 ? tr(' · 추정 불확실', ' · Low confidence', ' · 推定の確度が低い') : '')
    : blocked
      ? tr(
          '마이크 권한 차단 · 다시 시도',
          'Microphone access blocked · retry',
          'マイクの許可が必要です・再試行',
        )
      : state === 'uncertain'
        ? tr('소리 감지 · 발음 추정 대기', 'Sound detected · waiting for a clear vowel', '音を検出・母音待ち')
        : s.liveOn
          ? tr('목소리 대기 중', 'Waiting for your voice', '発声待ち')
          : tr('성도 모형 · 마이크 꺼짐', 'Vocal tract model · mic off', '声道モデル・マイクオフ')
  const magnify = zoom
    ? tr('성도 전체 보기', 'Show the whole vocal tract', '声道全体を表示')
    : tr('입안 확대', 'Zoom into the mouth', '口の中を拡大')
  const strength = active ? frame.strength : 0
  return (
    <section
      ref={box}
      className="tract"
      data-state={state}
      data-engine={active ? frame.engine : 'reference'}
      style={{ '--strength': strength } as CSSProperties}
    >
      <div className="tract-figure" role="group" aria-label={status} data-detail={zoom}>
        <Section
          shape={active ? frame.shape : inactive.shape}
          zoom={zoom}
          portrait={portrait}
          select={setZoom}
        />
      </div>
      <div className="tract-controls">
        <button
          className="tract-status"
          title={status}
          aria-label={status}
          aria-expanded={blocked ? undefined : inspect}
          disabled={blocked && s.waiting}
          onClick={() => (blocked ? s.play('listen') : setInspect(!inspect))}
        >
          {blocked ? <LockKeyhole /> : <EqualApproximately />}
        </button>
        {inspect && !blocked && (
          <div className="tract-signal" aria-hidden="true">
            {s.liveOn ? <Mic /> : <MicOff />}
            <ChevronRight />
            <AudioLines className={active || state === 'uncertain' ? 'detected' : ''} />
            <ChevronRight />
            <svg viewBox="0 0 24 24" fill="none" strokeWidth="4">
              {[0, 1, 2].map((i) => (
                <path
                  key={i}
                  d={`M${5 + 7 * i} 20v-${6 + 6 * i}`}
                  stroke={strength > [0, 0.4, 0.7][i] ? 'var(--fly)' : 'currentColor'}
                />
              ))}
            </svg>
          </div>
        )}
        <button
          title={magnify}
          aria-label={magnify}
          aria-pressed={!!zoom}
          onClick={() => setZoom(zoom ? null : 'mouth')}
        >
          {zoom ? <ZoomOut /> : <ZoomIn />}
        </button>
        <Expand s={s} />
      </div>
    </section>
  )
}
