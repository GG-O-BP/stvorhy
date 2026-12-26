// Neri Ultra v5, using the FP16 GGUF release. The four planes are L real,
// R real, L imaginary and R imaginary. Keep the full 768-frame context.
use super::{
    Net, Result,
    layers::{add, norm, sigmoid, transpose},
};
use rustfft::{FftPlanner, num_complex::Complex32 as C};

const T: usize = 768;
const F: usize = 1025;
const D: usize = 384;
const B: usize = 52;
const N: usize = 2048;
const HOP: usize = 441;
const L: usize = HOP * (T - 1);

fn analysis(pcm: &[f32], window: &[f32], gain: f32) -> Vec<f32> {
    let fft = FftPlanner::new().plan_fft_forward(N);
    let mut x = vec![0.; T * 4 * F];
    let mut frame = vec![C::default(); N];
    for (c, samples) in pcm.chunks_exact(L).enumerate() {
        for t in 0..T {
            for (j, v) in frame.iter_mut().enumerate() {
                let i = (j + t * HOP).abs_diff(N / 2);
                let i = if i >= L { 2 * (L - 1) - i } else { i };
                *v = C::new(samples[i] * gain * window[j], 0.);
            }
            fft.process(&mut frame);
            for f in 0..F - 1 {
                x[(t * 4 + c) * F + f] = frame[f].re;
                x[(t * 4 + c + 2) * F + f] = frame[f].im;
            }
        }
    }
    x
}

fn synthesis(x: &[f32], masks: &[f32], window: &[f32], gain: f32) -> Vec<f32> {
    let fft = FftPlanner::new().plan_fft_inverse(N);
    let mut frame = vec![C::default(); N];
    let mut samples = vec![0.; L + N];
    let mut norm = vec![0.; L + N];
    for t in 0..T {
        frame.fill(C::default());
        // Average the stereo estimates before the linear inverse transform.
        for c in 0..2 {
            for f in 0..F - 1 {
                let p = (t * 4 + c) * F + f;
                let m = (t / 2 * 4 + c) * F + f;
                frame[f] += C::new(x[p], x[p + 2 * F]) * C::new(masks[m], masks[m + 2 * F]);
            }
        }
        for j in 1..N / 2 {
            frame[N - j] = frame[j].conj()
        }
        fft.process(&mut frame);
        for k in 0..N {
            samples[t * HOP + k] += frame[k].re * window[k];
            norm[t * HOP + k] += window[k] * window[k];
        }
    }
    (N / 2..N / 2 + L)
        .map(|i| samples[i] / (2. * N as f32 * gain * norm[i]))
        .collect()
}

fn halve(x: &[f32], width: usize) -> Vec<f32> {
    x.chunks_exact(2 * width)
        .flat_map(|r| {
            r[..width]
                .iter()
                .zip(&r[width..])
                .map(|(a, b)| (a + b) * 0.5)
        })
        .collect()
}

impl Net {
    fn neri_pair(&mut self, x: &[f32], t: usize, kind: &str, i: usize) -> Result<Vec<f32>> {
        let mut h = transpose(x, t, B);
        self.block(&mut h, t, &format!("{kind}_t.{i}"))?;
        let mut h = transpose(&h, B, t);
        self.block(&mut h, B, &format!("{kind}_b.{i}"))?;
        Ok(h)
    }
    fn token(&mut self, x: &[f32], ranges: &[f32], i: usize) -> Vec<f32> {
        let (a, b) = (ranges[2 * i] as usize, ranges[2 * i + 1] as usize);
        let mut tokens = x
            .chunks_exact(F)
            .flat_map(|r| r[a..b].iter().copied())
            .collect::<Vec<_>>();
        norm(&mut tokens, &self.get(&format!("in.{i}.g")), 1e-12);
        self.linear(&tokens, &format!("in.{i}"))
    }

    pub fn neri(&mut self, pcm: &[f32]) -> Result<Vec<f32>> {
        let gain = 0.1
            / (pcm.iter().map(|x| (*x as f64).powi(2)).sum::<f64>() / pcm.len() as f64)
                .sqrt()
                .max(1e-3) as f32;
        let window = (0..N)
            .map(|i| 0.5 - 0.5 * (std::f32::consts::TAU * i as f32 / N as f32).cos())
            .collect::<Vec<_>>();
        let x = analysis(pcm, &window, gain);
        let ranges = self.get("ranges");
        let mut fine = Vec::new();
        let mut m2 = Vec::with_capacity(T / 2 * B * D);
        for first in (0..B).step_by(4) {
            let mut group = Vec::with_capacity(4 * T * D);
            for b in first..first + 4 {
                let i = if b < 44 { b } else { 44 + 2 * (b - 44) };
                let mut y = self.token(&x, &ranges, i);
                if b >= 44 {
                    let mut v = self.token(&x, &ranges, i + 1);
                    for (a, b) in y.iter_mut().zip(&mut v) {
                        (*a, *b) = ((*a + *b) * 0.5, (*a - *b) * 0.5)
                    }
                    fine.extend(halve(&v, D));
                }
                group.extend(y);
            }
            for i in 0..2 {
                self.block(&mut group, T, &format!("early.{i}"))?;
                let map = self.linear(&group, &format!("early_map.{i}"));
                add(&mut group, &map);
            }
            m2.extend(halve(&group, D));
        }
        let mut detail = transpose(&m2, B, T / 2);
        drop(m2);
        let mut coarse = halve(&detail, B * D);
        for (pair, row) in detail
            .chunks_exact_mut(2 * B * D)
            .zip(coarse.chunks_exact(B * D))
        {
            for (v, base) in pair.iter_mut().zip(row.iter().cycle()) {
                *v -= base
            }
        }
        for i in 0..2 {
            let mut h = self.neri_pair(&coarse, T / 4, "mid", i)?;
            add(&mut h, &self.linear(&coarse, &format!("coarse.{i}")));
            coarse = h;
        }
        let mut h = self.linear(&detail, "detail");
        drop(detail);
        for (pair, row) in h
            .chunks_exact_mut(2 * B * D)
            .zip(coarse.chunks_exact(B * D))
        {
            add(pair, row);
            add(&mut pair[B * D..], row);
        }
        drop(coarse);
        for i in 0..2 {
            h = self.neri_pair(&h, T / 2, "late", i)?
        }
        let bands = transpose(&h, T / 2, B);
        drop(h);
        let fine = self.linear(&fine, "detail");
        let inv = self.get("inv");
        let mut masks = vec![0.; T / 2 * 4 * F];
        for i in 0..60 {
            self.check()?;
            let b = if i < 44 { i } else { 44 + (i - 44) / 2 };
            let len = T / 2 * D;
            let mut y = bands[b * len..(b + 1) * len].to_vec();
            if i >= 44 {
                let start = (b - 44) * len;
                for (v, delta) in y.iter_mut().zip(&fine[start..start + len]) {
                    *v += if i % 2 == 0 { *delta } else { -delta }
                }
            }
            for j in 0..4 {
                y = self.linear(&y, &format!("mask.{i}.{j}"));
                if j == 0 || j == 2 {
                    y.iter_mut().for_each(|v| *v = v.tanh())
                }
            }
            let start = ranges[2 * i] as usize;
            let len = ranges[2 * i + 1] as usize - start;
            for (t, row) in y.chunks_exact(8 * len).enumerate() {
                for j in 0..4 * len {
                    let f = start + j % len;
                    masks[(4 * t + j / len) * F + f] += row[j] * sigmoid(row[j + 4 * len]) * inv[f];
                }
            }
        }
        Ok(synthesis(&x, &masks, &window, gain))
    }
}

#[test]
fn reflected_stft_and_identity_mask_preserve_stereo_mean() {
    let mut x = vec![0.; 2 * L];
    x[0] = 0.4;
    x[L + 451] = 0.2;
    x[L - 1] = -0.3;
    let w = (0..N)
        .map(|i| 0.5 - 0.5 * (std::f32::consts::TAU * i as f32 / N as f32).cos())
        .collect::<Vec<_>>();
    let z = analysis(&x, &w, 2.);
    let mut m = vec![0.; T / 2 * 4 * F];
    for row in m.chunks_exact_mut(4 * F) {
        row[..2 * F].fill(1.)
    }
    let y = synthesis(&z, &m, &w, 2.);
    for i in 0..L {
        assert!((y[i] - (x[i] + x[i + L]) * 0.5).abs() < 0.0003)
    }
}
