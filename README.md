# J.A.R.V.I.S. â€” Personal Intelligence, Core v2.0

A futuristic, voice-driven desktop assistant for Windows. It runs on your own PC and needs **no API keys**.

## Use it online

Open **https://buildrandomstuff.github.io/jarvis/** in Chrome or Microsoft Edge (Edge has the best British voice). The website version chats, talks, listens, checks the weather and news, answers questions from Wikipedia, opens websites and sets timers, all inside your browser. Controlling your PC, the local AI model and full web search need the desktop app below.

## Download

Grab **JARVIS-2.0.0-portable.exe** from the [Releases page](https://github.com/BuildRandomStuff/jarvis/releases/latest).

## Run it

- **Packaged app:** double-click `JARVIS-2.0.0-portable.exe`. You don't need to install anything.
- **From source:** install Node.js 18+, then run `npm install` and `npm start` in this folder.

## What JARVIS can do

| Ask himâ€¦ | What happens |
|---|---|
| "Give me my daily briefing" | Time, local weather, top headlines and your saved notes |
| "What's the weather in London tomorrow?" | Live forecast (Open-Meteo) |
| "Latest news about space" / "headlines" | Live headlines (Google News); the cards and ticker are clickable |
| "Who is Ada Lovelace?" / "How tall is the Eiffel Tower?" | Searches the web, reads the pages and answers with sources |
| "Search for best laptops 2026", then "open the first result" | Web results; opens links in your browser |
| "Open YouTube" / "Open Spotify" / "Launch notepad" | Opens websites and apps |
| "Play lo-fi beats" / "Play Daft Punk on Spotify" | Starts a YouTube or Spotify search |
| "Volume up", "mute", "pause", "next track", "lock the computer" | Media and system control |
| "Set a timer for 25 minutes" / "Remind me to call mum in 10 minutes" | Countdown on the HUD with a chime and a spoken alert |
| "Remember that my car is on level 3" / "What do you remember?" | Persistent memory |
| "Run diagnostics" | Live CPU, memory, uptime and network report |
| "What's 15% of 240", "convert 10 miles to km", "define serendipity" | Maths, unit conversion, dictionary |

## Voice

- **Speaking:** a British male neural voice ("Ryan", en-GB), with optional holographic processing (EQ, compression and a slight room echo). You can switch to "Thomas", or to the offline Windows voice, in âš™ Settings.
- **Listening:** click the mic (or press **Space**) and talk. Turn on **Wake word** for hands-free use: say *"Jarvis, â€¦"* at any time. After he replies you have a few seconds to follow up without saying his name again.
- Speech recognition uses Whisper running **locally** on your PC. The model (~80 MB) downloads once the first time you use the mic.

## The brain (no ChatGPT)

JARVIS Core is a hybrid engine that runs on this machine:

1. **Skill engine:** instant handling of commands, maths, timers, apps, media and memory.
2. **Research engine:** web search plus page reading and Wikipedia. It picks out the sentences that answer your question and cites its sources.
3. **Neural core (optional):** if [Ollama](https://ollama.com) is running with a small model, JARVIS uses it to write natural, conversational replies from what he researched. Open âš™ Settings, then **Install fast neural core** to download `llama3.2:3b` (~2 GB). Large models such as `gemma4:26b` work but are very slow on a laptop without a dedicated GPU.

Nothing is sent to OpenAI or any paid service. Web lookups go to public services (Bing, DuckDuckGo, Wikipedia, Open-Meteo, Google News). The neural voice uses Microsoft's free Edge read-aloud service.

## Shortcuts

**Space**: talk / interrupt Â· **Esc**: stop speaking Â· **Enter**: send Â· **Shift+Enter**: new line



