<div align="center">

<img src="docs/banner.jpg" alt="The island open on the Home page, showing a focus timer, folders and recently copied text" width="820">

# Dynamic Island for Windows and Fedora

**Your copied text, folders, notes and a focus timer, one glance away at the top of your screen.**

[**Download**](https://github.com/ibrahimali7777/Dynamic-island-for-windows-and-linux-made-from-rust-/releases/latest) · [Features](#features) · [Rust or Basic?](#rust-or-basic) · [Fedora](#fedora-linux) · [Build it yourself](#build-it-yourself)

</div>

## Features

- **Clipboard history.** Everything you copy as text is kept. Search it, pin it, or click to copy it again.
- **Folders.** Open your favourite folders with one click.
- **Focus timer and quick note.** The countdown stays visible in the pill, and the note saves itself.
- **Windows make room.** Maximized windows start below the pill, and windows slide aside while the panel is open.
- **Out of the way when it should be.** It hides for full-screen apps and lets clicks through around it.
- **Private.** It makes no internet connections. Copied text stays in memory; pins, folders and your note are saved only on your computer: encrypted for your user on Windows, and in a file only you can read on Fedora.

<img src="docs/states.png" alt="The pill resting, showing Copied, and counting down" width="820">

| Clipboard | Folders | Timer |
|---|---|---|
| <img src="docs/clipboard.jpg" alt="Clipboard history with search"> | <img src="docs/folders.jpg" alt="Colourful folder shortcuts"> | <img src="docs/timer.jpg" alt="Focus timer"> |

## Which file do I need?

All of them are on the [latest release](https://github.com/ibrahimali7777/Dynamic-island-for-windows-and-linux-made-from-rust-/releases/latest) page.

| Your computer | Download this | Size |
|---|---|---|
| **Windows** (recommended) | `Dynamic-Island-Windows-Rust-Setup.exe` | 1.6 MB |
| **Windows**, basic version | `Dynamic-Island-Windows-Basic-Setup.exe` | 116 MB |
| **Fedora Linux** | `Dynamic-Island-Fedora-Rust.rpm` | 2 MB |

### Windows

Open the file you downloaded. The app has no paid signing certificate, so Windows may show a warning: choose **More info**, then **Run anyway**. It needs 64-bit Windows 10 or 11 and no administrator rights. Remove it any time from Windows Settings, under Apps.

### Fedora Linux

Open a terminal in your Downloads folder and run:

```
sudo dnf install ./Dynamic-Island-Fedora-Rust.rpm
```

Then start **Dynamic Island** from your apps. To remove it: `sudo dnf remove dynamic-island`.

It is made for 64-bit Fedora Workstation 43 or newer with the standard GNOME desktop, and sits just below the top bar. Other desktops have not been tested.

## How to use it

| Do this | Result |
|---|---|
| Point at the pill | The panel opens |
| Click a copied item | It is copied again; paste with <kbd>Ctrl</kbd>+<kbd>V</kbd> |
| <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Space</kbd> (Windows) | Opens or closes the panel |
| Start the app again (Fedora) | Opens or closes the panel |
| Drag the pill | Slides it left or right |
| Settings, top right | Pause saving, choose whether windows make room, centre it, or quit |

On Fedora you can add your own shortcut: in Settings, open **Keyboard**, **View and Customise Shortcuts**, **Custom Shortcuts**, and use the command `dynamic-island`.

## Rust or Basic?

The same app, built twice: first with HTML, CSS and JavaScript (Electron), then with everything behind the screen rewritten in Rust (Tauri). Measured on the same Windows machine (the Fedora version is always the Rust one):

| | Basic | Rust |
|---|---|---|
| Installer | 116 MB | **1.6 MB** |
| Installed | 361 MB | **4.6 MB** |
| Pill appears | 0.58 s | **0.08 s** |
| Ready to use | **0.69 s** | 1.06 s |
| Ready to use, very first start | **1.2 s** | 7.3 s |
| "Copied" shows after a copy | 0.24 s | **0.13 s** |
| Searching 100 long items | 0.59 ms | **0.10 ms** |
| Memory at rest | 67 MB | 67 MB |
| Processor at rest (one core) | 0.4% | **0.2%** |

The test is in [`bench/`](bench).

## Good to know

- It saves text only, not images or files.
- Copies that a password manager marks as private are skipped. For anything else private, turn off **Save what I copy** first.
- Windows does not let it move programs that run as administrator.

## Build it yourself

```
git clone https://github.com/ibrahimali7777/Dynamic-island-for-windows-and-linux-made-from-rust-
```

| Version | You need | Commands |
|---|---|---|
| Basic | Node.js 22 | `cd basic`, `npm ci`, `npm start` |
| Rust, Windows | Rust and Node.js | `cd rust`, `npx @tauri-apps/cli@2 build` |
| Rust, Fedora | `sudo dnf install cargo nodejs-npm webkit2gtk4.1-devel gtk3-devel librsvg2-devel openssl-devel` | `cd rust`, `npx @tauri-apps/cli@2 build` |

| Folder | What is inside |
|---|---|
| `basic/` | The Electron version, and the screen both versions share |
| `rust/` | The Rust version |
| `bench/` | The speed comparison |

GitHub Actions builds every file and tries it out: on Windows, and on a Fedora GNOME desktop. ClamAV scans all of them, and Microsoft Defender also scans the Windows ones.

## License

[MIT](LICENSE). The Inter font is under the [SIL Open Font License](basic/src/fonts/OFL.txt).

This is an independent project. It is not made by or connected with Apple; Dynamic Island is a trademark of Apple Inc.
