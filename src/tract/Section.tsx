import { memo } from 'react'
import { tr } from '../coach/tools/catalog.ts'
import type { Pose } from './personal.ts'
import { Folds } from './Folds.tsx'
import { landmarks, type Motion } from './inversion.ts'
import { foldCycle, type Cycle } from './phonation.ts'
import { register, type Point } from './registration.ts'

function project(shape: Float32Array, start: number, count: number, scale = 32): Point[] {
  return Array.from({ length: count }, (_, i) => {
    const j = (start + i) * 2
    if (scale === 32) return register(shape[j], shape[j + 1])
    return [Math.round(shape[j] * scale * 10) / 10, -Math.round(shape[j + 1] * scale * 10) / 10]
  })
}

// Quadratic segments through consecutive midpoints keep the surface tangent
// continuous without overshooting at a closed articulation.
function curve(points: Point[]) {
  let d = String(points[0])
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i],
      [nx, ny] = points[i + 1]
    d += ` Q${x} ${y} ${(x + nx) / 2} ${(y + ny) / 2}`
  }
  return d + ' L' + points.at(-1)
}

const Palette = memo(function Palette() {
  return (
    <defs>
      <linearGradient id="vt-larynx" x2=".25" y2=".9">
        <stop stopColor="#9dc4b6" />
        <stop offset=".42" stopColor="#5c8e89" />
        <stop offset="1" stopColor="#2d535e" />
      </linearGradient>
      <linearGradient id="vt-tissue" x1="0" x2=".9" y1=".1" y2=".8">
        <stop stopColor="#152027" />
        <stop offset=".55" stopColor="#293f47" />
        <stop offset="1" stopColor="#426365" />
      </linearGradient>
      <linearGradient id="vt-bone" x2=".6" y2="1">
        <stop stopColor="#537276" />
        <stop offset=".62" stopColor="#a4bdb6" />
        <stop offset="1" stopColor="#f9f1d3" />
      </linearGradient>
      <linearGradient id="vt-tongue" x1=".55" x2=".35" y1="0" y2="1">
        <stop stopColor="#ffb599" />
        <stop offset=".25" stopColor="#eb7767" />
        <stop offset=".72" stopColor="#b74250" />
        <stop offset="1" stopColor="#652b43" />
      </linearGradient>
      <linearGradient id="vt-lip" x2="0" y2="1">
        <stop stopColor="#fd9d89" />
        <stop offset=".55" stopColor="#e55957" />
        <stop offset="1" stopColor="#8d3945" />
      </linearGradient>
      <radialGradient id="vt-throat">
        <stop stopColor="#442c38" />
        <stop offset="1" stopColor="#101b22" />
      </radialGradient>
      <linearGradient id="vt-air" gradientUnits="userSpaceOnUse" x1="-100" y1="250" x2="192" y2="20">
        <stop stopColor="#397f86" />
        <stop offset=".55" stopColor="#164449" />
        <stop offset="1" stopColor="#0e232a" />
      </linearGradient>
      <linearGradient id="vt-fade-x" gradientUnits="userSpaceOnUse" x1="-240" x2="-120">
        <stop stopColor="black" />
        <stop offset="1" stopColor="white" />
      </linearGradient>
      <linearGradient id="vt-fade-y" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="-224" y2="350">
        <stop stopColor="black" />
        <stop offset=".09" stopColor="white" />
        <stop offset=".885" stopColor="white" />
        <stop offset="1" stopColor="black" />
      </linearGradient>
      <mask id="vt-crop-x">
        <rect x="-240" y="-225" width="540" height="590" fill="url(#vt-fade-x)" />
      </mask>
      <mask id="vt-crop-y">
        <rect x="-240" y="-225" width="540" height="590" fill="url(#vt-fade-y)" />
      </mask>
    </defs>
  )
})

const NasalCavity = memo(function NasalCavity() {
  return (
    <g strokeLinejoin="round">
      {/* Surrounding reference anatomy. The palate, tongue and laryngeal
        borders in the foreground come from the changing model coordinates. */}
      <path
        d="M-204-135Q-120-148-75-117L-110-64Q-135-32-192-29"
        fill="#101c23"
        stroke="#40575c"
        strokeWidth="2"
      />
      <path
        d="M-151-68Q-105-72-88-114M-200-91Q-131-81-112-128"
        fill="none"
        stroke="#33474e"
        strokeWidth="3"
      />
      <g transform="translate(-160,-19) rotate(-7)">
        {Array.from({ length: 7 }, (_, i) => (
          <g key={i} transform={`translate(${-i * 2} ${i * 45})`}>
            <path
              d="M-15 7L-47-5Q-61-5-51 8L-30 27L-14 28Q-1 36 25 32L28 4Q-1-4-15 7Z"
              fill="#3f565d"
              stroke="#71888a"
              strokeWidth="1.5"
            />
            <path d="M-11 8Q9 5 22 10L19 26L-11 23Z" fill="#2d4249" />
            <path d="M-9 35L24 38" stroke="#799191" strokeWidth="4" strokeLinecap="round" />
          </g>
        ))}
      </g>
      <path
        d="M-98-122C-108-177-33-154-4-130L17-114Q47-147 87-143L130-116Q154-93 182-74L192-49L160-43L120-66L32-61L-47-35L-86-13Q-83-72-98-122Z"
        fill="#10212b"
        stroke="#7ba7a8"
        strokeWidth="2.3"
      />
      <path
        d="M-92-109Q-56-115-33-91L-21-73M-74-131Q-48-114-22-117"
        fill="none"
        stroke="#476269"
        strokeWidth="5"
      />
      <path
        d="M-32-78C-54-108 24-147 71-145C113-142 125-116 141-93Q112-110 68-100Q-14-61-32-78Z"
        fill="#2c5961"
        stroke="#62898c"
        strokeWidth="1.7"
      />
      <path d="M-23-90C-15-109 35-120 89-115C55-111 20-92-2-84Z" fill="#10212b" />
      <path
        d="M-34-65C-35-87 62-108 113-96C134-91 151-80 152-64Q128-83 85-77C37-67-22-41-34-65Z"
        fill="#386970"
        stroke="#7aa6a7"
        strokeWidth="2"
      />
      <path d="M0-65Q47-89 113-88" fill="none" stroke="#162f39" strokeWidth="4" strokeLinecap="round" />
      <path
        d="M-59-42Q1-64 50-65Q116-69 156-57L171-66L182-50L161-38L162 0L139 1Q113-43 86-51Q37-50-8-39Z"
        fill="url(#vt-bone)"
        stroke="#95b7b1"
        strokeWidth="2"
      />
      <path
        d="M144-159Q165-116 193-101L211-82Q180-84 171-69L158-93L131-134Z"
        fill="#475f65"
        stroke="#799c9c"
        strokeWidth="1.7"
      />
      <path d="M156-62Q187-94 212-72Q177-70 184-53Z" fill="#12222b" stroke="#95b7b1" strokeWidth="1.8" />
      <path d="M31-190Q67-215 119-190Q80-160 31-190Z" fill="#142832" stroke="#52757a" strokeWidth="2" />
      <path d="M24-181Q74-156 118-189" stroke="#89aaab" strokeWidth="2" fill="none" />
    </g>
  )
})

function Profile({
  shape,
  motion,
  cycle,
  inspect,
}: {
  shape: Float32Array
  motion: Motion
  cycle: Cycle
  inspect: boolean
}) {
  const u = project(shape, 0, 34),
    l = project(shape, 34, 28),
    t = project(shape, 62, 37),
    ep = project(shape, 99, 7)
  const [ux, uy] = u[33],
    [lx, ly] = l[27],
    [jx, jy] = l[20],
    [hx, hy] = l[0]
  // The inner lower-incisor edge follows the jaw. Keep both the tongue
  // surface and the Bézier controls used to close it inside the oral cavity.
  const [baseX, baseY] = l[15],
    [edgeX, edgeY] = l[18]
  const slope = (baseX - edgeX) / Math.max(1, baseY - edgeY)
  function oral([x, y]: Point): Point {
    const lower = edgeX + slope * (y - edgeY)
    const upper = Math.max(142, 148 + 0.68 * y)
    return [Math.min(x, lower - 2, upper), y]
  }
  const safe = t.map((point, i): Point => {
    if (i >= 22) return oral(point)
    if (i < 15) {
      const [x, y] = point
      for (let k = 4; k < 8; k++) {
        const a = u[k],
          b = u[k + 1]
        const frac = (y - a[1]) / (b[1] - a[1])
        if (frac >= 0 && frac <= 1) return [Math.max(x, a[0] + frac * (b[0] - a[0]) + 5), y]
      }
    }
    return point
  })
  const [rootX, rootY] = safe[0]
  const [tx, ty] = safe[33]
  const surface = (start: number) => `M${curve(safe.slice(start, 32))} Q${safe[32]} ${safe[33]}`
  const underTip = oral([tx - 1, ty + 14])
  const floor = oral([l[11][0] + 18, l[11][1] - 2])
  const tongue = `${surface(0)} C${underTip} ${floor} ${oral(l[11])} C${l[9]} ${rootX + 60} ${rootY + 10} ${safe[0]}Z`
  const wall = `M${curve(u.slice(0, 9))} L${curve(u.slice(9, 22))} L${u[24]} ${u[25]} ${u[26]} L${curve(u.slice(28))}`
  const live = motion.pitch > 0
  const tv = landmarks(shape)
  const [back, level] = register(tv.wall, tv.level)
  const [front] = register(tv.root, tv.level)
  const [gx, gy] = [(hx + u[0][0]) / 2, hy]
  const lift = Math.min(3, cycle.aperture * 0.19)
  const [vx, vy] = u[9]
  const slit = Math.min(Math.max(0, motion.port - 0.08) * 34, vx - u[8][0] - 11)
  const rim = u[8][0] + slit
  const velum = `M${rim} ${vy} Q${rim + 4} ${vy - 37} -8 -44 L${u[15]} L${curve(u.slice(9, 15).reverse())} Q${vx - 2} ${vy + 24} ${vx - 10} ${vy + 20} Q${vx - 16} ${vy + 17} ${vx - 9} ${vy + 2}Z`
  const jaw = `M${curve(l.slice(0, 5))} L${curve(l.slice(7, 16))} L${l[18]} ${l[19]} ${l[20]} L${curve(l.slice(22))}`
  // Sample along the lumen. Each marker sits halfway between the two
  // local boundaries. Omit the marker when an articulation is closed.
  const lumen: Point[] = []
  if (live) {
    const cut = (points: Point[], axis: 0 | 1, pos: number, high: boolean) => {
      let value = high ? -Infinity : Infinity
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1],
          b = points[i]
        const t = (pos - a[axis]) / (b[axis] - a[axis])
        if (t >= 0 && t <= 1) {
          const other = a[1 - axis] + t * (b[1 - axis] - a[1 - axis])
          value = high ? Math.max(value, other) : Math.min(value, other)
        }
      }
      return value
    }
    const pharynx = u.slice(0, 9),
      floor = l.slice(0, 5),
      blade = safe.slice(0, 34),
      roof = u.slice(9)
    for (let y = gy - 33; y > 6; y -= 12) {
      const a = cut(pharynx, 1, y, true),
        b = Math.min(cut(floor, 1, y, false), cut(ep, 1, y, false), cut(blade, 1, y, false))
      if (b - a >= 8 && Number.isFinite(b - a)) lumen.push([(a + b) * 0.5, y])
    }
    for (let x = -42; x < Math.min(lx, ux); x += 11) {
      const a = cut(roof, 0, x, true),
        b = Math.min(cut(blade, 0, x, false), cut(l, 0, x, false))
      if (b - a >= 8 && Number.isFinite(b - a)) lumen.push([x, (a + b) * 0.5])
    }
  }
  const face = `M-242-230H142 C145-185 168-182 163-158 C161-143 176-124 192-110 Q220-90 232-83 C246-74 233-57 218-53 Q209-50 194-50 Q181-47 ${ux - 2} ${uy - 22} L${u[33]}`
  const chin = `${l[27]} C${lx + 5} ${ly + 24} ${jx + 20} ${jy + 9} ${jx + 29} ${jy + 27} C${jx + 46} ${jy + 60} ${jx + 16} ${jy + 76} ${jx - 11} ${jy + 72} Q${jx - 78} ${jy + 70} 38 193 C18 212 44 245 25 278 L27 360 H-242`
  return (
    <g mask="url(#vt-crop-x)">
      <g mask="url(#vt-crop-y)" strokeLinejoin="round" strokeLinecap="round">
        <path d={face + ' L' + chin + ' Z'} fill="url(#vt-tissue)" />
        <path d={face + ' M' + chin} fill="none" stroke="#9ababa" strokeWidth="2.8" />
        <g opacity=".79">
          <NasalCavity />
        </g>
        {/* Pharynx and oral air space. */}
        <path
          d={wall + ` L${l[27]}` + ' L' + l.slice(0, 27).reverse().join(' ') + 'Z'}
          className="tract-air"
        />
        <path d={`M${u[8]}L-87 -52Q-74-73 -44-53L-16 -34L${u[9]}Z`} className="tract-air" />
        <path
          d={`M${curve(u.slice(0, 9))} L-86-52 M${curve(u.slice(9, 22))} L${u[24]} ${u[25]} ${u[26]} L${curve(u.slice(28))}`}
          stroke="#bbd9d4"
          strokeWidth="2.6"
          fill="none"
        />
        {live && lumen.length > 3 && (
          <path
            className="tract-passage"
            d={`M${curve(lumen)}`}
            fill="none"
            stroke="#85dfdc"
            opacity={0.3 + 0.33 * motion.throat}
            strokeDasharray="1 15"
            strokeWidth="3.2"
          />
        )}
        <path d={velum} className="tract-velum" fill="url(#vt-lip)" stroke="#ffc19b" strokeWidth="2.2" />
        <path
          d={`M${vx - 7} ${vy + 13} Q${rim + 14} ${vy - 31} -9 -38`}
          stroke="#ffd7a5"
          strokeWidth="2.5"
          fill="none"
          opacity=".62"
        />
        {live && (
          <g opacity={0.28 + 0.72 * motion.velum} fill="none">
            <path
              d={velum}
              stroke="#ffddad"
              strokeWidth="3"
              strokeDasharray={motion.velum < 0.45 ? '3 6' : undefined}
            />
            {slit > 3 && (
              <path
                className="tract-nasal"
                d={`M${u[8][0] + slit * 0.38} ${vy + 15}Q${u[8][0] + slit * 0.24} -47 -60 -62 C-52-103 83-154 123-99Q139-78 169-74`}
                stroke="#88f3ed"
                strokeDasharray="2 10"
                strokeWidth={Math.min(5, slit * 0.38)}
              />
            )}
          </g>
        )}
        <path
          d={`M${l[12]} Q${l[10]} -10 ${rootY + 14} L${l[2]}Q${hx + 40} ${hy - 20} ${hx + 46} ${hy} L${l[0]} ${l[1]} ${l[4]}Z`}
          fill="#39565b"
        />
        {/* Lower jaw and incisors. */}
        <path
          d={`M-20 ${rootY + 14} Q60 ${jy + 37} ${l[14]} L${l[22]} Q${jx + 1} ${jy + 17} ${jx + 13} ${jy + 36} Q${jx + 10} ${jy + 65} ${jx - 28} ${jy + 51} Q18 ${jy + 54} -20 ${rootY + 14}Z`}
          fill="url(#vt-bone)"
          stroke="#a0bcba"
          strokeWidth="2"
        />
        <path
          d={`M${l[15]} C${jx - 15} ${jy + 5} ${jx - 15} ${jy + 30} ${jx - 3} ${jy + 25} L${l[20]} ${l[19]} ${l[18]}Z`}
          className="tract-incisor"
          fill="#f4efd9"
        />
        <path
          d="M150 0Q145-22 151-33Q159-35 170-3L172 18Q170 24 164 19Z"
          className="tract-incisor"
          fill="#fff5dc"
          stroke="#fffaea"
          strokeWidth="1.5"
        />
        <path d={jaw} stroke="#a5c9c5" strokeWidth="2" fill="none" />
        {/* Laryngeal cartilages, ventricular folds and the glottal plane. */}
        <g className="tract-larynx" transform={`translate(${gx},${gy})`}>
          <path d="M-20 0v145h40V0Z" fill="#102a36" stroke="#7eaaab" strokeWidth="2" />
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <path
              key={i}
              d={`M-20 ${13 + i * 16}q20-5 40 0v8q-19 5-40 0Z`}
              stroke="#96b7b3"
              fill="#547779"
              strokeWidth="1.3"
            />
          ))}
          <path
            d="M14-61Q27-72 31-58Q47-45 59-54Q58-40 45-12L35 4Q32 12 25 7Q32-13 14-32Q7-48 14-61Z"
            fill="url(#vt-larynx)"
            stroke="#b6dace"
            strokeWidth="2"
          />
          <path
            d="M-20 15Q-42-4-35-33Q-26-55-17-53Q-11-48-16-31Q-21-12-11 10Z"
            fill="url(#vt-larynx)"
            stroke="#a8c5bc"
            strokeWidth="2"
          />
          <path
            d="M-17-13Q-19-30-6-26L22-20Q28-17 20-13Q4-19-17-13Z"
            fill="#ce6663"
            stroke="#ffae91"
            strokeWidth="1.8"
          />
          <path d="M-30-13L-25-35Q-21-40-17-28L-10-9Z" fill="#aed2c6" stroke="#dbdfbf" strokeWidth="1.4" />
          <g transform={`translate(0 ${-lift}) scale(${0.55 + 0.45 * cycle.length} ${cycle.thickness})`}>
            <path
              d="M-18-4Q-13-7 0-5L23-3Q25 0 21 3Q1 7-16 4Z"
              fill="#fff4ce"
              stroke="#f3c48d"
              strokeWidth="1.4"
            />
            <path d="M-14-1Q1-2 20 0" fill="none" stroke="#d19468" strokeWidth="1.5" />
          </g>
          <ellipse
            rx="29"
            ry="15"
            stroke="#ffda9d"
            strokeWidth="2.6"
            strokeDasharray={motion.folds < 0.4 ? '4 5' : undefined}
            fill="none"
          />
          {live && (
            <g
              transform={`translate(-82 ${253 - gy})`}
              stroke="#fed198"
              opacity={0.38 + 0.62 * motion.throat}
              fill="none"
            >
              <path d="M0-46V46M-6 -40L0-47L6-40M-6 40L0 47L6 40" strokeWidth="2.2" />
              <path d={`M-6 ${gy - 253}h33`} strokeWidth="3.4" />
            </g>
          )}
        </g>
        <path d={`M${curve(ep)}Z`} fill="#ffc083" stroke="#ffda9f" strokeWidth="2" />
        <path d={tongue} fill="url(#vt-tongue)" stroke="#ffbc9d" strokeWidth="2.5" className="tract-tongue" />
        <clipPath id="vt-tongue-mask">
          <path d={tongue} />
        </clipPath>
        <g clipPath="url(#vt-tongue-mask)" fill="none">
          {t
            .slice(6, 32)
            .filter((_, i) => i % 2 === 0)
            .map(([x, y], i) => (
              <path
                key={i}
                d={`M${x} ${y + 5}Q${x + 24} ${rootY - 26} ${jx - 32} ${jy + 30}`}
                stroke="#ffd5a8"
                opacity=".17"
                strokeWidth="1.4"
              />
            ))}
          <path d={surface(2)} stroke="#ffa38a" strokeWidth="15" opacity=".46" />
        </g>
        <path
          d={`M${curve(u.slice(28))}q14-3 9-12Q${ux} ${uy - 32} 178-22L176 0Z`}
          fill="url(#vt-lip)"
          stroke="#ffad8d"
          strokeWidth="2"
        />
        <path
          d={`M${curve(l.slice(22))}q13 9 3 17Q${lx - 10} ${ly + 28} ${jx - 1} ${jy + 9}Z`}
          fill="url(#vt-lip)"
          stroke="#ffad8d"
          strokeWidth="2"
        />
        <path d={surface(0)} fill="none" strokeWidth="3.5" className="tract-highlight" />
        {live && front - back > 5 && (
          <g
            className="tract-pharynx"
            opacity={0.36 + 0.64 * motion.throat}
            stroke="#86f9e7"
            strokeWidth="2.4"
            fill="none"
          >
            <path
              d={`M${back} ${level} H${front}`}
              strokeDasharray={motion.throat < 0.45 ? '3 4' : undefined}
            />
            <path d={`M${back} ${level - 4}v8M${front} ${level - 4}v8`} />
          </g>
        )}
        {inspect && live && (
          <g fill="none" stroke="#ffe2a8" strokeWidth="2" strokeDasharray="4 6" opacity=".86">
            <path d={`M${gx} ${gy}H-134V${u[16][1]}H${u[16][0]}`} />
            <path d={`M${rim} ${vy}H${u[8][0]}`} stroke="#9afff1" strokeWidth="5" />
          </g>
        )}
      </g>
    </g>
  )
}

function Lips({ shape, past = false }: { shape: Float32Array; past?: boolean }) {
  const full = (start: number) => {
    const left = project(shape, start, 9, 49)
    return [
      ...left,
      ...left
        .slice(0, -1)
        .reverse()
        .map(([x, y]): Point => [-x, y]),
    ]
  }
  const u = full(106),
    l = full(115)
  if (past)
    return (
      <path
        className="tract-past"
        transform={`translate(0,${-u[0][1]})`}
        d={`M${curve(u)} L${curve([...l].reverse())} Z`}
      />
    )
  const [x, y] = u[0],
    top = u[8][1],
    bottom = l[8][1]
  return (
    <g transform={`translate(0,${-y})`}>
      <path className="tract-front" d={`M${curve(u)} L${curve([...l].reverse())} Z`} fill="url(#vt-throat)" />
      <path
        d={`M${curve(u)} C${-x * 0.7} ${top - 30} 34 ${top - 49} 0 ${top - 27} C-34 ${top - 49} ${x * 0.7} ${top - 30} ${u[0]}Z`}
        fill="url(#vt-lip)"
        stroke="#ffa38f"
        strokeWidth="2"
      />
      <path
        d={`M${curve(l)} C${-x * 0.78} ${bottom + 50} ${x * 0.78} ${bottom + 50} ${l[0]}Z`}
        fill="url(#vt-lip)"
        stroke="#ffa38f"
        strokeWidth="2"
      />
      <path
        d={`M-31 ${bottom + 11}q29 8 56 1`}
        fill="none"
        stroke="#ffbea3"
        strokeLinecap="round"
        strokeWidth="4"
        opacity=".6"
      />
    </g>
  )
}

function PriorProfile({ pose }: { pose: Pose }) {
  const upper = project(pose.shape, 0, 34)
  const lower = project(pose.shape, 34, 28)
  const tongue = project(pose.shape, 62, 34)
  const [x, y] = lower[0]
  const [vx, vy] = upper[9]
  const rim = upper[8][0] + Math.min(Math.max(0, pose.motion.port - 0.08) * 34, vx - upper[8][0] - 11)
  return (
    <g className="tract-past">
      <path
        d={`M${curve(tongue)} M${curve(upper.slice(0, 9))} M${curve(upper.slice(28))} M${curve(lower.slice(22))}`}
      />
      <path
        d={`M${rim} ${vy} Q${rim + 4} ${vy - 37} -8 -44 L${upper[15]} L${curve(upper.slice(9, 15).reverse())} Q${vx - 2} ${vy + 24} ${vx - 10} ${vy + 20} Q${vx - 16} ${vy + 17} ${vx - 9} ${vy + 2}Z`}
      />
      <ellipse cx={(x + upper[0][0]) / 2} cy={y} rx="29" ry="15" />
    </g>
  )
}

function PriorFolds({ pose, phase }: { pose: Pose; phase: number }) {
  const cycle = foldCycle(pose.motion, phase)
  return (
    <g className="tract-past">
      {[1, -1].map((s) => (
        <path
          key={s}
          d={
            'M' +
            cycle.opening.map((x, i) => [s * x, (-89 + (163 * i) / 24) * cycle.length].join(',')).join(' ')
          }
        />
      ))}
    </g>
  )
}

export type Detail = 'mouth' | 'lips' | 'folds' | 'throat' | null

export const Section = memo(function Section({
  shape,
  motion,
  phase,
  inspect,
  portrait,
  zoom,
  select,
  prior,
}: {
  prior?: Pose
  shape: Float32Array
  motion: Motion
  phase: number
  inspect: boolean
  portrait: boolean
  zoom: Detail
  select: (next: Detail) => void
}) {
  const [cx, cy, lipScale] = portrait ? [167, 243, 0.68] : [358, -75, 0.78]
  const [fx, fy] = portrait ? [12, 522] : [603, 132]
  const cycle = foldCycle(motion, phase)
  const [gx, gy] = register((shape[0] + shape[68]) / 2, shape[69])
  const [x, y] = register(Math.max(shape[66], shape[122]) + 0.44, (shape[67] + shape[123]) / 2)
  const box =
    zoom === 'folds'
      ? `${fx - 185} ${fy - 185} 370 370`
      : zoom === 'throat'
        ? '-171 -103 287 437'
        : zoom === 'lips'
          ? `${cx - 109} ${cy - 109} 218 218`
          : zoom === 'mouth'
            ? '-117 -82 363 270'
            : portrait
              ? '-229 -208 493 912'
              : '-226 -207 1020 555'
  function target(detail: Exclude<Detail, null>, name: string) {
    const action = () => select(zoom === detail ? null : detail)
    return {
      className: 'tract-target',
      role: 'button',
      tabIndex: 0,
      'aria-label': name,
      'aria-pressed': zoom === detail,
      onClick: action,
      onKeyDown: (e: React.KeyboardEvent) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.stopPropagation()
          e.preventDefault()
          if (!e.repeat) action()
        }
      },
    }
  }
  return (
    <svg className="tract-section" viewBox={box}>
      <Palette />
      {zoom !== 'lips' && zoom !== 'folds' && (
        <g>
          <Profile shape={shape} motion={motion} cycle={cycle} inspect={inspect} />
          {prior && <PriorProfile pose={prior} />}
          {zoom !== 'throat' && (
            <rect
              x="-102"
              y="-72"
              rx="22"
              width="334"
              height="224"
              {...target('mouth', tr('혀와 턱 확대', 'Zoom into tongue and jaw', '舌と顎を拡大'))}
            />
          )}
          {zoom !== 'mouth' && (
            <path
              d={
                zoom === 'throat'
                  ? 'M-171-103h287v437h-287Z'
                  : 'M-148-67H18Q38-48 8-27Q-17-8-24 62Q-32 139 50 160V311H-148Z'
              }
              {...target(
                'throat',
                tr(
                  '연구개와 인두, 후두 확대',
                  'Zoom into velum, pharynx and larynx',
                  '軟口蓋・咽頭・喉頭を拡大',
                ),
              )}
            />
          )}
        </g>
      )}
      {!zoom && (
        <g fill="none" strokeWidth="2.4" strokeLinecap="round">
          <path
            d={portrait ? `M${x} ${y}Q279 110 230 188` : `M${x} ${y} Q${x + 33} ${y} 287 -11`}
            stroke="#a6c4c2"
            strokeDasharray="3 6"
          />
          <circle cx={x} cy={y} r="4" fill="#ccdbcd" />
          <path
            d={
              portrait
                ? `M${gx - 28} ${gy} C-201 ${gy + 40} -149 357 -87 382`
                : `M${gx + 30} ${gy} C125 ${gy} 262 317 459 230`
            }
            stroke="#ffd297"
            strokeDasharray="5 7"
          />
        </g>
      )}
      {(!zoom || zoom === 'lips') && (
        <g transform={`translate(${cx},${cy}) scale(${lipScale})`}>
          <circle r="124" fill="#152123" stroke="#658081" strokeWidth="2" />
          <Lips shape={shape} />
          {prior && <Lips shape={prior.shape} past />}
          <circle r="124" {...target('lips', tr('입술 확대', 'Zoom into the lips', '唇を拡大'))} />
        </g>
      )}
      {(!zoom || zoom === 'folds') && (
        <g transform={`translate(${fx},${fy})`}>
          <Folds cycle={cycle} motion={motion} />
          {prior && <PriorFolds pose={prior} phase={phase} />}
          <circle
            r="174"
            {...target('folds', tr('성대 상면 확대', 'Zoom into vocal folds from above', '声帯の上面を拡大'))}
          />
        </g>
      )}
    </svg>
  )
})
