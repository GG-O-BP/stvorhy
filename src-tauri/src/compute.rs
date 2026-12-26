//! Both the visible app and the Android processing service read the same
//! signed assets. Never accept a filename, library path or graph from JS.
use tauri::AppHandle;

fn execute(app: &AppHandle, scope: u64, serial: bool, bytes: &[u8]) -> Result<Vec<u8>, String> {
    stvorhy_compute::compute(scope, serial, bytes, |name| {
        #[cfg(debug_assertions)]
        {
            let dev = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../public/models")
                .join(format!("{name}.onnx"));
            if dev.exists() {
                return Ok(std::fs::read(dev)?);
            }
        }
        let assets = app.asset_resolver();
        // Tauri returns index.html for an absent asset. Never concatenate
        // this navigation fallback onto the final model part.
        // Unknown extensions (including .onnx) can also have an HTML
        // MIME type. Check the actual asset keys, not the reported type.
        let model = |path: String| {
            if assets
                .iter()
                .any(|(key, _)| key.trim_start_matches('/') == path)
            {
                assets.get(path)
            } else {
                None
            }
        };
        #[cfg(target_os = "android")]
        if let Some(first) = model(format!("models/{name}.0.onnx")) {
            let mut bytes = first.bytes;
            for index in 1..32 {
                let Some(part) = model(format!("models/{name}.{index}.onnx")) else {
                    break;
                };
                bytes.extend_from_slice(&part.bytes);
            }
            return Ok(bytes);
        }
        Ok(model(format!("models/{name}.onnx"))
            .ok_or("missing model")?
            .bytes)
    })
    .map_err(|e| e.to_string())
}

#[cfg(desktop)]
#[tauri::command]
pub async fn audio_compute(
    app: AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let tauri::ipc::InvokeBody::Raw(data) = request.body() else {
        return Err("binary request".into());
    };
    if data.len() > 32 * 1024 * 1024 {
        return Err("request size".into());
    }
    let bytes = data.clone();
    tauri::async_runtime::spawn_blocking(move || {
        execute(&app, 0, false, &bytes).map(tauri::ipc::Response::new)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(target_os = "android")]
pub static APP: std::sync::OnceLock<AppHandle> = std::sync::OnceLock::new();

#[cfg(target_os = "android")]
#[unsafe(no_mangle)]
pub extern "system" fn Java_com_ggobp_stvorhy_ComputeChannel_process(
    env: jni::JNIEnv<'_>,
    _: jni::objects::JObject<'_>,
    scope: jni::sys::jlong,
    serial: jni::sys::jboolean,
    input: jni::objects::JByteArray<'_>,
) -> jni::sys::jbyteArray {
    if input.is_null() {
        stvorhy_compute::clear(scope as u64);
        return std::ptr::null_mut();
    }
    let call = || {
        let data = env.convert_byte_array(input).ok()?;
        let bytes = execute(APP.get()?, scope as u64, serial != 0, &data).ok()?;
        Some(env.byte_array_from_slice(&bytes).ok()?.into_raw())
    };
    call().unwrap_or(std::ptr::null_mut())
}
