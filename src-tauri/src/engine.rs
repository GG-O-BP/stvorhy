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

// The model is much larger than one window. Only return an idle worker to
// the cache after reading a complete reply. Cancellation drops the child.
#[cfg(target_os = "linux")]
async fn tract(root: &std::path::Path, input: &[u8]) -> Result<Response, String> {
    use tokio::{io::AsyncReadExt, process::Child, sync::Mutex};
    static TRACT: Mutex<Option<Child>> = Mutex::const_new(None);
    if input.len() != 17640 * 4 {
        return Err("PCM".into());
    }
    let mut cache = TRACT.try_lock().map_err(|_| "busy")?;
    let mut child = if cache
        .as_mut()
        .is_some_and(|worker| matches!(worker.try_wait(), Ok(None)))
    {
        cache.take().unwrap()
    } else {
        Command::new(root.join("tract/bin/python"))
            .args(["-I", "-c", include_str!("../../tools/tract.py")])
            .arg(root.join("weights/tract"))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .kill_on_drop(true)
            .spawn()
            .map_err(|e| e.to_string())?
    };
    let mut points = vec![0; 248 * 4];
    child
        .stdin
        .as_mut()
        .unwrap()
        .write_all(input)
        .await
        .map_err(|e| e.to_string())?;
    child
        .stdout
        .as_mut()
        .unwrap()
        .read_exact(&mut points)
        .await
        .map_err(|e| e.to_string())?;
    *cache = Some(child);
    Ok(Response::new(points))
}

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
        "fission" => "fission",
        "qwen" | "qwen17" => "qpy",
        "kara" => "kara",
        "stars" => "starsenv",
        #[cfg(target_os = "linux")]
        "tract" => "tract",
        _ => return Err("model".into()),
    };
    let Some(root) = std::env::var_os("STVORHY_ENGINES") else {
        if name == "fission" {
            return Err("STVORHY_ENGINES".into());
        }
        return Ok(Response::new(b"[]".to_vec()));
    };
    let input = match request.body() {
        InvokeBody::Raw(data) if data.len() <= 512 * 1024 * 1024 => data,
        _ => return Err("PCM".into()),
    };
    let (tx, rx) = oneshot::channel();
    RUNS.lock().unwrap().insert(id.clone(), tx);
    let run = async {
        #[cfg(target_os = "linux")]
        if name == "tract" {
            return tokio::time::timeout(
                std::time::Duration::from_secs(30),
                tract(std::path::Path::new(&root), input),
            )
            .await
            .map_err(|_| "timeout".to_string())?;
        }
        let (script, action) = if name == "fission" {
            (include_str!("../../tools/fission.py"), "local")
        } else {
            (include_str!("../../tools/local-engine.py"), name.as_str())
        };
        let python = if cfg!(windows) && name == "fission" {
            "Scripts/python.exe"
        } else {
            "bin/python"
        };
        for retry in [false, true] {
            let mut command = Command::new(std::path::Path::new(&root).join(env).join(python));
            if retry {
                command.env("STVORHY_CPU", "1");
            }
            let mut child = command
                .args(["-I", "-c", script, action])
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .kill_on_drop(true)
                .spawn()
                .map_err(|e| e.to_string())?;
            let mut stdin = child.stdin.take().ok_or("stdin")?;
            let write = stdin.write_all(input).await;
            drop(stdin);
            let out = child.wait_with_output().await.map_err(|e| e.to_string())?;
            if !retry && out.status.code() == Some(75) {
                continue;
            }
            write.map_err(|e| e.to_string())?;
            if out.status.success() {
                return Ok(Response::new(out.stdout));
            }
            break;
        }
        Err("engine".to_owned())
    };
    let result = tokio::select! {r=run=>r,_=rx=>Err("cancelled".into())};
    RUNS.lock().unwrap().remove(&id);
    result
}

#[cfg(all(test, target_os = "linux"))]
#[tokio::test]
#[ignore = "requires a local tract pack in STVORHY_ENGINES"]
async fn tract_windows() {
    use tauri::ipc::{InvokeResponseBody, IpcResponse};
    let root = std::path::PathBuf::from(std::env::var_os("STVORHY_ENGINES").unwrap());
    assert!(tract(&root, &[]).await.is_err());
    let mut previous = Vec::new();
    for hz in [160., 310.] {
        let pcm: Vec<_> = (0..17640)
            .flat_map(|i| {
                let phase = i as f32 * std::f32::consts::TAU * hz / 44100.;
                (0.2 * phase.sin()).to_le_bytes()
            })
            .collect();
        let reply = tract(&root, &pcm).await.unwrap();
        let InvokeResponseBody::Raw(bytes) = reply.body().unwrap() else {
            panic!("expected binary contours");
        };
        assert_eq!(bytes.len(), 248 * 4);
        assert!(
            bytes
                .chunks_exact(4)
                .all(|bytes| { f32::from_le_bytes(bytes.try_into().unwrap()).abs() <= 16. })
        );
        assert_ne!(previous, bytes);
        previous = bytes;
    }
}
