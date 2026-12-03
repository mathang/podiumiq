import type { HurdlesResultSummary } from '../shared/rules/hurdlesPhysics';
import type { QuestionAnswerReview } from '../shared/rules/learningFeedback';
import type { ShootingResultSummary } from '../shared/rules/shootingPhysics';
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

function renderHurdlesTelemetrySvg(summary: HurdlesResultSummary): string {
  const bars = summary.splits
    .map((s, idx) => {
      const h = Math.max(12, Math.round(((s.takeoffVelocityMs - 4) / 7) * 68));
      const x = 14 + idx * 24;
      const y = 84 - h;
      const col = s.outcome === 'snap' ? '#34d399' : s.outcome === 'clear' ? '#fbbf24' : '#f43f5e';
      return `
        <rect x="${x}" y="${y}" width="16" height="${h}" rx="3" fill="${col}"/>
        <text x="${x + 8}" y="97" text-anchor="middle" fill="#cbd5e1" font-size="9">H${idx + 1}</text>
      `;
    })
    .join('');
  return `<svg viewBox="0 0 212 104" width="212" height="104" aria-label="Hurdle takeoff velocity profile">
    <rect x="0" y="0" width="212" height="104" rx="10" fill="#09111f"/>
    <text x="12" y="14" fill="#94a3b8" font-size="9">CLEARANCE VELOCITY (H1–H8)</text>
    ${bars}
  </svg>`;
}

function renderShootingLabTargetSvg(summary: ShootingResultSummary): string {
  const cx = 100;
  const cy = 100;
  const scale = 14;
  const mq = summary.measurementQuality;

  const rings = [6, 5, 4, 3, 2, 1]
    .map(
      (r) =>
        `<circle cx="${cx}" cy="${cy}" r="${r * scale}" fill="${r === 6 ? '#0f172a' : 'none'}" stroke="rgba(226,232,240,0.32)" stroke-width="1"/>`
    )
    .join('');

  const meanPxX = cx + Math.max(-6, Math.min(6, mq.meanX)) * scale;
  const meanPxY = cy - Math.max(-6, Math.min(6, mq.meanY)) * scale;
  const sdR = Math.max(4, Math.min(65, mq.groupSpreadSD * scale));

  const dots = summary.shots
    .map((s) => {
      const sx = cx + Math.max(-6, Math.min(6, s.xRings)) * scale;
      const sy = cy - Math.max(-6, Math.min(6, s.yRings)) * scale;
      const col =
        s.wobbleTier === 'micro' ? '#22d3ee' : s.wobbleTier === 'moderate' ? '#fbbf24' : '#f43f5e';
      return `<circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="4.5" fill="${col}" stroke="#ffffff" stroke-width="1.1"/>`;
    })
    .join('');

  return `<svg viewBox="0 0 200 200" width="200" height="200" aria-label="Measurement Quality Shot Group">
    <rect x="0" y="0" width="200" height="200" rx="14" fill="#1e293b"/>
    <line x1="100" y1="8" x2="100" y2="192" stroke="rgba(148,163,184,0.24)" stroke-width="1"/>
    <line x1="8" y1="100" x2="192" y2="100" stroke="rgba(148,163,184,0.24)" stroke-width="1"/>
    ${rings}
    <circle cx="${meanPxX.toFixed(1)}" cy="${meanPxY.toFixed(1)}" r="${sdR.toFixed(1)}" fill="rgba(56, 189, 248, 0.14)" stroke="#38bdf8" stroke-dasharray="4 3" stroke-width="1.5"/>
    <line x1="${(meanPxX - 7).toFixed(1)}" y1="${meanPxY.toFixed(1)}" x2="${(meanPxX + 7).toFixed(1)}" y2="${meanPxY.toFixed(1)}" stroke="#fbbf24" stroke-width="2"/>
    <line x1="${meanPxX.toFixed(1)}" y1="${(meanPxY - 7).toFixed(1)}" x2="${meanPxX.toFixed(1)}" y2="${(meanPxY + 7).toFixed(1)}" stroke="#fbbf24" stroke-width="2"/>
    ${dots}
  </svg>`;
}

export function openHurdlesResultsModal(
  weekTitle: string,
  summary: HurdlesResultSummary,
  state: PlayerProgressState,
  actions: { onReplay: () => void; onHub: () => void }
): void {
  const code = computeCompletionCode(state);
  const panel = showModalHtml(`
    <div class="modal-header">
      <div>
        <h2 class="modal-title">110m Hurdles Complete — ${summary.medal === 'none' ? 'Finished' : `${summary.medal.toUpperCase()} MEDAL`}</h2>
        <p class="modal-sub">${escapeHtml(weekTitle)} · Athlete: ${escapeHtml(state.nickname)}</p>
      </div>
    </div>

    <div class="results-summary-grid">
      <div class="stat-tile"><span>OFFICIAL TIME</span><strong>${summary.officialTimeSec.toFixed(2)}s</strong></div>
      <div class="stat-tile"><span>DECATHLON POINTS</span><strong>${summary.points}</strong></div>
      <div class="stat-tile"><span>HURDLES SNAPPED</span><strong>${summary.snappedCount}/8</strong></div>
      <div class="stat-tile"><span>TIME PENALTY</span><strong>+${summary.penaltySec.toFixed(2)}s</strong></div>
    </div>

    <div class="telemetry-lab-panel">
      ${renderHurdlesTelemetrySvg(summary)}
      <div>
        <strong style="color:var(--cyan);font-size:14px;">Week 4 Biomechanics Telemetry</strong>
        <p style="margin:6px 0;font-size:13px;line-height:1.45;">
          Horizontal velocity preserved: <strong>${summary.velocityPreservedPct}%</strong> ·
          Snap clearances: <strong>${summary.snappedCount}</strong> · Safe clears: <strong>${summary.clearedCount}</strong> · Toppled: <strong>${summary.knockedCount}</strong>
          ${summary.dipBonusSec > 0 ? ` · Chest dip bonus: <strong>-${summary.dipBonusSec.toFixed(2)}s</strong>` : ''}
        </p>
        <p style="margin:0;font-size:12px;color:var(--muted);">
          Your splits have been saved as a cyan Personal Best ghost runner for your next attempt.
        </p>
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
    <div class="review-list">${renderReviewsList(summary.reviews)}</div>

    <div class="modal-actions">
      <button type="button" class="btn-primary gold" id="res-replay">Race Again (Beat Your PB Ghost)</button>
      <button type="button" class="btn-secondary" id="res-hub">Back to Precinct Hub</button>
    </div>
  `);

  wireResultsActions(panel, state, actions);
}

export function openShootingResultsModal(
  weekTitle: string,
  summary: ShootingResultSummary,
  state: PlayerProgressState,
  actions: { onReplay: () => void; onHub: () => void }
): void {
  const code = computeCompletionCode(state);
  const mq = summary.measurementQuality;
  const panel = showModalHtml(`
    <div class="modal-header">
      <div>
        <h2 class="modal-title">10m Air Rifle Complete — ${summary.medal === 'none' ? 'Series Complete' : `${summary.medal.toUpperCase()} MEDAL`}</h2>
        <p class="modal-sub">${escapeHtml(weekTitle)} · Athlete: ${escapeHtml(state.nickname)}</p>
      </div>
    </div>

    <div class="results-summary-grid">
      <div class="stat-tile"><span>SERIES SCORE</span><strong>${summary.totalScore.toFixed(1)}</strong></div>
      <div class="stat-tile"><span>DECATHLON POINTS</span><strong>${summary.points}</strong></div>
      <div class="stat-tile"><span>SYSTEMATIC BIAS</span><strong>${mq.systematicBiasRings.toFixed(2)} r</strong></div>
      <div class="stat-tile"><span>GROUP SD (ERROR)</span><strong>${mq.groupSpreadSD.toFixed(2)} r</strong></div>
    </div>

    <div class="telemetry-lab-panel">
      ${renderShootingLabTargetSvg(summary)}
      <div>
        <strong style="color:var(--cyan);font-size:15px;">Living Lab: ${escapeHtml(mq.classification)}</strong>
        <p style="margin:6px 0;font-size:13px;line-height:1.45;">${escapeHtml(mq.summaryText)}</p>
        <p style="margin:0;font-size:12px;color:var(--muted);">
          <strong>Validity (Accuracy):</strong> Centroid bias = ${mq.systematicBiasRings.toFixed(2)} rings from true centre ·
          <strong>Reliability (Precision):</strong> Typical Error = ${mq.typicalErrorRings.toFixed(2)} rings (CV ${mq.cvPercent.toFixed(1)}%).
        </p>
      </div>
    </div>

    <div class="completion-box">
      <span><strong>Verification Code:</strong> <code>${escapeHtml(code)}</code></span>
      <div style="display:flex;gap:8px;">
        <button type="button" class="btn-secondary small" id="res-csv">CSV Report</button>
        <button type="button" class="btn-secondary small" id="res-json">JSON Report</button>
      </div>
    </div>

    <h3 style="margin:14px 0 6px;font-size:15px;color:var(--gold);">Shot-by-Shot Misconception Review</h3>
    <div class="review-list">${renderReviewsList(summary.reviews)}</div>

    <div class="modal-actions">
      <button type="button" class="btn-primary gold" id="res-replay">Shoot Another 5-Shot Series</button>
      <button type="button" class="btn-secondary" id="res-hub">Back to Precinct Hub</button>
    </div>
  `);

  wireResultsActions(panel, state, actions);
}

function wireResultsActions(
  panel: HTMLElement,
  state: PlayerProgressState,
  actions: { onReplay: () => void; onHub: () => void }
): void {
  panel.querySelector<HTMLButtonElement>('#res-csv')!.onclick = () =>
    triggerFileDownload(`podiumiq-${state.nickname.toLowerCase()}-report.csv`, buildLearningReportCsv(state), 'text/csv;charset=utf-8');
  panel.querySelector<HTMLButtonElement>('#res-json')!.onclick = () =>
    triggerFileDownload(`podiumiq-${state.nickname.toLowerCase()}-report.json`, buildLearningReportJson(state), 'application/json');
  panel.querySelector<HTMLButtonElement>('#res-replay')!.onclick = () => {
    closeModal();
    actions.onReplay();
  };
  panel.querySelector<HTMLButtonElement>('#res-hub')!.onclick = () => {
    closeModal();
    actions.onHub();
  };
}
