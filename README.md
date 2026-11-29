# J.A.R.V.I.S. XR — Reality Layers

A mixed-reality assistant for passthrough headsets such as the Meta Quest 3 and 3S. You see your real room, and JARVIS floats at your shoulder as a holographic orb, ready to project things onto it:

- **◎ Portals:** cut a hole in your wall or floor and look out into deep space, with a ringed planet and a drifting nebula.
- **≋ Holo fish:** a school of glowing fish that swims laps around your room.
- **✎ Light painting:** hold the trigger and draw glowing rainbow trails in mid-air.
- **● Neon orbs:** swing and release to throw bouncing glow balls across your floor.
- **◷ Clocks, ☁ live weather, ⧗ timers:** pinned onto your real tables, walls and floor.
- **✦ Random facts and answers:** ask JARVIS a question and the answer appears as a floating card.
- **⌖ Room scan:** a sweeping scan wave and a holographic grid over your floor.
- **Grab** any hologram with the grip button and move it somewhere else. The **eraser** deletes them.

Everything runs in the headset's web browser. It needs no install, no API keys and no server.

## Put it on GitHub Pages

1. Create a new repository on GitHub, for example `jarvis-xr`.
2. Upload **everything in this folder**: `index.html`, `style.css`, `icon.png`, `.nojekyll` and the `js` folder. Keep the same structure.
3. In the repository, go to **Settings → Pages**. Under **Build and deployment**, choose **Deploy from a branch**, select `main` and `/ (root)`, then click **Save**.
4. After about a minute your site is live at `https://YOUR-USERNAME.github.io/jarvis-xr/`.

GitHub Pages serves over HTTPS, which WebXR requires.

## Use it on your headset

1. Open the **Meta Quest Browser** and go to your GitHub Pages address. Bookmark it.
2. Tap **ENTER MIXED REALITY** and allow the permissions it asks for.
3. JARVIS scans your room and greets you. The tool menu floats low on your left.

| Control | Action |
|---|---|
| Trigger / pinch | Press menu buttons, place holograms, paint, throw orbs, erase |
| Grip | Grab a hologram and move it |
| **A** (or X) | Talk to JARVIS |
| **B** (or Y) | Hide or show the menu |

Things you can say or type: *"open a portal"*, *"release the fish"*, *"set a timer for 10 minutes"*, *"what's the weather"*, *"who is Nikola Tesla"*, *"tell me a fact"*, *"throw some orbs"*, *"scan the room"*, *"clear everything"*.

**Voice:** JARVIS speaks with the best British voice the browser offers. Voice input depends on the browser: if your headset's browser doesn't support speech recognition, JARVIS tells you, and every feature still works from the menu.

## Try it on a computer

Open the page in Chrome or Edge to get a desktop preview. Left-click uses the selected tool, right-drag looks around and scroll zooms. You can type to JARVIS in the side panel.

To test locally, serve the folder over HTTP rather than opening the file directly. For example, run `npx serve .` in this folder and open the address it prints.

## Privacy

Answers come from public services that need no account: Wikipedia, Open-Meteo for weather, and ipwho.is to estimate your city for the weather. Nothing is stored except your chosen form of address, which stays in your own browser.
