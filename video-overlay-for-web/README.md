# Video Overlay for Web

Watch a YouTube video or a Twitch stream in a small floating window while you play. The window stays on top of your
game and lets every click and mouse movement pass straight through, so it never gets in the way of your aim.

Built for one thing: keeping a video on screen without touching your gameplay. The settings panel is a simple dark
window you can open from anywhere with a hotkey.

- Always on top, borderless option, opacity, remembers position and size, multi-monitor
- Click-through with real OS-level mouse passthrough; never takes keyboard focus
- Cinematic lighting: optional soft glow that follows the video colors (off by default)
- Global hotkeys: `Ctrl+Shift+F8` settings, `Ctrl+Shift+F9` click-through, `Ctrl+Shift+F10` show/hide
- Lives in the tray / menu bar, optional start at login

## Install

You need **Node.js 22 LTS** and **Chrome 116+**. (Node 26 can fail to download Electron, so use 22.)

### Windows 10 / 11

Install Node 22 LTS from nodejs.org. Download the code (**Code, Download ZIP**) and unzip it anywhere you like.

**Open PowerShell inside the project folder:** open the unzipped folder in File Explorer, click the address bar,
type `powershell` and press Enter. Then paste these lines one by one:

```
npm install
npm start
```

A tray icon appears and settings open on first launch. Next time: open PowerShell in the folder the same way and run
`npm start`.

Optional, installer or portable exe: run `npm run dist` (output in the `dist` folder). It is unsigned, so SmartScreen
may warn: choose **More info**, then **Run anyway**.

### macOS

Download the code (**Code, Download ZIP** on GitHub) and unzip it anywhere you like.

**1. Install Node 22** (skip if `node -v` already shows v22). Paste these lines one by one in Terminal:

```
brew install nvm
nvm install 22
nvm use 22
```

No Homebrew? Install Node 22 LTS from nodejs.org instead.

**2. Open the project folder in Terminal.** Type `cd` and a space, then drag the unzipped project folder from
Finder into the Terminal window and press Enter. (Or type the path yourself, e.g. `cd ~/Documents/chrome-video-overlay`.)

**3. Install and run:**

```
npm install
npm start
```

If you see *"Electron failed to install correctly"*, run these two lines:

```
node node_modules/electron/install.js
npm start
```

A menu-bar icon appears and settings open on first launch. Keep the Terminal open while using `npm start`.
Next time: open Terminal, run `nvm use 22`, do step 2 again, then `npm start`.

Hotkeys: on most Mac keyboards hold `Fn` as well, or use the menu-bar icon.

Optional, a normal background app: run `npm run dist:mac`, open the `.dmg` in the `dist` folder, drag the app to
Applications. It is unsigned: the first time, right-click the app and choose **Open**.

### Chrome extension (both systems)

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and select the `extension` folder. Pin the icon.
3. Open a video and click the icon (or `Alt+Shift+O`, `Option+Shift+O` on Mac). The badge shows **LIVE** when it works.
   Click again to stop. Chrome requires this click each time.

## Use

- **Mouse click-through** in the settings (or `Ctrl+Shift+F9`) lets clicks pass through the video to the game.
  Turn it off to drag the video or resize it from its bottom-right corner.
- **Start when I log in** keeps the app running quietly (installed app only, not `npm start`).
- Settings are saved automatically in the app's user-data folder (`settings.json`, `overlay.log`).

## How it works

```
Chrome tab -> tabCapture -> extension -> local WebRTC -> overlay window (Electron)
                              \__ WebSocket signalling on 127.0.0.1:47615 __/
```

Audio and video travel in one stream, so they stay in sync. Everything stays on your machine, and the local server
accepts only the desktop app and Chrome extensions, not web pages. Live streams work like any other video.

## Limits

- Games in **exclusive fullscreen** cannot show any overlay. Use borderless / fullscreen-windowed mode.
- **DRM-protected video** (e.g. Netflix) may show black. DRM is not bypassed.
- Videos inside iframes are shown as the whole tab, uncropped.
- Some games lock the mouse cursor; use the hotkeys or the tray icon instead of clicking the settings window.
- Developed and unit-tested on Linux. Click-through, hotkeys and always-on-top over a real game have not been
  verified on macOS or Windows yet; please open an issue if something is off.
- Some anti-cheat systems dislike any overlay. Check your game's rules.

## Development

```
npm test           # unit tests
test/e2e/run.sh    # Linux smoke test with a simulated Chrome source
```

## License

MIT
