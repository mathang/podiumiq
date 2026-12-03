export type EventArchetype =
  | 'track-cadence'
  | 'precision-aim'
  | 'trajectory-crux'
  | 'reactive-duel';

export type EventId =
  | 'sprint-100m'
  | 'kayak-slalom'
  | 'javelin-throw'
  | 'hurdles-110m'
  | 'air-rifle-10m'
  | 'swimming-200m'
  | 'velodrome-keirin'
  | 'weightlifting'
  | 'epee-fencing'
  | 'sport-climbing'
  | 'platform-diving'
  | 'triathlon-finale';

export interface MedalThresholds {
  readonly bronze: number;
  readonly silver: number;
  readonly gold: number;
}

export interface DodecathlonEventSpec {
  readonly week: number;
  readonly id: EventId;
  readonly name: string;
  readonly shortName: string;
  readonly spx101Topic: string;
  readonly spx100Topic: string;
  readonly venue: string;
  readonly archetype: EventArchetype;
  readonly playableInPhase1: boolean;
  readonly packId: string;
  readonly tagline: string;
  readonly fastCorrectReward: string;
  readonly wrongSlowPenalty: string;
  readonly controlsSummary: string;
  readonly howToPlaySteps: readonly string[];
  readonly controlsPills: readonly { key: string; action: string }[];
  readonly previewImage: string;
  readonly medalThresholds: MedalThresholds;
}

export const DODECATHLON_EVENTS: readonly DodecathlonEventSpec[] = Object.freeze([
  {
    week: 1,
    id: 'sprint-100m',
    name: '100m Sprint',
    shortName: '100m Sprint',
    spx101Topic: 'Professional Practice & ESSA',
    spx100Topic: 'Movement, Health & Roles',
    venue: 'Sunshine Coast Main Track',
    archetype: 'track-cadence',
    playableInPhase1: true,
    packId: 'spx101-w01-professional-practice',
    tagline: 'Four phase gates tune stride turnover, block reaction, and photo-finish chest dip.',
    fastCorrectReward: 'Golden drive gear and elastic slipstream surge through 100 m.',
    wrongSlowPenalty: 'Hip flexor tie-up slows top-end velocity over the final 20 m.',
    controlsSummary: 'Space block start, optional cadence pulse, 1–4 Focus answers, finish dip.',
    howToPlaySteps: [
      'React cleanly on the starter gun (`SPACE` on GO) and tap cadence in the green zone.',
      'At each track gate, wait out Protected Reading, then answer `1–4` fast for Golden Drive.',
      'Press `SPACE` inside the final 3 m to dip your chest across the finish line.',
    ],
    controlsPills: [
      { key: 'SPACE', action: 'Start / Cadence / Dip' },
      { key: '1–4', action: 'Answer Focus' },
      { key: 'C', action: 'Camera' },
    ],
    previewImage: '/assets/art/hero-key-art.jpg',
    medalThresholds: { bronze: 650, silver: 800, gold: 920 },
  },
  {
    week: 2,
    id: 'kayak-slalom',
    name: 'Whitewater Kayak Slalom',
    shortName: 'Kayak Slalom',
    spx101Topic: 'Pre-Exercise Health Screening (APSS)',
    spx100Topic: 'Measuring Physical Activity',
    venue: 'Coastal Whitewater Channel',
    archetype: 'reactive-duel',
    playableInPhase1: true,
    packId: 'spx101-w02-apss-screening',
    tagline: 'Carve through 6 whitewater gates while reading APSS flags to unlock laminar lines.',
    fastCorrectReward: 'Glowing turquoise hydro-line and crisp rudder carve.',
    wrongSlowPenalty: 'Turbulent eddy boil nudges hull toward +2 s / +4 s gate penalties.',
    controlsSummary: 'Steer A/D or touch buttons, paddle boost Space, 1–4 gate Focus checks.',
    howToPlaySteps: [
      'Steer left/right (`A`/`D` or touch pads) to thread cleanly between green & red slalom poles.',
      'Answer pre-gate Focus questions fast to illuminate the optimal cyan hydro-line.',
      'Avoid touching poles (`+2 s`) or missing gates (`+4 s`); tap `SPACE` for paddle bursts.',
    ],
    controlsPills: [
      { key: 'A / D', action: 'Carve Left / Right' },
      { key: 'SPACE', action: 'Paddle Burst' },
      { key: '1–4', action: 'Answer Focus' },
    ],
    previewImage: '/assets/art/showcase-water-velodrome.jpg',
    medalThresholds: { bronze: 650, silver: 800, gold: 920 },
  },
  {
    week: 3,
    id: 'javelin-throw',
    name: 'Javelin Throw',
    shortName: 'Javelin',
    spx101Topic: 'Coaching Science',
    spx100Topic: 'Movement Guidelines & Dose',
    venue: 'Sunshine Coast Infield Runway',
    archetype: 'trajectory-crux',
    playableInPhase1: true,
    packId: 'spx101-w03-coaching-science',
    tagline: 'Sprint the runway, answer your crossover cue, and release in the 32°–40° arc before the foul line.',
    fastCorrectReward: 'Max runway speed transfer, calm wind, and wide 32°–40° emerald corridor.',
    wrongSlowPenalty: 'Headwind drag & razor-narrow release window with foul-arc pressure.',
    controlsSummary: 'Space runway drive, 1–4 crossover Focus check, Space release at emerald angle.',
    howToPlaySteps: [
      'Tap `SPACE` along the runway cadence meter to build sprint velocity behind the white foul line.',
      'Answer the crossover Focus question to tune aerodynamic velocity and widen the green angle arc.',
      'Press `SPACE` when the live release protractor enters the green corridor before crossing `0.0 m`.',
    ],
    controlsPills: [
      { key: 'SPACE', action: 'Sprint / Throw' },
      { key: '1–4', action: 'Answer Focus' },
      { key: 'C', action: 'Camera' },
    ],
    previewImage: '/assets/art/showcase-field-arena.jpg',
    medalThresholds: { bronze: 650, silver: 800, gold: 920 },
  },
  {
    week: 4,
    id: 'hurdles-110m',
    name: '110m Hurdles',
    shortName: '110m Hurdles',
    spx101Topic: 'Biomechanics: Forces & Movement',
    spx100Topic: 'Initial Consultation & Consent',
    venue: 'Sunshine Coast Athletics Stadium',
    archetype: 'track-cadence',
    playableInPhase1: true,
    packId: 'spx101-w04-biomechanics',
    tagline: 'Snap flat over eight hurdles in Focus Time — fast, accurate biomechanics keeps horizontal speed flying.',
    fastCorrectReward: 'Low-arc lead-leg snap clearance and +12% stride surge.',
    wrongSlowPenalty: 'Clips and topples the hurdle with a +0.80 s stumble penalty.',
    controlsSummary: 'Space block start & stride pulse, 1–4 Focus answers before hurdles, Space chest dip.',
    howToPlaySteps: [
      'Read each hurdle prompt during Protected Reading; buttons unlock smoothly in Focus Time.',
      'Answer fast (`1–4` or tap) to trigger a low Snap Clearance and chase your PB Ghost.',
      'Avoid wrong or timed-out answers that topple the barrier (`+0.80 s` penalty); dip at finish.',
    ],
    controlsPills: [
      { key: '1–4', action: 'Clear Hurdle' },
      { key: 'SPACE', action: 'Start / Pulse / Dip' },
      { key: 'C', action: 'Camera' },
    ],
    previewImage: '/assets/art/hero-key-art.jpg',
    medalThresholds: { bronze: 650, silver: 800, gold: 920 },
  },
  {
    week: 5,
    id: 'air-rifle-10m',
    name: '10m Air Rifle Shooting',
    shortName: '10m Air Rifle',
    spx101Topic: 'Measurement Quality (Validity, Reliability & Error)',
    spx100Topic: 'Activity & Disease Prevention',
    venue: 'Coastal Timber & Glass Shooting Hall',
    archetype: 'precision-aim',
    playableInPhase1: true,
    packId: 'spx101-w05-measurement-quality',
    tagline: 'Fast, accurate answers shrink barrel wobble to a calm cyan figure-8 for 10.9 precision.',
    fastCorrectReward: 'Micro-wobble sight trace (±0.4 ring) for tight 10.7–10.9 clusters.',
    wrongSlowPenalty: 'Heavy rapid random-error wobble (±4.1 rings) across the target.',
    controlsSummary: '1–4 pre-shot Focus answers, WASD/Aim-Pad trim, Shift breath-hold, Space/Click fire.',
    howToPlaySteps: [
      'Answer each pre-shot Focus prompt to set your diopter barrel wobble before aiming.',
      'Trim sight centre with `WASD`/Arrows or the touch Aim Pad while holding `SHIFT` for breath stability.',
      'Press `SPACE` or `FIRE` on the `10.9` bullseye across 5 precision shots.',
    ],
    controlsPills: [
      { key: '1–4', action: 'Stabilise Barrel' },
      { key: 'WASD / Drag', action: 'Trim Sight' },
      { key: 'SHIFT + SPACE', action: 'Breath + Fire' },
    ],
    previewImage: '/assets/art/hero-key-art.jpg',
    medalThresholds: { bronze: 580, silver: 760, gold: 900 },
  },
  {
    week: 6,
    id: 'swimming-200m',
    name: '200m Freestyle Swimming',
    shortName: '200m Swimming',
    spx101Topic: 'Cardiorespiratory Physiology',
    spx100Topic: 'Sedentary Behaviour',
    venue: 'Sunshine Coast Aquatic Centre',
    archetype: 'track-cadence',
    playableInPhase1: true,
    packId: 'spx101-w06-cardiorespiratory-physiology',
    tagline: 'Underwater flip-turn Focus duels replenish oxygen reserves against a laser pace line.',
    fastCorrectReward: 'Explosive streamlined dolphin-kick push-off with full O₂.',
    wrongSlowPenalty: 'Oxygen debt drags stroke rate across the final 15 m.',
    controlsSummary: 'Space dive start & stroke rhythm, 1–4 flip-turn Focus checks.',
    howToPlaySteps: [
      'Dive cleanly off the block (`SPACE`) and tap `SPACE` inside the green stroke cadence zone.',
      'Answer pre-turn O₂ Focus questions cleanly to rocket off every 50 m wall.',
      'Keep oxygen saturation high across 4 laps to beat the glowing gold laser pace line.',
    ],
    controlsPills: [
      { key: 'SPACE', action: 'Dive / Stroke Pulse' },
      { key: '1–4', action: 'Flip-Turn Focus' },
      { key: 'C', action: 'Camera' },
    ],
    previewImage: '/assets/art/showcase-water-velodrome.jpg',
    medalThresholds: { bronze: 650, silver: 800, gold: 920 },
  },
  {
    week: 7,
    id: 'velodrome-keirin',
    name: 'Track Cycling Keirin',
    shortName: 'Velodrome',
    spx101Topic: 'Physiology Part 2: Energy Systems & Lactate',
    spx100Topic: 'Behaviour Change & Communication',
    venue: 'Siberian-Pine Timber Velodrome',
    archetype: 'track-cadence',
    playableInPhase1: true,
    packId: 'spx101-w07-physiology-2',
    tagline: 'Draft behind the Derny, dive down 42° banking for gravity slingshots, and unleash ATP-PCr kicks.',
    fastCorrectReward: 'Flushes blood lactate, refills ATP-PCr, and unleashes a Turn-4 slingshot.',
    wrongSlowPenalty: 'Blood lactate spikes high and drags you into upper-banking headwind.',
    controlsSummary: 'Steer banking A/D, Space ATP-PCr Sprint Kick, 1–4 corner Focus checks.',
    howToPlaySteps: [
      'Use `D`/`→` to ride high on the 42° boards, then `A`/`←` to dive into the black line for a Gravity Slingshot.',
      'Draft 2–9 m behind the Derny or rivals for glowing cyan slipstream (-35% aero drag).',
      'Clear Focus corners fast to flush lactate, then fire `SPACE` (`ATP-PCr KICK`) down the bell lap.',
    ],
    controlsPills: [
      { key: 'A / D', action: 'Dive Low / Climb Bank' },
      { key: 'SPACE', action: 'ATP-PCr Kick' },
      { key: '1–4', action: 'Corner Focus' },
    ],
    previewImage: '/assets/art/showcase-water-velodrome.jpg',
    medalThresholds: { bronze: 650, silver: 800, gold: 920 },
  },
  {
    week: 8,
    id: 'weightlifting',
    name: 'Weightlifting (Clean & Jerk)',
    shortName: 'Weightlifting',
    spx101Topic: 'Practice + Reflection = Mastery',
    spx100Topic: 'Social Determinants & Participation',
    venue: 'Chalk-Lit Lifting Pavilion',
    archetype: 'precision-aim',
    playableInPhase1: true,
    packId: 'spx101-w08-practice-reflection',
    tagline: 'Select barbell weight, answer reflection cues, pull to shoulders, and balance overhead for 3 White Lights.',
    fastCorrectReward: 'Wide overhead stability zone and composed bar control.',
    wrongSlowPenalty: 'Aggressive bar wobble narrows the balance zone — recover actively with A/D.',
    controlsSummary: 'Select 135/165/195 kg, 1–4 Focus, Space clean pull, A/D overhead balance.',
    howToPlaySteps: [
      'Choose your barbell weight (`135 / 165 / 195 kg`), then complete the technique Focus check.',
      'Press `SPACE` on the green pull cue to drive the bar overhead into the split-jerk catch.',
      'Counter bar drift with `A`/`D` (or Left/Right buttons) for `1.6 s` inside the green zone for 3 White Lights.',
    ],
    controlsPills: [
      { key: '1–4', action: 'Focus Check' },
      { key: 'SPACE', action: 'Clean / Jerk' },
      { key: 'A / D', action: 'Balance Bar' },
    ],
    previewImage: '/assets/art/showcase-field-arena.jpg',
    medalThresholds: { bronze: 650, silver: 800, gold: 920 },
  },
  {
    week: 9,
    id: 'epee-fencing',
    name: 'Épée Fencing',
    shortName: 'Épée Fencing',
    spx101Topic: 'Performance Analysis & Applied Testing',
    spx100Topic: 'Movement Equity & Systems',
    venue: 'Spotlight Copper & LED Piste',
    archetype: 'reactive-duel',
    playableInPhase1: true,
    packId: 'spx101-w09-performance-analysis',
    tagline: 'Control piste distance, decode opponent feints in Focus Time, and parry-riposte to 5 touches.',
    fastCorrectReward: 'Illuminates the rival attack vector (HIGH/LOW) with a wide parry window.',
    wrongSlowPenalty: 'Hides the cyan arrow — read the rival’s physical 3D blade height in a tight reflex window.',
    controlsSummary: 'A/D piste footwork, Space lunge/riposte, W/S Parry High/Low, 1–4 Focus.',
    howToPlaySteps: [
      'Manage piste spacing with `A`/`D`, pressing `SPACE` to engage inside Strike Range.',
      'Answer Focus checks fast to light up the glowing cyan parry vector (`HIGH` or `LOW`).',
      'Block the attack (`W`/↑ High, `S`/↓ Low, or `SPACE` when revealed) — watch the 3D blade if masked!',
    ],
    controlsPills: [
      { key: 'A / D', action: 'Footwork Distance' },
      { key: 'W / S', action: 'Parry High / Low' },
      { key: 'SPACE', action: 'Lunge / Riposte' },
    ],
    previewImage: '/assets/art/showcase-field-arena.jpg',
    medalThresholds: { bronze: 650, silver: 800, gold: 920 },
  },
  {
    week: 10,
    id: 'sport-climbing',
    name: 'Sport Climbing (Lead)',
    shortName: 'Sport Climbing',
    spx101Topic: 'Training Principles (FITT & Overload)',
    spx100Topic: 'Behaviour Change Models in Practice',
    venue: 'Glass-Timber Overhang Pavilion',
    archetype: 'trajectory-crux',
    playableInPhase1: true,
    packId: 'spx101-w10-training-principles',
    tagline: 'Sequence directional holds, manage forearm pump with chalk, and hit crux dynos to clip the 15 m anchor.',
    fastCorrectReward: 'Flushes forearm pump and launches a 2-hold dynamic Dyno Leap.',
    wrongSlowPenalty: 'Forearm pump spikes and triggers a lead-rope fall before catching on the quickdraw.',
    controlsSummary: 'A/W/D directional holds, Shift shake chalk, 1–4 overhang crux Focus checks.',
    howToPlaySteps: [
      'Match each glowing gold hold with `A` (Left), `W`/`SPACE` (Up), or `D` (Right) to climb smoothly.',
      'Watch forearm pump: press `SHIFT` (`CHALK`) before 85% pump to dust up and recover strength.',
      'Crush all 5 overhang crux Focus checks for dynamic 2-hold Dynos straight to the `15 m` buzzer.',
    ],
    controlsPills: [
      { key: 'A / W / D', action: 'Match Hold Direction' },
      { key: 'SHIFT', action: 'Chalk Shake Out' },
      { key: '1–4', action: 'Crux Focus' },
    ],
    previewImage: '/assets/art/showcase-field-arena.jpg',
    medalThresholds: { bronze: 650, silver: 800, gold: 920 },
  },
  {
    week: 11,
    id: 'platform-diving',
    name: '10m Platform Diving',
    shortName: '10m Diving',
    spx101Topic: 'Sport & Exercise Psychology',
    spx100Topic: 'Physical Activity Across the Lifespan',
    venue: 'Twilight Aquatic Dive Well',
    archetype: 'precision-aim',
    playableInPhase1: true,
    packId: 'spx101-w11-sport-exercise-psychology',
    tagline: 'Control Inverted-U arousal, launch off the 10 m platform, hold tuck to complete rotations, and release near 0° for a Rip Entry.',
    fastCorrectReward: 'Optimal Flow arousal (112 BPM) gives controlled spin speed and a wide ±28° Rip window.',
    wrongSlowPenalty: 'Hyper-arousal accelerates tuck spin speed and narrows the vertical Rip corridor.',
    controlsSummary: '1–4 arousal Focus check, Space spring takeoff, Hold Space to spin tuck, Release near 0°.',
    howToPlaySteps: [
      'Complete the pre-dive Focus check to set your arousal state before stepping off the `10 m` platform.',
      'Press `SPACE` on the takeoff spring gauge, then **HOLD `SPACE`** in mid-air to spin tight through target somersaults.',
      '**RELEASE `SPACE`** as the Rotation Compass hits `0°` vertical to kick out straight for a 10.0 Rip Entry.',
    ],
    controlsPills: [
      { key: '1–4', action: 'Set Arousal Flow' },
      { key: 'SPACE (Hold)', action: 'Spring & Tuck Spin' },
      { key: 'Release @ 0°', action: 'Rip Entry' },
    ],
    previewImage: '/assets/art/showcase-water-velodrome.jpg',
    medalThresholds: { bronze: 650, silver: 800, gold: 920 },
  },
  {
    week: 12,
    id: 'triathlon-finale',
    name: 'Coastal-to-Stadium Triathlon Finale',
    shortName: 'Triathlon Finale',
    spx101Topic: 'Careers & Thinking Ahead',
    spx100Topic: 'Integrated Physical Activity Programming',
    venue: 'Alexandra Headland → Floodlit Stadium',
    archetype: 'track-cadence',
    playableInPhase1: true,
    packId: 'spx101-w12-careers',
    tagline: 'Race Coach Ross Clark (#15) across ocean swim, sunset coastal bike, and floodlit stadium run.',
    fastCorrectReward: 'Wave-catch swim exit, blistering T1/T2 transitions, and golden home-straight kick.',
    wrongSlowPenalty: 'Slow transition delays and lactic headwind fade beside #15.',
    controlsSummary: '1–4 leg & transition Focus gates + Space surge/draft/kick across 3 legs.',
    howToPlaySteps: [
      'Battle Coach Ross Clark (`#15`) across Swim (`0–250 m`), Coastal Bike (`250–650 m`), and Stadium Run (`650–1000 m`).',
      'Answer all 6 transition & pacing Focus checks cleanly to earn `-1.8 s` transition bonuses and surges.',
      'Tap `SPACE` in rhythm to surge ahead and finish under `79.50 s` to earn your `GOLD` verification seal!',
    ],
    controlsPills: [
      { key: 'SPACE', action: 'Swim / Draft / Kick' },
      { key: '1–4', action: 'Transition Focus' },
      { key: 'C', action: 'Camera' },
    ],
    previewImage: '/assets/art/finale-triathlon.jpg',
    medalThresholds: { bronze: 650, silver: 800, gold: 920 },
  },
]);

export function getEventByWeek(week: number): DodecathlonEventSpec {
  const found = DODECATHLON_EVENTS.find((ev) => ev.week === week);
  if (!found) {
    throw new RangeError(`Unknown PodiumIQ week: ${week}`);
  }
  return found;
}

export function getEventById(id: EventId): DodecathlonEventSpec {
  const found = DODECATHLON_EVENTS.find((ev) => ev.id === id);
  if (!found) {
    throw new RangeError(`Unknown PodiumIQ event id: ${id}`);
  }
  return found;
}
