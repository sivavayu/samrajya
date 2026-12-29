# Sāmrājya: Empires of Medieval India (c. 750-1700 CE)

### ▶ [Play Now in Your Browser (Zero Install!)](https://samrajya-wine.vercel.app) · [GitHub Pages Mirror](https://sivavayu.github.io/samrajya/)

> *10 Quest Campaigns (5 guided learning missions + 5 veteran master campaigns), Solo Skirmish, 4 Historical Conquest Battles, and the Historical Codex run 100% client-side in your browser via WebGL2 3D with instant load times. Live online multiplayer with friends runs straight in the browser too via the free cloud server bridge (no downloads or installs required).*

![Sāmrājya: Battle of Raichur Doab in 3D WebGL2 PBR](docs/screenshots/raichur_imperial_vista.png)

---

## The Story Behind Sāmrājya: A Childhood Dream Reimagined

Growing up, classic historical real-time strategy games weren’t just entertainment to me. They were a doorway into whole worlds. I still remember sitting in front of the family computer for hours, completely mesmerized by the tiny rhythms of a living empire: sending villagers out to herd sheep under the Town Center, watching lumberjacks fell trees one chop at a time, building stone watchtowers on a hilltop, ringing the Town Bell in a panic when enemy cavalry crested the ridge, and hearing the clash of steel as armies met across a river crossing.

Back then, while I played those classic historical RTS campaigns over and over, my imagination always wandered closer to home. I kept picturing what a grand historical RTS set entirely across **Medieval India** would feel like, not as a side faction, but as its own rich, living world spanning a thousand years of history: *Chola* stepwell tanks feeding lush monsoon rice farms, *Kakatiya* granite forts and *Kala Thoranam* gateways across the Telugu Deccan, *Rajput* stone hill-forts and charging *Marwari* lancers, *Vijayanagara* howdah elephants wading across Deccan river fords, *Delhi Sultanate* bazaars and horse-archers, *Mughal* Makrana marble palaces and thundering *Topkhana* bronze cannons, and *Maratha* mountain guerrillas sweeping down the Sahyadri passes.

For years, that vision lived purely in my head. Now, having the opportunity to finally build the game of my childhood imagination from the ground up has been pure joy. It features real-time 3D PBR architecture that evolves across four historical eras, calm normal-mapped rivers with curved-hull Indian galleys and shore fish, articulated villagers with distinct tools for every job, dynamic combat combos, sheep herding, Town Bell garrisoning, and browser multiplayer with friends.

**Sāmrājya** is my attempt to bring that childhood vision to life, grounded in the history, geography, and architecture of Medieval India, and open for anyone to click and play in their browser with zero install.

A big thank you to **AI (Google Antigravity & Gemini)** for making this possible and helping turn years of imagination into a complete, playable 3D strategy game from scratch.

---

## Screenshots

| Era 4 Mughal Palace, River & Zebu Cattle | Active Gold Mining, Felled Timber & Foraging |
|---|---|
| ![Mughal Era 4 Palace at Panipat](docs/screenshots/mughal_panipat_era4.png) | ![Gold Mine, Villagers & Forest](docs/screenshots/villagers_gold_mine_forest.png) |

| Kakatiya & Mughal Castles, Temples & Wonders in 3D | Queen Rudrama Devi Campaign & Live Quest Tracker |
|---|---|
| ![Kakatiya Ramappa Temple, Warangal Fort & Mughal Taj Mahal](docs/screenshots/kakatiya_mughal_wonders.png) | ![Queen Rudrama Devi Campaign and Live Quest Tracker](docs/screenshots/campaigns_warangal_quests.png) |

---

## Highlights & Features

### 3D WebGL2 PBR Engine (Three.js) + Tactile World
- **Real-Time 3D Indian Architecture (Era 1 → Era 4), Castles, Regional Temples & Wonders:** Every building rises brick-by-brick inside 3D timber scaffolding and transforms visually across eras. Every civilization constructs its own Era 3 **Castle** (20-unit garrison, multi-arrow defense, Unique Unit & siege training), a historically distinct **Regional Temple / Monastery** (*Dravidian Vimana, Nagara Shikhara, Alai Darwaza Madrasa, Raya Gopuram, Triple Marble Dome Madrasa, Hemadpanti Temple + Deepamala, Thousand Pillar Star-Plan Temple + Kala Thoranam*), and an Era 4 **Mahavastu Wonder** (*Brihadeeswarar, Vijaya Stambha, Qutb Minar, Vittala Stone Chariot, Taj Mahal, Raigad Nagarkhana, Ramappa Temple & Kala Thoranam*) with live **Wonder Victory** countdown!
- **Calm Physical 3D Water & Naval Warfare:** 512px GPU-mipmapped dual-scrolling wave normal maps + live 2D Shallow-Water PDE wakes for curved-hull lateen Indian *War Galleys*, *Fire Ships*, *Trade Dhows*, *Machua Fishing Boats*, and *Ghurab Cannon Frigates* launched from coastal *Bandar* Docks.
- **Living Economy & Interactive Villagers:**
  - **7 bespoke 3D tools & contact animations:** woodcutter axes (standing trees shudder on each blow and topple with gravity after 3 axe strikes into horizontal logs), curved overhead mining pickaxes against crystalline 24k *Suvarna* gold veins & granite quarries, woven fruit baskets in orchards, farming hoes on plowed furrows, bamboo fishing spears for **Riverbank Shore Fish**, butcher knives for herded sheep/deer, and carpenter mallets flush against scaffolding.
  - **Smart Anti-Crowding Load-Balancing & Carry Readouts:** Ordering a group of Kisans onto one orchard bush, forest tree, or gold vein automatically distributes them evenly across adjacent sibling nodes and open perimeter work-slots, with live carried counts (`X / 12`) displayed in the HUD and above selected villagers.
  - **Authentic Sheep Claiming & Herding:** Scout cavalry and units claim wild neutral sheep flocks; claimed sheep can be controlled like any unit or herded beneath the *Rajadhani* by Kisans, while riders steer cleanly around flocks.
- **Garrisoning, Town Bell, Safe Delete & Drag-to-Build Walls:** Shelter up to **20** troops inside a **Castle**, **15** inside a *Rajadhani* Citadel, or **5** inside a *Burj* Watchtower using **Shift+Right-Click** or **`T`** (leaving normal Right-Click dedicated to instant resource drop-off!). Click individual unit tiles in the building inspector to ungarrison one unit at a time, or press **`G`** to ungarrison all. Press **`B`** (Town Bell) to shelter Kisans and return them to work automatically, click-and-drag to lay continuous **Durga Stone Walls**, and rely on explicit confirmation guards against accidental *Rajadhani* or *Wonder* deletion.
- **Natural Neural Indian Voices, Male & Female Kisans, Edge-Panning & Strategic Camera:** Powered by 73 pre-rendered natural neural Indian English, Telugu, Marathi, Tamil & Hindi voice clips (zero robotic browser TTS!) for both **Male & Female Kisans** (with draped Indian *Saree* & braided *juda* 3D models) and every military branch. Villagers commanded to attack hold their ground and fight, enemy gathering numbers stay strictly hidden, and matches open in a **max zoomed-out strategic view** with smooth browser **edge-of-screen panning** and **Fullscreen (`⛶`)**.
- **Monastery Conversion, Formations, Patrol & Unified Visual Tech Tree (`F5`):** Build a *Mandir (Monastery)* to train *Vaidya Monks* who heal allies, carry Sacred Relics, and convert enemy soldiers/elephants. Command armies with **4 Tactical Formations** (*Line, Box, Staggered, Wedge*), **Patrol (`Z`)**, full **vicinity counter-aggro**, villager self-preservation fleeing, full **Classic RTS Grid Hotkeys (`Q W E R / A S D F / Z X C V`)**, and a single **Unified Imperial Technology Tree (`F5`)** across all 7 civilizations (switch via dropdown or quick buttons to see all 10 branches, Era I to Era IV prerequisites, gold Unique Units, and bold crimson `X` overlays on civ-disabled units, buildings, and technologies, enforced identically across UI, simulation, and AI).
- **Articulated Combat, Deaths & Context-Sensitive RTS Cursors:** Sculpted anatomical warriors, horses, and elephants with multi-move combo choreography, 3D steel slash arcs, articulated 3D falling death animations with subtle crimson battle blood, organic multi-shot *Chital* deer hunting, and 9 live context cursors (Attack Dagger, Woodcutter Axe, Mining Pickaxe, Fishing Spear, Harvest Basket, Builder Mallet, Garrison Shield, Healing Lotus).
- **AAA Engine Performance & Industry-Standard RTS Algorithms (6x to 54x Verified Speedup):**
  - **Pathfinding & Navigation:** Connected-component region map for O(1) unreachable rejection and frontier clamping, Weighted Clearance-Aware A* with adaptive supercover corridor string-pulling (**15x faster**), Dial's O(V) 16-bucket linear-time Dijkstra Flow Fields (**6.5x faster**), and O(1) incremental tree-unblocking and building insertion.
  - **Movement & Collision Avoidance:** Dual-resolution Structure-of-Arrays (SoA) `UnitSpatialGrid` with **ORCA-Lite predictive Time-To-Closest-Approach (TTC) velocity-obstacle steering**, deterministic lane splitting, friendly yielding, melee flank orbiting, and sleep-cell pairwise separation (**11.7x faster** 200-unit melee skirmishes).
  - **Incremental 3-State Fog of War:** Reference-counted vision grid with precomputed 8-direction 1-tile crescent boundary deltas and cached snapshots (**8x faster** updates, **300x+ faster** snapshots).
  - **GPU-Instanced WebGL2 PBR Renderer & Combat VFX:** Custom single-texture `InstancedBoneAtlas` GPU skeletal skinning for all articulated armies and animated shadow casters, consolidated static building batching, GPU wind-fluttering flags, `instanceColor` instanced forests/mines/fish, GPU particle clouds, GPU cloud-mist Fog of War, and 100% GPU-instanced combat VFX (5 articulated corpse pools, feathered blood decals, craters, explosions, projectiles, and steel slash arcs) keeping even 330+ unit 4-player battles at ~105 draw calls and ~2.8 ms/frame (**11.4x fewer combat draw calls**).
  - **Delta-Compressed Authoritative Multiplayer Protocol (2 to 8 Players, up to 2,000 Active Units):** Zero-allocation stateful deltas for units (flat fixed-point integer arrays + pruned combat timers), buildings, resources, one-shot effects, and players, disjoint-alphabet RLE Fog of War, team-shared pre-serialized broadcasts, adaptive 6.7 Hz mega-battle cadence, and WebSocket `perMessageDeflate` compression. Verified at **4 players (400 units)** in **2.83 Mbps total (`84.6 KB/s` per player, 20.7x reduction)** and at **8 players x 250 units (800 working villagers + 1,200 fighting army = 2,000 simultaneous units)** in **7.66 Mbps total (`119.8 KB/s` per player)**, **8.82 ms avg server tick** (17.6% of 50 ms budget, 0 ticks dropped), and **10.85 ms avg / 16.40 ms p95 3D client frame time** (locked 60 FPS). Supports up to **250 max population** per empire.

### 7 Historically Authentic Medieval Indian Civilizations
1. **Chola Empire:** *Eri* irrigation reservoirs (+35% farm yield), *Ayyavole* trade guild gold, naval supremacy, **Velaikkarar** oath-bound heavy infantry, and the **Brihadeeswarar Grand Temple** Wonder.
2. **Rajput Kingdoms:** Cheaper, tougher *Durga* stone hill-forts & walls, faster cavalry training, highland armor, **Marwari Lancers** (devastating charge + outnumbered fury), and the **Vijaya Stambha** Wonder.
3. **Delhi Sultanate:** *Iqta* tax efficiency, Alauddin Khalji’s regulated *Bazaar* (90% market exchange & cheaper armies), boosted *Manjaniq* siege, dual bow/lance **Iqta Heavy Horsemen**, and the **Qutb Minar** Wonder.
4. **Vijayanagara Empire:** *Nayankara* rapid military training near Citadels/Castles/Towers, lucrative gold & spice trade, **Nayaka Howdah Elephants** that fire while moving, and the **Vittala Stone Chariot & Gopuram** Wonder.
5. **Mughal Empire:** *Mansabdari* scaling pop cap, imperial *Karkhana* tech discounts, *Topkhana* artillery & *Araba* wagon-fort armor, camel-mounted **Zamburaks**, and the **Taj Mahal** Wonder.
6. **Maratha Confederacy:** *Ganimi Kava* raiding (*Chauth* gold looted from damaging enemy buildings/villagers/traders), rapid hill-fort construction, swift *Bargir* cavalry, **Mavala Guerrillas**, and the **Raigad Coronation Nagarkhana** Wonder.
7. **Kakatiya Empire (Telugu Dynasty, Orugallu / Warangal):** Chain-of-Tanks (*Cheruvu*) irrigation reservoirs (20% cheaper, +30% farm yield), Warangal granite masonry (+25% Castle/Wall/Tower HP & build speed), *Motupalli* Port Charter (25% cheaper Docks, +25% trade gold, +15% military speed near forts), oath-bound **Kakatiya Lenka** shock warriors, iconic **Kakatiya Kala Thoranam** architecture, and the **Ramappa Temple & Kala Thoranam** Wonder.

### 10 Quest Campaigns (5 Guided Learning + 5 Veteran Master)
Inspired by classic historical RTS campaigns, every mission features live in-game quest tracking, narrator chronicle dispatches, mid-mission story twists, bonus Relic rewards, persistent Victory Seals, and 1-click Next Mission progression:

- **The Royal Path (5 Guided Campaigns for First-Time Players):**
  1. **I. Awakening of Orugallu (Kakatiya, 1163 CE):** Camera, sheep claiming, gathering, Grama Houses, Barracks & first battle.
  2. **II. Waters of the Kaveri (Chola, 1010 CE):** *Baoli/Eri* irrigation aura, Khet Farms, advancing to Era II, *Bandar* Docks & river warships.
  3. **III. Steel & Dharma (Rajput, 1190 CE):** *Lohakara* Wootz Steel upgrades, *Mandir* Monastery, Sacred Relics, *Vaidya* Monk conversion & unit counters.
  4. **IV. Walls of Sahyadri (Maratha, 1660 CE):** Drag-built *Durga* Stone Walls & Gates, raising Era III Castles, garrisoning & Town Bell arrow volleys.
  5. **V. Crown of the Sovereign (Mughal, 1648 CE):** Era IV gunpowder (*Topkhana* Cannons & *Bandukchi* Matchlocks), tactical abilities & building the *Taj Mahal* Wonder.
- **Chronicles of the Samrat (5 Master Campaigns for Veteran Players):**
  1. **I. Queen Rudrama Devi’s Last Stand (Kakatiya, 1280 CE):** Defend *Orugallu Warangal Fort* through 3 escalating siege waves + optional Relic Quest unlocking the Royal Lenka Relief Corps.
  2. **II. Rajendra Chola’s Srivijaya Armada (Chola, 1025 CE):** Amphibious naval blitz with War Galleys, *Agni-Nauka* Fire Ships & island Relic heists.
  3. **III. Siege of Chittorgarh: Fire & Stone (Rajput, 1568 CE):** Outnumbered desert fortress defense against Mughal *Topkhana* batteries with cavalry counter-sorties & under-fire *Vijaya Stambha* Wonder victory option.
  4. **IV. Hampi’s Golden Treasury (Vijayanagara, 1565 CE):** Seize high-ground diamond mesas, field 6 mobile *Nayaka Howdah Elephants* & shatter the Deccan Coalition.
  5. **V. Swarajya: Raid on Surat & Raigad Coronation (Maratha, 1664-1674 CE):** Two-act zero-gold guerrilla heist: plunder 220 *Chauth* Gold from imperial Bazaars, then raise & defend the *Raigad Coronation Nagarkhana* Wonder against the Emperor’s retaliation!

### 4 Historical Eras, 5 Indian Maps & 4 Historical Conquest Battles
- **4 Eras:** *Samanta Era* (750-1000) → *Mandala & Temple Era* (1000-1200) → *Sultanate & Deccan Era* (1200-1526) → *Gunpowder Sovereign Era* (1526-1700).
- **5 Procedural Geography Maps:** *Indo-Gangetic Plains*, *Deccan Plateau*, *Sahyadri Ghats*, *Kaveri Delta*, *Thar Frontier*.
- **4 Playable Historical Battles:** *Second Battle of Tarain (1192)*, *Battle of Raichur Doab (1520)*, *First Battle of Panipat (1526)*, and *Defense of Pratapgad (1659)*, plus a searchable in-game **Historical Codex** and procedural Indian Web Audio SFX (conch *Shankha*, *Tabla*, *Nagara* war drums, temple bells, *Baan* iron rockets, cannons).

---

## Controls & Hotkeys

| Action | Input |
|---|---|
| Select / Drag-Box Select | Left-Click / Left-Drag |
| Select All Visible of Same Unit Type | Double-Click Unit |
| Smart Right-Click (Move / Gather / Hunt / Garrison / Build / Attack / Convert / Rally) | Right-Click |
| Build, Train & Research Grid (Classic Grid Layout) | `Q W E R / A S D F` (Tabs: `Z X C V`) |
| Continuous Durga Stone Wall | Select Wall (`C` → `W`), then Left-Click & Drag |
| Attack-Move / Patrol / Hold Ground / Stop | `A` / `Z` / `F` / `S` |
| Army Formations (Line / Box / Staggered / Wedge) | `W` / `E` / `R` / `D` |
| Garrison Mode / Ring Town Bell / Ungarrison All | `T` / `B` / `G` (or `U`) |
| Active Tactical Ability (*Chakravyuha / Tulughma / Stampede / Baan Salvo / Ganimi Kava*) | `Q` |
| Jump to *Rajadhani* Citadel / Last Alert | `H` / `Space` |
| Cycle Idle *Kisan* Villager / Idle Military Unit | `.` (Period) / `,` (Comma) |
| Civilization Tech Tree / Historical Codex | `F5` / `F1` |
| Assign / Recall Control Groups | `Ctrl+1..9` / `1..9` (double-tap to center) |
| Pan & Zoom Camera | Mouse-to-Screen-Edge Auto-Pan / Arrow Keys / Middle-Drag / Minimap / Scroll Wheel (or toggle `WASD` / `⛶` Fullscreen) |
| Cancel Placement / Mode | `Esc` or Right-Click |
| Delete Selected Entity (Confirmed for Rajadhani & Wonder) | `Delete` / `Backspace` |

---

## Self-Hosting & Deployment (For Developers / Forks)

Want to host your own copy for free? Players on your site never need to install or host anything:

1. **Instant Browser Hosting on Vercel or GitHub Pages ($0/month, never sleeps):**
   - **Vercel (clean `.vercel.app` URL):** Import your GitHub repo on [vercel.com](https://vercel.com). The included `vercel.json` automatically builds `client/dist`, connects to the live multiplayer server, and serves your game at `https://your-project.vercel.app` (with free custom domain + HTTPS support).
   - **GitHub Pages:** Enable **Settings → Pages → Source: GitHub Actions** on your fork. `.github/workflows/deploy-pages.yml` automatically builds and publishes the browser client.
2. **Free Online Multiplayer Server on Render ($0/month, 1-click Blueprint):**
   - Click below (or connect your repo on [render.com](https://render.com) as a Blueprint using `render.yaml` & `Dockerfile`):
   - [![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/sivavayu/samrajya)
   - Render hosts the live WebSocket multiplayer server at `https://samrajya-multiplayer.onrender.com`.
3. **Automatic Seamless Bridge:**
   - The GitHub Pages site connects directly to `https://samrajya-multiplayer.onrender.com` automatically, wakes the free server when someone opens the Multiplayer tab, and creates one-click `?room=ABCD` browser invite links.
   - If your server uses a different URL (Render, Hugging Face Spaces, or Koyeb), set the GitHub Repository Variable `MULTIPLAYER_SERVER_URL` under **Settings → Secrets and variables → Actions → Variables**.

---

## Running Locally (Optional, for Development or Offline LAN Wi-Fi)

### Prerequisites
- **Node.js 20+** (Node 22 LTS recommended) and **npm**.

### Development Mode (Client + Authoritative Multiplayer Server)
```bash
npm install
npm run dev
```
Open **http://localhost:5173** in your browser.

### Production Single-Port Mode (Offline LAN Wi-Fi Play)
```bash
npm run build
npm run start
```
1. Open **http://localhost:3000** (the server prints your local Wi-Fi IP, e.g., `http://192.168.1.42:3000`).
2. Open **Multiplayer & LAN → Create Multiplayer Room** to generate a **4-letter room code** and copy the one-click LAN invite link.
3. Friends on your Wi-Fi open that link in their browser and play 1v1, 2v2, FFA, Co-op vs AI, or Historical Scenarios together!

### Docker Container
```bash
docker build -t samrajya-rts .
docker run -p 3000:3000 samrajya-rts
```

### Automated Tests
```bash
npm test
```

---

## Architecture

```text
samrajya/
├── shared/               # Deterministic 20Hz simulation, 7 civs (incl. Kakatiya), 4 eras, 32 units, 20 buildings (Castles & Wonders), maps, pathfinding, Fog of War, AI
├── client/               # Vite + React HUD + Three.js WebGL2 PBR 3D engine + 7 regional Temples/Castles/Wonders + natural neural unit voices + procedural Web Audio SFX
├── server/               # Authoritative Node.js + ws WebSocket server, 4-letter rooms, session reconnects, AI takeover
├── tests/                # 59 Vitest automated tests (10 quest campaigns, unified civ Tech Tree rules, Kakatiya bonuses, Castles, Wonder Victory, economy, garrison/bell, drag-walls, formations, monk conversion, ORCA-Lite crossing armies, Dial Flow Fields, incremental Fog of War, RLE Fog & delta multiplayer wire round-trips, 4-player 240-unit & 8-player 1,200-unit extreme battle sync)
├── .github/workflows/    # Automatic GitHub Pages deployment with Render multiplayer server bridge
├── vercel.json           # Zero-config Vercel frontend deployment with SPA rewrites and Render multiplayer bridge
├── render.yaml           # One-click free Render cloud multiplayer Blueprint
└── Dockerfile            # Single-port production container
```

---

## Independent Project Notice

Sāmrājya is an independent, original open-source strategy game built from scratch with original code, procedural 3D art, and audio. It is not affiliated with, endorsed by, or sponsored by any commercial game studio or publisher.
