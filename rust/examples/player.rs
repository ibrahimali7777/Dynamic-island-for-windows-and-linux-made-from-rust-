// A pretend music player for the tests: tells Windows about a song, without playing any.
// player.exe <title> <artist> <picture>
#[cfg(windows)]
fn main() -> windows::core::Result<()> {
    use windows::core::{w, HSTRING};
    use windows::Media::{MediaPlaybackStatus, MediaPlaybackType, SystemMediaTransportControls};
    use windows::Storage::Streams::{DataWriter, InMemoryRandomAccessStream, RandomAccessStreamReference};
    use windows::Win32::System::WinRT::ISystemMediaTransportControlsInterop;
    use windows::Win32::UI::WindowsAndMessaging::{CreateWindowExW, DispatchMessageW, GetMessageW, MSG, WS_OVERLAPPEDWINDOW};

    let given: Vec<String> = std::env::args().collect();
    unsafe {
        let window = CreateWindowExW(Default::default(), w!("STATIC"), w!("Pretend player"), WS_OVERLAPPEDWINDOW, 0, 0, 100, 100, None, None, None, None)?;
        let interop: ISystemMediaTransportControlsInterop = windows::core::factory::<SystemMediaTransportControls, _>()?;
        let controls: SystemMediaTransportControls = interop.GetForWindow(window)?;
        controls.SetIsEnabled(true)?;
        controls.SetIsPlayEnabled(true)?;
        controls.SetIsPauseEnabled(true)?;
        let about = controls.DisplayUpdater()?;
        about.SetType(MediaPlaybackType::Music)?;
        about.MusicProperties()?.SetTitle(&HSTRING::from(&given[1]))?;
        about.MusicProperties()?.SetArtist(&HSTRING::from(&given[2]))?;
        let stream = InMemoryRandomAccessStream::new()?;
        let writer = DataWriter::CreateDataWriter(&stream)?;
        writer.WriteBytes(&std::fs::read(&given[3]).expect("no picture"))?;
        writer.StoreAsync()?.join()?;
        writer.DetachStream()?;
        stream.Seek(0)?;
        about.SetThumbnail(&RandomAccessStreamReference::CreateFromStream(&stream)?)?;
        about.Update()?;
        controls.SetPlaybackStatus(MediaPlaybackStatus::Playing)?;
        println!("playing");
        let mut msg = MSG::default();
        while GetMessageW(&mut msg, None, 0, 0).as_bool() {
            DispatchMessageW(&msg);
        }
    }
    Ok(())
}

#[cfg(not(windows))]
fn main() {}
