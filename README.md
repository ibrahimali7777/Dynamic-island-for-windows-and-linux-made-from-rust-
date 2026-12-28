<div align="center">

<img src="docs/banner.jpg" alt="The island open on the Home page, showing a focus timer, folders, recently copied text and music buttons" width="820">

# Dynamic Island for Windows

**Your copied text, folders, notes and a focus timer, one glance away at the top of your screen.**

[**Download**](https://github.com/ibrahimali7777/Dynamic-island-for-windows-and-linux-made-from-rust-/releases/latest) · [Features](#features) · [Rust or Basic?](#rust-or-basic) · [Build it yourself](#build-it-yourself)

</div>

## Features

- **Clipboard history.** Everything you copy as text is kept. Search it, pin it, or click to copy it again.
- **AI usage.** See your Claude Code and Codex sessions, the tokens used in 5 hours and 7 days, and Codex's limits. It reads the logs those programs keep on your PC.
- **Music and volume.** Previous, play or pause, next, quieter and louder, for whatever is playing.
- **Folders.** Open your favourite folders with one click.
- **Focus timer and quick note.** The countdown stays visible in the pill, and the note saves itself.
- **Windows make room.** Maximized windows start below the pill, and windows, Chrome and Edge included, slide aside while the panel is open. If a window sits right under the pill, it shrinks to a thin line so you can see your tabs.
- **For slow and fast PCs.** Choose **Low-end** in Settings for a plain look that needs less memory, or **High-end** for the glass look and full animations.
- **Out of the way when it should be.** It hides for full-screen apps and lets clicks through around it.
- **Private.** It makes no internet connections. Copied text stays in memory; pins, folders and your note are encrypted for your Windows user.

<img src="docs/states.png" alt="The pill resting, showing Copied, and counting down" width="820">

| Clipboard | AI usage | Folders |
|---|---|---|
| <img src="docs/clipboard.jpg" alt="Clipboard history with search"> | <img src="docs/ai-usage.jpg" alt="Claude Code sessions with progress bars and token counts"> | <img src="docs/folders.jpg" alt="Colourful folder shortcuts"> |

## Which file do I need?

Both Windows files are on the [latest release](https://github.com/ibrahimali7777/Dynamic-island-for-windows-and-linux-made-from-rust-/releases/latest) page.

| Your computer | Download this | Size |
|---|---|---|
| **Windows** (recommended) | `Dynamic-Island-Windows-Rust-Setup.exe` | 1.6 MB |
| **Windows**, basic version | `Dynamic-Island-Windows-Basic-Setup.exe` | 116 MB |
| **Fedora Linux** | Coming soon | |

### Windows

Open the file you downloaded. The app has no paid signing certificate, so Windows may show a warning: choose **More info**, then **Run anyway**. It needs 64-bit Windows 10 or 11 and no administrator rights. Remove it any time from Windows Settings, under Apps.

## How to use it

| Do this | Result |
|---|---|
| Point at the pill | The panel opens |
| Click a copied item | It is copied again; paste with <kbd>Ctrl</kbd>+<kbd>V</kbd> |
| <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Space</kbd> | Opens or closes the panel |
| Drag the pill | Slides it left or right |
| Settings, top right | Pause saving, choose whether windows make room, pick low-end or high-end, centre it, or quit |

## Rust or Basic?

The same app, built twice: first with HTML, CSS and JavaScript (Electron), then with everything behind the screen rewritten in Rust (Tauri). Measured on the same Windows machine:

| | Basic | Rust |
|---|---|---|
| Installer | 116 MB | **1.6 MB** |
| Installed | 361 MB | **4.7 MB** |
| Pill appears | 0.38 s | **0.08 s** |
| Ready to use | **0.52 s** | 0.76 s |
| Ready to use, very first start | **1.3 s** | 7.5 s |
| "Copied" shows after a copy | 0.21 s | **0.14 s** |
| Searching 100 long items | 0.66 ms | **0.10 ms** |
| Memory at rest, High-end | 64 MB | **50 MB** |
| Memory at rest, Low-end | 61 MB | **48 MB** |
| Processor at rest (one core) | **0.5%** | 1.1% |

The test is in [`bench/`](bench). The test machine has no graphics card; on a PC with one, both versions use more memory.

## Good to know

- It saves text only, not images or files.
- Copies that a password manager marks as private are skipped. For anything else private, turn off **Save what I copy** first.
- The AI page shows Claude Code and Codex when they run on Windows itself, not inside WSL. Claude Code's logs do not say how much of your plan is left, so only the tokens used are shown.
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
