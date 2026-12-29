//! Offline compute for Tauri. Only built-in models may cross the native
//! inference boundary. Inputs and outputs are little-endian binary arrays.
mod codec;
mod inference;
mod melody;
#[cfg(target_os = "linux")]
mod rubber;

use serde::Deserialize;
use std::collections::HashMap;
use std::sync::{Arc, LazyLock, Mutex};

type Error = Box<dyn std::error::Error>;
type Result<T> = std::result::Result<T, Error>;
type Key = (u64, u32, String);
type Slot = Arc<Mutex<Option<Engine>>>;
static ACTIVE: LazyLock<Mutex<HashMap<Key, Slot>>> = LazyLock::new(Default::default);

enum Engine {
    Onnx(inference::Model),
    #[cfg(target_os = "linux")]
    Rubber(rubber::Stretch),
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
enum Request {
    Open {
        name: String,
        serial: bool,
    },
    Run {
        name: String,
        inputs: Vec<inference::Input>,
    },
    Release {
        name: String,
    },
    Close,
    Korean,
    Cfp {
        first: usize,
        count: usize,
        serial: bool,
    },
    Codec {
        mode: String,
        size: usize,
    },
    #[cfg(target_os = "linux")]
    Rubber {
        tempo: f64,
        key: f64,
        frames: u32,
        #[serde(default)]
        paired: bool,
    },
    #[cfg(target_os = "linux")]
    Process {
        study: bool,
        last: bool,
    },
}

pub fn clear(scope: u64) {
    if let Ok(mut map) = ACTIVE.lock() {
        map.retain(|(s, _, _), _| *s != scope);
    }
}

fn slot(key: &Key, create: bool) -> Result<Slot> {
    let mut map = ACTIVE.lock().map_err(|_| "sessions")?;
    if create {
        if map.len() >= 32 {
            return Err("session limit".into());
        }
        // Reserve before reading assets. A cancellation during loading drops
        // this slot even if the worker never gets the open response.
        map.insert(key.clone(), Default::default());
    }
    Ok(map.get(key).ok_or("closed")?.clone())
}

pub fn compute(
    scope: u64,
    limit: bool,
    bytes: &[u8],
    load: impl Fn(&str) -> Result<Vec<u8>>,
) -> Result<Vec<u8>> {
    if !(9..=32 * 1024 * 1024).contains(&bytes.len()) {
        return Err("packet size".into());
    }
    let worker = u32::from_le_bytes(bytes[..4].try_into()?);
    let len = u32::from_le_bytes(bytes[4..8].try_into()?) as usize;
    if len > 16384 || len > bytes.len() - 8 {
        return Err("header".into());
    }
    let data = &bytes[8 + len..];
    let key = |name| (scope, worker, name);
    match serde_json::from_slice(&bytes[8..8 + len])? {
        Request::Close => ACTIVE
            .lock()
            .map_err(|_| "sessions")?
            .retain(|(s, w, _), _| (*s, *w) != (scope, worker)),
        Request::Release { name } => {
            ACTIVE.lock().map_err(|_| "sessions")?.remove(&key(name));
        }
        Request::Open { name, serial } => {
            let id = key(name);
            let session = slot(&id, true)?;
            let model = inference::Model::open(&id.2, serial || limit, &load)?;
            let info = model.info()?;
            *session.lock().map_err(|_| "session")? = Some(Engine::Onnx(model));
            return Ok(info);
        }
        Request::Run { name, inputs } => {
            let id = key(name);
            let session = slot(&id, false)?;
            let mut lock = session.lock().map_err(|_| "session")?;
            if let Some(Engine::Onnx(model)) = lock.as_mut() {
                return model.run(&id.2, &inputs, data, &load);
            }
            return Err("model".into());
        }
        Request::Korean => {
            let decoder = slot(&key("ko-decoder".into()), false)?;
            let joiner = slot(&key("ko-joiner".into()), false)?;
            let mut decoder = decoder.lock().map_err(|_| "decoder")?;
            let mut joiner = joiner.lock().map_err(|_| "joiner")?;
            if let (Some(Engine::Onnx(d)), Some(Engine::Onnx(j))) =
                (decoder.as_mut(), joiner.as_mut())
            {
                return inference::korean(d, j, data);
            }
            return Err("Korean".into());
        }
        Request::Cfp {
            first,
            count,
            serial,
        } => return melody::features(data, first, count, serial || limit),
        Request::Codec { mode, size } => return codec::process(&mode, size, data),
        #[cfg(target_os = "linux")]
        Request::Rubber {
            tempo,
            key: semitones,
            frames,
            paired,
        } => {
            let session = slot(&key("rubber".into()), true)?;
            *session.lock().map_err(|_| "session")? = Some(Engine::Rubber(rubber::Stretch::new(
                tempo, semitones, frames, paired,
            )?));
        }
        #[cfg(target_os = "linux")]
        Request::Process { study, last } => {
            let session = slot(&key("rubber".into()), false)?;
            let mut lock = session.lock().map_err(|_| "session")?;
            if let Some(Engine::Rubber(engine)) = lock.as_mut() {
                return engine.block(data, study, last);
            }
            return Err("stretch".into());
        }
    }
    Ok(vec![1])
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn invalid_packets_and_unknown_assets() {
        let deny = |_: &str| -> Result<Vec<u8>> { panic!("unexpected asset read") };
        for data in [&[][..], &[1; 8], &[255; 40]] {
            assert!(compute(42, false, data, deny).is_err());
        }
        let header = br#"{"op":"open","name":"../private","serial":false}"#;
        let mut bytes = vec![0; 4];
        bytes.extend_from_slice(&(header.len() as u32).to_le_bytes());
        bytes.extend_from_slice(header);
        assert!(compute(42, false, &bytes, deny).is_err());
        clear(42);
    }
}
