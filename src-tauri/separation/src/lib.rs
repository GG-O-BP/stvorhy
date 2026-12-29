//! Local, fixed-checkpoint vocal inference. Input is planar stereo 44.1 kHz,
//! output is the mean of the two vocal channels, with no change in timing.
mod gpu;
mod layers;
mod neri;

use half::prelude::*;
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
};

pub const SAMPLES: usize = 338247;
pub const WEIGHT_BYTES: usize = 210351214;
const CHECKSUM: &str = "e059a8652c291a32d9cf7d8bbc7f97a504ef65eb1b50ad548ea5c9342a2b8634";

type Result<T> = std::result::Result<T, &'static str>;

struct Net {
    weights: Vec<u8>,
    index: HashMap<String, [usize; 4]>,
    devices: gpu::Devices,
    cancel: Arc<AtomicBool>,
}
pub struct Separator {
    net: Net,
    workers: rayon::ThreadPool,
}
impl Separator {
    pub fn new(
        weights: Vec<u8>,
        threads: usize,
        accelerate: bool,
        cancel: Arc<AtomicBool>,
    ) -> Result<Self> {
        let len = weights.len();
        if len != WEIGHT_BYTES || format!("{:x}", Sha256::digest(&weights)) != CHECKSUM {
            return Err("Invalid separation weights");
        }
        // All tensor offsets and dimensions below are from the signed-off
        // release directory, validated as one unit before using any offsets.
        let size = u32::from_le_bytes(weights[len - 4..].try_into().unwrap()) as usize;
        let index = serde_json::from_slice(&weights[len - 4 - size..len - 4])
            .map_err(|_| "Weight directory")?;
        let workers = rayon::ThreadPoolBuilder::new()
            .num_threads(threads.clamp(1, 12))
            .build()
            .map_err(|_| "Worker pool")?;
        Ok(Self {
            net: Net {
                weights,
                index,
                devices: workers.install(|| gpu::Devices::new(accelerate)),
                cancel,
            },
            workers,
        })
    }
    pub fn device(&self) -> &str {
        self.net.devices.name()
    }
    pub fn run(&mut self, pcm: &[f32]) -> Result<Vec<f32>> {
        let n = SAMPLES;
        if pcm.len() != 2 * n || !pcm.iter().all(|s| s.is_finite()) {
            return Err("Invalid PCM");
        }
        self.net.check()?;
        if pcm.iter().all(|s| *s == 0.) {
            return Ok(vec![0.; n]);
        }
        let y = self.workers.install(|| self.net.neri(pcm))?;
        self.net.check()?;
        if y.len() != n || !y.iter().all(|v| v.is_finite()) {
            return Err("Invalid vocal output");
        }
        Ok(y)
    }
}
impl Net {
    fn check(&self) -> Result<()> {
        if self.cancel.load(Ordering::Relaxed) {
            Err("Cancelled")
        } else {
            Ok(())
        }
    }
    // Keep only the current layer in FP32. No full-precision checkpoint
    // copy, and no permanent GPU allocation for an entire song.
    fn get(&self, key: &str) -> Vec<f32> {
        let [start, len, _, half] = self.index[key];
        let bytes = &self.weights[start..start + len];
        if half == 0 {
            return bytes
                .chunks_exact(4)
                .map(|b| f32::from_le_bytes(b.try_into().unwrap()))
                .collect();
        }
        let mut v = vec![0.; len / 2];
        let bits: &[u16] = bytemuck::cast_slice(bytes);
        bits.reinterpret_cast::<f16>().convert_to_f32_slice(&mut v);
        v
    }
}
