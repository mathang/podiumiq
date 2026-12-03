# PodiumIQ: The 12-Event Games

- **Live Game (Netlify):** https://podiumiq-games.netlify.app
- **GitHub Repository:** https://github.com/mathang/podiumiq

**PodiumIQ** is an interactive 3D browser-based multi-sport championship learning game for **SPX101 (Introduction to Sport and Exercise Science)** and **SPX100 (Physical Activity and Health)**, designed as a sibling companion to [CourtIQ](https://github.com/mathang/courtiq).

Every week of course content unlocks an original 3D sporting venue set around the Sunshine Coast Sporting Precinct, opening cleanly with a **How to Play** briefing panel (`controls`, `Fast + Correct` rewards, and `Wrong / Slow` penalties) paused over the live venue camera. Before high-leverage moments—clearing hurdles, sighting an air rifle, timing a javelin release angle, reading a kayak slalom gate, slingshotting 42° velodrome banking, balancing an overhead split jerk, decoding an épée parry line, choosing overhanging climbing holds, or tucking for a 10 m platform rip entry—time enters **Protected Reading Focus**, freezing answer choices briefly so students can read the stem without rushing before answering to gain an athletic advantage.

## The 12 Playable Events (Weeks 1–12)

| Week | Event | Venue | SPX101 Topic | SPX100 Topic |
| :---: | :--- | :--- | :--- | :--- |
| **1** | **100m Sprint** | Sunshine Coast Main Track | Professional Practice & ESSA | Movement, Health & Roles |
| **2** | **Whitewater Kayak Slalom** | Coastal Whitewater Channel | Pre-Exercise Health Screening (APSS) | Measuring Physical Activity |
| **3** | **Javelin Throw** | Sunshine Coast Infield Runway | Coaching Science | Movement Guidelines & Dose |
| **4** | **110m Hurdles** | Sunshine Coast Athletics Stadium | Biomechanics: Forces & Movement | Initial Consultation & Consent |
| **5** | **10m Air Rifle Shooting** | Coastal Timber & Glass Hall | Measurement Quality (Validity, Reliability & Error) | Activity & Disease Prevention |
| **6** | **200m Freestyle Swimming** | Sunshine Coast Aquatic Centre | Cardiorespiratory Physiology | Sedentary Behaviour |
| **7** | **Track Cycling Keirin** | Siberian-Pine Timber Velodrome | Physiology Part 2: Energy Systems & Lactate | Behaviour Change & Communication |
| **8** | **Weightlifting (Clean & Jerk)** | Chalk-Lit Lifting Pavilion | Practice + Reflection = Mastery | Social Determinants & Participation |
| **9** | **Épée Fencing** | Spotlight Copper & LED Piste | Performance Analysis & Applied Testing | Movement Equity & Systems |
| **10** | **Sport Climbing (Lead)** | Glass-Timber Overhang Pavilion | Training Principles (FITT & Overload) | Behaviour Change Models in Practice |
| **11** | **10m Platform Diving** | Twilight Aquatic Dive Well | Sport & Exercise Psychology | Physical Activity Across the Lifespan |
| **12** | **Triathlon Finale** | Alexandra Headland → Floodlit Stadium | Careers & Thinking Ahead | Integrated Physical Activity Programming |

## Key Features

- **Dual-Course Switcher (`SPX101` & `SPX100`)**: Seamlessly switch between all 24 validated question packs (`content/approved-packs/`) with separate per-course medal tallies, Personal Bests, 12-Event Radar mastery charts, learning logs, and verification codes.
- **Pre-Event How-to-Play Briefings & Tactical HUD Overlays**: Every event opens with a concise 3-step controls & Focus reward card and overlays real-time biomechanical visual guides (release-angle protractor, piste measure bar, 360° dive compass, overhead CoM balance beam, route hold indicator).
- **12-Event Sport Science Radar**: Inspect strengths and incomplete weeks across the entire 12-week Dodecathlon with one-click event launching and export controls.
- **Coach Ross Clark (#15) Finale**: Race side-by-side from Alexandra Headland ocean surf onto the coastal bike esplanade and into the floodlit stadium straight; defeat Coach Ross Clark (#15) under the target clock to unlock the upgraded `PODIUM-SPX101GOLD-` / `PODIUM-SPX100GOLD-` verification seal.
- **Sports Science Telemetry Labs**: Every post-event modal renders event-specific telemetry graphs (split velocity, diopter bias/SD scatter, energy system balance, barbell lock-out symmetry, dive entry precision) alongside full misconception feedback sourced back to course materials.
- **Desktop & Mobile Touch Support**: Keyboard (`Space`, `WASD`/Arrows, `1–4`, `Shift`, `C`, `Esc`) plus responsive mobile touch controls (`Aim Pad`, steering buttons, stride/stroke/climb actions, `>= 44 px` option buttons).

## Privacy & Learning Reports

- Use a **nickname only** — never enter your full name, email address, or student number.
- All progress, medals, Personal Bests, and question logs stay local in browser `localStorage` (`podiumiq.progress.v1`, with automatic migration from v1 saves).
- Download formula-safe **CSV** and structured **JSON** learning & telemetry reports plus a deterministic verification code (`PODIUM-SPX101-...` / `PODIUM-SPX100-...`) from any post-event screen, the 12-Event Radar, or **Report & Export**.

## Development & Verification

```bash
npm install
npm run typecheck
npm test         # Vitest suite (packs, progress store, timing, and all 12 event physics)
npm run dev      # Vite dev server
npm run build    # TypeScript check + production bundle in dist/
```

End-to-end Chromium verification scripts:

- `scripts/verify-browser.mjs` — Phase 1 desktop/mobile baseline check.
- `scripts/verify-all-events.mjs` — Full 12-event campaign playthrough, `SPX101`/`SPX100` toggle, 12-Event Radar, export verification, and mobile layout screenshots against `vite preview --host 127.0.0.1 --port 4174 --strictPort`.

## Deployment

`netlify.toml` is preconfigured for static Vite deployment (`npm run build` → `dist`):

```bash
npm run build
npx netlify-cli deploy --prod --dir=dist
```

## Asset & Content Provenance

- **Course Question Packs**: 12 `SPX101` + 12 `SPX100` approved packs imported from `mathang/courtiq` (`main`), validated at startup by `validateQuestionPack()`.
- **3D Athlete Models & Animations**: Quaternius CC0 humanoid skeletons & retargeted motion clips (`public/assets/player/QUATERNIUS-LICENSE.txt`, `ANIMATION-LICENSE.txt`).
- **Display Font**: `BarlowCondensed-ExtraBoldItalic.ttf` under the SIL Open Font License (`public/assets/fonts/OFL.txt`).
