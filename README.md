<div align="center">

<img src="docs/banner.jpg" alt="The clear glass island open on the Home page, over ribbons of coloured light" width="820">

# Dynamic Island for Windows

**Your music, copied text and pictures, folders, notes, AI limits and a chat, one glance away at the top of your screen.**

[**Download**](https://github.com/ibrahimali7777/Dynamic-island-for-windows-made-from-rust-/releases/latest) · [Features](#features) · [Rust or Basic?](#rust-or-basic) · [Build it yourself](#build-it-yourself)

</div>

## Features

- **The song that is playing.** A new song shows its name, artist and cover, then stays in the pill as a small cover with moving bars.
- **Volume, brightness and battery.** They show in the island when you change them, plug in the charger, or run low.
- **Tells you when Claude is done.** When Claude Code or Codex finishes a longer task, or Claude Code asks you something, the island says so.
- **Screenshots at hand.** Take a screenshot and it appears in the island. Point at it to see it in your list, or paste it right away.
- **Clipboard history.** The text and pictures you copy are kept. Search it, pin it, or click to copy it again.
- **Claude Code page.** A little figure works while Claude works and sleeps when it does not. See what each Claude Code and Codex session is doing, your last 24 hours, and how much of your session and weekly limits is left.
- **Chat.** Ask Claude anything, or let it explain, fix or summarize what you copied last. It uses the Claude Code already installed and signed in on your PC.
- **Apple-like motion.** It grows out of the pill or the notch and springs into place. Choose Slow, Normal, Fast or Off in Settings.
- **Liquid glass.** Clear glass that shows and bends what is really behind it, with icons that grow under the mouse like a dock. It moves like a drop: it stretches as it opens, leans while you drag it, and settles.
- **Music buttons.** Previous, play or pause, next, quieter and louder, for whatever is playing.
- **Folders.** Open your favourite folders with one click.
- **Focus timer and quick note.** The countdown stays visible in the pill, and the note saves itself.
- **Windows make room.** Maximized windows start below the pill, and windows, Chrome and Edge included, glide aside while the panel is open.
- **Hides as a small notch.** If a window sits right under the pill, it slides up into a tiny black notch so you can see your tabs. Turn on **Hide at the top until I point there** in Settings to keep it that way. The notch can be small, or as big as on a MacBook.
- **For slow and fast PCs.** Choose **Low-end** in Settings for a plain black look with short, simple movements, or **High-end** for the glass look and full animations.
- **Works in the background.** Closing it leaves only the small notch, and it keeps running. Click its icon near the clock to bring the pill back, or right-click that icon to quit.
- **Out of the way when it should be.** It hides for full-screen apps and lets clicks through around it.
- **Private.** The app makes no internet connections itself. For the glass it looks at the small part of the screen behind the island; that picture stays in memory only while the glass is drawn, and is never saved or sent. Low-end mode does not look at all. Only when you chat or press **Check my limits** does it start your own Claude Code, which contacts Anthropic. Copied text and pictures, and the name of the song, stay in memory; pins, folders and your note are encrypted for your Windows user.

<img src="docs/news.jpg" alt="The island showing a screenshot, a song, Claude being done, the volume, charging and a copy" width="820">

| Clipboard | AI usage |
|---|---|
| <img src="docs/clipboard.jpg" alt="Clipboard history with search"> | <img src="docs/ai-usage.jpg" alt="Claude Code limits and sessions with bars"> |
| **Chat** | **Folders** |
| <img src="docs/chat.jpg" alt="A chat that summarizes copied text"> | <img src="docs/folders.jpg" alt="Colourful folder shortcuts"> |

## Which file do I need?

Both Windows files are on the [latest release](https://github.com/ibrahimali7777/Dynamic-island-for-windows-made-from-rust-/releases/latest) page.

| Your computer | Download this | Size |
|---|---|---|
| **Windows** (recommended) | `Dynamic-Island-Windows-Rust-Setup.exe` | 1.8 MB |
| **Windows**, basic version | `Dynamic-Island-Windows-Basic-Setup.exe` | 117 MB |

### Windows

Open the file you downloaded. The app has no paid signing certificate, so Windows may show a warning: choose **More info**, then **Run anyway**. It needs 64-bit Windows 10 or 11 and no administrator rights. Remove it any time from Windows Settings, under Apps.

## How to use it

| Do this | Result |
|---|---|
| Point at the pill or the notch | The panel opens |
| Click a copied item | It is copied again; paste with <kbd>Ctrl</kbd>+<kbd>V</kbd> |
| <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Space</kbd> | Opens or closes the panel |
| Drag the pill or the notch | Slides it left or right |
| Settings icon | Pick low-end or high-end, set the animation speed, choose the size of the notch, pause saving, turn songs, volume and Claude news on or off, choose whether windows make room, hide it at the top, or start it with Windows |
| Right-click its icon near the clock | Quit |

## Rust or Basic?

The same app, built twice: first with HTML, CSS and JavaScript (Electron), then with everything behind the screen rewritten in Rust (Tauri). Measured on the same Windows machine:

| | Basic | Rust |
|---|---|---|
| Installer | 117 MB | **1.8 MB** |
| Installed | 361 MB | **5.1 MB** |
| Pill appears | 0.39 s | **0.08 s** |
| Ready to use | **0.80 s** | 1.05 s |
| Ready to use, very first start | **1.5 s** | 6.9 s |
| "Copied" shows after a copy | 0.47 s | **0.29 s** |
| Searching 100 long items | 0.58 ms | **0.10 ms** |
| Memory while closed, soon after starting, High-end | **10 MB** | 14 MB |
| Memory while closed, half a minute after use, Low-end | 36 MB | **8 MB** |
| Processor at rest (one core) | **1.0%** | 1.3% |

"Ready to use" and "Copied" include the opening animation at Normal speed. The two memory rows were measured at different moments, so they do not show what Low-end mode saves by itself. Memory is what the app holds in RAM while the island is closed: it hands back what it does not need, and uses more while it is open. The test is in [`bench/`](bench). The test machine has no graphics card; on a PC with one, both versions use more memory.

## Good to know

- It keeps text, and the last 12 pictures (24 MB in all). Files are not kept, and pictures cannot be pinned.
- Songs show for players that Windows itself knows about, such as Spotify, and browsers. Brightness shows for the built-in screen of a laptop, not for monitors.
- The island stays on the main screen. When you plug in a monitor or change screens, it moves there by itself.
- To update, open the new file. Your settings, pins and note stay.
- Copies that a password manager marks as private are skipped. For anything else private, turn off **Save what I copy** first.
- The AI page shows Claude Code and Codex when they run on Windows itself, not inside WSL. Claude's limits appear after you chat or press **Check my limits**, which sends one very short message on your own plan.
- Windows does not let it move programs that run as administrator.

## Build it yourself

```
git clone https://github.com/ibrahimali7777/Dynamic-island-for-windows-made-from-rust-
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
