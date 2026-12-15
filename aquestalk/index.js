const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { toKoe } = require('./kana');

const VOICES = ['f1', 'f2', 'f3', 'm1', 'm2', 'r1', 'dvd', 'imd1', 'jgr'];
const dllPath = voice => path.join(__dirname, 'aqtk1', voice, 'AquesTalk.dll');

// The DLLs are 32-bit, so they need the 32-bit PowerShell that comes with Windows
const root = process.env.SystemRoot || 'C:\\Windows';
const wow = path.join(root, 'SysWOW64', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const POWERSHELL = fs.existsSync(wow) ? wow : 'powershell.exe';

/** Returns a reason AquesTalk can't be used, or null. */
function problem(voice) {
  if (process.platform !== 'win32') return 'AquesTalk only works when the bot runs on Windows.';
  if (!fs.existsSync(dllPath(voice))) return `Missing aquestalk/aqtk1/${voice}/AquesTalk.dll. Unzip aqtk1.zip into the aquestalk folder.`;
  return null;
}

/** Text -> WAV file contents (8 kHz mono), or null if there is nothing to say. */
async function aquesWav(text, voice = 'f1') {
  const reason = problem(voice);
  if (reason) throw new Error(reason);
  const koe = await toKoe(text);
  if (!koe) return null;
  const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'synth.ps1'),
    '-Dll', dllPath(voice), '-Text', Buffer.from(koe, 'utf8').toString('base64')];
  return new Promise((resolve, reject) => {
    execFile(POWERSHELL, args, { encoding: 'buffer', maxBuffer: 2e7, timeout: 15000, windowsHide: true },
      (err, stdout, stderr) => (err ? reject(new Error(stderr.toString().trim() || err.message)) : resolve(stdout)));
  });
}

module.exports = { VOICES, problem, aquesWav };
