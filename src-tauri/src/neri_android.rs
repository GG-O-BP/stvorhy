//! The bound :separation process owns a single session. No Rust pointer is
//! exposed to Java and no borrowed Java buffer survives the native call.
use jni::{
    JNIEnv,
    objects::{JByteBuffer, JObject},
    sys::{jboolean, jint},
};
use std::sync::{Arc, Mutex};
use stvorhy_separation::{Model, Separator};

static SESSION: Mutex<Option<Separator>> = Mutex::new(None);

#[unsafe(no_mangle)]
pub extern "system" fn Java_com_ggobp_stvorhy_SeparationService_loadNeri(
    env: JNIEnv<'_>,
    _: JObject<'_>,
    weights: JByteBuffer<'_>,
    threads: jint,
    gpu: jboolean,
) -> jboolean {
    let load = || -> Option<()> {
        let size = env.get_direct_buffer_capacity(&weights).ok()?;
        if size != Model::Neri.bytes() {
            return None;
        }
        let ptr = env.get_direct_buffer_address(&weights).ok()?;
        // SAFETY: the read-only mapping is held by this JNI reference for
        // this synchronous copy. The checkpoint hash is checked by Separator.
        let bytes = unsafe { std::slice::from_raw_parts(ptr, size) }.to_vec();
        let mut slot = SESSION.lock().ok()?;
        *slot = Some(
            Separator::new(
                Model::Neri,
                bytes,
                threads.clamp(1, 4) as usize,
                gpu != 0,
                Arc::default(),
            )
            .ok()?,
        );
        Some(())
    };
    load().is_some() as jboolean
}

#[unsafe(no_mangle)]
pub extern "system" fn Java_com_ggobp_stvorhy_SeparationService_runNeri(
    env: JNIEnv<'_>,
    _: JObject<'_>,
    audio: JByteBuffer<'_>,
) -> jboolean {
    let run = || -> Option<()> {
        let size = env.get_direct_buffer_capacity(&audio).ok()?;
        if size != Model::Neri.samples() * 8 {
            return None;
        }
        let ptr = env.get_direct_buffer_address(&audio).ok()?;
        // SAFETY: SeparationService owns the direct buffer on its dedicated
        // handler thread. No other thread can modify or release it here.
        let bytes = unsafe { std::slice::from_raw_parts_mut(ptr, size) };
        let pcm: Vec<f32> = bytes
            .chunks_exact(4)
            .map(|b| f32::from_le_bytes(b.try_into().unwrap()))
            .collect();
        let output = SESSION.lock().ok()?.as_mut()?.run(&pcm).ok()?;
        for (dest, sample) in bytes.chunks_exact_mut(4).zip(output) {
            dest.copy_from_slice(&sample.to_le_bytes())
        }
        Some(())
    };
    run().is_some() as jboolean
}
