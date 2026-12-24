// One core for audio and rendering. Android WebView can omit deviceMemory.
// Only shared-memory tasks require cross-origin isolation.
export function analysisLanes(
  cores: number,
  memory: number | undefined,
  shared: boolean,
  mobile: boolean,
  bytes = 0,
) {
  if (!shared || !Number.isFinite(cores) || cores < 4 || (memory && memory <= 2)) return 1
  const ceiling = (memory && memory <= 4) || mobile ? 2 : 4
  // Limit additional per-thread workspaces for a long stereo import.
  if (memory && bytes > (memory * 1024 ** 3) / 12) return 1
  return Math.min(ceiling, Math.floor(cores / 2))
}
export function deviceLanes(bytes = 0) {
  const n = globalThis.navigator as (Navigator & { deviceMemory?: number }) | undefined
  return analysisLanes(
    n?.hardwareConcurrency ?? 1,
    n?.deviceMemory,
    globalThis.crossOriginIsolated && typeof SharedArrayBuffer !== 'undefined',
    /Android|Mobile/.test(n?.userAgent ?? ''),
    bytes,
  )
}

// Live audio always needs a free thread for capture. WebView often reports
// many cores (including efficiency cores) but no memory estimate.
export function constrainedCapture(
  device: { userAgent: string; hardwareConcurrency: number; deviceMemory?: number } = navigator,
) {
  return (
    /Android|Mobile|iPhone|iPad/i.test(device.userAgent) ||
    device.hardwareConcurrency <= 4 ||
    (device.deviceMemory ?? Infinity) <= 4
  )
}
