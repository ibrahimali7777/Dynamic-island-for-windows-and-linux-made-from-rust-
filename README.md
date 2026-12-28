<div align="center">

<img src="docs/banner.jpg" alt="The island open on the Home page, showing a focus timer, folders and recently copied text" width="820">

# Dynamic Island for Windows

**Your copied text, folders, notes and a focus timer, one glance away at the top of your screen.**

[**Download for Windows**](https://github.com/ibrahimali7777/rust-project-/releases/latest) · [Features](#features) · [Rust or Basic?](#rust-or-basic) · [Build it yourself](#build-it-yourself)

</div>

## Features

- **Clipboard history.** Everything you copy as text is kept. Search it, pin it, or click to copy it again.
- **Folders.** Open your favourite folders with one click.
- **Focus timer and quick note.** The countdown stays visible in the pill, and the note saves itself.
- **Windows make room.** Maximized windows start below the pill, and windows slide aside while the panel is open.
- **Out of the way when it should be.** It hides for full-screen apps and lets clicks through around it.
- **Private.** It makes no internet connections. Copied text stays in memory; pins, folders and your note are encrypted for your Windows user.

<img src="docs/states.png" alt="The pill resting, showing Copied, and counting down" width="820">

| Clipboard | Folders | Timer |
|---|---|---|
| <img src="docs/clipboard.jpg" alt="Clipboard history with search"> | <img src="docs/folders.jpg" alt="Colourful folder shortcuts"> | <img src="docs/timer.jpg" alt="Focus timer"> |

## Install

1. Open the [latest release](https://github.com/ibrahimali7777/rust-project-/releases/latest).
2. Download one installer and open it:
   - `Dynamic-Island-Rust-Setup.exe` (recommended, 1.5 MB)
   - `Dynamic-Island-Setup.exe` (basic version, 116 MB)
3. The app has no paid signing certificate, so Windows may show a warning. Choose **More info**, then **Run anyway**.

It needs 64-bit Windows 10 or 11 and no administrator rights. Remove it any time from Windows Settings, under Apps.

## How to use it

| Do this | Result |
|---|---|
| Point at the pill | The panel opens |
| Click a copied item | It is copied again; paste with <kbd>Ctrl</kbd>+<kbd>V</kbd> |
| <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Space</kbd> | Opens or closes the panel |
| Drag the pill | Slides it left or right |
| Settings, top right | Pause saving, choose whether windows make room, centre it, or quit |

## Rust or Basic?

The same app, built twice: first with HTML, CSS and JavaScript (Electron), then with everything behind the screen rewritten in Rust (Tauri). Measured on the same Windows machine:

| | Basic | Rust |
|---|---|---|
| Installer | 116 MB | **1.5 MB** |
| Installed | 361 MB | **4.5 MB** |
| Pill appears | 0.40 s | **0.09 s** |
| Ready to use | **0.51 s** | 0.76 s |
| Ready to use, very first start | **1.9 s** | 6.8 s |
| "Copied" shows after a copy | 0.21 s | **0.13 s** |
| Searching 100 long items | 0.41 ms | **0.06 ms** |
| Memory at rest | 68 MB | 67 MB |
| Processor at rest (one core) | **0.4%** | 1.1% |

The test is in [`bench/`](bench).

## Good to know

- It saves text only, not images or files.
- Copies that a password manager marks as private are skipped. For anything else private, turn off **Save what I copy** first.
- Windows does not let it move programs that run as administrator.

## Build it yourself

```
git clone https://github.com/ibrahimali7777/rust-project-
```

| Version | You need | Commands |
|---|---|---|
| Basic | Node.js 22 | `cd basic`, `npm ci`, `npm start` |
| Rust | Rust and Node.js, on Windows | `cd rust`, `cargo test --lib`, `npx @tauri-apps/cli@2 build` |

| Folder | What is inside |
|---|---|
| `basic/` | The Electron version, and the screen both versions share |
| `rust/` | The Rust version |
| `bench/` | The speed comparison |

GitHub Actions builds both installers on Windows and scans them with Microsoft Defender and ClamAV.

## License

[MIT](LICENSE). The Inter font is under the [SIL Open Font License](basic/src/fonts/OFL.txt).

This is an independent project. It is not made by or connected with Apple; Dynamic Island is a trademark of Apple Inc.
