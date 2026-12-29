<div align="center">

<img src="docs/banner.jpg" alt="The glass island open on the Home page, with its icons growing under the mouse" width="820">

# Dynamic Island for Windows

**Your copied text, folders, notes, AI limits and a chat, one glance away at the top of your screen.**

[**Download**](https://github.com/ibrahimali7777/Dynamic-island-for-windows-and-linux-made-from-rust-/releases/latest) · [Features](#features) · [Rust or Basic?](#rust-or-basic) · [Build it yourself](#build-it-yourself)

</div>

## Features

- **Clipboard history.** Everything you copy as text is kept. Search it, pin it, or click to copy it again.
- **Claude Code page.** A little figure works while Claude works and sleeps when it does not. See what each Claude Code and Codex session is doing, your last 24 hours, and how much of your session and weekly limits is left.
- **Chat.** Ask Claude anything, or let it explain, fix or summarize what you copied last. It uses the Claude Code already installed and signed in on your PC.
- **Apple-like motion.** It grows out of the pill or the notch and springs into place. Choose Slow, Normal, Fast or Off in Settings.
- **Liquid glass.** Clear glass that shows and bends what is really behind it, with icons that grow under the mouse like a dock.
- **Music and volume.** Previous, play or pause, next, quieter and louder, for whatever is playing.
- **Folders.** Open your favourite folders with one click.
- **Focus timer and quick note.** The countdown stays visible in the pill, and the note saves itself.
- **Windows make room.** Maximized windows start below the pill, and windows, Chrome and Edge included, glide aside while the panel is open.
- **Hides as a small notch.** If a window sits right under the pill, it slides up into a tiny black notch so you can see your tabs. Turn on **Hide at the top until I point there** in Settings to keep it that way.
- **For slow and fast PCs.** Choose **Low-end** in Settings for a plain black look with short, simple movements, or **High-end** for the glass look and full animations.
- **Works in the background.** Closing it leaves only the small notch, and it keeps running. Click its icon near the clock to bring the pill back, or right-click that icon to quit.
- **Out of the way when it should be.** It hides for full-screen apps and lets clicks through around it.
- **Private.** The app makes no internet connections itself. For the glass it looks at the small part of the screen behind the island; that picture stays in memory only while the glass is drawn, and is never saved or sent. Low-end mode does not look at all. Only when you chat or press **Check my limits** does it start your own Claude Code, which contacts Anthropic. Copied text stays in memory; pins, folders and your note are encrypted for your Windows user.

<img src="docs/states.png" alt="The small notch above a window, and the island coming out of it to show Copied" width="820">

| Clipboard | AI usage |
|---|---|
| <img src="docs/clipboard.jpg" alt="Clipboard history with search"> | <img src="docs/ai-usage.jpg" alt="Claude Code limits and sessions with bars"> |
| **Chat** | **Folders** |
| <img src="docs/chat.jpg" alt="A chat that summarizes copied text"> | <img src="docs/folders.jpg" alt="Colourful folder shortcuts that grow under the mouse"> |

## Which file do I need?

Both Windows files are on the [latest release](https://github.com/ibrahimali7777/Dynamic-island-for-windows-and-linux-made-from-rust-/releases/latest) page.

| Your computer | Download this | Size |
|---|---|---|
| **Windows** (recommended) | `Dynamic-Island-Windows-Rust-Setup.exe` | 1.6 MB |
| **Windows**, basic version | `Dynamic-Island-Windows-Basic-Setup.exe` | 116 MB |

### Windows

Open the file you downloaded. The app has no paid signing certificate, so Windows may show a warning: choose **More info**, then **Run anyway**. It needs 64-bit Windows 10 or 11 and no administrator rights. Remove it any time from Windows Settings, under Apps.

## How to use it

| Do this | Result |
|---|---|
| Point at the pill or the notch | The panel opens |
| Click a copied item | It is copied again; paste with <kbd>Ctrl</kbd>+<kbd>V</kbd> |
| <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Space</kbd> | Opens or closes the panel |
| Drag the pill or the notch | Slides it left or right |
| Settings icon | Pick low-end or high-end, set the animation speed, pause saving, choose whether windows make room, hide it at the top, or start it with Windows |
| Right-click its icon near the clock | Quit |

## Rust or Basic?

The same app, built twice: first with HTML, CSS and JavaScript (Electron), then with everything behind the screen rewritten in Rust (Tauri). Measured on the same Windows machine:

| | Basic | Rust |
|---|---|---|
| Installer | 116 MB | **1.6 MB** |
| Installed | 361 MB | **4.8 MB** |
| Pill appears | 0.35 s | **0.08 s** |
| Ready to use | **0.72 s** | 0.95 s |
| Ready to use, very first start | **1.7 s** | 8.1 s |
| "Copied" shows after a copy | 0.43 s | **0.37 s** |
| Searching 100 long items | 0.55 ms | **0.08 ms** |
| Memory while closed, soon after starting, High-end | **9 MB** | 12 MB |
| Memory while closed, half a minute after use, Low-end | 29 MB | **10 MB** |
| Processor at rest (one core) | **1.2%** | 1.6% |

"Ready to use" and "Copied" include the opening animation at Normal speed. The two memory rows were measured at different moments, so they do not show what Low-end mode saves by itself. Memory is what the app holds in RAM while the island is closed: it hands back what it does not need, and uses more while it is open. The test is in [`bench/`](bench). The test machine has no graphics card; on a PC with one, both versions use more memory.

## Good to know

- It saves text only, not images or files.
- Copies that a password manager marks as private are skipped. For anything else private, turn off **Save what I copy** first.
- The AI page shows Claude Code and Codex when they run on Windows itself, not inside WSL. Claude's limits appear after you chat or press **Check my limits**, which sends one very short message on your own plan.
- Windows does not let it move programs that run as administrator.

## Build it yourself

```
git clone https://github.com/ibrahimali7777/Dynamic-island-for-windows-and-linux-made-from-rust-
```

| Version | You need | Commands |
|---|---|---|
| Basic | Node.js 22 | `cd basic`, `npm ci`, `npm start` |
| Rust, Windows | Rust and Node.js | `cd rust`, `npx @tauri-apps/cli@2 build` |

| Folder | What is inside |
|---|---|
| `basic/` | The Electron version, and the screen both versions share |
| `rust/` | The Rust version |
| `bench/` | The speed comparison |

GitHub Actions builds both Windows files, tries them out on Windows, and scans them with ClamAV and Microsoft Defender.

## License

[MIT](LICENSE). The Inter font is under the [SIL Open Font License](basic/src/fonts/OFL.txt). The glass follows the open shader of [BubuOS](https://github.com/Hellomyfriend19/BubuOS), see [THIRD-PARTY.md](THIRD-PARTY.md).

This is an independent project. It is not made by or connected with Apple, Anthropic or OpenAI. Dynamic Island is a trademark of Apple Inc., Claude is a trademark of Anthropic, and Codex is a product of OpenAI.
