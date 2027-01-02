import { term } from '../i18n/index.ts'
import { runpodGPUs, type RunpodGPU } from './separate.ts'

// Persist only these codes, never exception messages, installer output, URLs or headers.
const phases = {
  create: 'Pod 생성',
  boot: 'Pod 시작',
  image: '컨테이너 이미지',
  torch: 'PyTorch',
  cuda: 'GPU',
  audio: 'torchaudio 설치',
  packages: 'Stem Fission · Node.js 설치',
  onnx: 'ONNX Runtime 설치',
  onnxGpu: 'ONNX CUDA 설치',
  analysis: '분석 코드 전송',
  input: '음원 전송',
  weights: '분리 모델 다운로드',
  separate: 'Stem Fission',
  bgv: 'Gabox',
  dereverb: 'DeEffect',
  duet: 'UNMIXX',
  pitch: '피치 검출',
  pitchB: '피치 검출 B',
  output: '결과 다운로드',
  delete: 'Pod 삭제',
}
const reasons = {
  failed: '실행 실패',
  exited: '컨테이너 조기 종료',
  gone: 'Pod가 이미 종료됨',
  signal: '프로세스 강제 종료',
  network: '네트워크 연결 실패',
  timeout: '응답 시간 초과',
  capacity: '2분 동안 배정 가능한 GPU가 없었습니다.',
  tls: '인증서 확인 실패',
  permission: '접근 거부',
  version: '호환 버전 없음',
  missing: '실행 파일 없음',
  dependency: '라이브러리 로드 실패',
  cuda: 'CUDA 초기화 실패',
  driver: 'NVIDIA 드라이버 로드 실패',
  uvm: '서버 드라이버 오류',
  uvmreboot: 'UVM 입출력 오류 · 호스트 재부팅 필요',
  uvmreset: 'UVM 입출력 오류 · GPU 재설정 필요',
  incompatible: 'CUDA 드라이버 호환 오류',
  device: 'GPU를 찾을 수 없음',
  initializing: 'GPU 준비 시간 초과',
  memory: '메모리 부족',
  vram: 'GPU 메모리 부족',
  disk: '디스크 공간 부족',
  hash: '파일 검증 실패',
  data: '잘못된 응답',
  syntax: '시작 명령 오류',
  runtime: '서버의 컨테이너 시작 오류',
}
export type PodPhase = keyof typeof phases
export type PodIssue = {
  phase: PodPhase
  reason: keyof typeof reasons
  http?: number
  exit?: number
  cuda?: number
}
export type PodFailure = PodIssue & {
  time: number
  id: string
  gpu: RunpodGPU
  hostCuda?: string
  cloud: 'SECURE' | 'COMMUNITY'
  cleanup: 'none' | 'pending' | 'deleted' | 'unconfirmed'
}

export function isCudaVersion(value: unknown): value is string {
  return typeof value === 'string' && /^\d{1,2}\.\d{1,2}$/.test(value)
}

export function podIssueText(issue: PodIssue, includeExit = true) {
  return [
    term(phases[issue.phase]),
    term(reasons[issue.reason]),
    issue.cuda && 'CUDA ' + issue.cuda,
    issue.http && 'HTTP ' + issue.http,
    includeExit && issue.exit && (issue.exit < 0 ? 'signal ' + -issue.exit : 'exit ' + issue.exit),
  ]
    .filter(Boolean)
    .join(' · ')
}

export function workerIssue(status: string): PodIssue | undefined {
  const m = /^error:([a-zA-Z]+):([a-z]+):(-?\d{1,3}):(0|[45]\d\d)(?::(\d{1,3}))?$/.exec(status)
  if (!m || !Object.hasOwn(phases, m[1]) || !Object.hasOwn(reasons, m[2])) return
  if (m[5] && m[1] !== 'cuda') return
  return {
    phase: m[1] as PodPhase,
    reason: m[2] as PodIssue['reason'],
    exit: +m[3] || undefined,
    http: +m[4] || undefined,
    ...(+m[5] ? { cuda: +m[5] } : {}),
  }
}

export function workerPhase(status: string) {
  const phase = /^(?:install|running):([a-zA-Z]+)(?::\d{1,12}:\d{1,12})?$/.exec(status)?.[1]
  return phase && Object.hasOwn(phases, phase) ? (phase as PodPhase) : undefined
}

const storage = 'stvorhy-runpod-failures-v1'
const limit = 5
const listeners = new Set<() => void>()
let recent: PodFailure[] | undefined

export function recentPodFailures(): readonly PodFailure[] {
  if (recent) return recent
  try {
    const items = JSON.parse(localStorage.getItem(storage) || '[]')
    if (Array.isArray(items)) {
      recent = items
        .slice(0, limit)
        .filter(
          (item) =>
            item &&
            Number.isSafeInteger(item.time) &&
            item.time > 0 &&
            item.time <= 8.64e15 &&
            typeof item.id === 'string' &&
            /^[a-z0-9-]{0,80}$/i.test(item.id) &&
            Object.hasOwn(runpodGPUs, item.gpu) &&
            (item.hostCuda === undefined || isCudaVersion(item.hostCuda)) &&
            ['SECURE', 'COMMUNITY'].includes(item.cloud) &&
            ['none', 'pending', 'deleted', 'unconfirmed'].includes(item.cleanup) &&
            Object.hasOwn(phases, item.phase) &&
            Object.hasOwn(reasons, item.reason) &&
            (item.http === undefined || Number.isInteger(item.http)) &&
            (item.cuda === undefined ||
              (item.phase === 'cuda' && Number.isInteger(item.cuda) && item.cuda > 0 && item.cuda <= 999)) &&
            (item.exit === undefined || Number.isInteger(item.exit)),
        )
        // The page that was waiting for DELETE has gone away.
        .map((item) => (item.cleanup === 'pending' ? { ...item, cleanup: 'unconfirmed' } : item))
    }
  } catch {
    /* Private browsing or malformed records. */
  }
  return (recent ??= [])
}

export function watchPodFailures(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function savePodFailure(item?: PodFailure) {
  recent = item
    ? [item, ...recentPodFailures().filter((old) => !item.id || old.id !== item.id)].slice(0, limit)
    : []
  try {
    if (recent.length) localStorage.setItem(storage, JSON.stringify(recent))
    else localStorage.removeItem(storage)
  } catch {
    /* Keep the current session readable even when storage is full. */
  }
  for (const listener of listeners) listener()
}
