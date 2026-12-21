;async ({ url, targets, condition }) => {
  const { analyze, decode } = await import('/src/audio/io.ts')
  const { fullLabel, SR } = await import('/src/audio/core.ts')
  const response = await fetch(url)
  if (!response.ok) throw Error('Missing fixture')
  const { left, right } = await decode(await response.arrayBuffer())
  if (condition === 'resonance') {
    // Peaking biquad, +6 dB at 2.8 kHz, Q 1.4. Match each channel's RMS.
    // This probes spectral sensitivity. It does not supply a twang label.
    const w = (2 * Math.PI * 2800) / SR,
      gain = 10 ** (6 / 40),
      alpha = Math.sin(w) / (2 * 1.4),
      a0 = 1 + alpha / gain,
      a1 = -2 * Math.cos(w),
      a2 = 1 - alpha / gain,
      b0 = 1 + alpha * gain,
      b2 = 1 - alpha * gain
    for (const samples of [left, right]) {
      if (!samples) continue
      const y = new Float64Array(samples.length)
      let input = 0,
        output = 0
      for (let i = 0; i < y.length; i++) {
        y[i] =
          (b0 * samples[i] +
            a1 * ((samples[i - 1] ?? 0) - (y[i - 1] ?? 0)) +
            b2 * (samples[i - 2] ?? 0) -
            a2 * (y[i - 2] ?? 0)) /
          a0
        input += samples[i] ** 2
        output += y[i] ** 2
      }
      if (output) {
        const scale = Math.sqrt(input / output)
        for (let i = 0; i < y.length; i++) samples[i] = y[i] * scale
      }
    }
  } else if (condition === '5.5Hz' || condition === 'sweep') {
    const sweep = condition === 'sweep'
    // Time-varying resampling does not verify naturally produced vibrato.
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
  // The noise gate applies to labels, not the formant analysis clock.
  let resolved = 0
  for (const f of frames) {
    if (f.resonance === null) continue
    const r = f.resonance
    if (!r || !(0 < r.f1 && r.f1 < r.f2 && r.f2 < r.f3 && r.f3 < SR / 2))
      throw Error(`Missing or invalid resonance result at ${f.t}s`)
    resolved++
  }
  if (warnings.length || !active.length || active.some((f) => !f.ai?.timbre || f.confidence == null))
    throw Error(warnings.join(' · ') || 'No active audio or incomplete inference')
  const counts = {}
  let hits = 0,
    overlap = 0,
    dropped = 0
  for (const f of active) {
    const labels = fullLabel(f, []).split(' · ')
    if (targets.length && targets.every((t) => labels.includes(t))) hits++
    for (const t of labels) counts[t] = (counts[t] ?? 0) + 1
    if (labels.includes('트왱') && labels.includes('벨팅')) {
      counts['트왱 벨팅'] = (counts['트왱 벨팅'] ?? 0) + 1
      if (labels.includes('비브라토')) counts['트왱 벨팅 비브라토'] = (counts['트왱 벨팅 비브라토'] ?? 0) + 1
    }
    if (labels.includes('트왱') && f.ai.belt > 0.55) {
      overlap++
      if (!labels.includes('벨팅')) dropped++
    }
  }
  return {
    frames: active.length,
    resonanceAttempts: frames.length,
    resolved,
    hits,
    detected: hits * 2 >= active.length,
    counts,
    overlap,
    dropped,
  }
}
