const { Readable } = require('node:stream');
const {
  Client, Events, GatewayIntentBits, MessageFlags, SlashCommandBuilder,
} = require('discord.js');
const {
  joinVoiceChannel, getVoiceConnection, createAudioPlayer, createAudioResource,
  entersState, AudioPlayerStatus, VoiceConnectionStatus, StreamType,
} = require('@discordjs/voice');
const { synth } = require('./tts');
const { sounds, findSound, decode, memeSynth, BOOTUP } = require('./meme');
const { toEnglish } = require('./translate');
const { ENGINES, engineSynth } = require('./engines');
const aquestalk = require('./aquestalk');
const { savedMap, savedSet, save } = require('./store');

const PRESETS = {
  sam:    { pitch: 64, speed: 72, mouth: 128, throat: 128 },
  elf:    { pitch: 64, speed: 72, mouth: 160, throat: 110 },
  robot:  { pitch: 60, speed: 92, mouth: 190, throat: 190 },
  stuffy: { pitch: 72, speed: 82, mouth: 105, throat: 110 },
  oldlady:{ pitch: 32, speed: 82, mouth: 145, throat: 145 },
  et:     { pitch: 64, speed: 100, mouth: 200, throat: 150 },
};
const MAX_CHARS = 300;
const MAX_QUEUE = 10;

const JOKES = [
  "Why did Mario cross the road? He couldn't find the warp pipe.",
  "Why is Mario so good on the internet? He knows how to break the blocks.",
  "Why did the Tetris player clean his room? He wanted to clear some lines.",
  "Why was the Tetris piece sad? It never fit in.",
  "Why did Pac Man go to the dentist? He kept chomping on power pellets.",
  "Why does Sonic hate school? No running in the halls.",
  "Why don't Minecraft players ever get lost? They always block out a path.",
  "Why did the Creeper get no party invites? He always blows it.",
  "What does Steve do to stay fit? He runs around the block.",
  "Why did Link go to the bank? To break a rupee.",
  "Why did the gamer bring a ladder? To get to the next level.",
  "Why are ghosts bad at hide and seek in Pac Man? They turn blue when they're scared.",
  "I tried to tell a U D P joke in an online game, but everyone lagged out.",
  "Why did the speedrunner leave the party early? He had a personal best to beat.",
  "What is a gamer's favorite kind of tea? Loot tea.",
  "Why did the RPG hero break into every house? Free pots.",
  "Why did the final boss get a job? He was tired of being beaten at home.",
  "Why was the NPC so boring? He only had one line.",
  "How do Pokemon trainers stay clean? They take a Pika shower.",
  "Why did the player save before talking to his crush? Just in case.",
  "Why can't Donkey Kong use a computer? He keeps throwing the barrel at it.",
  "My controller and I broke up. There was too much drift.",
  "Why did the fighting game player go to the bakery? He wanted a combo.",
  "Why do gamers hate the outdoors? The graphics are great, but there's no save button.",
  "What did the game say to the tired player? You should pause.",
];

// 48 kHz stereo 16-bit PCM -> .wav file
function toWav(pcm) {
  const h = Buffer.alloc(44);
  h.write('RIFF'); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22);
  h.writeUInt32LE(48000, 24); h.writeUInt32LE(192000, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

const guildSettings = savedMap('servers'); // server settings, saved to data.json
const DEFAULT_SETTINGS = { autoread: true, greetings: true, translate: true };
function settingsFor(guildId) {
  const current = guildSettings.get(guildId);
  if (!current) guildSettings.set(guildId, { ...DEFAULT_SETTINGS });
  else {
    for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) current[key] ??= value; // settings added in newer versions
    for (const key of Object.keys(current)) if (!(key in DEFAULT_SETTINGS)) delete current[key]; // settings that were removed
  }
  return guildSettings.get(guildId);
}
const modes = savedMap('modes'); // userId -> { engine, lang }, saved to data.json
const memeUsers = savedSet('memeUsers'); // userIds with MemeVoice on, saved
const voices = savedMap('voices'); // userId -> voice settings, saved
const sessions = new Map(); // guildId -> { player, queue, textChannelId, autoread }

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
  allowedMentions: { parse: [] },
});

function endSession(guildId) {
  const session = sessions.get(guildId);
  sessions.delete(guildId);
  if (session) { session.queue.length = 0; session.player.stop(true); }
  getVoiceConnection(guildId)?.destroy();
}

async function join(channel, textChannelId) {
  const guildId = channel.guild.id;
  const connection = joinVoiceChannel({
    channelId: channel.id, guildId, adapterCreator: channel.guild.voiceAdapterCreator,
  });

  let session = sessions.get(guildId);
  const isNew = !session;
  if (isNew) {
    const player = createAudioPlayer();
    session = { guildId, player, queue: [], textChannelId };
    sessions.set(guildId, session);
    player.on(AudioPlayerStatus.Idle, () => playNext(session));
    player.on('error', err => console.error('Player error:', err.message));
    connection.on('error', err => console.error('Voice error:', err.message));
    connection.on(VoiceConnectionStatus.Disconnected, async () => {
      try { // being moved between channels reconnects by itself
        await Promise.race([
          entersState(connection, VoiceConnectionStatus.Signalling, 5000),
          entersState(connection, VoiceConnectionStatus.Connecting, 5000),
        ]);
      } catch { endSession(guildId); }
    });
  }
  session.textChannelId = textChannelId;
  if (isNew) {
    // One clip, queued before anything else: a second of silence (so the start isn't
    // cut off while Discord is still connecting), the startup sound, then the introduction
    const s = session;
    s.chain = decode(BOOTUP).then(boot => {
      const silence = Buffer.alloc(192000);
      const intro = synth("Hello There! My Name Is Barry's T T S Bot!", PRESETS.sam);
      enqueue(s, Buffer.concat([silence, boot, intro].filter(Boolean)));
    }).catch(err => console.error('Startup sound failed:', err.message));
  }
  connection.subscribe(session.player);
  try {
    await entersState(connection, VoiceConnectionStatus.Ready, 20000);
  } catch (err) {
    endSession(guildId);
    throw err;
  }
  if (isNew) {
    session.ready = true; // greetings from here on wait behind the startup clip
  }
  return session;
}

function playNext(session) {
  if (session.player.state.status !== AudioPlayerStatus.Idle) return;
  const pcm = session.queue.shift();
  if (!pcm) return;
  const stream = Readable.from([pcm], { objectMode: false });
  session.player.play(createAudioResource(stream, { inputType: StreamType.Raw }));
}

function enqueue(session, pcm) {
  session.queue.push(pcm);
  playNext(session);
}

/** Resolves to an error string, or null on success. Messages are queued in the order they arrive. */
function speak(session, userId, text, extra) {
  const voice = { ...(voices.get(userId) ?? PRESETS.sam), ...extra };
  const meme = memeUsers.has(userId);
  const job = (session.chain ?? Promise.resolve()).then(async () => {
    if (session.queue.length >= MAX_QUEUE) return 'The queue is full, wait a moment.';
    // The bot's own announcements are already English
    // Voice presets and sing mode only exist in SAM
    const mode = extra && Object.keys(extra).length ? {} : modes.get(userId) ?? {};
    const translate = userId !== client.user.id && settingsFor(session.guildId).translate
      && (mode.lang ?? 'en') === 'en';
    const prepare = translate ? toEnglish : t => t;
    const input = text.slice(0, MAX_CHARS);
    const say = async t => engineSynth(await prepare(t), voice, mode);
    const pcm = meme ? await memeSynth(input, say) : await say(input);
    if (!pcm) return 'There is nothing in that I can pronounce.';
    enqueue(session, pcm);
    return null;
  }).catch(err => { console.error(err); return 'Could not make that audio.'; });
  session.chain = job;
  return job;
}

const slider = (o, name) =>
  o.setName(name).setDescription(`SAM ${name} (0-255)`).setMinValue(name === 'speed' ? 1 : 0).setMaxValue(255);

const presetOption = (o, name, description) => o.setName(name).setDescription(description)
  .addChoices(...[...Object.keys(PRESETS), 'random'].map(n => ({ name: n, value: n })));
const textOption = (o, name = 'text', description = 'What to say') =>
  o.setName(name).setDescription(description).setRequired(true).setMaxLength(MAX_CHARS);
const command = (name, description) => new SlashCommandBuilder().setName(name).setDescription(description);

const commands = [
  command('join', 'Join your voice channel and read this chat aloud'),
  command('leave', 'Leave the voice channel'),
  command('say', 'Say something')
    .addStringOption(o => textOption(o))
    .addStringOption(o => presetOption(o, 'voice', 'Use another voice just this once')),
  command('sing', 'Say something in SAM sing mode').addStringOption(o => textOption(o)),
  command('skip', 'Skip the current message'),
  command('stop', 'Stop talking and clear the queue'),
  command('voice', 'See or change your voice')
    .addStringOption(o => presetOption(o, 'preset', 'Pick a preset (sam is the normal one)'))
    .addIntegerOption(o => slider(o, 'pitch'))
    .addIntegerOption(o => slider(o, 'speed'))
    .addIntegerOption(o => slider(o, 'mouth'))
    .addIntegerOption(o => slider(o, 'throat')),
  command('setmode', 'Choose your TTS engine')
    .addStringOption(o => o.setName('engine').setDescription('TTS engine').setRequired(true)
      .addChoices(...Object.entries(ENGINES).map(([value, name]) => ({ name, value }))))
    .addStringOption(o => o.setName('language').setDescription('eSpeak and Google only, e.g. en, es, fr, de (default en)')
      .setMaxLength(10))
    .addStringOption(o => o.setName('voice').setDescription('AquesTalk only (default f1)')
      .addChoices(...aquestalk.VOICES.map(v => ({ name: v, value: v })))),
  command('memevoice', 'Words that match sound names play the sound')
    .addBooleanOption(o => o.setName('enabled').setDescription('On or off').setRequired(true)),
  command('sound', 'Play one sound')
    .addStringOption(o => o.setName('name').setDescription('Start typing to search').setRequired(true).setAutocomplete(true)),
  command('sounds', 'List the sound names')
    .addStringOption(o => o.setName('search').setDescription('Only names containing this')),
  command('wav', 'Get the speech as a .wav file').addStringOption(o => textOption(o)),
  command('settings', 'See or change server settings')
    .addBooleanOption(o => o.setName('autoread').setDescription('Read chat messages aloud'))
    .addBooleanOption(o => o.setName('greetings').setDescription('Greet people who join or leave'))
    .addBooleanOption(o => o.setName('translate').setDescription('Translate other languages to English')),
  command('joke', 'Tell a joke'),
  command('coinflip', 'Flip a coin'),
  command('roll', 'Roll a die')
    .addIntegerOption(o => o.setName('sides').setDescription('Number of sides (default 6)').setMinValue(2).setMaxValue(1000)),
  command('8ball', 'Ask the magic 8-ball').addStringOption(o => textOption(o, 'question', 'Your question')),
  command('help', 'Show what the bot can do'),
].map(c => c.setContexts(0)); // servers only

const HELP = {
  '🔊 Talking': ['join', 'leave', 'say', 'sing', 'skip', 'stop'],
  '🎭 Voices and sounds': ['setmode', 'voice', 'memevoice', 'sound', 'sounds', 'wav'],
  '🎲 Fun': ['joke', 'coinflip', 'roll', '8ball'],
  '⚙️ Server': ['settings', 'help'],
};
const card = (title, description, fields) => ({ embeds: [{ color: 0x5865f2, title, description, fields }] });
const describeVoice = v => `Pitch **${v.pitch}** · Speed **${v.speed}** (lower is faster) · Mouth **${v.mouth}** · Throat **${v.throat}**`;

function randomVoice() {
  const rand = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
  return { pitch: rand(20, 110), speed: rand(50, 110), mouth: rand(80, 220), throat: rand(80, 220) };
}
const presetVoice = name => (name === 'random' ? randomVoice() : PRESETS[name]);

client.once(Events.ClientReady, async () => {
  await client.application.commands.set(commands);
  console.log(`Logged in as ${client.user.tag}`);
  console.log(`Registered ${commands.length} commands: ${commands.map(c => `/${c.name}`).join(' ')}`);
});

client.on(Events.InteractionCreate, async i => {
  if (i.isAutocomplete()) {
    const typed = i.options.getFocused().toLowerCase();
    const matches = [...sounds.keys()].filter(n => n.includes(typed) && n.length <= 100).slice(0, 25);
    return i.respond(matches.map(n => ({ name: n, value: n }))).catch(() => {});
  }
  if (!i.isChatInputCommand() || !i.inCachedGuild()) return;
  const reply = content => {
    const message = typeof content === 'string' ? { content } : content;
    return i.deferred ? i.editReply(message) : i.reply({ ...message, flags: MessageFlags.Ephemeral });
  };
  const inCallWithBot = () => {
    const here = i.guild.members.me.voice.channelId;
    return sessions.has(i.guildId) && here && i.member.voice.channelId === here;
  };
  try {
    if (i.commandName === 'voice') {
      const preset = i.options.getString('preset');
      const voice = { ...(preset ? presetVoice(preset) : voices.get(i.user.id) ?? PRESETS.sam) };
      let changed = Boolean(preset);
      for (const key of ['pitch', 'speed', 'mouth', 'throat']) {
        const value = i.options.getInteger(key);
        if (value !== null) { voice[key] = value; changed = true; }
      }
      voices.set(i.user.id, voice);
      await reply(card(changed ? 'Voice updated' : 'Your voice', describeVoice(voice)));
      if (changed && inCallWithBot()) speak(sessions.get(i.guildId), i.user.id, 'This is my new voice.');
      return;
    }
    if (i.commandName === 'help') {
      const fields = Object.entries(HELP).map(([name, list]) => ({
        name,
        value: list.map(n => `\`/${n}\` ${commands.find(c => c.name === n).description}`).join('\n'),
      }));
      return await reply(card("Barry's TTS Bot", 'Start a chat message with `.` to keep it silent.', fields));
    }
    if (i.commandName === 'settings') {
      const settings = settingsFor(i.guildId);
      for (const key of Object.keys(settings)) settings[key] = i.options.getBoolean(key) ?? settings[key];
      save();
      const lines = Object.entries(settings).map(([k, v]) => `${v ? '✅' : '❌'} **${k}**`);
      return await reply(card('Server settings', lines.join('\n')));
    }
    if (i.commandName === 'sounds') {
      const search = (i.options.getString('search') ?? '').toLowerCase();
      const names = [...sounds.keys()].filter(n => n.includes(search)).sort();
      let list = names.join(', ');
      if (list.length > 3500) list = `${list.slice(0, list.lastIndexOf(',', 3500))}, ... (use search to narrow it down)`;
      return await reply(card(`${names.length} sounds`, list ? `\`\`\`\n${list}\n\`\`\`` : 'Nothing matches.'));
    }
    if (i.commandName === 'setmode') {
      const engine = i.options.getString('engine');
      if (engine === 'aquestalk') {
        const aqVoice = i.options.getString('voice') ?? 'f1';
        const reason = aquestalk.problem(aqVoice);
        if (reason) return await reply(reason);
        modes.set(i.user.id, { engine, lang: 'ja', aqVoice });
        return await reply(`Your engine is now ${ENGINES[engine]}, voice ${aqVoice}. Type Japanese or romaji.`);
      }
      const lang = engine === 'sam' ? 'en' : (i.options.getString('language') ?? 'en').trim().toLowerCase();
      if (!/^[a-z]{2,3}(-[a-z-]{2,6})?$/.test(lang)) return await reply('Use a language code like en, es or fr.');
      modes.set(i.user.id, { engine, lang });
      return await reply(`Your engine is now ${ENGINES[engine]}${engine === 'sam' ? '' : `, language ${lang}`}.`);
    }
    if (i.commandName === 'memevoice') {
      const on = i.options.getBoolean('enabled');
      if (on) memeUsers.add(i.user.id); else memeUsers.delete(i.user.id);
      return await reply(on
        ? `MemeVoice on: ${sounds.size} sounds loaded. Type a sound's name in a message to play it.`
        : 'MemeVoice off.');
    }
    if (i.commandName === 'wav') {
      await i.deferReply();
      let input = i.options.getString('text');
      const mode = modes.get(i.user.id) ?? {};
      if (settingsFor(i.guildId).translate && (mode.lang ?? 'en') === 'en') input = await toEnglish(input);
      const pcm = await engineSynth(input, voices.get(i.user.id) ?? PRESETS.sam, mode);
      if (!pcm) return await reply('There is nothing in that I can pronounce.');
      return await i.editReply({ files: [{ attachment: toWav(pcm), name: 'tts.wav' }] });
    }
    if (['joke', 'coinflip', 'roll', '8ball'].includes(i.commandName)) {
      const pick = list => list[Math.floor(Math.random() * list.length)];
      const line = {
        joke: () => pick(JOKES),
        coinflip: () => pick(['Heads!', 'Tails!']),
        roll: () => `You rolled a ${1 + Math.floor(Math.random() * (i.options.getInteger('sides') ?? 6))}.`,
        '8ball': () => pick(['Yes.', 'No.', 'Maybe.', 'Ask again later.', 'Definitely!', 'I doubt it.']),
      }[i.commandName]();
      const question = i.options.getString('question');
      await i.reply(question ? `> ${question}\n🎱 ${line}` : line);
      if (inCallWithBot()) speak(sessions.get(i.guildId), i.user.id, line);
      return;
    }

    const userChannel = i.member.voice.channel;
    if (!userChannel) return await reply('Join a voice channel first.');
    const botChannelId = i.guild.members.me.voice.channelId;
    let session = sessions.get(i.guildId);
    if (session && botChannelId && botChannelId !== userChannel.id) {
      return await reply('I am busy in another voice channel.');
    }

    if (i.commandName === 'join' || (['say', 'sing', 'sound'].includes(i.commandName) && !session)) {
      if (!userChannel.joinable || !userChannel.speakable) return await reply('I need Connect and Speak permission there.');
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      session = await join(userChannel, i.channelId);
    }
    if (!session) return await reply('I am not in a voice channel. Use /join.');

    if (['say', 'sing', 'sound'].includes(i.commandName) && !i.deferred) {
      await i.deferReply({ flags: MessageFlags.Ephemeral });
    }

    switch (i.commandName) {
      case 'sound': {
        const name = findSound(i.options.getString('name'));
        if (!name) return await reply('No sound with that name.');
        if (session.queue.length >= MAX_QUEUE) return await reply('The queue is full, wait a moment.');
        const pcm = await decode(name);
        if (!pcm) return await reply('Could not play that sound.');
        enqueue(session, pcm);
        return await reply(`Playing ${name}.`);
      }
      case 'join': return await reply(`Joined ${userChannel.name}. I'll read messages from this chat.`);
      case 'say': {
        const preset = i.options.getString('voice');
        return await reply(await speak(session, i.user.id, i.options.getString('text'), preset ? presetVoice(preset) : {}) ?? 'Speaking!');
      }
      case 'sing': return await reply(await speak(session, i.user.id, i.options.getString('text'), { singmode: true }) ?? 'Singing!');
      case 'stop': session.queue.length = 0; session.player.stop(); return await reply('Stopped.');
      case 'skip': session.player.stop(); return await reply('Skipped.');
      case 'leave': endSession(i.guildId); return await reply('Bye!');
    }
  } catch (err) {
    console.error(err);
    await reply('Something went wrong, check the bot console.').catch(() => {});
  }
});

client.on(Events.MessageCreate, message => {
  if (!message.inGuild() || message.author.bot) return;
  const session = sessions.get(message.guildId);
  if (!session || !settingsFor(message.guildId).autoread || message.channelId !== session.textChannelId) return;
  // Only read people who are in the call with the bot
  if (message.member?.voice.channelId !== message.guild.members.me.voice.channelId) return;
  if (message.content.startsWith('.')) return; // start a message with "." to keep it silent
  speak(session, message.author.id, message.cleanContent);
});

// SAM can only say Latin letters and numbers
const spokenName = member => (/[a-z0-9]/i.test(member.displayName.normalize('NFD'))
  ? member.displayName.slice(0, 40) : 'someone');
// The bot's own ID gets the normal SAM voice with MemeVoice off
const announce = (session, text) => speak(session, client.user.id, text);

// Greet people who join or leave, and leave when everyone else has gone
client.on(Events.VoiceStateUpdate, async (oldState, newState) => {
  const { guild, member } = newState;
  const moved = oldState.channelId !== newState.channelId; // false for mute, deafen etc.
  const session = sessions.get(guild.id);
  const channel = guild.members.me?.voice.channel;

  if (!session) return;

  if (!channel) return;
  if (channel.members.every(m => m.user.bot)) return endSession(guild.id);
  if (!session.ready || !member || member.id === client.user.id) return;

  if (!moved) return; // mute, deafen, screenshare etc. are ignored
  if (!settingsFor(guild.id).greetings) return;

  if (newState.channelId === channel.id) announce(session, `Hello, ${spokenName(member)}, welcome!`);
  else if (oldState.channelId === channel.id) announce(session, `Good Bye, ${spokenName(member)}!`);
});

if (!process.env.DISCORD_TOKEN) {
  console.error('Missing DISCORD_TOKEN. Copy .env.example to .env and add your token.');
  process.exit(1);
}
client.login(process.env.DISCORD_TOKEN);
