const path = require('node:path');
const { Worker } = require('node:worker_threads');
const { execFile } = require('node:child_process');
const ffmpeg = require('ffmpeg-static');
const { synth: samSynth, toDiscord } = require('./tts');
const { aquesWav } = require('./aquestalk');

const ENGINES = { sam: 'SAM (retro robot)', espeak: 'eSpeak (many languages)', google: 'Google (natural, online)', aquestalk: 'AquesTalk (Yukkuri, Japanese)' };

// SAM cleans its own text; the other engines can read any alphabet and numbers
const tidy = text => text.replace(/https?:\/\/\S+/g, ' link ').replace(/<a?:(\w+):\d+>/g, ' $1 ').trim();

// ---- eSpeak ----
let worker;
let nextId = 0;
const jobs = new Map(); // callback id -> { chunks, resolve, reject }

function startWorker() {
  const w = new Worker(path.join(__dirname, 'espeak', 'thread.js'), { stdout: true });
  const ready = new Promise((resolve, reject) => {
    w.on('message', msg => {
      if (msg === 'ready') return resolve(w);
      const job = jobs.get(msg.callback);
      if (!job) return;
      if (!msg.done) return job.chunks.push(new Float32Array(msg.result[0]));
      jobs.delete(msg.callback);
      job.resolve(job.chunks);
    });
    const fail = err => {
      worker = null; // start a fresh one next time
      reject(err);
      for (const job of jobs.values()) job.reject(err);
      jobs.clear();
    };
    w.on('error', fail);
    w.on('exit', () => fail(new Error('eSpeak stopped')));
  });
  return ready;
}

async function espeakSynth(text, lang) {
  const w = await (worker ??= startWorker());
  const id = `synth${nextId++}`;
  w.postMessage({ method: 'setVoice', args: [lang] });
  const chunks = await new Promise((resolve, reject) => {
    jobs.set(id, { chunks: [], resolve, reject });
    w.postMessage({ method: 'synth', args: [text], callback: id });
  });
  // The worker sends 22050 Hz stereo with both sides the same: keep one side
  const mono = new Float32Array(chunks.reduce((n, c) => n + c.length / 2, 0));
  let o = 0;
  for (const c of chunks) for (let i = 0; i < c.length; i += 2) mono[o++] = c[i];
  return mono.length ? toDiscord(mono) : null;
}

// ---- Google Translate's free, unofficial voice ----
const decodeAudio = data => new Promise((resolve, reject) => {
  const child = execFile(ffmpeg, ['-v', 'error', '-i', 'pipe:0', '-f', 's16le', '-ar', '48000', '-ac', '2', 'pipe:1'],
    { encoding: 'buffer', maxBuffer: 2e7 }, (err, pcm) => (err ? reject(err) : resolve(pcm)));
  child.stdin.on('error', () => {});
  child.stdin.end(data);
});

async function googleSynth(text, lang) {
  const pieces = text.match(/.{1,180}(\s|$)|.{1,180}/gs) ?? []; // it has a length limit
  const parts = [];
  for (const piece of pieces) {
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(lang)}&q=${encodeURIComponent(piece.trim())}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    parts.push(await decodeAudio(Buffer.from(await res.arrayBuffer())));
  }
  return parts.length ? Buffer.concat(parts) : null;
}

async function aquestalkSynth(text, lang, aqVoice) {
  const wav = await aquesWav(text, aqVoice);
  return wav ? decodeAudio(wav) : null;
}

const RUNNERS = { espeak: espeakSynth, google: googleSynth, aquestalk: aquestalkSynth };

/** Text -> Discord PCM with the chosen engine. Falls back to SAM if an engine fails. */
async function engineSynth(text, voice, { engine = 'sam', lang = 'en', aqVoice = 'f1' } = {}) {
  if (engine !== 'sam') {
    const input = tidy(text);
    if (!input) return null;
    try {
      return await RUNNERS[engine](input, lang, aqVoice);
    } catch (err) {
      console.error(`${engine} failed, using SAM:`, err.message);
    }
  }
  return samSynth(text, voice);
}

module.exports = { ENGINES, engineSynth };
