// Same bounded DPA and Zstd implementation as the WebAssembly decoder.
extern crate zstd_sys;
use super::Result;
use std::sync::Mutex;
const BLOCK: usize = 4 * 1024 * 1024;
static ACCESS: Mutex<()> = Mutex::new(());
unsafe extern "C" {
    fn stv_codec_input() -> *mut u8;
    fn stv_codec_output() -> *mut u8;
    fn pack_zstd(n: u32) -> u32;
    fn unpack_zstd(n: u32, size: u32) -> u32;
    fn pack_float(n: u32) -> u32;
    fn unpack_float(n: u32, size: u32) -> u32;
}

// SAFETY: the mutex serializes access to the fixed C workspaces. The C
// functions also check sizes, frame lengths and the compressed stream.
pub fn process(mode: &str, size: usize, bytes: &[u8]) -> Result<Vec<u8>> {
    let n = bytes.len();
    if n == 0 || n > BLOCK || size > BLOCK {
        return Err("block size".into());
    }
    let _lock = ACCESS.lock().map_err(|_| "codec")?;
    let set = |data: &[u8]| unsafe {
        std::ptr::copy_nonoverlapping(data.as_ptr(), stv_codec_input(), data.len())
    };
    let (encoding, len) = match mode {
        "pcm" | "pack" => {
            let mut use_dpa = false;
            if n >= 1024 && mode == "pcm" && n % 4 == 0 {
                let width = n.min(32768);
                let count = (n / width).min(3);
                let mut delta = 0i64;
                for i in 0..count {
                    let offset = (((2 * i + 1) * n / count - width) / 8) * 4;
                    set(&bytes[offset..offset + width]);
                    let bounded = |n: u32| if n == 0 { width as i64 } else { n as i64 };
                    unsafe {
                        delta +=
                            bounded(pack_float(width as u32)) - bounded(pack_zstd(width as u32))
                    };
                }
                use_dpa = delta < 0;
            }
            set(bytes);
            let len = unsafe {
                if use_dpa {
                    pack_float(n as u32)
                } else {
                    pack_zstd(n as u32)
                }
            } as usize;
            if len == 0 || len >= n || n < 64 {
                return Ok(vec![0]);
            }
            (if use_dpa { 2 } else { 1 }, len)
        }
        "dpa" | "zstd" if size > 0 => {
            set(bytes);
            let len = unsafe {
                if mode == "dpa" {
                    unpack_float(n as u32, size as u32)
                } else {
                    unpack_zstd(n as u32, size as u32)
                }
            } as usize;
            if len != size {
                return Err("decode".into());
            }
            (if mode == "dpa" { 2 } else { 1 }, len)
        }
        _ => return Err("encoding".into()),
    };
    let mut result = Vec::with_capacity(len + 1);
    result.push(encoding);
    result.extend_from_slice(unsafe { std::slice::from_raw_parts(stv_codec_output(), len) });
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn round_trip_and_broken_data() {
        for mode in ["pcm", "pack"] {
            let pcm: Vec<f32> = (0..40000).map(|i| ((i as f32) * 0.0027).sin()).collect();
            let bytes = bytemuck::cast_slice(&pcm);
            let encoded = process(mode, 0, bytes).unwrap();
            let codec = match encoded[0] {
                1 => "zstd",
                2 => "dpa",
                _ => panic!("raw"),
            };
            assert_eq!(
                &process(codec, bytes.len(), &encoded[1..]).unwrap()[1..],
                bytes
            );
            assert!(process(codec, bytes.len(), &encoded[1..30]).is_err());
            assert!(process(codec, BLOCK + 1, &encoded[1..]).is_err());
        }
    }
}
