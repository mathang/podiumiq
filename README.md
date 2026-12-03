# PodiumIQ: The 12-Event Games

**PodiumIQ** is an original browser-based 3D multi-sport championship learning game built for **SPX101 (Introduction to Sport and Exercise Science)**, designed as a sibling companion to [CourtIQ](https://github.com/mathang/courtiq).

## Phase 1 Playable Vertical Slice

- **Sunshine Coast Precinct Hub**: Interactive 12-week campaign diorama mapping every week of SPX101 to an Olympic-inspired discipline, with direct practice access across all 12 approved question packs (`content/approved-packs/`).
- **Event 4 (Week 4 · Biomechanics): 110m Hurdles**:
  - Protected reading freeze followed by creeping slow-motion **Focus Time** before each of the 8 hurdles.
  - Fast, accurate answers trigger a flat **Snap Clearance** and `+12%` stride surge.
  - Slow correct answers clear safely; wrong or timed-out answers clip and topple the 3D hurdle with a **`+0.80 s`** stumble penalty.
  - Includes block reaction start, optional light stride cadence pulse, finish-line chest dip, three AI pace rivals, a translucent Personal Best ghost runner, and a post-race **Biomechanics Telemetry** breakdown.
- **Event 5 (Week 5 · Measurement Quality): 10m Air Rifle Shooting**:
  - Five-shot decimal precision series (`0.0–10.9`, max `54.5`) inside a coastal timber-and-glass indoor shooting hall.
  - Pre-shot Focus Time scales live diopter barrel wobble from **Micro Wobble** (`±0.4` rings, slow cyan figure-8) through **Moderate Sway** to **Heavy Wobble** (`±4.1` rings rapid crimson tremor).
  - Between-shot misconception feedback precedes each shot, culminating in a live **Validity (Systematic Bias) & Reliability (Group SD)** target lab card.

## Controls

| Action | Desktop Keyboard | Touch / Mouse |
| :--- | :--- | :--- |
| **Hurdles Start / Cadence / Dip** | `Space` | `GO / PULSE / DIP` button |
| **Air Rifle Aim Trim** | `WASD` or Arrow Keys | Circular Aim Pad drag |
| **Air Rifle Breath Hold** | `Shift` | Hold `BREATH` button |
| **Air Rifle Fire** | `Space` | `FIRE` button |
| **Answer Focus Question (A–D)** | `1`, `2`, `3`, `4` | Tap option pills (`≥ 44 px`) |
| **Cycle Camera / Settings** | `C` / `Escape` | Top bar `Cam` / `Settings` |

## Privacy & Learning Reports

- Use a **nickname only** — never enter your full name, email address, or student number.
- All progress, medals, Personal Best splits, and learning logs stay local in browser `localStorage`.
- Export downloadable **CSV** and **JSON** learning & telemetry reports plus a deterministic verification code (`PODIUM-SPX101-...`) from any post-event modal or the **Learning Report & Export** view.

## Quick Start

```bash
npm install
npm run typecheck
npm test
npm run dev      # Vite dev server on http://localhost:5174
npm run build    # Typecheck + production bundle in dist/
```

## Deploy to Netlify

`netlify.toml` is preconfigured for static Vite deployment (`npm run build` → `dist`):

```bash
npm run build
npx netlify-cli deploy --prod
```

## Asset Provenance

- **SPX101 Question Packs**: Imported from `mathang/courtiq` (`main`), validated at startup by `validateQuestionPack()`.
- **3D Athlete Models & Animations**: Quaternius CC0 humanoid skeletons & retargeted motion clips (`public/assets/player/QUATERNIUS-LICENSE.txt`, `ANIMATION-LICENSE.txt`).
- **Display Font**: `BarlowCondensed-ExtraBoldItalic.ttf` under SIL Open Font License (`public/assets/fonts/OFL.txt`).
