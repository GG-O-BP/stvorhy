use super::{Model, Net, Result};
use rayon::prelude::*;

pub fn add(x: &mut [f32], y: &[f32]) {
    for (a, b) in x.iter_mut().zip(y) {
        *a += *b
    }
}
pub fn sigmoid(x: f32) -> f32 {
    1. / (1. + (-x).exp())
}

pub fn norm(x: &mut [f32], g: &[f32], epsilon: f32) {
    x.par_chunks_exact_mut(g.len()).for_each(|row| {
        let square: f32 = row.iter().map(|v| v * v).sum();
        let scale = 1. / (square.max(1e-24) / row.len() as f32 + epsilon).sqrt();
        for (v, s) in row.iter_mut().zip(g) {
            *v = *v * scale * s
        }
    })
}
pub fn transpose(x: &[f32], rows: usize, cols: usize) -> Vec<f32> {
    let width = x.len() / (rows * cols);
    let mut result = vec![0.; x.len()];
    result
        .par_chunks_exact_mut(rows * width)
        .enumerate()
        .for_each(|(j, col)| {
            for (i, row) in col.chunks_exact_mut(width).enumerate() {
                let offset = (i * cols + j) * width;
                row.copy_from_slice(&x[offset..offset + width])
            }
        });
    result
}

// Row-major matrices. Transposed weights are already contiguous by output.
fn matmul(x: &[f32], w: &[f32], k: usize, y: &mut [f32], transpose: bool) {
    let (m, n) = (x.len() / k, w.len() / k);
    assert_eq!(m * n, y.len());
    let (rs, cs) = if transpose {
        (1, k as isize)
    } else {
        (n as isize, 1)
    };
    // SAFETY: the strided views each cover exactly the corresponding slice,
    // and no input aliases the exclusive output.
    unsafe {
        matrixmultiply::sgemm(
            m,
            k,
            n,
            1.,
            x.as_ptr(),
            k as isize,
            1,
            w.as_ptr(),
            rs,
            cs,
            0.,
            y.as_mut_ptr(),
            n as isize,
            1,
        )
    }
}

impl Net {
    pub fn linear(&mut self, x: &[f32], name: &str) -> Vec<f32> {
        let (weight, bias) = if self.model == Model::Neri {
            ("w", "b")
        } else {
            ("weight", "bias")
        };
        let key = format!("{name}.{weight}");
        let k = self.index[&key][2];
        let w = self.get(&key);
        let n = w.len() / k;
        let mut y = vec![0.; x.len() / k * n];
        // Tiny projections are faster on CPU. Limit staging buffers to 32 MiB
        // even for mobile GPUs with a small storage-buffer binding limit.
        let rows = 8 * 1024 * 1024 / k.max(n);
        for (a, b) in x.chunks(rows * k).zip(y.chunks_mut(rows * n)) {
            if k % 4 == 0
                && n % 4 == 0
                && b.len() * k >= 2_000_000
                && self.devices.linear(a, &w, k, b)
            {
                continue;
            }
            b.par_chunks_mut(n * 128).enumerate().for_each(|(i, p)| {
                let start = i * 128 * k;
                matmul(&a[start..start + p.len() / n * k], &w, k, p, true);
            });
        }
        let key = format!("{name}.{bias}");
        if self.index.contains_key(&key) {
            let bias = self.get(&key);
            for row in y.chunks_exact_mut(n) {
                add(row, &bias)
            }
        }
        y
    }

    // Blocks share a transformer layout. Neri stores its scaled queries in
    // split-half order, while Gaborformer stores unscaled interleaved pairs.
    pub fn block(&mut self, x: &mut [f32], t: usize, s: &str) -> Result<()> {
        let neri = self.model == Model::Neri;
        let d = if neri { 384 } else { 512 };
        let local = s.starts_with("early.");
        let pos = if neri {
            self.get(&format!("pos.{t}"))
        } else {
            (0..t).map(|i| i as f32).collect()
        };
        let freq = if neri {
            self.get(&format!("{s}.rope"))
        } else {
            vec![1.; 32]
        };
        let angles: Vec<_> = pos
            .iter()
            .flat_map(|p| {
                freq.iter().enumerate().map(move |(i, f)| {
                    let angle = p * 10000_f32.powf(-(i as f32) / 32.) / f;
                    (if t == 52 { angle * 0.5 } else { angle }).sin_cos()
                })
            })
            .collect();
        let (n1, n2, out, fa, fb) = if neri {
            ("n1", "n2", "out", "ffa", "ffb")
        } else {
            ("0.norm.gamma", "1.0.gamma", "0.to_out", "1.1", "1.4")
        };
        let eps = if neri { 1e-12 } else { 0. };
        let limit = if cfg!(target_os = "android") {
            2048
        } else {
            4096
        };
        for slab in x.chunks_mut((limit / t) * t * d) {
            self.check()?;
            let mut z = slab.to_vec();
            norm(&mut z, &self.get(&format!("{s}.{n1}")), eps);
            let (mut q, mut k, v) = if neri {
                (
                    self.linear(&z, &format!("{s}.q")),
                    self.linear(&z, &format!("{s}.k")),
                    self.linear(&z, &format!("{s}.v")),
                )
            } else {
                let a = self.linear(&z, &format!("{s}.0.to_qkv"));
                let split = |i| {
                    a.chunks_exact(3 * d)
                        .flat_map(|r| r[i * d..(i + 1) * d].iter().copied())
                        .collect()
                };
                (split(0), split(1), split(2))
            };
            let width = q.len() / (slab.len() / d);
            for values in [&mut q, &mut k] {
                values
                    .par_chunks_exact_mut(width)
                    .enumerate()
                    .for_each(|(j, row)| {
                        for head in row.chunks_exact_mut(64) {
                            for i in 0..32 {
                                let (a, b) = if neri {
                                    (i, i + 32)
                                } else {
                                    (i * 2, i * 2 + 1)
                                };
                                let (sin, cos) = angles[(j % t) * 32 + i];
                                (head[a], head[b]) =
                                    (head[a] * cos - head[b] * sin, head[a] * sin + head[b] * cos);
                            }
                        }
                    });
            }
            let mut y = attention(&q, &k, &v, width, t, local, if neri { 1. } else { 0.125 });
            if neri {
                let gates = self.linear(&z, &format!("{s}.gate"));
                for (head, g) in y.chunks_exact_mut(64).zip(gates) {
                    let scale = sigmoid(g);
                    head.iter_mut().for_each(|v| *v *= scale);
                }
            }
            add(slab, &self.linear(&y, &format!("{s}.{out}")));
            z.copy_from_slice(slab);
            norm(&mut z, &self.get(&format!("{s}.{n2}")), eps);
            let mut hidden = self.linear(&z, &format!("{s}.{fa}"));
            hidden.par_chunks_mut(8192).for_each(|row| {
                for v in row {
                    *v *= 0.5 * (1. + libm::erff(*v * std::f32::consts::FRAC_1_SQRT_2))
                }
            });
            add(slab, &self.linear(&hidden, &format!("{s}.{fb}")));
            if neri {
                norm(slab, &self.get(&format!("{s}.n3")), eps)
            }
        }
        Ok(())
    }
}

fn attention(
    q: &[f32],
    k: &[f32],
    v: &[f32],
    width: usize,
    t: usize,
    local: bool,
    scale: f32,
) -> Vec<f32> {
    let heads = width / 64;
    // A contiguous sequence for each head. Limit local attention to the
    // trained +/-32 frames, including at the ends of the signal.
    let mut out = vec![0.; q.len()];
    out.par_chunks_exact_mut(t * 64)
        .enumerate()
        .for_each(|(i, result)| {
            let start = i / heads * t * width + (i % heads) * 64;
            let gather = |a: &[f32]| {
                (0..t)
                    .flat_map(|j| {
                        let offset = start + j * width;
                        a[offset..offset + 64].iter().copied()
                    })
                    .collect::<Vec<f32>>()
            };
            let (q, k, v) = (gather(q), gather(k), gather(v));
            let step = if local { 64 } else { t };
            for begin in (0..t).step_by(step) {
                let end = begin + step;
                let lo = if local { begin.saturating_sub(32) } else { 0 };
                let hi = if local { (end + 32).min(t) } else { t };
                let mut scores = vec![0.; step * (hi - lo)];
                matmul(
                    &q[begin * 64..end * 64],
                    &k[lo * 64..hi * 64],
                    64,
                    &mut scores,
                    true,
                );
                for (j, row) in scores.chunks_exact_mut(hi - lo).enumerate() {
                    if local {
                        for (col, val) in row.iter_mut().enumerate() {
                            if (lo + col).abs_diff(begin + j) > 32 {
                                *val = f32::NEG_INFINITY
                            }
                        }
                    }
                    let max = row.iter().copied().fold(f32::NEG_INFINITY, f32::max);
                    let mut sum = 0.;
                    for s in row.iter_mut() {
                        *s = ((*s - max) * scale).exp();
                        sum += *s
                    }
                    for s in row {
                        *s /= sum
                    }
                }
                matmul(
                    &scores,
                    &v[lo * 64..hi * 64],
                    hi - lo,
                    &mut result[begin * 64..end * 64],
                    false,
                )
            }
        });
    let mut y = vec![0.; out.len()];
    for (i, slice) in out.chunks_exact(t * 64).enumerate() {
        for (j, head) in slice.chunks_exact(64).enumerate() {
            let offset = (i / heads * t + j) * width + (i % heads) * 64;
            y[offset..offset + 64].copy_from_slice(head);
        }
    }
    y
}
