use tauri::Manager;
#[cfg(desktop)]
use tauri::webview::{PermissionKind, PermissionResponse};

#[tauri::command]
async fn youtube_audio(app: tauri::AppHandle, id: String) -> Result<tauri::ipc::Response, String> {
    if id.len() != 11
        || !id
            .bytes()
            .all(|x| x.is_ascii_alphanumeric() || b"-_".contains(&x))
    {
        return Err("YouTube 주소를 확인하세요.".into());
    }
    tauri::async_runtime::spawn_blocking(move || download(app, id))
        .await
        .map_err(|e| e.to_string())?
        .map(tauri::ipc::Response::new)
}
#[cfg(desktop)]
fn download(_app: tauri::AppHandle, id: String) -> Result<Vec<u8>, String> {
    let mut command = if let Some(exe) = std::env::var_os("YT_DLP") {
        std::process::Command::new(exe)
    } else {
        let cache = _app.path().app_cache_dir().map_err(|e| e.to_string())?;
        std::fs::create_dir_all(&cache).map_err(|e| e.to_string())?;
        let path = cache.join("yt-dlp-2026.12.12.pyz");
        let zip = include_bytes!("../../vendor/yt-dlp");
        if !std::fs::read(&path).is_ok_and(|b| b == zip) {
            std::fs::write(&path, zip).map_err(|e| e.to_string())?;
        }
        let mut cmd = std::process::Command::new(if cfg!(windows) { "python" } else { "python3" });
        cmd.arg("-I").arg(path);
        cmd
    };
    let output = command
        .args([
            "--ignore-config",
            "--no-playlist",
            "--no-progress",
            "--no-cache-dir",
            "--max-filesize",
            "90M",
            "--js-runtimes",
            "node",
            "-f",
            "bestaudio[ext=webm]/bestaudio/best",
            "-o",
            "-",
            &format!("https://www.youtube.com/watch?v={id}"),
        ])
        .output()
        .map_err(|_| "Python 3 또는 YT_DLP 실행 경로를 확인하세요.")?;
    if !output.status.success() || output.stdout.is_empty() {
        return Err(
            "공개 영상인지 확인하세요. YouTube에서 접근을 제한한 경우 원본 파일을 사용하세요."
                .into(),
        );
    }
    Ok(output.stdout)
}
#[cfg(target_os = "android")]
fn download(app: tauri::AppHandle, id: String) -> Result<Vec<u8>, String> {
    let plugin = app.state::<tauri::plugin::PluginHandle<tauri::Wry>>();
    plugin
        .run_mobile_plugin::<serde_json::Value>("audio", serde_json::json!({"id":id}))
        .map_err(|e| e.to_string())?;
    let path = app
        .path()
        .app_cache_dir()
        .map_err(|e| e.to_string())?
        .join(format!("yt-{id}"));
    let data = std::fs::read(path.join("track"));
    let _ = std::fs::remove_dir_all(path);
    data.map_err(|e| e.to_string())
}
#[cfg(target_os = "ios")]
fn download(_: tauri::AppHandle, _: String) -> Result<Vec<u8>, String> {
    Err("YouTube는 웹 버전에서 열어 주세요.".into())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init());
    // Wry Android handles OS permissions itself. Reading WebView.url()
    // synchronously inside its Java permission callback deadlocks the UI thread.
    #[cfg(desktop)]
    let builder = builder.on_permission_request(|view, kind| {
        if matches!(kind, PermissionKind::Microphone) {
            let local = view.url().is_ok_and(|url| {
                matches!(
                    url.host_str(),
                    Some("localhost" | "tauri.localhost" | "127.0.0.1")
                )
            });
            if local {
                return PermissionResponse::Allow;
            }
            return PermissionResponse::Deny;
        }
        PermissionResponse::Default
    });
    #[cfg(target_os = "android")]
    let builder = builder.plugin(
        tauri::plugin::Builder::<tauri::Wry>::new("video")
            .setup(|app, api| {
                app.manage(api.register_android_plugin("com.ggobp.stvorhy", "VideoPlugin")?);
                Ok(())
            })
            .build(),
    );
    builder
        .setup(|_app| {
            #[cfg(target_os = "linux")]
            if let Some(view) = _app.get_webview_window("main") {
                use webkit2gtk::{SettingsExt, WebViewExt};
                view.with_webview(|w| {
                    if let Some(s) = w.inner().settings() {
                        s.set_enable_media_stream(true);
                    }
                })?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![youtube_audio])
        .run(tauri::generate_context!())
        .expect("Stvorhy startup");
}
