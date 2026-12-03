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
    tagline: 'Read screening flags to illuminate laminar lines through 6 upstream and downstream gates.',
    fastCorrectReward: 'Glowing turquoise hydro-line and crisp rudder carve.',
    wrongSlowPenalty: 'Turbulent eddy boil nudges hull toward +2 s / +4 s gate penalties.',
    controlsSummary: 'Steer A/D or touch buttons, paddle boost Space, 1–4 gate Focus checks.',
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
    tagline: 'Coaching cues build runway velocity and widen your green 34–38° release corridor.',
    fastCorrectReward: 'Wide emerald release sweet-spot and flat aerodynamic flight.',
    wrongSlowPenalty: 'Razor-narrow release window with high stall or foul-line risk.',
    controlsSummary: '1–4 runway Focus checks, then Space / THROW on sweeping angle arc.',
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
    controlsSummary: 'Space block start & light stride pulse, 1–4 Focus answers before hurdles, Space chest dip.',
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
    controlsSummary: '1–4 pre-shot Focus answers, Mouse/WASD/Touch aim trim, Shift breath-hold, Space/Click fire.',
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
    controlsSummary: '1–4 flip-turn Focus checks + rhythmic stroke pulse (Space).',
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
    tagline: 'Balance Aerobic, Glycolytic, and ATP-PCr tanks through 42° banked turns.',
    fastCorrectReward: 'Clears lactate and fires a Turn-4 slipstream slingshot.',
    wrongSlowPenalty: 'Hits the glycolytic wall and drifts high into headwind.',
    controlsSummary: 'Steer banking line A/D, sprint Space (ATP-PCr Kick), 1–4 corner Focus checks.',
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
    tagline: 'Pick progressive bar weights and stabilise the split-jerk overhead balance beam for Three White Lights.',
    fastCorrectReward: 'Wide lock-out zone and calm overhead bar stability.',
    wrongSlowPenalty: 'Violent bar tilt drops the lift with an immediate reflection cue.',
    controlsSummary: 'Choose 135/165/195 kg load, 1–4 Focus checks, Space / LOCK OUT timing.',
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
    tagline: 'Tactical freeze questions decode opponent lunge force-time profiles to reveal parry lines.',
    fastCorrectReward: 'Glowing cyan attack arrow and wide Parry-Riposte counter window.',
    wrongSlowPenalty: 'Masks rival compound feints with a razor-tight defence window.',
    controlsSummary: '1–4 tactical Focus reads, then Parry High (W/↑) or Parry Low (S/↓) / buttons.',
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
    tagline: 'Manage forearm pump across 5 steep overhang crux zones with dynamic 2-hold dyno skips.',
    fastCorrectReward: 'Chalk recovery flushes pump and launches a 2-hold Dyno Skip.',
    wrongSlowPenalty: 'Forearm pump spikes and triggers a brief rope slip penalty.',
    controlsSummary: 'Climb Space, Chalk Shake Shift, 1–4 crux Focus answers.',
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
    tagline: 'Centre your Inverted-U arousal needle before takeoff for a calm slow-mo vertical Rip entry.',
    fastCorrectReward: 'Optimal arousal widens entry zone for a 9.5–10.0 splashless Rip.',
    wrongSlowPenalty: 'Hyper-arousal accelerates spin blur and triggers heavy splash.',
    controlsSummary: '1–4 routine Focus check, Space / OPEN FOR RIP vertical entry timing.',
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
    tagline: 'Three seamless legs from Alex Headland surf into the floodlit stadium against Coach Ross Clark (#15).',
    fastCorrectReward: 'Wave-catch swim exit, crisp T1/T2 transitions, and golden home-straight kick.',
    wrongSlowPenalty: 'Slow transition delays and lactic headwind fade beside #15.',
    controlsSummary: '1–4 leg & transition Focus gates + Space surge/kick.',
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
