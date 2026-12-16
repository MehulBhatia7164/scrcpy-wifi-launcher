const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn, execFile } = require('child_process');
const { pipeline } = require('stream/promises');
const { Readable } = require('stream');

let win = null;
let scrcpyProc = null;

/* ---------- settings ---------- */
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const defaults = () => ({
  folder: path.join(app.getPath('userData'), 'scrcpy'),
  lastConnect: '',
  maxSize: '',
  bitrate: '',
  turnScreenOff: false,
  stayAwake: false,
  noAudio: false,
  unlockLocked: false,
  wakeOnlyIfOff: true,
});
function getSettings() {
  try {
    return { ...defaults(), ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) };
  } catch {
    return defaults();
  }
}
function saveSettings(patch) {
  const next = { ...getSettings(), ...patch };
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(next, null, 2));
  return next;
}
/* Bundled scrcpy folder (copied in at build time, or ./scrcpy while developing) */
const bundledDir = () =>
  app.isPackaged ? path.join(process.resourcesPath, 'scrcpy') : path.join(__dirname, 'scrcpy');
function seedBundled() {
  // Portable builds run from a temp folder, so copy the bundled tools to a
  // permanent place once. Updates then persist between runs.
  const src = bundledDir();
  const dest = defaults().folder;
  const has = (d) => fs.existsSync(path.join(d, 'adb.exe')) && fs.existsSync(path.join(d, 'scrcpy.exe'));
  if (has(src) && !has(dest)) {
    fs.mkdirSync(dest, { recursive: true });
    fs.cpSync(src, dest, { recursive: true, force: true });
  }
}
const adbPath = () => path.join(getSettings().folder, 'adb.exe');
const scrcpyPath = () => path.join(getSettings().folder, 'scrcpy.exe');

/* ---------- helpers ---------- */
function run(file, args, timeout = 20000) {
  return new Promise((resolve) => {
    execFile(
      file,
      args,
      { cwd: getSettings().folder, timeout, windowsHide: true },
      (err, stdout, stderr) => resolve({ ok: !err, out: `${stdout || ''}${stderr || ''}`.trim() })
    );
  });
}
const send = (channel, payload) => win && !win.isDestroyed() && win.webContents.send(channel, payload);

/* ---------- window ---------- */
function createWindow() {
  win = new BrowserWindow({
    width: 880,
    height: 760,
    minWidth: 720,
    minHeight: 600,
    backgroundColor: '#14181f',
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}
app.whenReady().then(() => {
  try { seedBundled(); } catch (err) { console.error('Could not copy bundled scrcpy:', err); }
  createWindow();
});
app.on('window-all-closed', () => {
  if (scrcpyProc) scrcpyProc.kill();
  app.quit();
});

/* ---------- IPC: settings ---------- */
ipcMain.handle('settings:get', () => getSettings());
ipcMain.handle('settings:set', (_e, patch) => saveSettings(patch));
ipcMain.handle('folder:pick', async () => {
  const r = await dialog.showOpenDialog(win, {
    properties: ['openDirectory', 'createDirectory'],
    defaultPath: getSettings().folder,
  });
  if (r.canceled || !r.filePaths[0]) return null;
  return saveSettings({ folder: r.filePaths[0] });
});
ipcMain.handle('folder:open', () => {
  const f = getSettings().folder;
  fs.mkdirSync(f, { recursive: true });
  shell.openPath(f);
});

/* ---------- IPC: check tools ---------- */
ipcMain.handle('tools:check', async () => {
  const result = { folder: getSettings().folder, adb: { found: false }, scrcpy: { found: false } };
  if (fs.existsSync(adbPath())) {
    result.adb.found = true;
    const v = await run(adbPath(), ['version'], 8000);
    result.adb.version = (v.out.split(/\r?\n/)[0] || '').replace('Android Debug Bridge version ', '');
  }
  if (fs.existsSync(scrcpyPath())) {
    result.scrcpy.found = true;
    const v = await run(scrcpyPath(), ['--version'], 8000);
    result.scrcpy.version = (v.out.split(/\r?\n/)[0] || '').split(' ').slice(0, 2).join(' ');
  }
  return result;
});

/* ---------- IPC: adb ---------- */
ipcMain.handle('adb:pair', async (_e, { hostPort, code }) => {
  const r = await run(adbPath(), ['pair', hostPort, code], 30000);
  return { ok: /successfully paired/i.test(r.out), out: r.out || 'No response from adb.' };
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isConnected = (r) => /connected to/i.test(r.out) && !/cannot|failed|unable/i.test(r.out);

// Accepts "IP" or "IP:port".
//  - IP:port (fresh Wireless debugging port): connect, switch the phone to
//    adb tcpip 5555, then reconnect on 5555.
//  - IP or IP:5555: connect straight to 5555.
ipcMain.handle('adb:connect', async (_e, { address }) => {
  const m = /^([\w.\-]+)(?::(\d{2,5}))?$/.exec(String(address || '').trim());
  if (!m) return { ok: false, out: 'Enter the phone IP, or IP:port.' };
  const host = m[1];
  const port = m[2] || '5555';
  const adb = async (args, timeout) => {
    send('log', `> adb ${args.join(' ')}`);
    const r = await run(adbPath(), args, timeout);
    if (r.out) send('log', r.out);
    return r;
  };

  if (port !== '5555') {
    const first = await adb(['connect', `${host}:${port}`]);
    if (!isConnected(first)) return { ok: false, out: first.out || 'No response from adb.' };
    await adb(['-s', `${host}:${port}`, 'tcpip', '5555']);
    await sleep(2000);
    await adb(['disconnect', `${host}:${port}`], 8000);
  }

  let last = { out: '' };
  for (let i = 0; i < 5; i++) {
    last = await adb(['connect', `${host}:5555`]);
    if (isConnected(last)) return { ok: true, out: last.out, target: `${host}:5555`, host };
    await sleep(1500);
  }
  return { ok: false, out: last.out || 'No response from adb.' };
});

// Wake the phone, swipe up, type the PIN, press Enter.
ipcMain.handle('adb:unlock', async (_e, { target, pin, wakeOnlyIfOff }) => {
  if (!/^\d{1,16}$/.test(String(pin))) return { ok: false, out: 'The PIN must be digits only.' };
  const sh = (...a) => run(adbPath(), ['-s', target, 'shell', ...a], 10000);
  send('log', '> unlocking phone (wake, swipe, PIN, enter)');
  const steps = [
    async () => {
      if (wakeOnlyIfOff) {
        const p = await sh('dumpsys', 'power');
        if (p.ok && /mWakefulness=Awake|Display Power: state=ON/.test(p.out)) {
          send('log', 'Screen is already on, not waking it.');
          return { ok: true };
        }
      }
      return sh('input', 'keyevent', '224');
    },
    async () => { await sleep(300); return sh('input', 'swipe', '500', '1800', '500', '600'); },
    async () => { await sleep(1000); return sh('input', 'text', String(pin)); },
    () => sh('input', 'keyevent', '66'),
  ];
  for (const step of steps) {
    const r = await step();
    if (!r.ok) return { ok: false, out: r.out || 'adb command failed. Is the phone still connected?' };
  }
  return { ok: true, out: 'Unlock sent.' };
});
ipcMain.handle('adb:devices', async () => run(adbPath(), ['devices']));
ipcMain.handle('adb:disconnect', async () => run(adbPath(), ['disconnect']));

/* ---------- IPC: scrcpy ---------- */
ipcMain.handle('scrcpy:launch', (_e, { target, opts }) => {
  if (scrcpyProc) return { ok: false, out: 'scrcpy is already running.' };
  if (!fs.existsSync(scrcpyPath())) return { ok: false, out: 'scrcpy.exe not found.' };

  const args = ['-s', target];
  const size = parseInt(opts.maxSize, 10);
  if (size > 0) args.push('--max-size', String(size));
  const rate = parseInt(opts.bitrate, 10);
  if (rate > 0) args.push('--video-bit-rate', `${rate}M`);
  if (opts.turnScreenOff) args.push('--turn-screen-off');
  if (opts.stayAwake) args.push('--stay-awake');
  if (opts.noAudio) args.push('--no-audio');

  send('log', `> scrcpy ${args.join(' ')}`);
  scrcpyProc = spawn(scrcpyPath(), args, {
    cwd: getSettings().folder,
    env: { ...process.env, ADB: adbPath() },
  });
  const pipeLog = (d) => d.toString().split(/\r?\n/).filter(Boolean).forEach((l) => send('log', l));
  scrcpyProc.stdout.on('data', pipeLog);
  scrcpyProc.stderr.on('data', pipeLog);
  scrcpyProc.on('error', (err) => {
    send('log', `Could not start scrcpy: ${err.message}`);
    scrcpyProc = null;
    send('scrcpy:exit', -1);
  });
  scrcpyProc.on('exit', (code) => {
    scrcpyProc = null;
    send('scrcpy:exit', code);
  });
  return { ok: true, out: 'scrcpy started.' };
});
ipcMain.handle('scrcpy:stop', () => {
  if (scrcpyProc) scrcpyProc.kill();
  return true;
});

/* ---------- IPC: updates ---------- */
async function download(url, dest, label) {
  const res = await fetch(url, { headers: { 'User-Agent': 'scrcpy-wifi-launcher' } });
  if (!res.ok) throw new Error(`Download failed (HTTP ${res.status})`);
  const total = Number(res.headers.get('content-length')) || 0;
  let got = 0;
  const stream = Readable.fromWeb(res.body);
  stream.on('data', (c) => {
    got += c.length;
    if (total) send('update:progress', { text: `${label} ${Math.round((got / total) * 100)}%`, pct: got / total });
  });
  await pipeline(stream, fs.createWriteStream(dest));
}
function extract(zip, dir) {
  const q = (s) => s.replace(/'/g, "''");
  return run(
    'powershell.exe',
    ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${q(zip)}' -DestinationPath '${q(dir)}' -Force`],
    180000
  );
}
async function prepareForUpdate() {
  if (scrcpyProc) {
    scrcpyProc.kill();
    await new Promise((r) => setTimeout(r, 500));
  }
  if (fs.existsSync(adbPath())) await run(adbPath(), ['kill-server'], 8000);
}

ipcMain.handle('update:scrcpy', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scrcpy-upd-'));
  try {
    send('update:progress', { text: 'Looking for the latest scrcpy...', pct: 0 });
    const rel = await fetch('https://api.github.com/repos/Genymobile/scrcpy/releases/latest', {
      headers: { 'User-Agent': 'scrcpy-wifi-launcher', Accept: 'application/vnd.github+json' },
    });
    if (!rel.ok) throw new Error(`GitHub returned HTTP ${rel.status}`);
    const data = await rel.json();
    const asset = data.assets.find((a) => /^scrcpy-win64-v.+\.zip$/.test(a.name));
    if (!asset) throw new Error('No Windows 64-bit build found in the latest release.');

    const zip = path.join(tmp, asset.name);
    await download(asset.browser_download_url, zip, `Downloading ${data.tag_name}`);
    send('update:progress', { text: 'Extracting...', pct: 1 });
    const ex = await extract(zip, path.join(tmp, 'x'));
    if (!ex.ok) throw new Error(`Extract failed: ${ex.out}`);

    const root = path.join(tmp, 'x');
    const top = fs.readdirSync(root).find((n) => fs.statSync(path.join(root, n)).isDirectory());
    const src = top ? path.join(root, top) : root;

    await prepareForUpdate();
    fs.mkdirSync(getSettings().folder, { recursive: true });
    fs.cpSync(src, getSettings().folder, { recursive: true, force: true });
    return { ok: true, out: `scrcpy ${data.tag_name} installed (includes adb).` };
  } catch (err) {
    return { ok: false, out: err.message };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

ipcMain.handle('update:adb', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'adb-upd-'));
  try {
    const zip = path.join(tmp, 'platform-tools.zip');
    await download('https://dl.google.com/android/repository/platform-tools-latest-windows.zip', zip, 'Downloading adb');
    send('update:progress', { text: 'Extracting...', pct: 1 });
    const ex = await extract(zip, path.join(tmp, 'x'));
    if (!ex.ok) throw new Error(`Extract failed: ${ex.out}`);

    const src = path.join(tmp, 'x', 'platform-tools');
    await prepareForUpdate();
    fs.mkdirSync(getSettings().folder, { recursive: true });
    for (const f of ['adb.exe', 'AdbWinApi.dll', 'AdbWinUsbApi.dll', 'libwinpthread-1.dll']) {
      if (fs.existsSync(path.join(src, f))) fs.copyFileSync(path.join(src, f), path.join(getSettings().folder, f));
    }
    return { ok: true, out: 'adb updated to the latest platform-tools.' };
  } catch (err) {
    return { ok: false, out: err.message };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
