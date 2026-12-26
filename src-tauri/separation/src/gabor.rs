// Single-pass 6-stem checkpoint. The vocal head is independent of the five
// unused heads. The shared 16 time/band transformer pairs are unchanged.
use super::{
    Net, Result,
    layers::{norm, sigmoid, transpose},
};
use rustfft::{FftPlanner, num_complex::Complex32 as C};

const N: usize = 352800;
const T: usize = 345;
const B: usize = 131;
const D: usize = 512;
const INPUT: usize = 1688;
const OUTPUT: usize = 1502;

struct Window {
    center: usize,
    taper: Vec<f32>,
    ratio: usize,
    synth: bool,
}

fn layout() -> Vec<Window> {
    let step = 44100. / 4096.;
    let mut base = vec![0.];
    for i in 1.. {
        let f = i as f64 * step;
        if f > 4000. {
            break;
        }
        base.push(f)
    }
    loop {
        let f = *base.last().unwrap();
        let next = f * (1. + step / 4000.);
        if next >= 22050. - f * step / 8000. {
            break;
        }
        base.push(next)
    }
    base.push(22050.);
    let mut bins: Vec<_> = base
        .windows(3)
        .map(|f| (f[1], (f[2] - f[0]).max(43.07)))
        .collect();
    let fine = step / 4.;
    for i in 1.. {
        let f = i as f64 * fine;
        if f >= 500. {
            break;
        }
        bins.push((f, 10.77))
    }
    bins.sort_by(|a, b| a.0.total_cmp(&b.0));
    let edge = 2. * (22050. - bins.last().unwrap().0);
    bins.insert(0, (0., 2. * fine));
    bins.push((22050., edge));
    bins.into_iter()
        .map(|(f, width)| {
            let len = ((width * 8.).round_ties_even() as usize).max(4);
            Window {
                center: (f * 8.).round_ties_even() as usize,
                taper: (0..len)
                    .map(|i| {
                        (0.5 - 0.5 * (std::f64::consts::TAU * i as f64 / len as f64).cos()) as f32
                    })
                    .collect(),
                ratio: len.div_ceil(T),
                synth: width > 10.770001,
            }
        })
        .collect()
}

// Circular nonstationary Gabor transform with the time-invariant phase
// convention. Rotating the baseband spectrum by center bins is equivalent
// to multiplying each complex coefficient by its time-domain phase.
fn analysis(pcm: &[f32], windows: &[Window], fft: &mut FftPlanner<f32>) -> Vec<f32> {
    let mut features = vec![0.; T * INPUT * 4];
    for (ch, channel) in pcm.chunks_exact(N).enumerate() {
        let mut spectrum = channel.iter().map(|&v| C::new(v, 0.)).collect::<Vec<_>>();
        fft.plan_fft_forward(N).process(&mut spectrum);
        let mut start = 0;
        for w in windows {
            let m = w.ratio * T;
            let mut band = vec![C::default(); m];
            for (i, weight) in w.taper.iter().enumerate() {
                let k = w.center + i;
                let half = w.taper.len() / 2;
                band[(k + m - half) % m] = spectrum[(k + N - half) % N] * weight;
            }
            fft.plan_fft_inverse(m).process(&mut band);
            for (j, v) in band.iter().enumerate() {
                let p = ((j / w.ratio * INPUT + start + j % w.ratio) * 2 + ch) * 2;
                features[p] = v.re / m as f32;
                features[p + 1] = v.im / m as f32;
            }
            start += w.ratio;
        }
        assert_eq!(start, INPUT);
    }
    features
}

fn synthesis(x: &[f32], mask: &[f32], windows: &[Window], fft: &mut FftPlanner<f32>) -> Vec<f32> {
    let mut spectrum = vec![C::default(); N];
    let mut norm = vec![0.; N / 2 + 1];
    let (mut input, mut output) = (0, 0);
    for w in windows {
        if w.synth {
            let m = T * w.ratio;
            let mut band = vec![C::default(); m];
            for (j, v) in band.iter_mut().enumerate() {
                let t = j / w.ratio;
                for c in [0, 2] {
                    let a = (t * INPUT + input + j % w.ratio) * 4 + c;
                    let b = (t * OUTPUT + output + j % w.ratio) * 4 + c;
                    *v += C::new(x[a], x[a + 1]) * C::new(mask[b], mask[b + 1]) * 0.5;
                }
            }
            fft.plan_fft_forward(m).process(&mut band);
            for (i, &weight) in w.taper.iter().enumerate() {
                let k = w.center + i;
                let half = w.taper.len() / 2;
                let p = (k + N - half) % N;
                if p <= N / 2 {
                    spectrum[p] += band[(k + m - half) % m] * weight;
                    norm[p] += weight * weight;
                }
            }
            output += w.ratio;
        }
        input += w.ratio;
    }
    assert_eq!(output, OUTPUT);
    for i in 0..=N / 2 {
        spectrum[i] /= norm[i];
        if i > 0 && i < N / 2 {
            spectrum[N - i] = spectrum[i].conj()
        }
    }
    fft.plan_fft_inverse(N).process(&mut spectrum);
    spectrum.into_iter().map(|v| v.re / N as f32).collect()
}

impl Net {
    pub fn gabor(&mut self, pcm: &[f32]) -> Result<Vec<f32>> {
        let mut fft = FftPlanner::new();
        let windows = layout();
        let x = analysis(pcm, &windows, &mut fft);
        let mut start = 0;
        let mut bands = Vec::with_capacity(B * T * D);
        for b in 0..B {
            self.check()?;
            let scale = self.get(&format!("band_split.{b}.0.gamma"));
            let end = start + scale.len();
            let mut values = x
                .chunks_exact(INPUT * 4)
                .flat_map(|row| row[start..end].iter().copied())
                .collect::<Vec<_>>();
            norm(&mut values, &scale, 0.);
            bands.extend(self.linear(&values, &format!("band_split.{b}.1")));
            start = end;
        }
        for i in 0..16 {
            self.block(&mut bands, T, &format!("layers.{i}.0.layers.0"))?;
            let mut frames = transpose(&bands, B, T);
            drop(bands);
            self.block(&mut frames, B, &format!("layers.{i}.1.layers.0"))?;
            bands = transpose(&frames, T, B);
        }
        norm(&mut bands, &self.get("final_norm.gamma"), 0.);
        let mut masks = vec![0.; T * 4 * OUTPUT];
        let mut out = 0;
        for (i, z) in bands.chunks_exact(T * D).enumerate() {
            self.check()?;
            let key = format!("mask_estimators.0.{i}.0");
            let mut h = self.linear(z, &format!("{key}.0"));
            h.iter_mut().for_each(|v| *v = v.tanh());
            let values = self.linear(&h, &format!("{key}.2"));
            let count = values.len() / (2 * T);
            for (t, row) in values.chunks_exact(count * 2).enumerate() {
                for j in 0..count {
                    masks[t * OUTPUT * 4 + out + j] = row[j] * sigmoid(row[j + count]);
                }
            }
            out += count;
        }
        Ok(synthesis(&x, &masks, &windows, &mut fft))
    }
}

#[test]
fn analysis_only_bins_do_not_shift_vocals() {
    let mut pcm = vec![0.; N * 2];
    pcm[7] = 1.;
    pcm[N - 1] = -0.4;
    pcm[N + 9215] = 0.5;
    let windows = layout();
    let mut fft = FftPlanner::new();
    let x = analysis(&pcm, &windows, &mut fft);
    let mask = (0..T * OUTPUT * 4)
        .map(|i| if i % 2 == 0 { 1. } else { 0. })
        .collect::<Vec<_>>();
    let y = synthesis(&x, &mask, &windows, &mut fft);
    for i in 0..N {
        assert!((y[i] - (pcm[i] + pcm[i + N]) * 0.5).abs() < 0.0001)
    }
}
