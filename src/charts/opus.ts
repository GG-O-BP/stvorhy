// RFC 6716 §§3.1–3.2. Opus granule positions use 48 kHz at every input rate.
// WebM timestamps from a busy MediaRecorder can include scheduler gaps.
export function opusSamples(data: Uint8Array) {
  if (!data.length) return 0
  const config = data[0] >> 3
  const code = data[0] & 3
  const frames = code === 0 ? 1 : code === 3 ? data[1] & 63 : 2
  const perFrame =
    config >= 16
      ? 120 << (config & 3)
      : config >= 12
        ? 480 << (config & 1)
        : (config & 3) === 3
          ? 2880
          : 480 << (config & 3)
  const count = frames * perFrame
  return count <= 5760 ? count : 0
}
