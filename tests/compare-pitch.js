;async (name) => {
  const { decode } = await import('/src/audio/io.ts')
  const { midi, SR, step } = await import('/src/audio/core.ts')
  const { frame, sample16, PitchState, refine } = await import('/src/audio/dsp.ts')
  const { loadModel, predict, swift } = await import('/src/audio/models.ts')
  const { bands, features, framesPerBlock, hop, melodySamples } = await import('/src/audio/cfp.ts')
  const { decodeMelody } = await import('/src/audio/melody.ts')
  const [f0, mamba, mftfa] = await (window.pitchModels ??= Promise.all([
    swift(),
    loadModel('mamba_b'),
    loadModel('mftfa_b'),
  ]))
  const { left, right } = await decode(await (await fetch('/fixtures/' + name + '.wav')).arrayBuffer())
  const truth = (await (await fetch('/fixtures/' + name + '.pv')).text()).trim().split(/\s+/).map(Number)
  function score(estimates, interval, ms) {
    let voiced = 0,
      hit = 0,
      n = 0,
      octaves = 0,
      wrong = 0
    truth.forEach((note, i) => {
      const hz = estimates[Math.round(((i + 1) * 0.02) / interval)]
      if (hz) n++
      if (note < 1) {
        if (hz) wrong++
        return
      }
      voiced++
      if (!hz) return
      const err = Math.abs(midi(hz) - note)
      if (err <= 0.5) hit++
      if (err >= 11 && err <= 13) octaves++
    })
    return { voiced, hit, n, false: wrong, octaves, ms }
  }
  async function evaluate(pcm) {
    const state = new PitchState()
    const len = Math.floor(pcm.length / (step * SR))
    const before = performance.now()
    const frames = Array.from({ length: len }, (_, i) => frame(pcm, SR, i * step * SR, i * step, -55, state))
    const quick = score(
      frames.map((f) => f.hz),
      step,
      performance.now() - before,
    )
    const prediction = await f0(sample16(pcm, SR, (len * step * SR) / 2, new Float32Array(len * 256)))
    frames.forEach((x, i) => {
      if (x.level >= -55) refine(x, prediction.pitch[i], prediction.confidence[i])
    })
    const corrected = score(
      frames.map((f) => f.hz),
      step,
      performance.now() - before,
    )
    let start = performance.now()
    const mono = melodySamples(pcm)
    const count = Math.ceil(mono.length / hop)
    const create = () => ({ hz: new Float32Array(count), confidence: new Float32Array(count) })
    const a = create(),
      b = create(),
      both = create()
    const blocks = features(mono, 0, count)
    const common = performance.now() - start
    let msA = 0,
      msB = 0,
      msC = 0
    const input = [1, 3, bands, framesPerBlock],
      output = [1, bands + 1, framesPerBlock]
    for (const [i, x] of blocks.entries()) {
      start = performance.now()
      const u = await predict(mamba, x, input, output)
      decodeMelody(u, u, a, i * framesPerBlock)
      msA += performance.now() - start
      start = performance.now()
      const v = await predict(mftfa, x, input, output)
      decodeMelody(v, v, b, i * framesPerBlock)
      msB += performance.now() - start
      start = performance.now()
      decodeMelody(u, v, both, i * framesPerBlock)
      msC += performance.now() - start
    }
    const aggregate = common + msA + msB + msC
    return {
      quick,
      swift: corrected,
      mamba: score(a.hz, 0.01, common + msA),
      mftfa: score(b.hz, 0.01, common + msB),
      ensemble: score(both.hz, 0.01, aggregate),
    }
  }
  return {
    name,
    seconds: left.length / SR,
    solo: await evaluate(right),
    mix: await evaluate(right.map((x, i) => (left[i] + x) / 2)),
  }
}
