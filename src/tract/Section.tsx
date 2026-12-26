import { memo } from 'react'
import { tr } from '../coach/tools/catalog.ts'

type Point = [number, number]
function project(shape: Float32Array, start: number, count: number, scale = 32): Point[] {
  return Array.from({ length: count }, (_, i) => {
    const j = (start + i) * 2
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
      <linearGradient id="vt-fade-y" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="-224" y2="323">
        <stop stopColor="black" />
        <stop offset=".09" stopColor="white" />
        <stop offset=".89" stopColor="white" />
        <stop offset="1" stopColor="black" />
      </linearGradient>
      <mask id="vt-crop-x">
        <rect x="-240" y="-225" width="540" height="550" fill="url(#vt-fade-x)" />
      </mask>
      <mask id="vt-crop-y">
        <rect x="-240" y="-225" width="540" height="550" fill="url(#vt-fade-y)" />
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

function Profile({ shape }: { shape: Float32Array }) {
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
  const safe = t.map((point, i) => (i >= 22 ? oral(point) : point))
  const [rootX, rootY] = safe[0]
  const [tx, ty] = safe[33]
  const surface = (start: number) => `M${curve(safe.slice(start, 32))} Q${safe[32]} ${safe[33]}`
  const underTip = oral([tx - 1, ty + 14])
  const floor = oral([l[11][0] + 18, l[11][1] - 2])
  const tongue = `${surface(0)} C${underTip} ${floor} ${oral(l[11])} C${l[9]} ${rootX + 60} ${rootY + 10} ${safe[0]}Z`
  const wall = `M${curve(u.slice(0, 9))} L${curve(u.slice(9, 22))} L${u[24]} ${u[25]} ${u[26]} L${curve(u.slice(28))}`
  const jaw = `M${curve(l.slice(0, 5))} L${curve(l.slice(7, 16))} L${l[18]} ${l[19]} ${l[20]} L${curve(l.slice(22))}`
  const face = `M-242-230H142 C145-185 168-182 163-158 C161-143 176-124 192-110 Q220-90 232-83 C246-74 233-57 218-53 Q209-50 194-50 Q181-47 ${ux - 2} ${uy - 22} L${u[33]}`
  const chin = `${l[27]} C${lx + 5} ${ly + 24} ${jx + 20} ${jy + 9} ${jx + 29} ${jy + 27} C${jx + 46} ${jy + 60} ${jx + 16} ${jy + 76} ${jx - 11} ${jy + 72} Q${jx - 78} ${jy + 70} 38 193 C18 212 44 245 25 278 L27 326 H-242`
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
        <path
          d={`M${u[8]} Q-72 -45 -8 -41 L${u[15]} L${curve(u.slice(9, 15).reverse())}Q-66 4 ${u[9]}Z`}
          fill="#c6726c"
          stroke="#ffb395"
          strokeWidth="1.8"
        />
        <path d={`M${u[9]} q-5 26-12 21t2-21Z`} fill="#e7917a" stroke="#ffb395" strokeWidth="2" />
        <path d={wall} stroke="#c7dfd7" strokeWidth="2.6" fill="none" />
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
        {/* Cartilage rings below the glottal end of the VTL contours. */}
        <g opacity=".72">
          <path d={`M${u[0]}v92h38v-92Z`} fill="#14323a" stroke="#7eaaab" strokeWidth="2" />
          {[0, 1, 2, 3].map((i) => (
            <path
              key={i}
              d={`M${hx - 18} ${hy + 6 + i * 17}q13-3 29 0v9q-13 3-28 0Z`}
              fill="#5c8787"
              stroke="#a4cbc1"
              strokeWidth="1.4"
            />
          ))}
          <path d={`M${l[1]}q37-24 61-18l-10 50-28 8Z`} fill="#688e8a" stroke="#b6dace" strokeWidth="2" />
          <path d={`M${u[1]}q-30-6-36 7q14 29 37 22Z`} fill="#58797a" stroke="#a8c5bc" strokeWidth="2" />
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
      </g>
    </g>
  )
}

function Lips({ shape }: { shape: Float32Array }) {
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

export type Detail = 'mouth' | 'lips' | null

export const Section = memo(function Section({
  shape,
  portrait,
  zoom,
  select,
}: {
  shape: Float32Array
  portrait: boolean
  zoom: Detail
  select: (next: Detail) => void
}) {
  const [cx, cy] = portrait ? [128, 351] : [460, 28]
  const x = Math.max(shape[66], shape[122]) * 32 + 22
  const y = -(shape[67] + shape[123]) * 16
  const box =
    zoom === 'lips'
      ? `${cx - 144} ${cy - 144} 288 288`
      : zoom === 'mouth'
        ? '-117 -82 363 270'
        : portrait
          ? '-238 -224 520 713'
          : '-231 -224 837 547'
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
      {zoom !== 'lips' && (
        <g>
          <Profile shape={shape} />
          <rect
            x="-102"
            y="-72"
            rx="22"
            width="334"
            height="249"
            {...target('mouth', tr('혀와 턱 확대', 'Zoom into tongue and jaw', '舌と顎を拡大'))}
          />
        </g>
      )}
      {!zoom && (
        <g stroke="currentColor" fill="none" strokeWidth="1.7" opacity=".72">
          <path
            strokeDasharray="5 6"
            d={portrait ? `M${x} ${y} V${cy - 172}L${cx + 42} ${cy - 115}` : `M${x} ${y} H${cx - 114}`}
          />
          <circle cx={x} cy={y} r="4" fill="currentColor" />
        </g>
      )}
      {zoom !== 'mouth' && (
        <g transform={`translate(${cx},${cy})`}>
          <circle r="124" fill="#152123" stroke="#3f5557" strokeWidth="2" />
          <path
            d="M-16-123a124 124 0 0 1 32 0M-16 123a124 124 0 0 0 32 0"
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeWidth="3"
          />
          <Lips shape={shape} />
          <circle r="124" {...target('lips', tr('입술 확대', 'Zoom into the lips', '唇を拡大'))} />
        </g>
      )}
    </svg>
  )
})
