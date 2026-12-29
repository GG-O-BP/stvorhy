//! Optional system Rubber Band R3 C API, using the same two-pass settings
//! and 4096-sample boundaries as the packaged Wasm implementation.
use super::Result;
use libloading::Library;
use std::{ffi::c_void, ptr::NonNull};

const BLOCK: usize = 4096;
type State = *mut c_void;
type Process = unsafe extern "C" fn(State, *const *const f32, u32, i32);
type Configure = unsafe extern "C" fn(State, u32);

pub struct Stretch {
    state: NonNull<c_void>,
    study: Process,
    process: Process,
    available: unsafe extern "C" fn(State) -> i32,
    retrieve: unsafe extern "C" fn(State, *const *mut f32, u32) -> u32,
    delete: unsafe extern "C" fn(State),
    total: u32,
    channels: usize,
    position: u32,
    studying: bool,
    _library: Library,
}
// SAFETY: each opaque state is exclusively owned by this job. Operations
// are serialized by its mutex and engine-internal threading is disabled.
unsafe impl Send for Stretch {}
impl Drop for Stretch {
    fn drop(&mut self) {
        unsafe { (self.delete)(self.state.as_ptr()) }
    }
}
impl Stretch {
    pub fn new(tempo: f64, key: f64, total: u32, paired: bool) -> Result<Self> {
        if !(0.5..=1.5).contains(&tempo)
            || !(0.0..=12.0).contains(&key.abs())
            || !(1..=44100 * 60 * 120).contains(&total)
        {
            return Err("stretch range".into());
        }
        // Resolve every symbol before creating a state so an older library
        // cannot leave a partially initialized engine behind.
        unsafe {
            let lib = Library::new("librubberband.so.2")?;
            let create = *lib
                .get::<unsafe extern "C" fn(u32, u32, i32, f64, f64) -> State>(b"rubberband_new")?;
            let version =
                *lib.get::<unsafe extern "C" fn(State) -> i32>(b"rubberband_get_engine_version")?;
            let duration = *lib.get::<Configure>(b"rubberband_set_expected_input_duration")?;
            let maximum = *lib.get::<Configure>(b"rubberband_set_max_process_size")?;
            let channels = if paired { 2 } else { 1 };
            let s = Self {
                study: *lib.get(b"rubberband_study")?,
                process: *lib.get(b"rubberband_process")?,
                available: *lib.get(b"rubberband_available")?,
                retrieve: *lib.get(b"rubberband_retrieve")?,
                delete: *lib.get(b"rubberband_delete")?,
                total,
                channels,
                position: 0,
                studying: true,
                state: NonNull::new(create(
                    44100,
                    channels as u32,
                    0x23010000,
                    1. / tempo,
                    2f64.powf(key / 12.),
                ))
                .ok_or("Rubber Band")?,
                _library: lib,
            };
            if version(s.state.as_ptr()) != 3 {
                return Err("R3".into());
            }
            duration(s.state.as_ptr(), total);
            maximum(s.state.as_ptr(), BLOCK as u32);
            Ok(s)
        }
    }

    pub fn block(&mut self, data: &[u8], study: bool, last: bool) -> Result<Vec<u8>> {
        let stride = 4 * self.channels;
        if study != self.studying
            || data.is_empty()
            || data.len() > stride * 64 * BLOCK
            || !data.len().is_multiple_of(stride)
            || (!last && !data.len().is_multiple_of(stride * BLOCK))
        {
            return Err("stretch block".into());
        }
        let frames = data.len() / stride;
        self.position += frames as u32;
        if self.position > self.total || last != (self.position == self.total) {
            return Err("stretch position".into());
        }
        let pcm = bytemuck::pod_collect_to_vec::<u8, f32>(data);
        if !pcm.iter().all(|x| x.is_finite()) {
            return Err("PCM".into());
        }
        let mut out = Vec::new();
        let mut side = Vec::new();
        let mut buf = [0f32; BLOCK];
        let mut tail = [0f32; BLOCK];
        let outputs = [buf.as_mut_ptr(), tail.as_mut_ptr()];
        let state = self.state.as_ptr();
        let run = if study { self.study } else { self.process };
        let (guide, reverb) = pcm.split_at(frames);
        for (i, part) in guide.chunks(BLOCK).enumerate() {
            // Planar input and output. One R3 state advances both channels.
            // For two channels, split_at above guarantees equal frame counts.
            let mut inputs = [part.as_ptr(); 2];
            if self.channels == 2 {
                inputs[1] = reverb[i * BLOCK..].as_ptr();
            }
            unsafe {
                run(
                    state,
                    inputs.as_ptr(),
                    part.len() as u32,
                    i32::from(last && i * BLOCK + part.len() == frames),
                );
                while !study {
                    let count = (self.available)(state);
                    if count <= 0 {
                        break;
                    }
                    let n =
                        (self.retrieve)(state, outputs.as_ptr(), (count as u32).min(BLOCK as u32))
                            as usize;
                    if !(1..=BLOCK).contains(&n) || out.len() > 4 * 1024 * 1024 {
                        return Err("stretch output".into());
                    }
                    out.extend_from_slice(bytemuck::cast_slice(&buf[..n]));
                    if self.channels == 2 {
                        side.extend_from_slice(&tail[..n]);
                    }
                }
            }
        }
        if study && last {
            self.position = 0;
            self.studying = false
        }
        out.extend_from_slice(bytemuck::cast_slice(&side));
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "requires system Rubber Band R3"]
    fn offline_two_pass() {
        let mut engine = Stretch::new(0.8, 2.0, 44100, false).unwrap();
        let signal: Vec<f32> = (0..44100)
            .map(|i| 0.25 * (i as f32 * 0.06269).sin())
            .collect();
        let pcm = bytemuck::cast_slice(&signal);
        assert!(engine.block(pcm, true, true).unwrap().is_empty());
        let output = engine.block(pcm, false, true).unwrap();
        assert!((output.len() / 4).abs_diff(55125) <= 1);
        assert!(
            bytemuck::pod_collect_to_vec::<u8, f32>(&output)
                .iter()
                .all(|x| x.is_finite())
        );
    }

    #[test]
    #[ignore = "requires system Rubber Band R3"]
    fn paired_guide() {
        let mut engine = Stretch::new(0.8, 3.0, 44100, true).unwrap();
        let signal: Vec<f32> = [220., 330.]
            .iter()
            .flat_map(|hz| {
                (0..44100)
                    .map(move |i| 0.25 * (i as f32 * std::f32::consts::TAU * hz / 44100.).sin())
            })
            .collect();
        let pcm = bytemuck::cast_slice(&signal);
        assert!(engine.block(pcm, true, true).unwrap().is_empty());
        let output = engine.block(pcm, false, true).unwrap();
        assert!((output.len() / 8).abs_diff(55125) <= 1);
        let samples = bytemuck::pod_collect_to_vec::<u8, f32>(&output);
        for (i, channel) in samples.chunks(samples.len() / 2).enumerate() {
            let crossings = channel[4400..48500]
                .windows(2)
                .filter(|p| p[0] <= 0. && p[1] > 0.)
                .count();
            assert!(crossings.abs_diff([262, 392][i]) < 3);
        }
    }
}
