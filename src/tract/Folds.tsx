import { memo } from 'react'
import type { Cycle } from './phonation.ts'
import type { Motion } from './inversion.ts'

const Interior = memo(function Interior() {
  return (
    <>
      <defs>
        <clipPath id="vt-scope">
          <circle r="166" />
        </clipPath>
        <radialGradient id="vt-vestibule" cx=".5" cy=".45" r=".57">
          <stop stopColor="#240f21" />
          <stop offset=".58" stopColor="#702c42" />
          <stop offset=".83" stopColor="#d06968" />
          <stop offset="1" stopColor="#562335" />
        </radialGradient>
        <radialGradient id="vt-ary" cx=".38" cy=".22" r=".85">
          <stop stopColor="#ffd2ac" />
          <stop offset=".21" stopColor="#fa9380" />
          <stop offset=".55" stopColor="#cb575a" />
          <stop offset="1" stopColor="#62203a" />
        </radialGradient>
        <linearGradient id="vt-cord" x1="0" x2="1" y1="0" y2=".12">
          <stop stopColor="#fffde7" />
          <stop offset=".18" stopColor="#fff5ce" />
          <stop offset=".5" stopColor="#f7cea9" />
          <stop offset="1" stopColor="#b95f60" />
        </linearGradient>
        <linearGradient id="vt-fold" x1="0" x2="1" y1=".36" y2=".6">
          <stop stopColor="#8f3747" />
          <stop offset=".18" stopColor="#ee796d" />
          <stop offset=".42" stopColor="#ffad8b" />
          <stop offset=".75" stopColor="#cd5460" />
          <stop offset="1" stopColor="#762438" />
        </linearGradient>
        <linearGradient id="vt-lid" x1="0" x2="0" y1="0" y2="1">
          <stop stopColor="#72324a" />
          <stop offset=".55" stopColor="#db6558" />
          <stop offset=".84" stopColor="#ffa67e" />
          <stop offset="1" stopColor="#ffd6a5" />
        </linearGradient>
      </defs>
      <circle r="174" fill="#0e1b22" stroke="#506369" strokeWidth="2" />
      <circle r="167" fill="url(#vt-vestibule)" stroke="#291d28" strokeWidth="2" />
      <g clipPath="url(#vt-scope)">
        <path d="M0-134Q-117-47-92 75Q-81 128 0 117Q81 128 92 75Q117-47 0-134Z" fill="#180f1f" />
        {[-32, -9, 15, 39, 63, 87].map((y) => (
          <path
            key={y}
            d={`M-58 ${y} Q0 ${y - 18} 58 ${y}`}
            fill="none"
            stroke="#512638"
            opacity=".46"
            strokeWidth="5"
          />
        ))}
        <path
          d="M-136 111Q0 154 136 111M-119 131Q0 177 119 131"
          fill="none"
          stroke="#ffb99b"
          opacity=".55"
          strokeWidth="3"
        />
      </g>
    </>
  )
})

function Fold({ cycle: c, confidence, live }: { cycle: Cycle; confidence: number; live: boolean }) {
  const a = -89 * c.length
  const b = 74 * c.length
  const d = b - a
  const y = (u: number) => +(a + u * d).toFixed(2)
  const line = (values: number[], shift = 0) =>
    values.map((x, i) => `${(x + shift * Math.sin((Math.PI * i) / 24)).toFixed(2)},${y(i / 24)}`).join(' ')
  const edge = c.upper[24]
  const out = 39 + edge * 0.65 + 11 * c.thickness
  const cap = 48 - out
  const lower = `M${line(c.lower)} L${out},${b + 15} Q${out + 56} 0 0 ${a}Z`
  const body = `M${line(c.upper)} Q${edge + 8} ${b + 18} ${out} ${b + 7} C${out + 40} ${b - 22} ${out + 46} ${a} 0 ${a}Z`
  return (
    <>
      <path d={lower} fill="#bd785e" stroke="#ecad83" strokeWidth="1.5" />
      <path d={body} fill="url(#vt-cord)" stroke="#e7b685" strokeWidth="1.3" />
      <path d={'M' + line(c.upper, 3)} fill="none" stroke="#fffff4" strokeWidth="4" opacity=".8" />
      {[9, 15, 21, 27].map((s) => (
        <path key={s} d={'M' + line(c.upper, s)} stroke="#c27b59" fill="none" strokeWidth="1" opacity=".23" />
      ))}
      <g transform={`translate(${out - 48},0)`}>
        <path
          d={`M${cap} ${a} C25 ${a + 6} 33 ${y(0.46)} 42 ${b + 2} C95 ${b + 58} 135 34 119 -12 Q111 -139 ${cap} ${a - 37}Z`}
          fill="#67283b"
        />
        <path
          d={`M${cap} ${a - 3} C33 ${a + 11} 46 ${y(0.38)} 54 ${b - 5} C116 ${b + 33} 159 -5 117 -67 Q80 -145 ${cap} -149Z`}
          fill="url(#vt-fold)"
          stroke="#bb5058"
          strokeWidth="1.3"
        />
        <path
          d={`M${cap + 12} ${a - 4} Q60 ${y(0.22)} 65 ${y(0.84)}`}
          stroke="#ffdaae"
          opacity=".69"
          strokeWidth="4"
          fill="none"
        />
        <path
          d="M87 -57Q94 -25 79 -16T82 30 M80 -17L76 -30M81 21Q94 10 104 13M98 13L104 5"
          stroke="#a94d50"
          opacity=".7"
          strokeWidth="1.4"
          fill="none"
        />
        <path
          d="M68 -49q8 13 5 24m24 35q8 -16 3 -21"
          stroke="#ffddc7"
          opacity=".66"
          strokeWidth="2.6"
          fill="none"
        />
      </g>
      <g transform={`translate(${edge} ${b})`}>
        <path
          d="M0 0Q18-26 45-18Q66-10 78-23C109-9 84 41 45 47Q10 56 0 23Z"
          fill="url(#vt-ary)"
          stroke="#a74852"
          strokeWidth="1.5"
        />
        <path d="M0 0Q18-14 32-5C60 7 43 30 27 32Q0 39 0 0" fill="url(#vt-ary)" />
        <path d="M9 0Q21-7 30-1M49-8Q59-4 64-8" stroke="#ffe6bf" fill="none" strokeWidth="3.5" opacity=".8" />
        <path d="M33 31Q56 22 46 6" stroke="#a44349" fill="none" strokeWidth="2.3" />
      </g>
      <path
        d={'M' + line(c.opening)}
        fill="none"
        stroke={live ? '#fffbe2' : '#ffdeba'}
        strokeWidth="1.8"
        opacity={0.36 + confidence * 0.6}
        strokeDasharray={confidence < 0.4 ? '3 4' : undefined}
      />
    </>
  )
}

export function Folds({ cycle, motion }: { cycle: Cycle; motion: Motion }) {
  const live = motion.pitch > 0
  const r = cycle.tension
  return (
    <g className="tract-folds" strokeLinejoin="round" strokeLinecap="round">
      <Interior />
      <g clipPath="url(#vt-scope)">
        <path
          d={`M-75 ${74 * cycle.length} Q0 ${74 * cycle.length + 29} 75 ${74 * cycle.length} L106 138 Q0 211 -106 138Z`}
          fill="url(#vt-ary)"
        />
        {[-1, 1].map((s) => (
          <path
            key={s}
            transform={`scale(${s} 1)`}
            d="M6 121Q30 149 91 118"
            stroke="#872d4a"
            strokeWidth="3"
            opacity=".5"
            fill="none"
          />
        ))}
        {[1, -1].map((s) => (
          <g key={s} transform={`scale(${s} 1)`}>
            <Fold cycle={cycle} confidence={motion.folds} live={live} />
          </g>
        ))}
        <path
          d="M-170-16Q-113-148-40-120Q0-108 40-120Q113-148 170-16L176-52Q37-255-162-105Z"
          fill="url(#vt-lid)"
          stroke="#ffc091"
          strokeWidth="2"
        />
        <path
          d="M-123-89Q-78-142-26-119Q1-111 27-119Q78-142 123-89"
          stroke="#ffe3b6"
          opacity=".68"
          strokeWidth="3"
          fill="none"
        />
      </g>
      <circle
        className="fold-outline"
        r="173"
        stroke="#ffd2a0"
        fill="none"
        strokeWidth="2"
        opacity={live ? 0.32 + 0.64 * motion.folds : 0.45}
        strokeDasharray={motion.folds < 0.42 ? '6 7' : undefined}
      />
      {live && (
        <g stroke="#fff3c3" strokeWidth="3.3" fill="none" opacity={0.4 + motion.folds * 0.56}>
          {[1, -1].map((s) => (
            <g key={s} transform={`scale(1 ${s}) translate(0 ${125 + 29 * r}) scale(1 ${r > 0.5 ? 1 : -1})`}>
              <path d="M-9 -4L0 4L9 -4" />
              {Math.abs(r - 0.5) > 0.22 && <path d="M-9 -13L0 -5L9 -13" />}
            </g>
          ))}
        </g>
      )}
      <path
        className="tract-glottis"
        d={`M${cycle.opening.map((x, i) => x.toFixed(2) + ',' + ((-89 + (163 * i) / 24) * cycle.length).toFixed(2)).join(' ')} L${cycle.opening
          .map((x, i) => (-x).toFixed(2) + ',' + ((-89 + (163 * i) / 24) * cycle.length).toFixed(2))
          .reverse()
          .join(' ')}Z`}
        fill="#040d18"
        fillOpacity=".62"
      />
    </g>
  )
}
