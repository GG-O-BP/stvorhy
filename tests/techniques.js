;async ({ url, targets, modulate, sweep }) => {
  const { analyze, decode } = await import('/src/audio/io.ts')
  const { fullLabel, SR } = await import('/src/audio/core.ts')
  const response = await fetch(url)
  if (!response.ok) throw Error('Missing fixture')
  const { left, right } = await decode(await response.arrayBuffer())
  // Time-varying resampling, not an annotation of naturally produced vibrato.
  if (modulate || sweep) {
    const omega = (2 * Math.PI * (sweep ? 4.5 : 5.5)) / SR,
      depth = (Math.log(2) * (sweep ? 55 : 50)) / 1200
    for (const samples of [left, right]) {
      if (!samples) continue
      const source = samples.slice()
      const slope = sweep ? (2 * Math.PI * 2) / (SR * samples.length) : 0
      for (let i = 0; i < samples.length; i++) {
        const phase = (omega + 0.5 * slope * i) * i
        const x = i + (Math.sin(phase) * depth) / (omega + slope * i),
          j = Math.floor(x)
        samples[i] = (source[j] ?? 0) * (j + 1 - x) + (source[j + 1] ?? 0) * (x - j)
      }
    }
  }
  const warnings = []
  const gate = -55
  const { frames } = await analyze(
    left,
    right,
    'student',
    gate,
    new AbortController().signal,
    () => {},
    (w) => warnings.push(w),
  )
  const active = frames.filter((f) => f.level >= gate)
  if (warnings.length || !active.length || active.some((f) => !f.ai?.timbre || f.confidence == null))
    throw Error(warnings.join(' · ') || 'No active audio or incomplete inference')
  const counts = {}
  let hits = 0,
    overlap = 0,
    dropped = 0
  for (const f of active) {
    const labels = fullLabel(f, []).split(' · ')
    if (targets.every((t) => labels.includes(t))) hits++
    for (const t of labels) counts[t] = (counts[t] ?? 0) + 1
    if (labels.includes('트왱') && f.ai.belt > 0.55) {
      overlap++
      if (!labels.includes('벨팅')) dropped++
    }
  }
  return { frames: active.length, hits, detected: hits * 2 >= active.length, counts, overlap, dropped }
}
