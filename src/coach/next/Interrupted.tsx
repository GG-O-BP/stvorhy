import { useEffect, useMemo, useState } from 'react'
import { SR, clamp, type Segment, type Song, type Track } from '../../audio/core.ts'
import { readAsset, putAsset, read } from '../../history.ts'
import { readSong, songList } from '../../library.ts'
import { Check, Num } from '../fields.tsx'
import { context, Choose, date, span, type ToolProps } from '../tools/shared.tsx'
import { tr } from '../tools/catalog.ts'
import { amend, type LogItem } from '../tools/log.ts'
import {
  placement,
  referenceSlice,
  recoveryTarget,
  sameVersion,
  validDamaged,
  type Damaged,
} from './recovered.ts'

function Preview({
  p,
  audio,
  row,
  song,
  offset,
}: {
  p: ToolProps
  audio: Damaged
  row: LogItem
  song: Song
  offset: number
}) {
  const { s } = p,
    { listen } = context(p)
  const { info } = audio
  const same = useMemo(() => !!info && sameVersion(info, song, offset), [song, info, offset])
  const target = useMemo(() => recoveryTarget(song, offset), [song, offset])
  const size = audio.samples.length / SR
  const saved =
    row.values?.length === 4 && (row.data === target || (same && row.data === song.uid))
      ? row.values
      : undefined
  const [local, narrow] = useState<Segment>(
    saved ? [saved[0], saved[1]] : [audio.chunks[0][0], audio.chunks.at(-1)![1]],
  )
  const [src, change] = useState<Segment>(
    saved
      ? [saved[2], saved[3]]
      : [
          Math.min(song.duration, (info?.start ?? 0) + local[0]),
          Math.min(song.duration, (info?.start ?? 0) + local[1]),
        ],
  )
  const [ready, confirm] = useState(false)
  const guide: Track | undefined =
    song.guide ?? (song.backing ? { samples: song.backing, start: offset, frames: [] } : undefined)
  const map = placement(audio, local, src, song.duration)
  const [at, set] = useState<number>()
  if (!guide) return null
  const begin = map ? Math.max(0, map.start) : 0,
    end = map ? Math.min(song.duration, map.end) : 0
  const view: Segment = [clamp(at ?? begin, begin, Math.max(begin, end - 0.08)), 0]
  view[1] = Math.min(end, view[0] + 30)
  const hear = (n: number) => {
    if (!map || !ready) return
    const data = referenceSlice(audio, map, view)
    if (!data) return
    const name = [
      tr('원곡', 'Original', '原曲'),
      tr('복구 위치', 'Placed copy', '復旧位置'),
      tr('둘 함께', 'Together', '重ねる'),
    ][n]
    p.player.play('▶ ' + name, n === 0 ? [guide] : n === 1 ? [data] : [guide, data], view)
  }
  const track = { samples: audio.samples, start: 0, frames: [] }
  const around = (t: number, d: number): Segment => [Math.max(0, t - 0.45), Math.min(d, t + 0.55)]
  return (
    <>
      <b>
        {same
          ? tr('녹음 당시 버전과 일치', 'Matching song version', '録音時の版と一致')
          : tr('버전이 다르거나 미확인', 'Different or unknown version', '別の版または未確認')}{' '}
        · {song.name}
      </b>
      <p>
        {tr(
          '복구본과 원곡에서 같은 소리가 난 시각 두 곳을 고르세요. 빈 구간은 기준점으로 쓸 수 없습니다.',
          'Pick two corresponding sounds. Missing spans cannot be anchors.',
          '原曲と復旧版で対応する2時点を選択。欠落部分は使えません。',
        )}
      </p>
      {[0, 1].map((i) => (
        <div key={i} className="tool-line">
          <b>{i ? 'B' : 'A'}</b>
          <div className="fields">
            <Num
              title={(i ? 'B ' : 'A ') + tr('복구본 (초)', 'Copy (s)', '復旧 (秒)')}
              min={0}
              max={size}
              step={0.001}
              value={local[i]}
              set={(v) => {
                p.player.stop()
                narrow(i ? [local[0], v] : [v, local[1]])
                confirm(false)
                set(undefined)
              }}
            />
            <Num
              title={(i ? 'B ' : 'A ') + tr('원곡 (초)', 'Original (s)', '原曲 (秒)')}
              min={0}
              max={song.duration}
              step={0.001}
              value={src[i]}
              set={(v) => {
                p.player.stop()
                change(i ? [src[0], v] : [v, src[1]])
                confirm(false)
                set(undefined)
              }}
            />
          </div>
          <div className="tools">
            {listen(
              track,
              around(local[i], size),
              '▶ ' + (i ? 'B ' : 'A ') + tr('복구본', 'Recovered', '復旧'),
            )}
            {listen(
              guide,
              around(src[i], song.duration),
              '▶ ' + (i ? 'B ' : 'A ') + tr('원곡', 'Original', '原曲'),
            )}
          </div>
        </div>
      ))}
      {map && end > begin + 0.05 ? (
        <>
          <small>
            {tr('시작', 'Start', '開始')} {map.start.toFixed(3)} s · ×{map.scale.toFixed(4)} ·{' '}
            {tr(
              '속도에 따라 음높이도 바뀌는 청취용 정렬',
              'Playback alignment may change pitch',
              '試聴用・速度と音高が変化',
            )}
          </small>
          {map.holes.map((r, i) => (
            <small key={i}>
              {tr('원곡에서 빈 구간', 'Gap on original', '原曲上の欠落')} · {span(r)}
            </small>
          ))}
          <Check
            title={tr('원곡 버전과 두 위치 확인', 'Checked version and anchors', '版と2点を確認')}
            value={ready}
            set={(v) => {
              p.player.stop()
              confirm(v)
            }}
          />
          {end - begin > 30 && (
            <Num
              title={tr('들을 위치 (초)', 'Listen from (s)', '再生位置 (秒)')}
              min={begin}
              max={end - 0.08}
              value={view[0]}
              set={(v) => {
                p.player.stop()
                set(v)
              }}
              step={0.01}
            />
          )}
          {ready && (
            <>
              <b>{span(view)}</b>
              <div className="tools">
                {[
                  tr('원곡', 'Original', '原曲'),
                  tr('복구 위치', 'Placed copy', '復旧位置'),
                  tr('둘 함께', 'Together', '重ねる'),
                ].map((v, i) => (
                  <button key={i} onClick={() => hear(i)}>
                    ▶ {v}
                  </button>
                ))}
              </div>
              <button onClick={() => amend(s, row, { values: [...local, ...src], data: target })}>
                {tr('두 점만 저장', 'Remember the two points', '対応点だけ保存')}
                {saved && saved.join() === [...local, ...src].join() ? ' ✓' : ''}
              </button>
            </>
          )}
        </>
      ) : (
        <small role="status">
          {tr(
            '두 점의 순서와 간격을 확인하세요. 0.5~2배만 지원합니다.',
            'Check order and spacing, supported 0.5–2×.',
            '2点の順と間隔を確認。0.5〜2倍。',
          )}
        </small>
      )}
    </>
  )
}

function Reference({ p, row, audio }: { p: ToolProps; row: LogItem; audio: Damaged }) {
  const { c, song, listen } = context(p),
    profile = c.profile
  const { info } = audio
  const [choice, select] = useState('')
  const [library, list] = useState<Awaited<ReturnType<typeof songList>>>([])
  const [saved, load] = useState<{ key: string; song: Song; offset: number }>()
  const [warn, ask] = useState(false)
  const options: [string, string][] = [
    ...(song.guide || song.backing
      ? [['current', tr('현재 곡', 'Current', '現在') + ' · ' + song.name] as [string, string]]
      : []),
    ...library.map((v): [string, string] => ['lib/' + v.id, '♪ ' + v.name]),
    ...c.records
      .filter((v) => v.source === row.source)
      .map((v): [string, string] => ['take/' + v.id, v.title + ' · ' + date(v.created)]),
  ]
  const key = choice || options.find((x) => x[0] === 'lib/' + info?.library)?.[0] || options[0]?.[0] || ''
  const active = key === 'current' ? { song, offset: p.s.offset } : saved?.key === key ? saved : undefined
  useEffect(() => {
    let live = true
    void songList(profile)
      .then((xs) => {
        if (live) list(xs)
      })
      .catch(p.s.error)
    return () => {
      live = false
    }
  }, [profile])
  useEffect(() => {
    let live = true
    if (!key || key === 'current') return
    void (async () => {
      if (key.startsWith('lib/')) {
        const data = await readSong(key.slice(4))
        if (live && data.info.profile === profile) load({ key, song: data.song, offset: data.info.offset })
      } else {
        const rec = c.records.find((v) => v.id === key.slice(5))
        if (!rec) return
        const value = await read(rec.id)
        if (live && value) load({ key, song: value, offset: rec.offset ?? 0 })
      }
    })().catch(p.s.error)
    return () => {
      live = false
    }
  }, [key, profile])
  const remove = async () => {
    if (!warn) return ask(true)
    p.player.stop()
    if (amend(p.s, row)) await putAsset(profile, row.media!, null)
  }
  const size = audio.samples.length / SR
  return (
    <>
      {info && (
        <strong>
          {info.name} · {info.start.toFixed(3)} s · {info.key} st · {info.tempo}×
        </strong>
      )}
      <small>
        {audio.chunks.length} {tr('조각', 'chunks', '断片')} · {size.toFixed(3)} s ·{' '}
        {tr('마지막으로 저장한 위치까지', 'Last saved extent only', '最終保存位置まで')}
      </small>
      <svg
        role="img"
        aria-label={tr('남은 조각과 누락 구간', 'Surviving clips and gaps', '残った区間と欠落')}
        viewBox="0 0 300 16"
      >
        {audio.chunks.map(([a, b], i) => (
          <rect
            key={i}
            x={(300 * a) / size}
            y="2"
            width={(300 * (b - a)) / size}
            height="11"
            fill="#216854"
          />
        ))}
        {audio.holes.map(([a, b], i) => (
          <path
            key={i}
            d={'M' + (300 * a) / size + ' 2 L' + (300 * b) / size + ' 13'}
            stroke="#af471c"
            strokeWidth="1.5"
          />
        ))}
      </svg>
      {audio.holes.map((v, i) => (
        <strong key={i}>
          {tr('빈 구간', 'Missing span', '欠落部分')} · {span(v)}
        </strong>
      ))}
      <details>
        <summary>{tr('조각별 시각', 'Chunk times', '断片ごとの時刻')}</summary>
        {audio.chunks.map((r, i) => (
          <small key={i}>
            #{i + 1} · {span(r)}
          </small>
        ))}
      </details>
      {listen(
        { samples: audio.samples, start: 0, frames: [] },
        [0, Math.min(size, 30)],
        '▶ ' + tr('복구본만 · 앞 30초까지', 'Recovered · first 30 s', '復旧音声・先頭30秒まで'),
      )}
      {options.length > 0 && (
        <Choose
          name={tr('대조할 원곡', 'Song to compare', '比較する原曲')}
          value={key}
          items={options}
          set={(v) => {
            p.player.stop()
            select(v)
          }}
        />
      )}
      {active && (active.song.guide || active.song.backing) ? (
        <Preview key={key} song={active.song} p={p} row={row} audio={audio} offset={active.offset} />
      ) : (
        <p>
          {tr(
            '같이 들을 가이드나 반주를 여세요.',
            'Open the matching guide or backing.',
            '対応するガイドまたは伴奏を開いてください。',
          )}
        </p>
      )}
      <div className="tools">
        <button onClick={() => c.requestMaterial('N127', p.r, 'import')}>
          {tr('원곡 불러오기', 'Load song', '原曲を読み込む')}
        </button>
        <button onClick={() => void remove().catch(p.s.error)}>
          {warn
            ? tr('사본 삭제 확인', 'Confirm deletion', '削除を確認')
            : tr('참고 사본 삭제', 'Remove reference copy', '参考コピーを削除')}
        </button>
      </div>
    </>
  )
}
export default function Interrupted(p: ToolProps) {
  const { c, logs, go } = context(p)
  const [id, select] = useState(c.drafts.get('recovery') ?? '')
  const rows = logs.filter((e) => e.media)
  const row = rows.find((x) => x.id === id) ?? rows[0]
  const [snapshot, load] = useState<{ id: string; data?: Damaged }>()
  const profile = c.profile
  useEffect(() => {
    let active = true
    if (row)
      void readAsset<Damaged>(profile, row.media!)
        .then((v) => {
          if (active) load({ id: row.id, data: validDamaged(v) ? v : undefined })
        })
        .catch(p.s.error)
    return () => {
      active = false
    }
  }, [row?.id, profile])
  return (
    <>
      <p>
        {tr(
          '중단된 녹음은 참고 청취 전용입니다. 원곡·녹음 이력·평가·제출은 그대로 유지됩니다.',
          'Interrupted recordings are listen-only. The original, history, ratings and submissions stay untouched.',
          '中断録音は試聴専用。原曲・履歴・評価・提出は維持。',
        )}
      </p>
      {row ? (
        <>
          <Choose
            name={tr('참고 사본', 'Recovered copy', '参考コピー')}
            items={rows.map((x) => [x.id, x.text + ' · ' + date(x.at)])}
            value={row.id}
            set={(v) => {
              p.player.stop()
              select(v)
              c.drafts.set('recovery', v)
            }}
          />
          {snapshot?.id === row.id ? (
            snapshot.data ? (
              <Reference p={p} key={row.id} row={row} audio={snapshot.data} />
            ) : (
              <small>
                {tr('저장된 조각을 확인하세요.', 'Check stored chunks.', '保存済みの断片を確認。')}
              </small>
            )
          ) : (
            '…'
          )}
        </>
      ) : (
        <small>
          {tr(
            '복구 대기 목록에서 먼저 복원하세요.',
            'Restore a pending recording first.',
            '復旧待ち一覧から復旧してください。',
          )}
        </small>
      )}
      {go('L03')}
    </>
  )
}
