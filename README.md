# Barry's TTS Bot (Better TTS Bot Revival)

## Setup
1. Install Node.js 22.12 or newer.
2. At https://discord.com/developers/applications create an application.
3. On the **Bot** page, copy the token and turn on **Message Content Intent**.
4. Invite it: **OAuth2 > URL Generator**, scopes `bot` and `applications.commands`,
   permissions View Channels, Send Messages, Connect, Speak. Open the generated URL.
5. In this folder, copy `.env.example` to `.env` and paste your token.
6. Run `npm install`, then `npm start`.

Keep your token secret.

## Commands
| Command | Does |
|---|---|
| `/join`, `/leave` | Joins or leaves your call |
| `/say`, `/sing` | Speaks your text (`/say` can use a one-off voice) |
| `/skip`, `/stop` | Skips one message, or clears everything |
| `/voice` | Shows or changes your voice, including random |
| `/setmode` | Pick SAM, eSpeak, Google or AquesTalk |
| `/memevoice`, `/sound`, `/sounds` | Meme sounds |
| `/wav` | Sends the speech as a file |
| `/settings` | Auto-read, greetings and translation |
| `/joke`, `/coinflip`, `/roll`, `/8ball` | Fun |
| `/help` | Lists all commands |

Messages starting with `.` are not read. SAM only pronounces English, so other languages are translated first (the text is sent to Google Translate).
Numbers are read as words.

## Sounds
Unzip `aud.zip` into this folder so you have `aud/bruh.mp3` and so on. The file name is the trigger word; spaces become `_`. Restart after adding sounds.

## TTS engines
SAM is the default. `/voice` settings and `/sing` always use SAM. eSpeak runs offline from the `espeak` folder. Google needs internet, sends the text to Google and uses an unofficial endpoint. If an engine fails, SAM is used.

### AquesTalk (Windows only)
Unzip `aqtk1.zip` into the `aquestalk` folder, so you have `aquestalk/aqtk1/f1/AquesTalk.dll`.
Type Japanese or romaji; English is read with a Japanese accent. Kanji readings come from Google.
Without a license key AquesTalk runs in evaluation mode: all "na" and "ma" row sounds are said as "nu".
If you have a key from AQUEST (https://www.a-quest.com), add `AQUESTALK_KEY=...` to `.env`.
Check AQUEST's license terms before letting others use it.

## Saving
Server settings (`/settings`) and each person's voice, engine and MemeVoice choice are saved to `data.json`, so they survive restarts. Delete that file to reset everything.
