//! What is going on: the song that is playing, the volume, and news from Claude Code.
//! Each has a quiet thread of its own, which does nothing while it is turned off in
//! Settings. Nothing is stored, and nothing leaves this computer.

use island_core::{Alert, Alerts};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::channel;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use windows::core::Result;
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSession as Session, GlobalSystemMediaTransportControlsSessionManager as Manager,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
};
use windows::Storage::Streams::DataReader;
use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
use windows::Win32::Media::Audio::{eMultimedia, eRender, IMMDeviceEnumerator, MMDeviceEnumerator};
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED};

const MAX_COVER: u64 = 4 * 1024 * 1024;
const VOLUME_POLL: Duration = Duration::from_millis(120);
const DEVICE: Duration = Duration::from_secs(4); // looks this often whether other speakers are used now
const OFF: Duration = Duration::from_millis(700);
/// Several lines are often written to a log right after each other.
const QUIET: Duration = Duration::from_millis(700);

#[derive(Serialize, Clone, PartialEq)]
pub struct Song {
    title: String,
    artist: String,
    playing: bool,
    cover: bool,
}

#[derive(Serialize, Clone)]
pub struct Level {
    pub kind: &'static str,
    pub value: u32, // 0 to 100
    pub muted: bool,
}

pub enum News {
    Song(Option<Song>),
    Level(Level),
    Alert(Alert),
}

pub struct Now {
    songs: Arc<AtomicBool>,
    levels: Arc<AtomicBool>,
    alerts: Arc<AtomicBool>,
    song: Arc<Mutex<Option<Song>>>,
}

fn is(switch: &AtomicBool) -> bool {
    switch.load(Ordering::Relaxed)
}

impl Now {
    pub fn new(home: PathBuf, [songs, levels, alerts]: [bool; 3], tell: impl Fn(News) + Send + Sync + Clone + 'static) -> Self {
        let switch = |on| Arc::new(AtomicBool::new(on));
        let now = Self { songs: switch(songs), levels: switch(levels), alerts: switch(alerts), song: Arc::default() };
        let (on, song, page) = (now.songs.clone(), now.song.clone(), tell.clone());
        thread::spawn(move || watch_song(&on, &song, page));
        let (on, page) = (now.levels.clone(), tell.clone());
        thread::spawn(move || watch_volume(&on, page));
        watch_logs(home, now.alerts.clone(), tell);
        now
    }

    pub fn set(&self, name: &str, on: bool) {
        match name {
            "songs" => &self.songs,
            "levels" => &self.levels,
            _ => &self.alerts,
        }
        .store(on, Ordering::Relaxed);
    }

    pub fn levels(&self) -> bool {
        is(&self.levels)
    }

    pub fn song(&self) -> Option<Song> {
        self.song.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }

    /// The bytes of the cover's picture file.
    pub fn cover(&self) -> Option<Vec<u8>> {
        if !is(&self.songs) || !self.song()?.cover {
            return None;
        }
        cover().ok()
    }
}

/// Windows' own functions need this once in each thread.
fn start() {
    let _ = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
}

fn watch_song(on: &AtomicBool, now: &Mutex<Option<Song>>, tell: impl Fn(News)) {
    start();
    let mut manager = None;
    let mut failed = 0;
    loop {
        let next = if is(on) {
            read_song(&mut manager).unwrap_or_else(|_| {
                // Players come and go, so one failure means little.
                manager = None;
                failed += 1;
                None
            })
        } else {
            None
        };
        if manager.is_some() {
            failed = 0;
        }
        let playing = next.is_some();
        let changed = {
            let mut now = now.lock().unwrap_or_else(|e| e.into_inner());
            let changed = *now != next;
            now.clone_from(&next);
            changed
        };
        if changed {
            tell(News::Song(next));
        }
        thread::sleep(if !is(on) { OFF } else if playing { Duration::from_secs(1) } else { Duration::from_secs((2 * (1 + failed)).min(60)) });
    }
}

fn read_song(manager: &mut Option<Manager>) -> Result<Option<Song>> {
    if manager.is_none() {
        *manager = Some(Manager::RequestAsync()?.join()?);
    }
    // An error here means that no player is open.
    let Some(Ok(session)) = manager.as_ref().map(Manager::GetCurrentSession) else { return Ok(None) };
    let playing = session.GetPlaybackInfo()?.PlaybackStatus()? == Status::Playing;
    let about = session.TryGetMediaPropertiesAsync()?.join()?;
    let text = |v: Result<windows::core::HSTRING>| v.map(|t| t.to_string_lossy().trim().chars().take(200).collect::<String>()).unwrap_or_default();
    let title = text(about.Title());
    if title.is_empty() {
        return Ok(None);
    }
    let artist = [about.Artist(), about.AlbumArtist(), about.Subtitle()].into_iter().map(text).find(|t| !t.is_empty()).unwrap_or_default();
    Ok(Some(Song { title, artist, playing, cover: about.Thumbnail().is_ok() }))
}

fn cover() -> Result<Vec<u8>> {
    start();
    let session: Session = Manager::RequestAsync()?.join()?.GetCurrentSession()?;
    let stream = session.TryGetMediaPropertiesAsync()?.join()?.Thumbnail()?.OpenReadAsync()?.join()?;
    let size = stream.Size()?.min(MAX_COVER) as u32;
    let reader = DataReader::CreateDataReader(&stream)?;
    let got = reader.LoadAsync(size)?.join()?;
    let mut bytes = vec![0; got as usize];
    reader.ReadBytes(&mut bytes)?;
    Ok(bytes)
}

/// The volume of the speakers that are used now.
fn speakers(list: &IMMDeviceEnumerator) -> Result<IAudioEndpointVolume> {
    unsafe { list.GetDefaultAudioEndpoint(eRender, eMultimedia)?.Activate(CLSCTX_ALL, None) }
}

fn watch_volume(on: &AtomicBool, tell: impl Fn(News)) {
    start();
    let mut list: Option<IMMDeviceEnumerator> = None;
    let mut volume: Option<IAudioEndpointVolume> = None;
    let mut opened: Option<Instant> = None;
    let mut last = None;
    loop {
        if !is(on) {
            (volume, opened, last) = (None, None, None);
            thread::sleep(OFF);
            continue;
        }
        if opened.is_none_or(|at| at.elapsed() > DEVICE) {
            opened = Some(Instant::now());
            list = list.or_else(|| unsafe { CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL) }.ok());
            volume = list.as_ref().and_then(|list| speakers(list).ok());
        }
        let read = |v: &IAudioEndpointVolume| -> Result<(u32, bool)> {
            unsafe { Ok(((v.GetMasterVolumeLevelScalar()? * 100.0).round() as u32, v.GetMute()?.as_bool())) }
        };
        let now = volume.as_ref().and_then(|v| read(v).ok());
        if let (Some(before), Some((value, muted))) = (last, now) {
            if before != (value, muted) {
                tell(News::Level(Level { kind: "volume", value, muted }));
            }
        }
        last = now;
        thread::sleep(VOLUME_POLL);
    }
}

fn watch_logs(home: PathBuf, on: Arc<AtomicBool>, tell: impl Fn(News) + Send + 'static) {
    let (changed, logs) = channel();
    for (tool, folder) in Alerts::folders(&home) {
        let changed = changed.clone();
        // The program may be installed later, so look again now and then.
        thread::spawn(move || loop {
            crate::win::watch_folder(&folder, |file| {
                let _ = changed.send((tool, file));
            });
            thread::sleep(Duration::from_secs(30));
        });
    }
    thread::spawn(move || {
        let now = || SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs_f64();
        let mut alerts = Alerts::default();
        let mut since = now();
        while let Ok(first) = logs.recv() {
            let mut files = vec![first];
            while let Ok(next) = logs.recv_timeout(QUIET) {
                if !files.contains(&next) {
                    files.push(next);
                }
                // Another session may never stop writing.
                if files.len() > 200 {
                    break;
                }
            }
            if !is(&on) {
                alerts = Alerts::default();
                since = now();
                continue;
            }
            for (tool, file) in files {
                if let Some(alert) = alerts.look(tool, &file, since) {
                    tell(News::Alert(alert));
                }
            }
        }
    });
}
