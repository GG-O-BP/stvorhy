use std::{
    os::fd::{AsRawFd, FromRawFd, OwnedFd},
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
};
use tauri::ipc::Channel;

unsafe extern "C" {
    fn stv_keys_open() -> i32;
    fn stv_keys_list(fd: i32, addresses: *mut u16, size: i32) -> i32;
    fn stv_keys_next(fd: i32, out: *mut u8) -> i32;
}

#[derive(Default)]
pub struct Keyboard(Mutex<Option<(u32, Arc<AtomicBool>)>>);

impl Keyboard {
    pub fn stop(&self, token: Option<u32>) {
        let mut state = self.0.lock().unwrap();
        if let Some((id, stop)) = state.as_ref() {
            if token.is_none_or(|n| *id == n) {
                stop.store(true, Ordering::Release);
                *state = None;
            }
        }
    }
}

#[tauri::command]
pub fn keyboard_stop(state: tauri::State<Keyboard>, token: u32) {
    state.stop(Some(token));
}

#[tauri::command]
pub fn keyboard_start(
    state: tauri::State<Keyboard>,
    events: Channel<Vec<u16>>,
) -> Result<(), String> {
    // SAFETY: returns either a new private file descriptor or -1.
    let fd = unsafe { stv_keys_open() };
    if fd < 0 {
        return Err("Linux MIDI 입력을 열 수 없습니다. ALSA 장치 접근 권한을 확인하세요.".into());
    }
    // SAFETY: the adapter has transferred sole ownership to us.
    let fd = unsafe { OwnedFd::from_raw_fd(fd) };
    let stop = Arc::new(AtomicBool::new(false));
    if let Some((_, old)) = state.0.lock().unwrap().replace((events.id(), stop.clone())) {
        old.store(true, Ordering::Release);
    }
    std::thread::Builder::new()
        .name("stvorhy-midi".into())
        .spawn(move || {
            if receive(fd.as_raw_fd(), &events, &stop).is_err() && !stop.load(Ordering::Acquire) {
                let _ = events.send(vec![2]);
            }
        })
        .map(|_| ())
        .map_err(|e| e.to_string())
}

fn receive(fd: i32, events: &Channel<Vec<u16>>, stop: &AtomicBool) -> Result<(), ()> {
    let mut ports = [0_u16; 256];
    let mut count = 0;
    let mut refresh = true;
    while !stop.load(Ordering::Acquire) {
        if refresh {
            // SAFETY: the supplied buffer contains exactly the indicated number of u16 slots.
            let n = unsafe { stv_keys_list(fd, ports.as_mut_ptr(), ports.len() as i32) };
            if n < 0 {
                return Err(());
            }
            count = n as usize;
            let mut list = vec![0];
            list.extend_from_slice(&ports[..count]);
            events.send(list).map_err(|_| ())?;
            refresh = false;
        }
        let mut data = [0_u8; 5];
        // SAFETY: next writes at most the five bytes of one normalized input message.
        let kind = unsafe { stv_keys_next(fd, data.as_mut_ptr()) };
        let [client, port, cmd, n, v] = data;
        let addr = u16::from_be_bytes([client, port]);
        match kind {
            0 => {}
            1 if ports[..count].contains(&addr) && n < 128 && v < 128 => {
                events
                    .send(vec![1, addr, cmd.into(), n.into(), v.into()])
                    .map_err(|_| ())?;
            }
            1 => {}
            2 | 3 => {
                // A new device can immediately reuse the same ALSA number.
                if kind == 3 && ports[..count].contains(&addr) {
                    events.send(vec![3, addr]).map_err(|_| ())?;
                }
                refresh = true;
            }
            _ => return Err(()),
        }
    }
    Ok(())
}
