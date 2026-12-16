#[cfg(target_os = "linux")]
mod keyboard;
#[cfg(target_os = "linux")]
mod peer;
#[cfg(desktop)]
use tauri::webview::{PermissionKind, PermissionResponse};
use tauri::{
    Manager,
    ipc::{Channel, JavaScriptChannelId},
};

#[tauri::command]
async fn youtube_audio(
    webview: tauri::Webview,
    id: String,
    progress: Option<JavaScriptChannelId>,
    title: Channel<String>,
) -> Result<tauri::ipc::Response, String> {
    if id.len() != 11
        || !id
            .bytes()
            .all(|x| x.is_ascii_alphanumeric() || b"-_".contains(&x))
    {
        return Err("YouTube 주소를 확인하세요.".into());
    }
    let app = webview.app_handle().clone();
    let progress = progress.map(|channel| channel.channel_on(webview));
    let (audio, name) = tauri::async_runtime::spawn_blocking(move || download(app, id, progress))
        .await
        .map_err(|e| e.to_string())??;
    // Keep the large audio response binary. Send even a missing title so
    // the caller can use its fallback regardless of IPC delivery order.
    title.send(name).map_err(|e| e.to_string())?;
    Ok(tauri::ipc::Response::new(audio))
}
#[cfg(desktop)]
fn download(
    _app: tauri::AppHandle,
    id: String,
    _progress: Option<Channel>,
) -> Result<(Vec<u8>, String), String> {
    let mut command = if let Some(exe) = std::env::var_os("YT_DLP") {
        std::process::Command::new(exe)
    } else {
        // The guide and backing may both be the first download after an update.
        static INSTALL: std::sync::Mutex<()> = std::sync::Mutex::new(());
        let _guard = INSTALL.lock().unwrap_or_else(|e| e.into_inner());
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
            "--no-simulate",
            "--print",
            "STVORHY_TITLE=%(title)j",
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
    // With -o -, yt-dlp sends --print to stderr, alongside warnings.
    let title = String::from_utf8_lossy(&output.stderr)
        .lines()
        .find_map(|line| serde_json::from_str::<String>(line.strip_prefix("STVORHY_TITLE=")?).ok())
        .unwrap_or_default();
    Ok((output.stdout, title))
}
#[cfg(target_os = "android")]
fn download(
    app: tauri::AppHandle,
    id: String,
    progress: Option<Channel>,
) -> Result<(Vec<u8>, String), String> {
    let token = progress
        .as_ref()
        .map_or_else(|| id.clone(), |channel| channel.id().to_string());
    let plugin = app.state::<tauri::plugin::PluginHandle<tauri::Wry>>();
    plugin
        .run_mobile_plugin::<serde_json::Value>(
            "audio",
            serde_json::json!({"id": id, "token": token, "progress": progress}),
        )
        .map_err(|e| e.to_string())?;
    let path = app
        .path()
        .app_cache_dir()
        .map_err(|e| e.to_string())?
        .join(format!("yt-{token}"));
    let data = std::fs::read(path.join("track"));
    let title = std::fs::read_to_string(path.join("title")).unwrap_or_default();
    let _ = std::fs::remove_dir_all(path);
    data.map(|bytes| (bytes, title)).map_err(|e| e.to_string())
}
#[cfg(target_os = "ios")]
fn download(
    _: tauri::AppHandle,
    _: String,
    _: Option<Channel>,
) -> Result<(Vec<u8>, String), String> {
    Err("YouTube는 웹 버전에서 열어 주세요.".into())
}

#[tauri::command]
async fn cancel_youtube(app: tauri::AppHandle, token: u32) -> Result<(), String> {
    #[cfg(target_os = "android")]
    app.state::<tauri::plugin::PluginHandle<tauri::Wry>>()
        .run_mobile_plugin_async::<serde_json::Value>(
            "cancel",
            serde_json::json!({ "token": token.to_string() }),
        )
        .await
        .map_err(|e| e.to_string())?;
    #[cfg(not(target_os = "android"))]
    let _ = (app, token);
    Ok(())
}

#[cfg(target_os = "android")]
struct Processing(tauri::plugin::PluginHandle<tauri::Wry>);

#[cfg(target_os = "android")]
#[tauri::command]
async fn android_processing(
    webview: tauri::Webview,
    plugin: tauri::State<'_, Processing>,
    action: String,
    token: String,
    status: Option<serde_json::Value>,
    events: Option<JavaScriptChannelId>,
) -> Result<serde_json::Value, String> {
    if !matches!(
        action.as_str(),
        "begin" | "update" | "finish" | "notifications"
    ) {
        return Err("지원하지 않는 작업 명령입니다.".into());
    }
    let mut args = status.unwrap_or_else(|| serde_json::json!({}));
    let fields = args.as_object_mut().ok_or("작업 상태를 확인하세요.")?;
    fields.insert("token".into(), token.into());
    if action == "begin" {
        let events: Channel = events.ok_or("작업 채널이 없습니다.")?.channel_on(webview);
        fields.insert("events".into(), serde_json::json!(events));
    }
    plugin
        .0
        .run_mobile_plugin_async(&action, args)
        .await
        .map_err(|e| e.to_string())
}

#[cfg(target_os = "android")]
struct Microphone(tauri::plugin::PluginHandle<tauri::Wry>);

#[cfg(target_os = "android")]
#[tauri::command]
async fn android_microphone(
    webview: tauri::Webview,
    mic: tauri::State<'_, Microphone>,
    action: String,
    device: Option<String>,
    packets: Option<JavaScriptChannelId>,
    token: Option<u32>,
) -> Result<serde_json::Value, String> {
    let args = match action.as_str() {
        "devices" => serde_json::json!({}),
        "start" | "watch" => {
            let packets: Channel = packets
                .ok_or("마이크 입력 채널이 없습니다.")?
                .channel_on(webview);
            serde_json::json!({ "device": device, "packets": packets })
        }
        "stop" => serde_json::json!({ "token": token }),
        _ => return Err("지원하지 않는 마이크 명령입니다.".into()),
    };
    mic.0
        .run_mobile_plugin_async(&action, args)
        .await
        .map_err(|e| e.to_string())
}

#[cfg(target_os = "android")]
struct AndroidKeyboard(tauri::plugin::PluginHandle<tauri::Wry>);

#[cfg(target_os = "android")]
#[tauri::command]
async fn android_keyboard(
    webview: tauri::Webview,
    keyboard: tauri::State<'_, AndroidKeyboard>,
    events: Option<JavaScriptChannelId>,
    token: Option<u32>,
) -> Result<serde_json::Value, String> {
    let (command, args) = match (events, token) {
        (Some(id), None) => {
            let channel: Channel = id.channel_on(webview);
            ("start", serde_json::json!({ "events": channel }))
        }
        (None, Some(id)) => ("stop", serde_json::json!({ "token": id })),
        _ => return Err("MIDI 연결 상태를 확인하세요.".into()),
    };
    keyboard
        .0
        .run_mobile_plugin_async(command, args)
        .await
        .map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init());
    #[cfg(target_os = "linux")]
    let builder = builder
        .manage(keyboard::Keyboard::default())
        .manage(peer::Connections::default())
        .on_page_load(|view, event| {
            if matches!(event.event(), tauri::webview::PageLoadEvent::Started) {
                view.state::<keyboard::Keyboard>().stop(None);
                view.state::<peer::Connections>().clear();
            }
        });
    // Wry Android handles OS permissions itself. Reading WebView.url()
    // synchronously inside its Java permission callback deadlocks the UI thread.
    #[cfg(desktop)]
    let builder = builder.on_permission_request(|view, kind| {
        if matches!(kind, PermissionKind::Microphone | PermissionKind::Camera) {
            let local = view.url().is_ok_and(|url| {
                matches!(
                    (url.scheme(), url.host_str()),
                    ("tauri", Some("localhost")) | ("https", Some("tauri.localhost"))
                ) || (cfg!(debug_assertions)
                    && url.scheme() == "http"
                    && url.host_str() == Some("127.0.0.1")
                    && url.port() == Some(1420))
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
    #[cfg(target_os = "android")]
    let builder = builder.plugin(
        tauri::plugin::Builder::<tauri::Wry>::new("processing")
            .setup(|app, api| {
                app.manage(Processing(api.register_android_plugin(
                    "com.ggobp.stvorhy",
                    "ProcessingPlugin",
                )?));
                Ok(())
            })
            .build(),
    );
    #[cfg(target_os = "android")]
    let builder = builder.plugin(
        tauri::plugin::Builder::<tauri::Wry>::new("microphone")
            .setup(|app, api| {
                app.manage(Microphone(api.register_android_plugin(
                    "com.ggobp.stvorhy",
                    "MicrophonePlugin",
                )?));
                Ok(())
            })
            .build(),
    );
    #[cfg(target_os = "android")]
    let builder = builder.plugin(
        tauri::plugin::Builder::<tauri::Wry>::new("keyboard")
            .setup(|app, api| {
                app.manage(AndroidKeyboard(
                    api.register_android_plugin("com.ggobp.stvorhy", "KeyboardPlugin")?,
                ));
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
        .invoke_handler(tauri::generate_handler![
            #[cfg(target_os = "linux")]
            keyboard::keyboard_start,
            #[cfg(target_os = "linux")]
            keyboard::keyboard_stop,
            #[cfg(target_os = "linux")]
            peer::peer_open,
            #[cfg(target_os = "linux")]
            peer::peer_answer,
            #[cfg(target_os = "linux")]
            peer::peer_send,
            #[cfg(target_os = "linux")]
            peer::peer_close,
            youtube_audio,
            cancel_youtube,
            #[cfg(target_os = "android")]
            android_processing,
            #[cfg(target_os = "android")]
            android_microphone,
            #[cfg(target_os = "android")]
            android_keyboard
        ])
        .run(tauri::generate_context!())
        .expect("Stvorhy startup");
}
