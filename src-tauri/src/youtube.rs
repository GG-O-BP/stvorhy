use std::{
    collections::{HashMap, hash_map::Entry},
    io,
    process::Stdio,
    sync::{Arc, Mutex},
};
use tauri::{Manager, ipc::Channel};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, BufReader},
    process::Command,
    sync::Notify,
};

const MAX_AUDIO: u64 = 90 * 1024 * 1024;
const FAILED: &str =
    "공개 영상인지 확인하세요. YouTube에서 접근을 제한한 경우 원본 파일을 사용하세요.";

// The guide and backing can be downloaded concurrently, even from the same URL.
#[derive(Default)]
pub struct Downloads(Mutex<HashMap<u32, Arc<Notify>>>);

impl Downloads {
    pub fn cancel(&self, token: u32) {
        if let Some(stop) = self.0.lock().unwrap().get(&token) {
            stop.notify_one();
        }
    }

    async fn run<T>(
        &self,
        token: u32,
        job: impl Future<Output = Result<T, String>>,
    ) -> Result<T, String> {
        let stop = Arc::new(Notify::new());
        match self.0.lock().unwrap().entry(token) {
            Entry::Vacant(entry) => entry.insert(stop.clone()),
            Entry::Occupied(_) => return Err("이미 불러오는 중입니다.".into()),
        };
        let result = tokio::select! {
            biased;
            _ = stop.notified() => Err("불러오기를 취소했습니다.".into()),
            result = job => result,
        };
        self.0.lock().unwrap().remove(&token);
        result
    }
}

fn command(app: tauri::AppHandle) -> Result<Command, String> {
    if let Some(exe) = std::env::var_os("YT_DLP") {
        return Ok(Command::new(exe));
    }
    // Both tracks may be the first download after an update.
    static INSTALL: Mutex<()> = Mutex::new(());
    let _guard = INSTALL.lock().unwrap_or_else(|e| e.into_inner());
    let cache = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&cache).map_err(|e| e.to_string())?;
    let path = cache.join("yt-dlp-2026.12.12.pyz");
    let zip = include_bytes!("../../vendor/yt-dlp");
    if !std::fs::read(&path).is_ok_and(|b| b == zip) {
        std::fs::write(&path, zip).map_err(|e| e.to_string())?;
    }
    let mut cmd = Command::new(if cfg!(windows) { "python" } else { "python3" });
    cmd.arg("-I").arg(path);
    Ok(cmd)
}

pub async fn download(
    app: tauri::AppHandle,
    id: String,
    progress: Option<Channel<serde_json::Value>>,
    video_only: bool,
) -> Result<(Vec<u8>, String), String> {
    let update = |stage: &str, percent: u8| {
        if let Some(channel) = &progress {
            let _ = channel.send(serde_json::json!({ "stage": stage, "percent": percent }));
        }
    };
    let job = async {
        update("다운로드 준비 중", 0);
        let handle = app.clone();
        let mut cmd = tauri::async_runtime::spawn_blocking(move || command(handle))
            .await
            .map_err(|e| e.to_string())??;
        cmd.args([
            "--ignore-config",
            "--no-playlist",
            "--progress",
            "--newline",
            "--progress-template",
            "download:STVORHY_PROGRESS=%(progress._percent)d",
            "--no-simulate",
            "--print",
            "STVORHY_TITLE=%(title)j",
            "--no-cache-dir",
            "--max-filesize",
            "90M",
            "--js-runtimes",
            "node",
            "-f",
            if video_only {
                "bestvideo[ext=mp4][vcodec^=avc1][height<=480]"
            } else {
                "bestaudio[ext=webm]/bestaudio/best"
            },
            "-o",
            "-",
            &format!("https://www.youtube.com/watch?v={id}"),
        ]);
        update("영상 확인 중", 0);
        collect(cmd, |percent| update("다운로드 중", percent)).await
    };
    match progress.as_ref() {
        Some(channel) => app.state::<Downloads>().run(channel.id(), job).await,
        None => job.await,
    }
}

async fn collect(
    mut cmd: Command,
    mut update: impl FnMut(u8),
) -> Result<(Vec<u8>, String), String> {
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    let mut child = cmd
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .map_err(|_| "Python 3 또는 YT_DLP 실행 경로를 확인하세요.")?;
    let mut stdout = child.stdout.take().unwrap().take(MAX_AUDIO + 1);
    let mut lines = BufReader::new(child.stderr.take().unwrap()).split(b'\n');
    let mut audio = Vec::new();
    let mut title = String::new();
    // Drain both pipes while the process runs. With -o -, the title, progress
    // and any warnings go to stderr, leaving stdout exclusively for audio.
    let (status, _, _) = tokio::try_join!(
        child.wait(),
        async {
            if stdout.read_to_end(&mut audio).await? > MAX_AUDIO as usize {
                return Err(io::Error::other("audio exceeds 90 MiB"));
            }
            Ok(())
        },
        async {
            let mut previous = None;
            while let Some(line) = lines.next_segment().await? {
                let line = String::from_utf8_lossy(&line);
                let line = line.trim_end();
                if let Some(value) = line.strip_prefix("STVORHY_TITLE=") {
                    if let Ok(name) = serde_json::from_str::<String>(value) {
                        title = name;
                    }
                } else if let Some(value) = line.strip_prefix("STVORHY_PROGRESS=")
                    && let Ok(percent @ 0..=100) = value.parse::<u8>()
                    && previous != Some(percent)
                {
                    previous = Some(percent);
                    update(percent);
                }
            }
            Ok(())
        }
    )
    .map_err(|_| FAILED)?;
    if !status.success() || audio.is_empty() {
        return Err(FAILED.into());
    }
    Ok((audio, title))
}

#[cfg(test)]
mod tests {
    use super::*;

    // Use the project's Node runtime as a local stand-in for yt-dlp.
    fn fixture(script: &str) -> Command {
        let mut cmd = Command::new("node");
        cmd.args(["--eval", script]);
        cmd
    }

    #[tokio::test]
    async fn separates_binary_audio_from_windows_progress_and_title() {
        let mut updates = Vec::new();
        let cmd = fixture(
            r#"
            process.stderr.write(Buffer.alloc(131072, 0xff))
            process.stderr.write('\r\nSTVORHY_TITLE="연습 🎵"\r\n')
            process.stderr.write('STVORHY_PROGRESS=25\r\nSTVORHY_PROGRESS=25\r\n')
            process.stdout.write(Buffer.alloc(131072, 0x1a))
            process.stderr.write('STVORHY_PROGRESS=100\r\n')
        "#,
        );
        let (audio, title) = collect(cmd, |value| updates.push(value)).await.unwrap();
        assert_eq!(audio, vec![0x1a; 131072]);
        assert_eq!(title, "연습 🎵");
        assert_eq!(updates, [25, 100]);
    }

    #[tokio::test]
    async fn cancel_only_stops_the_selected_track() {
        let downloads = Downloads::default();
        let guide =
            fixture("console.error('STVORHY_PROGRESS=1'); setTimeout(() => process.exit(1), 5000)");
        let backing = fixture("process.stdout.write('audio')");
        let (cancelled, completed) = tokio::join!(
            downloads.run(1, collect(guide, |_| downloads.cancel(1))),
            downloads.run(2, collect(backing, |_| {})),
        );
        assert_eq!(cancelled.unwrap_err(), "불러오기를 취소했습니다.");
        assert_eq!(completed.unwrap(), (b"audio".to_vec(), String::new()));
        assert!(downloads.0.lock().unwrap().is_empty());
    }
}
