# Dynamic Island for Windows

A black pill at the top of the screen that opens into a panel with your copied text, folders, a note and a focus timer.

- `basic/`: HTML, CSS and JavaScript version (Electron)
- `rust/`: Rust version (Tauri). It uses the same screen from `basic/src`, with everything behind it in Rust
- `bench/`: measures both on the same Windows machine

## Use it

| Do this | Result |
|---|---|
| Move the mouse onto the island | It opens |
| Click a copied item | It is copied again; paste with Ctrl+V |
| Click a folder | It opens in File Explorer |
| Ctrl+Shift+Space | Opens or closes it from the keyboard |
| Drag the island | Slides it left or right |
| Settings, top right | Pause saving, windows below the island, move to centre, quit |

Copied text is kept in memory only and is gone when the app closes. Pinned items, folders and the note are encrypted for your Windows user.

## Build

Every push builds and tests both installers on Windows; see the Actions tab.

- Basic: `cd basic`, `npm ci`, then `npm start` or `npm run build`
- Rust: `cd rust`, `cargo test --lib`, then `npx @tauri-apps/cli@2 build`

`npm run test:app` drives the real basic app. It needs Playwright and overwrites your clipboard while it runs.
