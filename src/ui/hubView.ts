import { COURSE_INFO, type CourseCode } from '../shared/content/packRegistry';
import { DODECATHLON_EVENTS, type EventId } from '../shared/rules/dodecathlonEvents';
import { computeMedalTally, type PlayerProgressState } from '../shared/storage/progressStore';

export interface HubHandlers {
  onSwitchCourse: (course: CourseCode) => void;
  onLaunchEvent: (eventId: EventId, week: number) => void;
  onOpenRadar: () => void;
  onOpenLocker: () => void;
  onOpenLog: () => void;
  onToggleMute: () => void;
}

export function renderHub(state: PlayerProgressState, handlers: HubHandlers): void {
  const course = state.activeCourse;
  const info = COURSE_INFO[course];
  const tally = computeMedalTally(state, course);
  const bests = state.courses[course].eventBests;

  (document.getElementById('hub-course-subtitle') as HTMLElement).textContent = `${course} · ${info.name}`;
  (document.getElementById('tally-gold') as HTMLElement).textContent = String(tally.gold);
  (document.getElementById('tally-silver') as HTMLElement).textContent = String(tally.silver);
  (document.getElementById('tally-bronze') as HTMLElement).textContent = String(tally.bronze);
  (document.getElementById('tally-completed') as HTMLElement).textContent = `${tally.completedEvents}/12`;
  (document.getElementById('tally-total-pts') as HTMLElement).textContent =
    `${tally.totalPoints.toLocaleString()} PTS`;
  (document.getElementById('hub-athlete-name') as HTMLElement).textContent =
    `${state.nickname} · #${state.bibNumber} (${state.athleteModel === 'sky' ? 'Sky' : 'River'})`;

  const tab101 = document.getElementById('tab-spx101') as HTMLButtonElement;
  const tab100 = document.getElementById('tab-spx100') as HTMLButtonElement;
  tab101.classList.toggle('active', course === 'SPX101');
  tab100.classList.toggle('active', course === 'SPX100');
  tab101.setAttribute('aria-selected', String(course === 'SPX101'));
  tab100.setAttribute('aria-selected', String(course === 'SPX100'));
  tab101.onclick = () => handlers.onSwitchCourse('SPX101');
  tab100.onclick = () => handlers.onSwitchCourse('SPX100');

  const muteBtn = document.getElementById('btn-hub-mute') as HTMLButtonElement;
  muteBtn.textContent = state.settings.muted ? 'Sound: Off' : 'Sound: On';
  muteBtn.onclick = () => handlers.onToggleMute();

  // Grand Dodecathlon Tour -> points to next unplayed week (or Week 12 if all done)
  const nextEv = DODECATHLON_EVENTS.find((ev) => !bests[ev.id]) ?? DODECATHLON_EVENTS[11];
  (document.getElementById('next-tour-badge') as HTMLElement).textContent = `W${nextEv.week}`;
  (document.getElementById('next-tour-title') as HTMLElement).textContent =
    tally.completedEvents === 0 ? 'Start Dodecathlon Tour' : `Next: ${nextEv.shortName}`;
  (document.getElementById('next-tour-sub') as HTMLElement).textContent =
    `Week ${nextEv.week} · ${course === 'SPX100' ? nextEv.spx100Topic : nextEv.spx101Topic}`;

  (document.getElementById('btn-play-next-tour') as HTMLButtonElement).onclick = () =>
    handlers.onLaunchEvent(nextEv.id, nextEv.week);
  (document.getElementById('btn-open-radar') as HTMLButtonElement).onclick = () => handlers.onOpenRadar();
  (document.getElementById('btn-open-locker') as HTMLButtonElement).onclick = () => handlers.onOpenLocker();
  (document.getElementById('btn-open-log') as HTMLButtonElement).onclick = () => handlers.onOpenLog();

  const pinsLayer = document.getElementById('hub-pins-layer') as HTMLElement;
  pinsLayer.replaceChildren();

  for (const ev of DODECATHLON_EVENTS) {
    const best = bests[ev.id];
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'week-pin-card playable';
    card.dataset.week = String(ev.week);
    card.dataset.eventId = ev.id;

    let badgeClass = 'live';
    let badgeLabel = 'PLAY NOW';
    if (best && best.bestMedal !== 'none') {
      badgeClass = `medal-${best.bestMedal}`;
      badgeLabel = `${best.bestMedal.toUpperCase()} · ${best.bestPoints}`;
    } else if (best) {
      badgeClass = 'live';
      badgeLabel = `${best.bestPoints} PTS`;
    }

    const topicText = course === 'SPX100' ? ev.spx100Topic : ev.spx101Topic;
    card.innerHTML = `
      <div class="pin-head">
        <span class="pin-num">${ev.week}</span>
        <span class="pin-status ${badgeClass}">${badgeLabel}</span>
      </div>
      <div class="pin-title">${ev.shortName}</div>
      <div class="pin-topic">${topicText}</div>
    `;

    card.onclick = () => handlers.onLaunchEvent(ev.id, ev.week);
    pinsLayer.appendChild(card);
  }
}
