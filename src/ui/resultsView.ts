import type { EventCompletionPayload } from '../game/core/eventContract';
import type { QuestionAnswerReview } from '../shared/rules/learningFeedback';
import {
  buildLearningReportCsv,
  buildLearningReportJson,
  computeCompletionCode,
  type PlayerProgressState,
} from '../shared/storage/progressStore';
import { closeModal, showModalHtml, triggerFileDownload } from './modalsView';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderReviewsList(reviews: readonly QuestionAnswerReview[]): string {
  return reviews
    .map((r, i) => {
      const ok = r.answer.status === 'correct';
      return `
      <div class="review-item ${ok ? '' : 'wrong'}">
        <strong>Q${i + 1} · ${escapeHtml(r.topic)} (${ok ? 'Correct' : r.answer.status === 'unanswered' ? 'Time Up' : 'Incorrect'})</strong>
        <div>${escapeHtml(r.questionStem)}</div>
        <div style="margin-top:4px;color:var(--muted);">
          Chosen: <em>${escapeHtml(r.answer.selectedOptionText ?? 'No answer')}</em> ·
          Correct: <strong style="display:inline;color:var(--emerald);">${escapeHtml(r.correctOptionText)}</strong>
        </div>
        <div style="margin-top:4px;">${escapeHtml(r.answer.reason)}</div>
        <div class="review-meta">${escapeHtml(r.sourceRef)}</div>
      </div>`;
    })
    .join('');
}

export function openEventResultsModal(
  payload: EventCompletionPayload,
  state: PlayerProgressState,
  actions: {
    onReplay: () => void;
    onNextWeek: (() => void) | null;
    onHub: () => void;
  }
): void {
  const code = computeCompletionCode(state, payload.course);
  const rossBanner = payload.coachQuote
    ? `<div class="completion-box" style="border-style:solid;background:rgba(251,191,36,0.16);margin-bottom:12px;">
        <span><strong>Ross Clark (#15):</strong> “${escapeHtml(payload.coachQuote)}”</span>
      </div>`
    : '';

  const panel = showModalHtml(`
    <div class="modal-header">
      <div>
        <h2 class="modal-title">${escapeHtml(payload.eventName)} — ${payload.medal === 'none' ? 'Complete' : `${payload.medal.toUpperCase()} MEDAL`}</h2>
        <p class="modal-sub">${payload.course} Week ${payload.week} · Athlete: ${escapeHtml(state.nickname)}</p>
      </div>
    </div>

    ${rossBanner}

    <div class="results-summary-grid">
      ${payload.summaryTiles
        .map(
          (t) => `<div class="stat-tile"><span>${escapeHtml(t.label)}</span><strong>${escapeHtml(t.value)}</strong></div>`
        )
        .join('')}
    </div>

    <div class="telemetry-lab-panel">
      ${payload.labSvgHtml}
      <div>
        <strong style="color:var(--cyan);font-size:15px;">${escapeHtml(payload.labTitle)}</strong>
        <p style="margin:6px 0 0;font-size:13px;line-height:1.45;">${escapeHtml(payload.labSummary)}</p>
      </div>
    </div>

    <div class="completion-box">
      <span><strong>Verification Code:</strong> <code>${escapeHtml(code)}</code></span>
      <div style="display:flex;gap:8px;">
        <button type="button" class="btn-secondary small" id="res-csv">CSV Report</button>
        <button type="button" class="btn-secondary small" id="res-json">JSON Report</button>
      </div>
    </div>

    <h3 style="margin:14px 0 6px;font-size:15px;color:var(--gold);">Learning &amp; Misconception Review</h3>
    <div class="review-list">${renderReviewsList(payload.reviews)}</div>

    <div class="modal-actions">
      ${
        actions.onNextWeek
          ? `<button type="button" class="btn-primary gold" id="res-next">Next Event (Week ${payload.week + 1})</button>`
          : ''
      }
      <button type="button" class="btn-primary" id="res-replay">Play Again</button>
      <button type="button" class="btn-secondary" id="res-hub">Back to Precinct Hub</button>
    </div>
  `);

  panel.querySelector<HTMLButtonElement>('#res-csv')!.onclick = () =>
    triggerFileDownload(
      `podiumiq-${payload.course.toLowerCase()}-${state.nickname.toLowerCase()}-report.csv`,
      buildLearningReportCsv(state, payload.course),
      'text/csv;charset=utf-8'
    );
  panel.querySelector<HTMLButtonElement>('#res-json')!.onclick = () =>
    triggerFileDownload(
      `podiumiq-${payload.course.toLowerCase()}-${state.nickname.toLowerCase()}-report.json`,
      buildLearningReportJson(state, payload.course),
      'application/json'
    );
  panel.querySelector<HTMLButtonElement>('#res-replay')!.onclick = () => {
    closeModal();
    actions.onReplay();
  };
  const nextBtn = panel.querySelector<HTMLButtonElement>('#res-next');
  if (nextBtn && actions.onNextWeek) {
    nextBtn.onclick = () => {
      closeModal();
      actions.onNextWeek!();
    };
  }
  panel.querySelector<HTMLButtonElement>('#res-hub')!.onclick = () => {
    closeModal();
    actions.onHub();
  };
}
