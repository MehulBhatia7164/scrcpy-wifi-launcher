# Scrcpy Wi-Fi Launcher

Mirror and control your Android phone on a Windows PC over Wi-Fi, without typing adb commands. A small desktop front end for [scrcpy](https://github.com/Genymobile/scrcpy).

## Screenshots

| Connect | Settings |
|---|---|
| ![Connect tab](docs/screenshots/connect.png) | ![Settings tab](docs/screenshots/settings.png) |

## Features

- Guided steps: check adb and scrcpy, pair, connect, start mirroring
- Switches the phone to port 5555, so next time the IP address is enough
- Options for max size, bit rate, screen off, keep awake and no audio
- Optional unlock with your PIN before mirroring (the PIN is never saved)
- Update scrcpy or adb from the Settings tab
- Live output log

## Download

Get the latest version from the [Releases page](https://github.com/MehulBhatia7164/scrcpy-wifi-launcher/releases).

- `Scrcpy-WiFi-Launcher-Setup-1.0.0.exe`: installer
- `Scrcpy-WiFi-Launcher.exe`: portable, no installation

The files are not code-signed, so Windows SmartScreen may warn you. Choose **More info > Run anyway** if you downloaded them from this repository.

## Requirements

- Windows 10 or 11, 64-bit
- An Android phone on the same network as the PC (Wireless debugging needs Android 11 or newer)

## How to use

1. On the phone, open **Settings > About phone** and tap **Build number** seven times.
2. In **Developer options**, turn on **Wireless debugging**.
3. First time only: tap **Pair device with pairing code** and enter that IP:port and code in the app.
4. Enter the IP:port from the main Wireless debugging screen and press **Connect**.
5. Press **Start scrcpy**.

Some phones need extra permissions (for example "USB debugging (Security settings)" on Xiaomi) before the PC can control them.

## Security note

The app runs `adb tcpip 5555`, which leaves adb listening on your network. Use it only on a Wi-Fi network you trust, and restart the phone or turn off debugging when you are done.

## Build from source

### 1. Install the tools

- [Node.js](https://nodejs.org) (LTS)
- [Git](https://git-scm.com) (or download the source as a ZIP)
- [Inno Setup](https://jrsoftware.org/isinfo.php), only for the installer

### 2. Get the code

```bash
git clone https://github.com/MehulBhatia7164/scrcpy-wifi-launcher.git
cd scrcpy-wifi-launcher
npm ci
```

### 3. Add scrcpy

scrcpy and adb are not stored in this repository.

1. Download `scrcpy-win64-vX.Y.zip` from the [scrcpy releases](https://github.com/Genymobile/scrcpy/releases).
2. Create a folder named `scrcpy` next to `package.json`.
3. Copy everything from inside the ZIP into it, so that `scrcpy/adb.exe` and `scrcpy/scrcpy.exe` exist.

### 4. Run

```bash
npm start
```

### 5. Build

Portable exe, created at `dist/Scrcpy-WiFi-Launcher.exe`:

```bash
npm run dist
```

Installer:

```bash
npm run dist:dir
```

Then open `installer/scrcpy-wifi-launcher.iss` in Inno Setup and press **Compile** (Ctrl+F9). The result is `dist/Scrcpy-WiFi-Launcher-Setup-1.0.0.exe`.

## Troubleshooting

- **Build fails with a symlink error or the exe has the Electron icon:** turn on Windows Developer Mode or run the terminal as Administrator. If needed, delete `dist` and `%LOCALAPPDATA%\electron-builder\Cache\winCodeSign`, then build again.
- **Cannot connect:** check that both devices are on the same network. The Wireless debugging port changes, so read it again from the phone.

## Where data is stored

Settings and the copied tools are in `%APPDATA%\scrcpy-wifi-launcher`.

## License

[Apache License 2.0](LICENSE). See [NOTICE](NOTICE) for third-party software. This is an unofficial project, not affiliated with Genymobile or Google.
