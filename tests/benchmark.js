;async (name) => {
  const { analyze, decode } = await import('/src/audio/io.ts')
  const { at, midi } = await import('/src/audio/core.ts')
  const { left, right } = await decode(await (await fetch('/fixtures/' + name + '.wav')).arrayBuffer())
  const truth = (await (await fetch('/fixtures/' + name + '.pv')).text()).trim().split(/\s+/).map(Number)
  const run = (x, split = false, quick = false) =>
    analyze(
      x,
      undefined,
      split ? 'split' : quick ? 'student' : 'solo',
      -55,
      new AbortController().signal,
      () => {},
      console.warn,
      quick,
    )
  const mix = left.map((s, i) => (s + right[i]) * 0.5)
  const test = (frames) => {
    let voiced = 0,
      hit = 0,
      wrong = 0,
      error = [],
      n = 0
    for (let i = 0; i < truth.length; i++) {
      let hz = at(frames, 0.02 * (i + 1))?.hz
      if (truth[i] < 1) {
        if (hz) wrong++
        continue
      }
      voiced++
      if (hz) {
        let d = Math.abs(midi(hz) - truth[i])
        error.push(d * 100)
        if (d <= 0.5) hit++
        n++
      }
    }
    return {
      voiced,
      hit,
      n,
      wrong,
      median: +error.sort((a, b) => a - b)[Math.floor(error.length / 2)]?.toFixed(2),
    }
  }
  function ratio(x, y) {
    let xx = 0,
      yy = 0,
      xy = 0
    for (let i = 0; i < x.length; i++) {
      xx += x[i] ** 2
      yy += y[i] ** 2
      xy += x[i] * y[i]
    }
    return +(10 * Math.log10(xy ** 2 / (xx * yy - xy ** 2))).toFixed(2)
  }
  const quick = test((await run(right.slice(), false, true)).frames)
  const t = performance.now()
  const solo = test((await run(right.slice())).frames)
  const ms1 = performance.now() - t
  const data = await run(mix.slice(), true)
  const ms2 = performance.now() - t - ms1
  return {
    quick,
    solo,
    split: test(data.frames),
    input: ratio(mix, right),
    vocal: ratio(data.guide, right),
    bed: ratio(data.backing, left),
    duration: mix.length / 44100,
    ms1,
    ms2,
  }
}
