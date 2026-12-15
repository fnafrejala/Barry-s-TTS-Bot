const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const ffmpeg = require('ffmpeg-static');

const DIR = path.join(__dirname, 'aud');
const CLIP_SECONDS = 10;  // long clips are cut off
const MAX_CLIPS = 5;      // per message
const MAX_RMS = 5000;     // loud clips are turned down to this level

// word -> file, e.g. "[slap].mp3" is triggered by "slap"
const sounds = new Map();
const BOOTUP = path.join(__dirname, 'Bootup.mp3');
if (fs.existsSync(DIR)) {
  for (const file of fs.readdirSync(DIR)) {
    if (!/\.(mp3|wav|ogg|m4a)$/i.test(file)) continue;
    const name = file.slice(0, -path.extname(file).length)
      .toLowerCase().replace(/^\[(.*)\]$/, '$1').replace(/\s+/g, '_');
    sounds.set(name, path.join(DIR, file));
  }
}

function findSound(word) {
  const w = word.toLowerCase();
  if (sounds.has(w)) return w;
  const bare = w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''); // "bruh!!" -> "bruh"
  return sounds.has(bare) ? bare : null;
}

const cache = new Map();
function decode(name) {
  if (!cache.has(name)) {
    cache.set(name, new Promise(resolve => {
      const args = ['-v', 'error', '-i', name === BOOTUP ? BOOTUP : sounds.get(name), '-t', String(name === BOOTUP ? 30 : CLIP_SECONDS),
        '-f', 's16le', '-ar', '48000', '-ac', '2', 'pipe:1'];
      execFile(ffmpeg, args, { encoding: 'buffer', maxBuffer: 8e6 }, (err, pcm) => {
        if (err) {
          console.error(`Could not play ${name}:`, err.message);
          cache.delete(name);
          return resolve(null);
        }
        let sum = 0;
        for (let i = 0; i + 1 < pcm.length; i += 2) sum += pcm.readInt16LE(i) ** 2;
        const gain = Math.min(1, MAX_RMS / Math.sqrt(sum / (pcm.length / 2) || 1));
        if (gain < 1) for (let i = 0; i + 1 < pcm.length; i += 2) pcm.writeInt16LE(Math.round(pcm.readInt16LE(i) * gain), i);
        resolve(pcm);
      });
    }));
  }
  return cache.get(name);
}

/** Like synth(), but words that match a sound name play that sound instead. */
async function memeSynth(text, say) {
  const parts = [];
  let words = [];
  let clips = 0;
  const flush = async () => {
    if (words.length) parts.push(await say(words.join(' ')));
    words = [];
  };
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const name = clips < MAX_CLIPS ? findSound(word) : null;
    if (!name) { words.push(word); continue; }
    await flush();
    clips++;
    parts.push(await decode(name));
  }
  await flush();
  const audio = parts.filter(Boolean);
  return audio.length ? Buffer.concat(audio) : null;
}

module.exports = { BOOTUP, sounds, findSound, decode, memeSynth };
