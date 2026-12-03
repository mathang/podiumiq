import type { CourseCode } from '../shared/content/packRegistry';
import type { DodecathlonEventSpec } from '../shared/rules/dodecathlonEvents';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatStepText(text: string): string {
  return escapeHtml(text)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<kbd class="inline-kbd">$1</kbd>');
}

export function showEventBriefing(
  spec: DodecathlonEventSpec,
  course: CourseCode,
  weekTopic: string,
  onStart: () => void
): void {
  const overlay = document.getElementById('event-briefing-overlay') as HTMLElement;
  overlay.classList.remove('hidden');

  const stepsHtml = spec.howToPlaySteps
    .map(
      (step, idx) =>
        `<li><span class="brief-step-num">${idx + 1}</span><span>${formatStepText(step)}</span></li>`
    )
    .join('');

  const pillsHtml = spec.controlsPills
    .map(
      (p) =>
        `<div class="brief-key-pill"><kbd>${escapeHtml(p.key)}</kbd><span>${escapeHtml(p.action)}</span></div>`
    )
    .join('');

  overlay.innerHTML = `
    <div class="briefing-card" role="dialog" aria-labelledby="briefing-title">
      <div class="briefing-head">
        <span class="brief-kicker">${course} · WEEK ${spec.week} · ${escapeHtml(spec.venue)}</span>
        <h2 id="briefing-title" class="briefing-title">${escapeHtml(spec.name)}</h2>
        <p class="brief-topic">${escapeHtml(weekTopic)}</p>
      </div>

      <div class="brief-section-label">HOW TO PLAY</div>
      <ol class="brief-steps">${stepsHtml}</ol>

      <div class="brief-outcomes">
        <div class="brief-outcome good">
          <strong>Fast + Correct</strong>
          <span>${escapeHtml(spec.fastCorrectReward)}</span>
        </div>
        <div class="brief-outcome bad">
          <strong>Wrong / Slow</strong>
          <span>${escapeHtml(spec.wrongSlowPenalty)}</span>
        </div>
      </div>

      <div class="brief-controls">${pillsHtml}</div>

      <div class="brief-footer">
        <button type="button" class="btn-primary gold" id="btn-start-event">START EVENT [SPACE]</button>
      </div>
    </div>
  `;

  overlay.querySelector<HTMLButtonElement>('#btn-start-event')!.onclick = () => {
    hideEventBriefing();
    onStart();
  };
}

export function hideEventBriefing(): void {
  const overlay = document.getElementById('event-briefing-overlay');
  if (!overlay) return;
  overlay.classList.add('hidden');
  overlay.replaceChildren();
}
