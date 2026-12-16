// Runs before `npm run dist`: makes sure the scrcpy folder is in place.
const fs = require('fs');
const path = require('path');
const dir = path.join(__dirname, '..', 'scrcpy');
const missing = ['adb.exe', 'scrcpy.exe'].filter((f) => !fs.existsSync(path.join(dir, f)));
if (missing.length) {
  console.error(`\nCannot build: ${missing.join(' and ')} not found in ${dir}`);
  console.error('Copy the contents of your scrcpy folder (adb.exe, scrcpy.exe, DLLs, scrcpy-server...) into the "scrcpy" folder next to package.json, then run npm run dist again.\n');
  process.exit(1);
}
console.log('scrcpy folder found, building...');
