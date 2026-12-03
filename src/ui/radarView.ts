import {
  buildDodecathlonRadarData,
  buildLearningReportCsv,
  buildLearningReportJson,
  computeCompletionCode,
  computeMedalTally,
  type PlayerProgressState,
} from '../shared/storage/progressStore';
import { closeModal, showModalHtml, triggerFileDownload } from './modalsView';

export function openRadarModal(
  state: PlayerProgressState,
  onLaunchWeek: (week: number) => void
): void {
  const course = state.activeCourse;
  const data = buildDodecathlonRadarData(state, course);
  const tally = computeMedalTally(state, course);
  const code = computeCompletionCode(state, course);

  const cx = 170;
  const cy = 170;
  const maxR = 115;

  const rings = [0.25, 0.5, 0.75, 1.0]
    .map(
      (frac) =>
        `<circle cx="${cx}" cy="${cy}" r="${(maxR * frac).toFixed(1)}" fill="none" stroke="rgba(148,163,184,0.22)" stroke-width="1"/>`
    )
    .join('');

  const spokes = data
    .map((d, i) => {
      const ang = (i / 12) * Math.PI * 2 - Math.PI / 2;
      const lx = cx + Math.cos(ang) * maxR;
      const ly = cy + Math.sin(ang) * maxR;
      const tx = cx + Math.cos(ang) * (maxR + 24);
      const ty = cy + Math.sin(ang) * (maxR + 24);
      return `
        <line x1="${cx}" y1="${cy}" x2="${lx.toFixed(1)}" y2="${ly.toFixed(1)}" stroke="rgba(148,163,184,0.25)" stroke-width="1"/>
        <text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="middle" dominant-baseline="middle" fill="#cbd5e1" font-size="9.5" font-weight="700">W${d.week}</text>
      `;
    })
    .join('');

  const polyPoints = data
    .map((d, i) => {
      const ang = (i / 12) * Math.PI * 2 - Math.PI / 2;
      const r = Math.max(10, d.pct * maxR);
      return `${(cx + Math.cos(ang) * r).toFixed(1)},${(cy + Math.sin(ang) * r).toFixed(1)}`;
    })
    .join(' ');

  const dots = data
    .map((d, i) => {
      const ang = (i / 12) * Math.PI * 2 - Math.PI / 2;
      const r = Math.max(10, d.pct * maxR);
      const x = cx + Math.cos(ang) * r;
      const y = cy + Math.sin(ang) * r;
      const col =
        d.medal === 'gold'
          ? '#fbbf24'
          : d.medal === 'silver'
            ? '#e2e8f0'
            : d.medal === 'bronze'
              ? '#d97706'
              : '#475569';
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4.5" fill="${col}" stroke="#ffffff" stroke-width="1"/>`;
    })
    .join('');

  const panel = showModalHtml(`
    <div class="modal-header">
      <div>
        <h2 class="modal-title">12-Event Sport Science Radar (${course})</h2>
        <p class="modal-sub">${tally.completedEvents}/12 Events Completed · Total: ${tally.totalPoints.toLocaleString()} PTS · Gold ${tally.gold} · Silver ${tally.silver} · Bronze ${tally.bronze}</p>
      </div>
      <button type="button" class="btn-secondary small" id="radar-close">Close</button>
    </div>

    <div class="telemetry-lab-panel" style="grid-template-columns: 350px 1fr;">
      <svg viewBox="0 0 340 340" width="340" height="340" aria-label="12-Event Sport Science Radar">
        <rect x="0" y="0" width="340" height="340" rx="14" fill="#09111f"/>
        ${rings}${spokes}
        <polygon points="${polyPoints}" fill="rgba(20, 184, 166, 0.28)" stroke="#22d3ee" stroke-width="2.2"/>
        ${dots}
      </svg>
      <div>
        <div class="review-list" style="margin-top:0;max-height:310px;overflow-y:auto;">
          ${data
            .map(
              (d) => `
            <div class="review-item" style="display:flex;justify-content:space-between;align-items:center;padding:7px 10px;border-left-color:${d.medal === 'gold' ? '#fbbf24' : d.medal === 'silver' ? '#e2e8f0' : d.medal === 'bronze' ? '#d97706' : '#475569'}">
              <span><strong>W${d.week} · ${d.shortName}</strong> ${d.points > 0 ? `${d.points} PTS (${d.medal.toUpperCase()})` : 'Not attempted'}</span>
              <button type="button" class="btn-secondary small radar-go" data-week="${d.week}">Play</button>
            </div>
          `
            )
            .join('')}
        </div>
      </div>
    </div>

    <div class="completion-box">
      <span><strong>${course} Code:</strong> <code>${code}</code></span>
      <div style="display:flex;gap:8px;">
        <button type="button" class="btn-secondary small" id="radar-csv">CSV Report</button>
        <button type="button" class="btn-secondary small" id="radar-json">JSON Report</button>
      </div>
    </div>
  `);

  panel.querySelector<HTMLButtonElement>('#radar-close')!.onclick = closeModal;
  panel.querySelector<HTMLButtonElement>('#radar-csv')!.onclick = () =>
    triggerFileDownload(`podiumiq-${course.toLowerCase()}-report.csv`, buildLearningReportCsv(state, course), 'text/csv;charset=utf-8');
  panel.querySelector<HTMLButtonElement>('#radar-json')!.onclick = () =>
    triggerFileDownload(`podiumiq-${course.toLowerCase()}-report.json`, buildLearningReportJson(state, course), 'application/json');

  panel.querySelectorAll<HTMLButtonElement>('button.radar-go').forEach((btn) => {
    btn.onclick = () => {
      const w = Number(btn.dataset.week);
      closeModal();
      onLaunchWeek(w);
    };
  });
}
