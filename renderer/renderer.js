const $ = (id) => document.getElementById(id);
const state = { toolsOk: false, connected: false, running: false, target: '' };

/* ---------- helpers ---------- */
function log(line) {
  const el = $('log');
  el.textContent += line + '\n';
  el.scrollTop = el.scrollHeight;
}
function setMsg(id, text, kind) {
  const el = $(id);
  el.textContent = text || '';
  el.className = 'msg' + (kind ? ' ' + kind : '');
}
function setStep(id, kind) {
  $(id).classList.remove('ok', 'bad', 'busy', 'skip');
  if (kind) $(id).classList.add(kind);
}
function lock(id, locked) {
  $(id).classList.toggle('locked', locked);
}
const validAddr = (s) => /^[\w.\-]+:\d{2,5}$/.test(s);
const validHost = (s) => /^[\w.\-]+(:\d{2,5})?$/.test(s);

/* ---------- tabs ---------- */
function showTab(name) {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === name));
  $('tab-connect').classList.toggle('hidden', name !== 'connect');
  $('tab-settings').classList.toggle('hidden', name !== 'settings');
  if (name === 'connect') checkTools();
}
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => showTab(t.dataset.tab)));
$('goto-settings').addEventListener('click', () => showTab('settings'));

/* ---------- step 1 + 2: check tools ---------- */
async function checkTools() {
  setMsg('adb-msg', 'Checking...');
  setMsg('scrcpy-msg', 'Checking...');
  const r = await window.api.checkTools();

  if (r.adb.found) {
    setStep('st-adb', 'ok');
    setMsg('adb-msg', `Found in ${r.folder}\n${r.adb.version || ''}`, 'ok');
  } else {
    setStep('st-adb', 'bad');
    setMsg('adb-msg', `adb.exe is not in ${r.folder}`, 'bad');
  }

  if (r.scrcpy.found) {
    setStep('st-scrcpy', 'ok');
    setMsg('scrcpy-msg', r.scrcpy.version || 'Found', 'ok');
  } else {
    setStep('st-scrcpy', 'bad');
    setMsg('scrcpy-msg', `scrcpy.exe is not in ${r.folder}`, 'bad');
  }

  state.toolsOk = r.adb.found && r.scrcpy.found;
  $('goto-settings').classList.toggle('hidden', state.toolsOk);
  refreshLocks();
}
function refreshLocks() {
  lock('st-pair', !state.toolsOk);
  lock('st-connect', !state.toolsOk);
  lock('st-launch', !(state.toolsOk && state.connected));
}

/* ---------- step 3: pair ---------- */
$('pair-addr').addEventListener('input', () => {
  const host = $('pair-addr').value.split(':')[0].trim();
  const c = $('conn-addr');
  if (host && (!c.value || !c.value.includes(':') || c.dataset.auto === '1')) {
    c.value = host + ':';
    c.dataset.auto = '1';
  }
});
$('conn-addr').addEventListener('input', () => { $('conn-addr').dataset.auto = '0'; });

$('btn-pair').addEventListener('click', async () => {
  const addr = $('pair-addr').value.trim();
  const code = $('pair-code').value.trim();
  if (!validAddr(addr)) return setMsg('pair-msg', 'Enter the pairing address as IP:port, for example 192.168.1.25:37891.', 'bad');
  if (!/^\d{6}$/.test(code)) return setMsg('pair-msg', 'The pairing code is 6 digits.', 'bad');

  setStep('st-pair', 'busy');
  setMsg('pair-msg', 'Pairing...');
  $('btn-pair').disabled = true;
  const r = await window.api.pair(addr, code);
  $('btn-pair').disabled = false;
  log(`> adb pair ${addr}\n${r.out}`);
  setStep('st-pair', r.ok ? 'ok' : 'bad');
  setMsg('pair-msg', r.ok ? 'Paired. Now enter the connect address in step 4.' : r.out, r.ok ? 'ok' : 'bad');
  if (r.ok) $('conn-addr').focus();
});

$('btn-skip-pair').addEventListener('click', () => {
  setStep('st-pair', 'skip');
  setMsg('pair-msg', 'Skipped.');
  $('conn-addr').focus();
});

/* ---------- step 4: connect ---------- */
$('btn-connect').addEventListener('click', async () => {
  const addr = $('conn-addr').value.trim().replace(/:$/, '');
  if (!validHost(addr)) return setMsg('conn-msg', 'Enter the phone IP, for example 192.168.1.25 (or IP:port).', 'bad');

  state.connected = false;
  state.target = '';
  refreshLocks();
  setStep('st-connect', 'busy');
  setMsg('conn-msg', 'Connecting...');
  $('btn-connect').disabled = true;
  const r = await window.api.connect(addr);
  $('btn-connect').disabled = false;
  state.connected = r.ok;
  state.target = r.target || '';
  setStep('st-connect', r.ok ? 'ok' : 'bad');
  setMsg('conn-msg', r.ok ? `Connected on ${r.target}` : r.out, r.ok ? 'ok' : 'bad');
  if (r.ok) {
    $('conn-addr').value = r.host;
    window.api.setSettings({ lastConnect: r.host });
    $('o-pin').focus();
  }
  refreshLocks();
});

/* ---------- step 5: launch ---------- */
function readOpts() {
  return {
    maxSize: $('o-size').value.trim(),
    bitrate: $('o-rate').value.trim(),
    turnScreenOff: $('o-off').checked,
    stayAwake: $('o-awake').checked,
    noAudio: $('o-noaudio').checked,
  };
}
['o-size', 'o-rate', 'o-off', 'o-awake', 'o-noaudio'].forEach((id) =>
  $(id).addEventListener('change', () => window.api.setSettings(readOpts()))
);
function setRunning(on) {
  state.running = on;
  $('btn-launch').classList.toggle('hidden', on);
  $('btn-stop').classList.toggle('hidden', !on);
  setStep('st-launch', on ? 'ok' : null);
}
$('o-unlock').addEventListener('change', () => {
  $('unlock-opts').classList.toggle('hidden', !$('o-unlock').checked);
  window.api.setSettings({ unlockLocked: $('o-unlock').checked });
  if ($('o-unlock').checked) $('o-pin').focus();
});
$('o-wakeoff').addEventListener('change', () => window.api.setSettings({ wakeOnlyIfOff: $('o-wakeoff').checked }));

/* unlock button: green only while a valid PIN is in the box */
let unlocking = false;
function refreshUnlockBtn() {
  $('btn-unlock').disabled = unlocking || !/^\d{1,16}$/.test($('o-pin').value.trim());
}
async function unlockNow() {
  if ($('btn-unlock').disabled) return;
  if (!state.target) return setMsg('unlock-msg', 'Connect first (step 4).', 'bad');
  unlocking = true;
  refreshUnlockBtn();
  setMsg('unlock-msg', 'Unlocking the phone...');
  const u = await window.api.unlock(state.target, $('o-pin').value.trim(), $('o-wakeoff').checked);
  unlocking = false;
  refreshUnlockBtn();
  setMsg('unlock-msg', u.ok ? u.out : `Unlock failed: ${u.out}`, u.ok ? 'ok' : 'bad');
}
$('o-pin').addEventListener('input', () => { setMsg('unlock-msg', ''); refreshUnlockBtn(); });
$('o-pin').addEventListener('keydown', (e) => { if (e.key === 'Enter') unlockNow(); });
$('btn-unlock').addEventListener('click', unlockNow);

$('btn-launch').addEventListener('click', async () => {
  if (!state.target) return setMsg('launch-msg', 'Connect first (step 4).', 'bad');
  const needUnlock = $('o-unlock').checked;
  const pin = $('o-pin').value.trim();
  if (needUnlock && !/^\d{1,16}$/.test(pin)) return setMsg('launch-msg', 'Enter the PIN (digits only) or untick the unlock option.', 'bad');

  $('btn-launch').disabled = true;
  if (needUnlock) {
    setMsg('launch-msg', 'Unlocking the phone...');
    const u = await window.api.unlock(state.target, pin, $('o-wakeoff').checked);
    if (!u.ok) {
      $('btn-launch').disabled = false;
      return setMsg('launch-msg', `Unlock failed: ${u.out}`, 'bad');
    }
  }
  setMsg('launch-msg', 'Starting scrcpy...');
  const r = await window.api.launch(state.target, readOpts());
  $('btn-launch').disabled = false;
  setMsg('launch-msg', r.ok ? 'Running. Close the scrcpy window or press Stop to end.' : r.out, r.ok ? 'ok' : 'bad');
  if (r.ok) {
    $('o-pin').value = '';
    refreshUnlockBtn();
    setRunning(true);
  }
});
$('btn-stop').addEventListener('click', () => window.api.stop());
window.api.onExit((code) => {
  setRunning(false);
  setMsg('launch-msg', code === 0 || code === null ? 'scrcpy closed.' : `scrcpy exited with code ${code}. See the output below.`, code ? 'bad' : '');
});
window.api.onLog(log);
$('clear-log').addEventListener('click', () => { $('log').textContent = ''; });

/* ---------- settings ---------- */
$('btn-pick').addEventListener('click', async () => {
  const s = await window.api.pickFolder();
  if (s) { $('folder').value = s.folder; setMsg('folder-msg', 'Folder saved.', 'ok'); }
});
$('btn-open').addEventListener('click', () => window.api.openFolder());

window.api.onProgress(({ text, pct }) => {
  $('bar').classList.remove('hidden');
  $('bar-fill').style.width = `${Math.round(pct * 100)}%`;
  setMsg('upd-msg', text);
});
async function doUpdate(fn) {
  $('btn-upd-scrcpy').disabled = $('btn-upd-adb').disabled = true;
  setMsg('upd-msg', 'Starting...');
  const r = await fn();
  $('btn-upd-scrcpy').disabled = $('btn-upd-adb').disabled = false;
  $('bar').classList.add('hidden');
  setMsg('upd-msg', r.out, r.ok ? 'ok' : 'bad');
  if (r.ok) setRunning(false);
}
$('btn-upd-scrcpy').addEventListener('click', () => doUpdate(window.api.updateScrcpy));
$('btn-upd-adb').addEventListener('click', () => doUpdate(window.api.updateAdb));

/* ---------- init ---------- */
(async function init() {
  const s = await window.api.getSettings();
  $('folder').value = s.folder;
  $('conn-addr').value = s.lastConnect || '';
  $('o-size').value = s.maxSize;
  $('o-rate').value = s.bitrate;
  $('o-off').checked = s.turnScreenOff;
  $('o-awake').checked = s.stayAwake;
  $('o-noaudio').checked = s.noAudio;
  $('o-unlock').checked = s.unlockLocked;
  $('o-wakeoff').checked = s.wakeOnlyIfOff;
  $('unlock-opts').classList.toggle('hidden', !s.unlockLocked);
  refreshLocks();
  checkTools();
})();
