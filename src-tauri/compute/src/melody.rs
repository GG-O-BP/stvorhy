//! Combined frequency and periodicity (CFP), matching src/audio/cfp.ts.
//! Use the exact 4000-point transform instead of convolution at 8192.
use super::Result;
use rayon::prelude::*;
use rustfft::{Fft, FftPlanner, num_complex::Complex64};
use std::{
    f64::consts::PI,
    sync::{Arc, LazyLock},
};

const N: usize = 4000;
const BLOCK: usize = 128;
const SIZE: usize = 360 * BLOCK;
type Filter = (usize, usize, f64);
fn mapping(period: bool) -> Vec<Filter> {
    let mut result = vec![];
    let note = |row: usize| 32.0 * 2.0f64.powf(row as f64 / 60.0);
    for row in 1..360 {
        let (low, mid, high) = (note(row - 1), note(row), note(row + 1));
        let first = (if period { 8000. / high } else { low / 2. }).round() as usize;
        let last = (if period { 8000. / low } else { high / 2. }).round() as usize;
        for j in first..=last {
            let hz = if period {
                8000. / j as f64
            } else {
                (j * 4000) as f64 / 1999.
            };
            let gain = if !period && first == last {
                1.
            } else if hz > low && hz < mid {
                (hz - low) / (mid - low)
            } else if hz > mid && hz < high {
                (high - hz) / (high - mid)
            } else {
                0.
            };
            if gain > 0. {
                result.push((row, j, gain))
            }
        }
    }
    result
}

static FFT: LazyLock<Arc<dyn Fft<f64>>> = LazyLock::new(|| FftPlanner::new().plan_fft_forward(N));
static SPECTRUM: LazyLock<Vec<Filter>> = LazyLock::new(|| mapping(false));
static CEPSTRUM: LazyLock<Vec<Filter>> = LazyLock::new(|| mapping(true));
static WINDOW: LazyLock<[f64; 768]> = LazyLock::new(|| {
    std::array::from_fn(|i| {
        let a = 2. * PI * i as f64 / 767.;
        0.35875 - 0.48829 * a.cos() + 0.14128 * (2. * a).cos() - 0.01168 * (3. * a).cos()
    })
});
static POOL: LazyLock<Option<rayon::ThreadPool>> = LazyLock::new(|| {
    rayon::ThreadPoolBuilder::new()
        .num_threads(std::thread::available_parallelism().map_or(1, |n| (n.get() / 2).clamp(1, 4)))
        .build()
        .ok()
});

fn block(samples: &[f32], first: usize, count: usize, output: &mut [f32]) {
    let fft = &*FFT;
    let mut scratch = vec![Complex64::default(); fft.get_inplace_scratch_len()];
    let mut x = vec![Complex64::default(); N];
    let scale = (N as f64).sqrt();
    for col in 0..count {
        let time = ((first + col) * 80) as isize;
        let range = (-383).max(1 - time)..383.min(samples.len() as isize - time);
        if range
            .clone()
            .all(|k| samples[(time + k - 1) as usize] == 0.)
        {
            continue;
        }
        let window = |k: isize| WINDOW[((382 + k + 768) % 768) as usize];
        let energy: f64 = range.clone().map(|k| window(k).powi(2)).sum();
        let norm = 1. / energy.sqrt();
        x.fill(Complex64::default());
        for k in range {
            x[(N as isize + k) as usize % N].re =
                samples[(time + k - 1) as usize] as f64 * window(k) * norm;
        }
        fft.process_with_scratch(&mut x, &mut scratch);
        for v in &mut x {
            *v = Complex64::new(v.norm_sqr().sqrt().powf(0.24), 0.)
        }
        let mut add = |row: usize, value: f64| {
            let slot = &mut output[row * BLOCK + col];
            *slot = (*slot as f64 + value) as f32;
        };
        for &(row, i, gain) in SPECTRUM.iter() {
            add(row, x[i].re * gain)
        }
        fft.process_with_scratch(&mut x, &mut scratch);
        for (i, v) in x.iter_mut().enumerate() {
            let value = if (4..N - 4).contains(&i) && v.re > 0. {
                (v.re / scale).powf(0.6)
            } else {
                0.
            };
            *v = Complex64::new(value, 0.);
        }
        for &(row, i, gain) in CEPSTRUM.iter() {
            add(row + 720, x[i].re * gain)
        }
        fft.process_with_scratch(&mut x, &mut scratch);
        for &(row, i, gain) in SPECTRUM.iter() {
            if i >= 16 && x[i].re > 0. {
                add(row + 360, x[i].re * gain / scale)
            }
        }
    }
}

pub fn features(data: &[u8], first: usize, count: usize, serial: bool) -> Result<Vec<u8>> {
    if first > 5
        || !(1..=512).contains(&count)
        || data.len() % 4 != 0
        || data.len() > 4 * (512 + 10) * 80
    {
        return Err("CFP range".into());
    }
    let pcm = bytemuck::pod_collect_to_vec::<u8, f32>(data);
    if pcm.len() <= (first + count - 1) * 80 {
        return Err("CFP samples".into());
    }
    let mut output = vec![0f32; 3 * SIZE * count.div_ceil(BLOCK)];
    let render = |(i, out): (usize, &mut [f32])| {
        block(&pcm, first + i * BLOCK, (count - i * BLOCK).min(BLOCK), out)
    };
    if !serial
        && count > BLOCK
        && let Some(pool) = &*POOL
    {
        pool.install(|| output.par_chunks_mut(3 * SIZE).enumerate().for_each(render));
    } else {
        output.chunks_mut(3 * SIZE).enumerate().for_each(render)
    }
    Ok(bytemuck::cast_slice(&output).to_vec())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exact_silence_and_partial_window() {
        let pcm = vec![0f32; 129 * 80];
        let silent = features(bytemuck::cast_slice(&pcm), 0, 129, false).unwrap();
        assert_eq!(silent.len(), 2 * 3 * SIZE * 4);
        assert!(silent.iter().all(|x| *x == 0));
        assert!(features(&[], 0, 128, false).is_err());
    }
}
