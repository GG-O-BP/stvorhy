//! Linux WebKitGTK can capture/decode media but may omit RTCPeerConnection.
//! One unrelayed WebRTC connection per seat, with no discovery or background server.
//! str0m handles ICE/DTLS/SRTP, frame packetization, retransmission and ordered SCTP.
use base64::{Engine, engine::general_purpose::STANDARD};
use std::{
    collections::HashMap,
    net::SocketAddr,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use str0m::{
    Candidate, Event, IceConnectionState, Input, Output, Rtc, RtcConfig,
    change::{SdpAnswer, SdpOffer, SdpPendingOffer},
    channel::ChannelId,
    format::Codec,
    media::{Direction, MediaKind, MediaTime, Mid},
    net::{Protocol, Receive},
};
use tauri::ipc::Channel;
use tokio::{
    net::UdpSocket,
    sync::{mpsc, oneshot},
    task::JoinSet,
};

type Result<T> = std::result::Result<T, &'static str>;
const BAD: &str = "연결 코드를 확인하세요.";
const DOWN: &str = "연결을 유지할 수 없습니다.";
const KEYS: &str = "stvorhy-keys";
const CLASS: &str = "lesson-v1";

// Mirror the closed event vocabulary in coach/keyProtocol.ts before IPC.
// Each beat is one pitch/accent byte and a 24-bit length in 1/1000 beats.
fn key_packet(data: &[u8]) -> bool {
    match data {
        [21..=108, 0..=127]
        | [21..=108, 0..=127, _, _, _, _]
        | [255, 0..=7, 40..=220]
        | [253..=254, 0..=7, 36..=84, 40..=220]
        | [253, 0..=7, 36..=84, 40..=220, _, _, _, _]
        | [246 | 250, _, _, _, _]
        | [247, 0] => true,
        [249, ..] => data.len() == 13,
        [248, _, _, _, _, 21..=108, 40..=220, beats @ ..] => {
            (4..=3840).contains(&beats.len())
                && beats.len() % 4 == 0
                && beats
                    .chunks_exact(4)
                    .all(|b| b[0] == 0 || (21..=108).contains(&(b[0] & 127)))
        }
        _ => false,
    }
}

#[derive(serde::Serialize, Clone)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Incoming {
    Open,
    Closed,
    Keys {
        data: Vec<u8>,
    },
    Cue {
        data: String,
    },
    Frame {
        video: bool,
        key: bool,
        stamp: u64,
        data: String,
    },
    Refresh,
}
#[derive(serde::Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Packet {
    Keys {
        data: Vec<u8>,
    },
    Cue {
        data: String,
    },
    Frame {
        video: bool,
        stamp: u64,
        data: String,
    },
}
enum Command {
    Send(Packet),
    Answer(String, oneshot::Sender<Result<()>>),
}
type Links = Arc<Mutex<HashMap<u32, mpsc::Sender<Command>>>>;

#[derive(Default)]
pub struct Connections(Links);
impl Connections {
    pub fn clear(&self) {
        self.0.lock().unwrap().clear();
    }
    fn send(&self, token: u32, cmd: Command) -> Result<()> {
        let peers = self.0.lock().unwrap();
        peers
            .get(&token)
            .ok_or(DOWN)?
            .try_send(cmd)
            .map_err(|_| DOWN)
    }
}

#[tauri::command]
pub fn peer_close(state: tauri::State<Connections>, token: u32) {
    state.0.lock().unwrap().remove(&token);
}
#[tauri::command]
pub fn peer_send(state: tauri::State<Connections>, token: u32, packet: Packet) -> Result<()> {
    state.send(token, Command::Send(packet))
}
#[tauri::command]
pub async fn peer_answer(
    state: tauri::State<'_, Connections>,
    token: u32,
    sdp: String,
) -> Result<()> {
    let (done, wait) = oneshot::channel();
    state.send(token, Command::Answer(sdp, done))?;
    wait.await.map_err(|_| DOWN)?
}

struct Peer {
    rtc: Rtc,
    label: &'static str,
    host: bool,
    tracks: Option<[Mid; 2]>,
    channel: Option<ChannelId>,
    pending: Option<SdpPendingOffer>,
    events: Channel<Incoming>,
    sockets: HashMap<SocketAddr, Arc<UdpSocket>>,
    picture_refresh: PictureRefresh,
}

// A sender can run for minutes on a single VP8 keyframe. The live WebM
// player needs a newer decoding point before it can trim the old prefix.
// Each seat uses a local monotonic clock, independent of the RTP origin.
#[derive(Default)]
struct PictureRefresh {
    due: Option<Instant>,
    retry: Option<Instant>,
}

impl PictureRefresh {
    fn request(&mut self, now: Instant, key: bool, contiguous: bool) -> bool {
        if key {
            self.due = Some(now + Duration::from_secs(2));
            self.retry = None;
            return false;
        }
        if !contiguous {
            self.due = None;
        }
        // A lost refresh or an unsupported request must not cause one
        // feedback packet per delta frame.
        if self.due.is_some_and(|t| now < t) || self.retry.is_some_and(|t| now < t) {
            return false;
        }
        self.retry = Some(now + Duration::from_millis(750));
        true
    }
}

// Keep the student receive-only and the keyboard data-only. The browser may
// obscure its addresses using mDNS. Let the ICE checks learn that peer's address
// instead of asking DNS for any hostname supplied in a meeting code.
fn remote(sdp: &str, class: bool, answer: bool) -> Result<String> {
    if sdp.len() > 35000 || sdp.contains('\0') || !sdp.starts_with("v=0\r\n") {
        return Err(BAD);
    }
    let mut media = Vec::new();
    let mut direction = Vec::new();
    let mut result = String::new();
    for line in sdp.lines() {
        if let Some(m) = line.strip_prefix("m=") {
            media.push(m.split_whitespace().next().ok_or(BAD)?);
        }
        if matches!(
            line,
            "a=sendonly" | "a=recvonly" | "a=sendrecv" | "a=inactive"
        ) {
            direction.push((media.len(), line));
        }
        if line.starts_with("a=candidate:") {
            let addr = line.split_whitespace().nth(4).ok_or(BAD)?;
            if addr.parse::<std::net::IpAddr>().is_err() {
                continue;
            }
        }
        result.push_str(line);
        result.push_str("\r\n");
    }
    if class {
        let dir = if answer { "a=recvonly" } else { "a=sendonly" };
        if media != ["audio", "video", "application"] || direction != [(1, dir), (2, dir)] {
            return Err(BAD);
        }
    } else if media != ["application"] || !direction.is_empty() {
        return Err(BAD);
    }
    Ok(result)
}

#[tauri::command]
pub async fn peer_open(
    state: tauri::State<'_, Connections>,
    events: Channel<Incoming>,
    class: bool,
    offer: Option<String>,
) -> Result<String> {
    let token = events.id();
    let (sender, receiver) = mpsc::channel(64);
    let peers = state.0.clone();
    {
        let mut open = peers.lock().unwrap();
        if open.len() >= 32 || open.contains_key(&token) {
            return Err(DOWN);
        }
        open.insert(token, sender);
    }
    let mut peer = Peer {
        rtc: RtcConfig::new()
            .clear_codecs()
            .enable_opus(true, false)
            .enable_vp8(true)
            .set_reordering_timeout_audio(Some(Duration::from_millis(30)))
            .build(Instant::now()),
        label: if class { CLASS } else { KEYS },
        host: offer.is_none(),
        tracks: None,
        channel: None,
        pending: None,
        events,
        sockets: HashMap::new(),
        picture_refresh: PictureRefresh::default(),
    };
    let sdp = match peer.negotiate(offer).await {
        Ok(sdp) => sdp,
        Err(e) => {
            peers.lock().unwrap().remove(&token);
            return Err(e);
        }
    };
    tauri::async_runtime::spawn(async move {
        let _ = peer.run(receiver).await;
        if let Some(id) = peer.channel.take() {
            peer.rtc.direct_api().close_data_channel(id);
            let _ = peer.drain().await;
        }
        // Flush SCTP shutdown, RTCP BYE and DTLS close_notify before releasing UDP.
        if peer.rtc.close().is_ok() {
            let _ = peer.drain().await;
        }
        peer.rtc.disconnect();
        let mut open = peers.lock().unwrap();
        // Reloading a WebView also resets its JS state. Never remove a
        // replacement connection with the same token.
        if open.get(&token).is_some_and(|s| s.is_closed()) {
            open.remove(&token);
        }
        drop(open);
        let _ = peer.events.send(Incoming::Closed);
    });
    Ok(sdp)
}

impl Peer {
    async fn negotiate(&mut self, offer: Option<String>) -> Result<String> {
        for interface in if_addrs::get_if_addrs().map_err(|_| DOWN)? {
            let ip = interface.ip();
            if !interface.is_oper_up()
                || ip.is_unspecified()
                || ip.is_loopback()
                || matches!(ip,std::net::IpAddr::V6(a) if a.is_unicast_link_local())
            {
                continue;
            }
            if self.sockets.keys().any(|s| s.ip() == ip) || self.sockets.len() >= 12 {
                continue;
            }
            let Ok(sock) = UdpSocket::bind(SocketAddr::new(ip, 0)).await else {
                continue;
            };
            let addr = sock.local_addr().map_err(|_| DOWN)?;
            let Ok(candidate) = Candidate::host(addr, "udp") else {
                continue;
            };
            if self.rtc.add_local_candidate(candidate).is_some() {
                self.sockets.insert(addr, Arc::new(sock));
            }
            self.drain().await?;
        }
        if self.sockets.is_empty() {
            return Err("네트워크 연결을 확인하세요.");
        }
        let class = self.label == CLASS;
        if let Some(text) = offer {
            let parsed =
                SdpOffer::from_sdp_string(&remote(&text, class, false)?).map_err(|_| BAD)?;
            let answer = self.rtc.sdp_api().accept_offer(parsed).map_err(|_| BAD)?;
            return remote(&answer.to_sdp_string(), class, true);
        }
        let mut change = self.rtc.sdp_api();
        if class {
            self.tracks = Some([MediaKind::Audio, MediaKind::Video].map(|kind| {
                change.add_media(
                    kind,
                    Direction::SendOnly,
                    Some("demo".to_owned()),
                    None,
                    None,
                )
            }));
        }
        change.add_channel(self.label.to_owned());
        let (offer, pending) = change.apply().ok_or(BAD)?;
        self.pending = Some(pending);
        remote(&offer.to_sdp_string(), class, false)
    }

    fn answer(&mut self, text: &str) -> Result<()> {
        let sdp = remote(text, self.label == CLASS, true)?;
        let parsed = SdpAnswer::from_sdp_string(&sdp).map_err(|_| BAD)?;
        self.rtc
            .sdp_api()
            .accept_answer(self.pending.take().ok_or(BAD)?, parsed)
            .map_err(|_| BAD)
    }

    fn dispatch(&mut self, event: Event) -> Result<()> {
        let ev = match event {
            Event::IceConnectionStateChange(IceConnectionState::Disconnected) => return Err(DOWN),
            Event::ChannelOpen(id, label) => {
                if self.channel.is_some() || self.label != label {
                    return Err(BAD);
                }
                self.channel = Some(id);
                Incoming::Open
            }
            Event::ChannelClose(id) if self.channel == Some(id) => return Err(DOWN),
            Event::ChannelData(d) if self.channel == Some(d.id) => {
                if self.label == KEYS && d.binary && key_packet(&d.data) {
                    Incoming::Keys { data: d.data }
                } else if self.label == CLASS && !d.binary && d.data.len() <= 160 {
                    Incoming::Cue {
                        data: String::from_utf8(d.data).map_err(|_| BAD)?,
                    }
                } else {
                    return Ok(());
                }
            }
            Event::KeyframeRequest(_) if self.tracks.is_some() => Incoming::Refresh,
            Event::MediaData(d) if self.label == CLASS && !self.host && self.channel.is_some() => {
                let video = match d.params.spec().codec {
                    Codec::Opus => false,
                    Codec::Vp8 => true,
                    _ => return Ok(()),
                };
                if d.data.is_empty() || d.data.len() > 524288 {
                    return Ok(());
                }
                let key = !video || d.is_keyframe();
                if video
                    && self
                        .picture_refresh
                        .request(Instant::now(), key, d.contiguous)
                {
                    if let Some(mut writer) = self.rtc.writer(d.mid) {
                        let _ =
                            writer.request_keyframe(d.rid, str0m::media::KeyframeRequestKind::Pli);
                    }
                }
                Incoming::Frame {
                    video,
                    key,
                    stamp: d.time.as_micros(),
                    data: STANDARD.encode(&d.data),
                }
            }
            _ => return Ok(()),
        };
        self.events.send(ev).map_err(|_| DOWN)
    }

    fn write(&mut self, packet: Packet) -> Result<()> {
        let id = self.channel.ok_or(DOWN)?;
        let (binary, bytes) = match packet {
            Packet::Frame { video, stamp, data } => {
                let mid = self.tracks.ok_or(BAD)?[usize::from(video)];
                if data.len() > 700_000 || stamp > 1_000_000_000_000_000 {
                    return Err(BAD);
                }
                let sample = STANDARD.decode(data).map_err(|_| BAD)?;
                let writer = self.rtc.writer(mid).ok_or(DOWN)?;
                let codec = if video { Codec::Vp8 } else { Codec::Opus };
                let pt = writer
                    .payload_params()
                    .find(|p| p.spec().codec == codec)
                    .ok_or(BAD)?
                    .pt();
                return writer
                    .write(pt, Instant::now(), MediaTime::from_micros(stamp), sample)
                    .map_err(|_| DOWN);
            }
            Packet::Keys { data } if self.label == KEYS && key_packet(&data) => (true, data),
            Packet::Cue { data } if self.label == CLASS && data.len() <= 160 => {
                (false, data.into_bytes())
            }
            _ => return Err(BAD),
        };
        let mut channel = self.rtc.channel(id).ok_or(DOWN)?;
        if channel.buffered_amount() > 65536 || !channel.write(binary, &bytes).map_err(|_| DOWN)? {
            return Err(DOWN);
        }
        Ok(())
    }

    async fn drain(&mut self) -> Result<Instant> {
        loop {
            match self.rtc.poll_output().map_err(|_| DOWN)? {
                Output::Timeout(t) => return Ok(t),
                Output::Transmit(tx) => {
                    if let Some(socket) = self.sockets.get(&tx.source) {
                        let _ = socket.send_to(&tx.contents, tx.destination).await;
                    }
                }
                Output::Event(e) => self.dispatch(e)?,
            }
        }
    }

    async fn run(&mut self, mut commands: mpsc::Receiver<Command>) -> Result<()> {
        let mut tasks = JoinSet::new();
        let (incoming, mut packets) = mpsc::channel::<(SocketAddr, SocketAddr, Vec<u8>)>(128);
        for (&local, socket) in &self.sockets {
            let socket = socket.clone();
            let incoming = incoming.clone();
            tasks.spawn(async move {
                let mut bytes = [0u8; 4096];
                while let Ok((len, from)) = socket.recv_from(&mut bytes).await {
                    if incoming
                        .send((local, from, bytes[..len].to_vec()))
                        .await
                        .is_err()
                    {
                        break;
                    }
                }
            });
        }
        drop(incoming);
        // Each socket reader belongs to this task. Dropping JoinSet ends all
        // pending recv calls even when the user leaves during pairing.
        let expires = tokio::time::sleep(Duration::from_secs(180));
        tokio::pin!(expires);
        loop {
            let timeout = self.drain().await?;
            if !self.rtc.is_alive() {
                return Err(DOWN);
            }
            tokio::select! {
                _ = &mut expires, if self.channel.is_none() => return Err(DOWN),
                packet = packets.recv() => {
                    let (destination,source,data) = packet.ok_or(DOWN)?;
                    let Ok(contents) = data.as_slice().try_into() else {continue;};
                    let rx = Receive {proto:Protocol::Udp, source, destination, contents};
                    self.rtc.handle_input(Input::Receive(Instant::now(),rx)).map_err(|_|DOWN)?;
                }
                _ = tokio::time::sleep_until(timeout.into()) => {
                    self.rtc.handle_input(Input::Timeout(Instant::now())).map_err(|_|DOWN)?;
                }
                cmd = commands.recv() => match cmd {
                    None => return Ok(()),
                    Some(Command::Answer(body,done)) => {
                        let result = self.answer(&body);
                        let _ = done.send(result);
                        result?;
                    }
                    Some(Command::Send(packet)) => self.write(packet)?,
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refresh_live_video_before_pruning_and_limit_loss_feedback() {
        let mut clock = PictureRefresh::default();
        let origin = Instant::now();
        let at = |ms| origin + Duration::from_millis(ms);
        // A newly joined receiver cannot decode a delta by itself.
        assert!(clock.request(at(0), false, true));
        assert!(!clock.request(at(20), false, false));
        assert!(!clock.request(at(50), true, false));
        assert!(!clock.request(at(2049), false, true));
        assert!(clock.request(at(2050), false, true));
        assert!(!clock.request(at(2799), false, false));
        assert!(clock.request(at(2800), false, true));
        assert!(!clock.request(at(2850), true, true));
        // A real gap still requests recovery immediately. Later keyframes
        // from the sender postpone the next scheduled request.
        assert!(clock.request(at(2900), false, false));
        assert!(!clock.request(at(3000), true, true));
        assert!(!clock.request(at(4800), true, true));
        assert!(!clock.request(at(5000), false, true));
        assert!(clock.request(at(6800), false, true));
    }

    #[test]
    fn keys_have_bounded_frames() {
        for packet in [
            &[60, 70][..],
            &[108, 0, 1, 2, 3, 4],
            &[253, 2, 60, 80, 0, 0, 0, 1],
            &[249; 13],
            &[250; 5],
            &[246; 5],
            &[247, 0],
            &[248, 0, 0, 0, 1, 36, 40, 188, 0, 3, 232],
        ] {
            assert!(key_packet(packet));
        }
        for invalid in [
            &[][..],
            &[60, 128],
            &[254, 0, 60, 85, 0, 0, 0, 1],
            &[249; 12],
            &[250; 6],
            &[248, 0, 0, 0, 1, 36, 40, 0],
            &[248, 0, 0, 0, 1, 36, 40, 128, 0, 3, 232],
        ] {
            assert!(!key_packet(invalid));
        }
        let mut large = [0; 3851];
        large[..7].copy_from_slice(&[248, 0, 0, 0, 1, 60, 80]);
        assert!(key_packet(&large[..3847]));
        assert!(!key_packet(&large));
    }

    #[test]
    fn keys_are_data_only() {
        let sdp = "v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n";
        assert!(remote(sdp, false, true).is_ok());
        assert!(remote(&format!("{sdp}m=audio 9 RTP/AVP 0\r\n"), false, false).is_err());
        assert!(remote(&sdp.repeat(1000), false, true).is_err());
    }

    #[test]
    fn students_cannot_negotiate_outbound_media() {
        let offer = "v=0\r\nm=audio 9 a\r\na=sendonly\r\nm=video 9 v\r\na=sendonly\r\nm=application 9 d\r\n";
        assert!(remote(offer, true, false).is_ok());
        let answer = offer.replace("sendonly", "recvonly");
        assert!(remote(&answer, true, true).is_ok());
        for bad in [
            offer.to_string(),
            answer.replace("recvonly", "sendrecv"),
            answer.replace("a=recvonly", "a=recvonly\na=sendonly"),
        ] {
            assert!(remote(&bad, true, true).is_err());
        }
        let mdns = format!("{offer}a=candidate:0 1 udp 1 test.local 10000 typ host\r\n");
        assert_eq!(remote(&mdns, true, false).unwrap(), offer);
    }
}
