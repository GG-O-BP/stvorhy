// Desktop model packs are optional, fixed local installations. No audio
// paths, model paths or commands are accepted from the WebView.
use std::{
    collections::HashMap,
    process::Stdio,
    sync::{LazyLock, Mutex},
};
use tauri::ipc::{InvokeBody, Request, Response};
use tokio::{io::AsyncWriteExt, process::Command, sync::oneshot};

static RUNS: LazyLock<Mutex<HashMap<String, oneshot::Sender<()>>>> =
    LazyLock::new(Default::default);

#[tauri::command]
pub async fn desktop_engine(request: Request<'_>) -> Result<Response, String> {
    let header = |key: &str| {
        request
            .headers()
            .get(key)
            .and_then(|h| h.to_str().ok())
            .unwrap_or("")
            .to_owned()
    };
    let name = header("x-stvorhy-model");
    let id = header("x-stvorhy-job");
    if id.len() != 36 {
        return Err("job".into());
    }
    if name == "cancel" {
        if let Some(sender) = RUNS.lock().unwrap().remove(&id) {
            let _ = sender.send(());
        }
        return Ok(Response::new(Vec::new()));
    }
    let env = match name.as_str() {
        "list" | "sub" | "md" => "py",
        "qwen" | "qwen17" => "qpy",
        "kara" => "kara",
        "stars" => "starsenv",
        _ => return Err("model".into()),
    };
    let Some(root) = std::env::var_os("STVORHY_ENGINES") else {
        return Ok(Response::new(b"[]".to_vec()));
    };
    let input = match request.body() {
        InvokeBody::Raw(data) if data.len() <= 512 * 1024 * 1024 => data,
        _ => return Err("PCM".into()),
    };
    let (tx, rx) = oneshot::channel();
    RUNS.lock().unwrap().insert(id.clone(), tx);
    let run = async {
        let mut child = Command::new(std::path::PathBuf::from(root).join(env).join("bin/python"))
            .args([
                "-I",
                "-c",
                include_str!("../../tools/local-engine.py"),
                &name,
            ])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .kill_on_drop(true)
            .spawn()
            .map_err(|e| e.to_string())?;
        let mut stdin = child.stdin.take().ok_or("stdin")?;
        stdin.write_all(input).await.map_err(|e| e.to_string())?;
        drop(stdin);
        let out = child.wait_with_output().await.map_err(|e| e.to_string())?;
        if out.status.success() {
            Ok(Response::new(out.stdout))
        } else {
            Err("engine".to_owned())
        }
    };
    let result = tokio::select! {r=run=>r,_=rx=>Err("cancelled".into())};
    RUNS.lock().unwrap().remove(&id);
    result
}
