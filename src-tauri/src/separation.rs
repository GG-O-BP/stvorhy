//! One native session per import. Each IPC request carries one stereo window.
//! No path, model bytes or shader from the WebView is accepted.
use std::sync::{
    Arc, Mutex,
    atomic::{AtomicBool, Ordering},
};
use stvorhy_separation::{Model, Separator};
use tauri::{
    AppHandle,
    ipc::{InvokeBody, Request, Response},
};

struct Job {
    id: String,
    cancel: Arc<AtomicBool>,
    session: Mutex<Option<Separator>>,
    model: Model,
}
static ACTIVE: Mutex<Option<Arc<Job>>> = Mutex::new(None);

// The previous document can no longer issue close after a WebView reload.
pub fn cancel_on_navigation() {
    if let Ok(mut active) = ACTIVE.lock()
        && let Some(job) = active.take()
    {
        job.cancel.store(true, Ordering::Relaxed);
    }
}

fn weights(app: &AppHandle, job: &Job) -> Result<Vec<u8>, String> {
    let name = match job.model {
        Model::Neri => "neri",
        Model::Gabor => "gabor",
    };
    #[cfg(debug_assertions)]
    {
        let local = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("weights")
            .join(name)
            .join(format!("{name}.bin"));
        if local.exists() {
            return std::fs::read(local).map_err(|e| e.to_string());
        }
    }
    let mut bytes = Vec::with_capacity(job.model.bytes());
    for i in 0..job.model.bytes().div_ceil(16 * 1024 * 1024) {
        if job.cancel.load(Ordering::Relaxed) {
            return Err("cancelled".into());
        }
        let part = app
            .asset_resolver()
            .get(format!("separation/{name}.{i}.bin"))
            .ok_or("Missing separation model")?;
        bytes.extend_from_slice(&part.bytes);
    }
    Ok(bytes)
}

#[tauri::command]
pub async fn separate_vocals(app: AppHandle, request: Request<'_>) -> Result<Response, String> {
    let header = |name: &str| {
        request
            .headers()
            .get(name)
            .and_then(|v| v.to_str().ok())
            .unwrap_or_default()
            .to_owned()
    };
    let id = header("x-stvorhy-job");
    if id.len() != 36 {
        return Err("job".into());
    }
    let op = header("x-stvorhy-model");
    let job = {
        let mut active = ACTIVE.lock().map_err(|_| "session")?;
        if op == "close" {
            if active.as_ref().is_some_and(|job| job.id == id) {
                let job = active.take().unwrap();
                job.cancel.store(true, Ordering::Relaxed);
            }
            return Ok(Response::new(Vec::new()));
        }
        if op == "neri" || op == "gabor" {
            if active.is_some() {
                return Err("busy".into());
            }
            *active = Some(Arc::new(Job {
                id,
                cancel: Arc::default(),
                session: Mutex::new(None),
                model: if op == "gabor" {
                    Model::Gabor
                } else {
                    Model::Neri
                },
            }));
            return Ok(Response::new(Vec::new()));
        }
        active
            .as_ref()
            .filter(|j| op == "run" && j.id == id)
            .cloned()
            .ok_or("job")?
    };
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("PCM".into());
    };
    if bytes.len() != job.model.samples() * 8 {
        return Err("size".into());
    }
    let samples: Vec<f32> = bytes
        .chunks_exact(4)
        .map(|b| f32::from_le_bytes(b.try_into().unwrap()))
        .collect();
    tauri::async_runtime::spawn_blocking(move || -> Result<Response, String> {
        let mut guard = job.session.try_lock().map_err(|_| "busy")?;
        if guard.is_none() {
            let threads = std::thread::available_parallelism()
                .map_or(4, |n| n.get().saturating_sub(1))
                .clamp(1, 8);
            *guard = Some(Separator::new(
                job.model,
                weights(&app, &job)?,
                threads,
                true,
                job.cancel.clone(),
            )?);
        }
        let guide = guard.as_mut().unwrap().run(&samples)?;
        Ok(Response::new(
            guide
                .into_iter()
                .flat_map(f32::to_le_bytes)
                .collect::<Vec<_>>(),
        ))
    })
    .await
    .map_err(|e| e.to_string())?
}
