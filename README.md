# Dynamic Island for Windows

A floating black pill at the top of the screen that keeps your copied text, a quick note and a focus timer close by.

- `basic/`: HTML, CSS and JavaScript version (Electron)
- Rust version: planned next, reusing the same screen

## Run the basic version

1. Install [Node.js](https://nodejs.org) (LTS).
2. In a terminal:

```
cd basic
npm install
npm start
```

## Use it

| Do this | Result |
|---|---|
| Move the mouse onto the island | It opens |
| Click a copied item | It is copied again; paste with Ctrl+V |
| Ctrl+Shift+Space | Opens or closes it from the keyboard |
| Drag the top bar | Slides it left or right |
| Right-click the tray icon | Hide, move back to centre, or quit |

Copied text is kept in memory only and is gone when the app closes. Pinned items and the note are saved unencrypted on your computer, so don't pin passwords.

## Test

`npm test` checks the history logic. `npm run test:app` drives the real app and needs Playwright.
It overwrites your clipboard while it runs.
