import { type CSSProperties, useEffect, useRef, useState } from 'react'
import { Cpu, Headphones, Play, Piano, AudioLines, Square, Download, Trash2 } from 'lucide-react'
import type { Studio } from './studio.ts'
import { bandNames, type Band } from './audio/accompaniment.ts'
import { hasNano, installNano, removeNano, type Nano } from './audio/nanoAssets.ts'
import { installed } from './audio/installed.generated.ts'
import { androidApp } from './audio/android.ts'
import { tr } from './coach/tools/catalog.ts'
import { checkMrt } from './audio/mrt.ts'

// Four sections of one crescendo. The visual order is qualitative, not a
// benchmark or a live audio meter. Keep the paths static during mic updates.
const models = ['nano-light', 'nano-pro', 'q4', 'q8'] as const
const waves = models.map((id, index) => {
  const strands = [5, 10, 21, 34][index]
  const height = [15, 26, 42, 56][index]
  return (
    <svg key={id} viewBox="0 -60 120 120" preserveAspectRatio="none" aria-hidden="true">
      {Array.from({ length: strands }, (_, i) => {
        const t = i / (strands - 1)
        const curve = Array.from({ length: 61 }, (_, j) => {
          const u = j / 60
          // The envelope and its derivative vanish at both joins.
          const envelope = height * Math.sin(u * Math.PI) ** 2
          const phase = (u * (1.45 + 0.37 * index) + t * 1.12 - 0.41) * Math.PI
          return [2 * j, (envelope * Math.sin(phase)).toFixed(2)].join(',')
        })
        return <path key={i} d={'M' + curve.join(' ')} vectorEffect="non-scaling-stroke" />
      })}
    </svg>
  )
})

function loadLabel(i: number) {
  return [
    tr('연산 부담이 가장 낮음', 'Lowest compute demand', '処理負荷が最も低い'),
    tr('연산 부담이 낮음', 'Low compute demand', '処理負荷が低い'),
    tr('연산 부담이 높음', 'High compute demand', '処理負荷が高い'),
    tr('연산 부담이 가장 높음', 'Highest compute demand', '処理負荷が最も高い'),
  ][i]
}

export function LiveBacking({ s }: { s: Studio }) {
  const [model, choose] = useState<Band['model']>(s.band.model)
  const [role, setRole] = useState(s.band.role)
  const [ready, setReady] = useState<Nano>()
  const [engines, setEngines] = useState<string[]>()
  const [retry, setRetry] = useState(0)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const request = useRef<AbortController | null>(null)
  const piano = model === 'nano-light' || model === 'nano-pro'
  const active = s.accompaniment
  const same = active?.band.model === model && (piano || active.band.role === role)
  const available = piano ? installed.has(model) || ready === model : engines?.includes(model)
  const start = (mode: 'listen' | 'record') => s.startBand({ model, role }, mode)

  useEffect(() => {
    if (piano || androidApp) return
    setEngines(undefined)
    return checkMrt(setEngines)
  }, [piano, retry])

  useEffect(() => {
    let current = true
    setFailed(false)
    if (piano)
      void hasNano(model)
        .then((ok) => {
          if (current) setReady(ok ? model : undefined)
        })
        .catch(() => {
          if (current) setFailed(true)
        })
    return () => {
      current = false
      request.current?.abort()
    }
  }, [model, piano])

  const changeInstall = async (id: Nano, remove: boolean) => {
    const task = (request.current = new AbortController())
    setBusy(true)
    setFailed(false)
    try {
      if (remove) await removeNano(id)
      else await installNano(id, task.signal)
      if (!task.signal.aborted) setReady(remove ? undefined : id)
    } catch {
      if (!task.signal.aborted) setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="live-backing">
      <div className="band-models" role="group" aria-label={tr('반주 모델', 'Backing model', '伴奏モデル')}>
        <div className="band-families" aria-hidden="true">
          <span>NanoMaestro RT</span>
          <span>MRT3</span>
        </div>
        {models.map((id, i) => (
          <button
            key={id}
            aria-pressed={model === id}
            aria-label={bandNames[id]}
            title={loadLabel(i)}
            onKeyDown={(e) => {
              const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
              if (!step) return
              e.preventDefault()
              const next = (i + step + models.length) % models.length
              e.currentTarget.parentElement?.querySelectorAll('button')[next]?.focus()
              choose(models[next])
            }}
            disabled={busy}
            onClick={() => choose(id)}
          >
            {waves[i]}
            <strong>{bandNames[id].split(' ').at(-1)}</strong>
          </button>
        ))}
        <div className="band-load" aria-hidden="true">
          <Cpu />
          <span />
        </div>
      </div>
      {active && (
        <div className="band-running">
          <div role="status">
            <small>
              {active.playing
                ? tr('반주 중', 'Playing', '演奏中')
                : tr('모델 준비 중', 'Loading model', '準備中')}
            </small>
            <strong>{bandNames[active.band.model]}</strong>
          </div>
          <button onClick={() => s.stopBand()}>
            <Square />
            {tr('반주만 중지', 'Stop backing', '伴奏のみ停止')}
          </button>
        </div>
      )}
      {piano ? (
        <>
          <p className="band-about">
            <Piano />
            {tr(
              '목소리의 음높이에 어울리는 피아노 반주',
              'Piano accompaniment guided by your pitch',
              '声の高さに合わせたピアノ伴奏',
            )}
          </p>
          <label>
            <span>
              {tr('연습 템포', 'Practice tempo', '練習テンポ')}
              <b>{s.prefs.bpm} BPM</b>
            </span>
            <input
              type="range"
              aria-label={tr('연습 템포', 'Practice tempo', '練習テンポ')}
              min={40}
              max={220}
              style={{ '--fill': ((s.prefs.bpm - 40) / 180) * 100 + '%' } as CSSProperties}
              value={s.prefs.bpm}
              disabled={!!active}
              onChange={(e) => s.set({ bpm: +e.target.value })}
            />
          </label>
        </>
      ) : (
        <>
          <p className="band-about">
            <AudioLines />
            {tr(
              '이 기기에서 노래를 듣고 함께 연주하는 밴드',
              'A band that listens and plays along on this device',
              'この端末で歌を聴きながら演奏するバンド',
            )}
          </p>
          <label>
            {tr('악기 구성', 'Parts', 'パート')}
            <select value={role} onChange={(e) => setRole(+e.target.value)}>
              {[
                tr('베이스', 'Bass', 'ベース'),
                tr('드럼', 'Drums', 'ドラム'),
                tr('기타 악기', 'Other instruments', 'その他の楽器'),
                tr('베이스와 드럼', 'Bass and drums', 'ベースとドラム'),
                tr('드럼 제외', 'Without drums', 'ドラム以外'),
                tr('베이스 제외', 'Without bass', 'ベース以外'),
                tr('전체 반주', 'Full band', '全パート'),
              ].map((text, i) => (
                <option key={i} value={i}>
                  {text}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      <label>
        <span>
          {tr('반주 음량', 'Backing volume', '伴奏音量')}
          <b>{Math.round(s.bandVolume * 100)}%</b>
        </span>
        <input
          type="range"
          aria-label={tr('반주 음량', 'Backing volume', '伴奏音量')}
          min={0}
          max={100}
          style={{ '--fill': s.bandVolume * 100 + '%' } as CSSProperties}
          value={Math.round(s.bandVolume * 100)}
          onChange={(e) => {
            s.bandVolume = +e.target.value / 100
            active?.volume(s.bandVolume)
            s.emit()
          }}
        />
      </label>
      <p className="band-tip">
        <Headphones />
        {tr(
          '이어폰 권장 · 마이크 입력만 녹음됩니다.',
          'Use headphones. Only the mic input is recorded.',
          'イヤホンをお使いください。録音にはマイク入力だけが残ります。',
        )}
      </p>
      {piano && !available && (
        <>
          <div className="band-install">
            <small>
              <b>
                {model === 'nano-light' ? '14 MB' : '54 MB'} · {tr('비상업용', 'Non-commercial', '非商用')}
              </b>
              <br />
              utkucoban · CC BY-NC 4.0
            </small>
            {busy ? (
              <button onClick={() => request.current?.abort()}>
                {tr('설치 취소', 'Cancel install', '中止')}
              </button>
            ) : (
              <button className="primary" onClick={() => void changeInstall(model, false)}>
                <Download />
                {tr('모델 설치', 'Install model', 'モデルを入手')}
              </button>
            )}
          </div>
          <small className="band-download" role="status">
            {busy
              ? tr('모델을 받아 확인하고 있습니다…', 'Downloading and verifying…', 'ダウンロードと確認中…')
              : tr(
                  '처음 한 번 Hugging Face에서 받아 이 기기에 보관합니다.',
                  'Download once from Hugging Face to use offline.',
                  '初回のみ Hugging Face から取得し、この端末に保存します。',
                )}
          </small>
          {failed && (
            <p role="alert">
              {tr(
                '모델을 저장할 수 없습니다. 연결과 저장 공간을 확인하세요.',
                'Check your connection and local storage.',
                '接続と保存領域をご確認ください。',
              )}
            </p>
          )}
        </>
      )}
      {!piano &&
        (androidApp ? (
          <p>
            {tr(
              'MRT3는 데스크톱용입니다. Android에서는 NanoMaestro RT를 선택하세요.',
              'Choose NanoMaestro RT on Android. MRT3 needs a desktop.',
              'Android では NanoMaestro RT を選んでください。MRT3 は PC 用です。',
            )}
          </p>
        ) : (
          <>
            <div className="band-check">
              <small role="status">
                {!engines
                  ? tr('로컬 엔진 확인 중…', 'Checking local engine…', '確認中…')
                  : !engines.length
                    ? tr(
                        'MRT3 엔진을 실행하세요.',
                        'Start the MRT3 engine.',
                        'MRT3 エンジンを起動してください。',
                      )
                    : !available
                      ? tr(
                          '가중치와 코덱을 설치하세요.',
                          'Install the weights and codec.',
                          '重みとコーデックを入れてください。',
                        )
                      : engines[0] === 'cpu'
                        ? tr(
                            'CPU 연결 · 실시간 재생이 어려울 수 있습니다.',
                            'CPU connected. Playback may fall behind.',
                            'CPU 接続中・処理が遅れる場合があります。',
                          )
                        : engines[0].toUpperCase() + ' · ' + tr('연결됨', 'Connected', '接続済み')}
              </small>
              {engines && !available && (
                <button onClick={() => setRetry(retry + 1)}>
                  {tr('다시 확인', 'Check again', '再確認')}
                </button>
              )}
            </div>
            {!available && (
              <details>
                <summary>
                  {tr(
                    '로컬 엔진 실행 방법 · 고성능 GPU 필요',
                    'Local setup · Fast GPU required',
                    'ローカル設定・高性能 GPU が必要',
                  )}
                </summary>
                <p>
                  {tr(
                    '프로젝트 폴더에서 실행하세요. CUDA 사용 예시입니다.',
                    'Run from the project directory with CUDA.',
                    'プロジェクト内で実行します。CUDA の例です。',
                  )}
                </p>
                <small>
                  {bandNames[model]} · {model === 'q4' ? '1.77 GB' : '2.67 GB'} + SpectroStream 247 MB
                </small>
                <code>python3 tools/mrt.py --backend cuda --install {model}</code>
                <small>
                  {tr(
                    '다음 실행부터는 --install 뒤의 모델명까지 생략하세요.',
                    'Omit --install and the model name on later runs.',
                    '次回からは --install とモデル名を省略します。',
                  )}
                </small>
              </details>
            )}
          </>
        ))}
      {available && !same && (
        <div className="band-actions">
          <button className="primary" disabled={busy || s.waiting} onClick={() => start('listen')}>
            <Play />
            {active
              ? tr('반주 바꾸기', 'Switch backing', '伴奏を変更')
              : s.liveOn
                ? tr('반주 시작', 'Start backing', '伴奏開始')
                : tr('반주와 연습', 'Practice along', '伴奏で練習')}
          </button>
          {!s.liveOn && (
            <button disabled={busy || s.waiting} onClick={() => start('record')}>
              <i />
              {tr('반주와 녹음', 'Record along', '伴奏で録音')}
            </button>
          )}
        </div>
      )}
      {piano && available && !active && !installed.has(model) && (
        <div className="band-install">
          <small>utkucoban · CC BY-NC 4.0</small>
          <button className="plain" disabled={busy} onClick={() => void changeInstall(model, true)}>
            <Trash2 />
            {tr('모델 삭제', 'Remove model', 'モデル削除')}
          </button>
        </div>
      )}
    </div>
  )
}
