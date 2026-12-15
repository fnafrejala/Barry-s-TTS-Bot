// Saves per-user and per-server settings to data.json so they survive restarts.
const fs = require('node:fs');
const path = require('node:path');

const FILE = process.env.DATA_FILE || path.join(__dirname, 'data.json');
let saved = {};
try { saved = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { /* first run, or an unreadable file */ }

let timer;
const stores = [];
function save() {
  clearTimeout(timer);
  timer = setTimeout(() => { // wait a moment so quick changes are written together
    const out = Object.fromEntries(stores.map(([name, s]) => [name, s.toJSON()]));
    try {
      fs.writeFileSync(`${FILE}.tmp`, JSON.stringify(out, null, 1));
      fs.renameSync(`${FILE}.tmp`, FILE);
    } catch (err) { console.error('Could not save settings:', err.message); }
  }, 500);
}

class SavedMap extends Map {
  set(k, v) { super.set(k, v); save(); return this; }
  delete(k) { const r = super.delete(k); save(); return r; }
  toJSON() { return Object.fromEntries(this); }
}
class SavedSet extends Set {
  add(v) { super.add(v); save(); return this; }
  delete(v) { const r = super.delete(v); save(); return r; }
  toJSON() { return [...this]; }
}

function savedMap(name) {
  const map = new SavedMap(Object.entries(saved[name] ?? {}));
  stores.push([name, map]);
  return map;
}
function savedSet(name) {
  const set = new SavedSet(saved[name] ?? []);
  stores.push([name, set]);
  return set;
}

process.on('exit', () => { /* flush a pending save */
  if (timer) {
    const out = Object.fromEntries(stores.map(([n, s]) => [n, s.toJSON()]));
    try { fs.writeFileSync(FILE, JSON.stringify(out, null, 1)); } catch { /* nothing more to do */ }
  }
});
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(0));

module.exports = { savedMap, savedSet, save };
