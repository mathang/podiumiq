import { DODECATHLON_EVENTS, type DodecathlonEventSpec } from '../shared/rules/dodecathlonEvents';
import { computeMedalTally, type PlayerProgressState } from '../shared/storage/progressStore';

export interface HubHandlers {
  onLaunchEvent: (eventId: 'hurdles-110m' | 'air-rifle-10m', overrideWeek?: number) => void;
  onInspectWeek: (spec: DodecathlonEventSpec) => void;
  onOpenLocker: () => void;
  onOpenLog: () => void;
  onToggleMute: () => void;
}

export function renderHub(state: PlayerProgressState, handlers: HubHandlers): void {
  const tally = computeMedalTally(state);
  (document.getElementById('tally-gold') as HTMLElement).textContent = String(tally.gold);
  (document.getElementById('tally-silver') as HTMLElement).textContent = String(tally.silver);
  (document.getElementById('tally-bronze') as HTMLElement).textContent = String(tally.bronze);
  (document.getElementById('tally-total-pts') as HTMLElement).textContent =
    `${tally.totalPoints.toLocaleString()} PTS`;
  (document.getElementById('hub-athlete-name') as HTMLElement).textContent =
    `${state.nickname} · #${state.bibNumber} (${state.athleteModel === 'sky' ? 'Sky' : 'River'})`;

  const muteBtn = document.getElementById('btn-hub-mute') as HTMLButtonElement;
  muteBtn.textContent = state.settings.muted ? 'Sound: Off' : 'Sound: On';
  muteBtn.onclick = () => handlers.onToggleMute();

  (document.getElementById('btn-play-hurdles') as HTMLButtonElement).onclick = () =>
    handlers.onLaunchEvent('hurdles-110m', 4);
  (document.getElementById('btn-play-shooting') as HTMLButtonElement).onclick = () =>
    handlers.onLaunchEvent('air-rifle-10m', 5);
  (document.getElementById('btn-open-locker') as HTMLButtonElement).onclick = () =>
    handlers.onOpenLocker();
  (document.getElementById('btn-open-log') as HTMLButtonElement).onclick = () =>
    handlers.onOpenLog();

  const pinsLayer = document.getElementById('hub-pins-layer') as HTMLElement;
  pinsLayer.replaceChildren();

  for (const ev of DODECATHLON_EVENTS) {
    const best = state.eventBests[ev.id];
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `week-pin-card${ev.playableInPhase1 ? ' playable' : ''}`;
    card.dataset.week = String(ev.week);
    card.dataset.eventId = ev.id;

    let badgeClass = '';
    let badgeLabel = 'PHASE 2';
    if (best && best.bestMedal !== 'none') {
      badgeClass = `medal-${best.bestMedal}`;
      badgeLabel = `${best.bestMedal.toUpperCase()} · ${best.bestPoints}`;
    } else if (ev.playableInPhase1) {
      badgeClass = 'live';
      badgeLabel = 'PLAY NOW';
    }

    card.innerHTML = `
      <div class="pin-head">
        <span class="pin-num">${ev.week}</span>
        <span class="pin-status ${badgeClass}">${badgeLabel}</span>
      </div>
      <div class="pin-title">${ev.shortName}</div>
      <div class="pin-topic">${ev.spx101Topic}</div>
    `;

    card.onclick = () => {
      if (ev.id === 'hurdles-110m' || ev.id === 'air-rifle-10m') {
        handlers.onLaunchEvent(ev.id, ev.week);
      } else {
        handlers.onInspectWeek(ev);
      }
    };
    pinsLayer.appendChild(card);
  }
}
