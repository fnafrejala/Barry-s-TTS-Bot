const SamJs = require('./sam.js');
const { numbersToWords } = require('./numbers');

const CHUNK = 60; // SAM has a small internal buffer, so long text is rendered in pieces

function clean(text) {
  const plain = text
    .replace(/https?:\/\/\S+/g, ' link ')
    .replace(/<a?:(\w+):\d+>/g, ' $1 ') // custom emoji -> its name
  return numbersToWords(plain)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '') // é -> e
    .replace(/[^a-zA-Z0-9 .,!?'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function chunks(text) {
  const out = [];
  let cur = '';
  for (const word of text.split(' ').flatMap(w => w.match(new RegExp(`.{1,${CHUNK}}`, 'g')) ?? [])) {
    if (cur && cur.length + word.length + 1 > CHUNK) { out.push(cur); cur = ''; }
    cur += (cur ? ' ' : '') + word;
  }
  if (cur) out.push(cur);
  return out;
}

/** Text -> 48 kHz stereo 16-bit PCM (what Discord wants), or null if nothing to say. */
function synth(text, voice) {
  const sam = new SamJs(voice);
  const parts = [];
  const log = console.log;
  console.log = () => {}; // this SAM build prints a lot of debug output
  try {
    for (const chunk of chunks(clean(text))) {
      try {
        const audio = sam.buf32(chunk);
        if (audio) parts.push(audio);
      } catch { /* skip pieces SAM can't pronounce */ }
    }
  } finally {
    console.log = log;
  }
  const total = parts.reduce((n, p) => n + p.length, 0);
  if (!total) return null;

  const input = new Float32Array(total);
  let offset = 0;
  for (const p of parts) { input.set(p, offset); offset += p.length; }

  return toDiscord(input);
}

// 22050 Hz mono floats -> 48000 Hz stereo 16-bit PCM
function toDiscord(input) {
  // Resample 22050 Hz mono -> 48000 Hz stereo
  const ratio = 22050 / 48000;
  const frames = Math.floor(input.length / ratio);
  const pcm = Buffer.alloc(frames * 4);
  for (let i = 0; i < frames; i++) {
    const pos = i * ratio;
    const a = Math.floor(pos);
    const b = Math.min(a + 1, input.length - 1);
    const s = input[a] + (input[b] - input[a]) * (pos - a);
    const v = Math.round(Math.max(-1, Math.min(1, s)) * 32767);
    pcm.writeInt16LE(v, i * 4);
    pcm.writeInt16LE(v, i * 4 + 2);
  }
  return pcm;
}

module.exports = { synth, toDiscord };
