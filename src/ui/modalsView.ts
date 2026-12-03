import { getWeekPack } from '../shared/content/packRegistry';
import type { DodecathlonEventSpec } from '../shared/rules/dodecathlonEvents';
import type { QuestionAnswerReview } from '../shared/rules/learningFeedback';
import { TIMING_PRESETS, type TimingPresetId } from '../shared/rules/timing';
import {
  buildLearningReportCsv,
  buildLearningReportJson,
  computeCompletionCode,
  HAIR_PALETTES,
  KIT_PALETTES,
  type PlayerProgressState,
  sanitiseNickname,
} from '../shared/storage/progressStore';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function showModalHtml(html: string): HTMLElement {
  const backdrop = document.getElementById('modal-backdrop') as HTMLElement;
  const panel = document.getElementById('modal-panel') as HTMLElement;
  panel.innerHTML = html;
  panel.scrollTop = 0;
  backdrop.classList.remove('hidden');
  return panel;
}

export function closeModal(): void {
  const backdrop = document.getElementById('modal-backdrop') as HTMLElement;
  backdrop.classList.add('hidden');
  (document.getElementById('modal-panel') as HTMLElement).replaceChildren();
}

export function triggerFileDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function openLockerModal(
  state: PlayerProgressState,
  onSave: (updated: PlayerProgressState) => void,
  onClose?: () => void
): void {
  const panel = showModalHtml(`
    <div class="modal-header">
      <div>
        <h2 class="modal-title">Athlete Locker &amp; Settings</h2>
        <p class="modal-sub">Customise your Sunshine Coast kit and learning pace. Use a nickname only.</p>
      </div>
      <button type="button" class="btn-secondary small" id="locker-close">Close</button>
    </div>

    <div class="form-grid">
      <div class="field-group">
        <label for="inp-nickname">Nickname (No personal details)</label>
        <input id="inp-nickname" type="text" maxlength="14" value="${escapeHtml(state.nickname)}" />
      </div>

      <div class="field-group">
        <label for="inp-bib">Race Bib Number (1–99)</label>
        <input id="inp-bib" type="number" min="1" max="99" value="${state.bibNumber}" />
      </div>

      <div class="field-group">
        <label for="sel-athlete">Athlete Model</label>
        <select id="sel-athlete">
          <option value="river" ${state.athleteModel === 'river' ? 'selected' : ''}>River</option>
          <option value="sky" ${state.athleteModel === 'sky' ? 'selected' : ''}>Sky</option>
        </select>
      </div>

      <div class="field-group">
        <label for="sel-kit">Kit Colourway</label>
        <select id="sel-kit">
          ${KIT_PALETTES.map(
            (k) => `<option value="${k.id}" ${state.kitPaletteId === k.id ? 'selected' : ''}>${k.name}</option>`
          ).join('')}
        </select>
      </div>

      <div class="field-group">
        <label for="sel-hair">Hair Colour</label>
        <select id="sel-hair">
          ${HAIR_PALETTES.map(
            (h) => `<option value="${h.id}" ${state.hairPaletteId === h.id ? 'selected' : ''}>${h.name}</option>`
          ).join('')}
        </select>
      </div>

      <div class="field-group">
        <label for="sel-timing">Question Timing Preset</label>
        <select id="sel-timing">
          ${Object.values(TIMING_PRESETS)
            .map(
              (p) =>
                `<option value="${p.id}" ${state.settings.timingPreset === p.id ? 'selected' : ''}>${p.label} — ${p.description}</option>`
            )
            .join('')}
        </select>
      </div>

      <div class="field-group">
        <label for="sel-quality">3D Graphics Quality</label>
        <select id="sel-quality">
          <option value="high" ${state.settings.graphicsQuality === 'high' ? 'selected' : ''}>High (Soft Shadows &amp; HiDPI)</option>
          <option value="low" ${state.settings.graphicsQuality === 'low' ? 'selected' : ''}>Low / Classroom (Faster on Older Laptops)</option>
        </select>
      </div>

      <div class="field-group">
        <label>Learning &amp; Accessibility Options</label>
        <label class="checkbox-row">
          <input type="checkbox" id="chk-adaptive" ${state.settings.adaptiveTimingEnabled ? 'checked' : ''} />
          Adaptive Question Timing (60%–250%)
        </label>
      </div>

      <div class="field-group">
        <label class="checkbox-row">
          <input type="checkbox" id="chk-studypause" ${state.settings.studyPauseInRaces ? 'checked' : ''} />
          Study Pause after every hurdle (full explanation before running on)
        </label>
      </div>

      <div class="field-group">
        <label class="checkbox-row">
          <input type="checkbox" id="chk-reduced" ${state.settings.reducedMotion ? 'checked' : ''} />
          Reduced Motion (steady cameras, calm transitions)
        </label>
      </div>
    </div>

    <div class="modal-actions">
      <button type="button" class="btn-primary gold" id="locker-save">Save Athlete &amp; Settings</button>
      <button type="button" class="btn-secondary" id="locker-cancel">Cancel</button>
    </div>
  `);

  const dismiss = () => {
    closeModal();
    onClose?.();
  };

  panel.querySelector<HTMLButtonElement>('#locker-close')!.onclick = dismiss;
  panel.querySelector<HTMLButtonElement>('#locker-cancel')!.onclick = dismiss;
  panel.querySelector<HTMLButtonElement>('#locker-save')!.onclick = () => {
    const nickname = sanitiseNickname((panel.querySelector<HTMLInputElement>('#inp-nickname')!).value);
    const bibRaw = Number((panel.querySelector<HTMLInputElement>('#inp-bib')!).value);
    const bibNumber = Number.isFinite(bibRaw) ? Math.max(1, Math.min(99, Math.round(bibRaw))) : 24;
    const athleteModel = (panel.querySelector<HTMLSelectElement>('#sel-athlete')!).value === 'sky' ? 'sky' : 'river';
    const kitPaletteId = (panel.querySelector<HTMLSelectElement>('#sel-kit')!).value;
    const hairPaletteId = (panel.querySelector<HTMLSelectElement>('#sel-hair')!).value;
    const timingPreset = (panel.querySelector<HTMLSelectElement>('#sel-timing')!).value as TimingPresetId;
    const graphicsQuality = (panel.querySelector<HTMLSelectElement>('#sel-quality')!).value === 'low' ? 'low' : 'high';
    const adaptiveTimingEnabled = (panel.querySelector<HTMLInputElement>('#chk-adaptive')!).checked;
    const studyPauseInRaces = (panel.querySelector<HTMLInputElement>('#chk-studypause')!).checked;
    const reducedMotion = (panel.querySelector<HTMLInputElement>('#chk-reduced')!).checked;

    const updated: PlayerProgressState = {
      ...state,
      nickname,
      bibNumber,
      athleteModel,
      kitPaletteId,
      hairPaletteId,
      settings: {
        ...state.settings,
        timingPreset,
        graphicsQuality,
        adaptiveTimingEnabled,
        studyPauseInRaces,
        reducedMotion,
      },
    };
    closeModal();
    onSave(updated);
    onClose?.();
  };
}

export function openWeekPreviewModal(
  spec: DodecathlonEventSpec,
  onPractiseInEvent: (eventId: 'hurdles-110m' | 'air-rifle-10m', week: number) => void
): void {
  const pack = getWeekPack(spec.week);
  const approvedCount = pack.questions.filter((q) => q.status === 'approved').length;

  const panel = showModalHtml(`
    <div class="modal-header">
      <div>
        <h2 class="modal-title">Week ${spec.week}: ${escapeHtml(spec.name)}</h2>
        <p class="modal-sub">${escapeHtml(spec.spx101Topic)} · ${escapeHtml(spec.venue)} (${approvedCount} approved questions)</p>
      </div>
      <button type="button" class="btn-secondary small" id="preview-close">Close</button>
    </div>

    <img class="preview-art-banner" src="${spec.previewImage}" alt="${escapeHtml(spec.name)} concept art" />

    <p style="margin:0 0 10px;font-size:14px;line-height:1.45;">
      <strong>Locked Championship Design (Phase 2+):</strong> ${escapeHtml(spec.tagline)}
    </p>

    <div class="form-grid" style="margin-bottom:12px;">
      <div class="review-item">
        <strong>Fast + Correct Reward</strong>
        ${escapeHtml(spec.fastCorrectReward)}
      </div>
      <div class="review-item wrong">
        <strong>Wrong / Slow Penalty</strong>
        ${escapeHtml(spec.wrongSlowPenalty)}
      </div>
    </div>

    <p style="margin:0 0 12px;font-size:13px;color:var(--cyan);">
      Want to revise <strong>Week ${spec.week}</strong> right now? Practise this week's real SPX101 bank inside either Phase 1 playable event:
    </p>

    <div class="modal-actions">
      <button type="button" class="btn-primary" id="preview-go-hurdles">Practise Week ${spec.week} in 110m Hurdles</button>
      <button type="button" class="btn-primary accent" id="preview-go-shooting">Practise Week ${spec.week} in 10m Air Rifle</button>
      <button type="button" class="btn-secondary" id="preview-back">Back to Hub</button>
    </div>
  `);

  panel.querySelector<HTMLButtonElement>('#preview-close')!.onclick = closeModal;
  panel.querySelector<HTMLButtonElement>('#preview-back')!.onclick = closeModal;
  panel.querySelector<HTMLButtonElement>('#preview-go-hurdles')!.onclick = () => {
    closeModal();
    onPractiseInEvent('hurdles-110m', spec.week);
  };
  panel.querySelector<HTMLButtonElement>('#preview-go-shooting')!.onclick = () => {
    closeModal();
    onPractiseInEvent('air-rifle-10m', spec.week);
  };
}

export function openLearningLogModal(state: PlayerProgressState): void {
  const course = state.activeCourse;
  const code = computeCompletionCode(state, course);
  const log = state.courses[course].learningLog;
  const totalQuestions = log.reduce((acc, s) => acc + s.reviews.length, 0);
  const totalCorrect = log.reduce(
    (acc, s) => acc + s.reviews.filter((r) => r.answer.status === 'correct').length,
    0
  );

  const panel = showModalHtml(`
    <div class="modal-header">
      <div>
        <h2 class="modal-title">${course} Learning Report &amp; Export</h2>
        <p class="modal-sub">Nickname: ${escapeHtml(state.nickname)} · ${totalCorrect}/${totalQuestions} questions answered correctly across ${log.length} completed event runs.</p>
      </div>
      <button type="button" class="btn-secondary small" id="log-close">Close</button>
    </div>

    <div class="completion-box">
      <span><strong>Verification Code:</strong> <code id="log-code">${escapeHtml(code)}</code></span>
      <button type="button" class="btn-secondary small" id="btn-copy-code">Copy Code</button>
    </div>

    <div class="review-list">
      ${
        log.length === 0
          ? '<p style="color:var(--muted);font-size:13px;">Complete any of the 12 events to populate your detailed misconception log.</p>'
          : [...log]
              .reverse()
              .slice(0, 8)
              .map(
                (entry) => `
          <div class="review-item">
            <strong>Week ${entry.week} · ${escapeHtml(entry.eventName)} — ${escapeHtml(entry.markLabel)} (${entry.points} PTS, ${entry.medal.toUpperCase()})</strong>
            <span>${entry.reviews.filter((r) => r.answer.status === 'correct').length}/${entry.reviews.length} correct</span>
            <div class="review-meta">${new Date(entry.timestampIso).toLocaleString()}</div>
          </div>
        `
              )
              .join('')
      }
    </div>

    <div class="modal-actions">
      <button type="button" class="btn-primary gold" id="btn-export-csv">Download CSV Report</button>
      <button type="button" class="btn-primary" id="btn-export-json">Download JSON Report</button>
      <button type="button" class="btn-secondary" id="log-done">Done</button>
    </div>
  `);

  panel.querySelector<HTMLButtonElement>('#log-close')!.onclick = closeModal;
  panel.querySelector<HTMLButtonElement>('#log-done')!.onclick = closeModal;
  panel.querySelector<HTMLButtonElement>('#btn-copy-code')!.onclick = async () => {
    try {
      await navigator.clipboard.writeText(code);
      panel.querySelector<HTMLButtonElement>('#btn-copy-code')!.textContent = 'Copied!';
    } catch {
      // Clipboard may be restricted in headless contexts.
    }
  };
  panel.querySelector<HTMLButtonElement>('#btn-export-csv')!.onclick = () => {
    triggerFileDownload(`podiumiq-${course.toLowerCase()}-${state.nickname.toLowerCase()}-report.csv`, buildLearningReportCsv(state, course), 'text/csv;charset=utf-8');
  };
  panel.querySelector<HTMLButtonElement>('#btn-export-json')!.onclick = () => {
    triggerFileDownload(`podiumiq-${course.toLowerCase()}-${state.nickname.toLowerCase()}-report.json`, buildLearningReportJson(state, course), 'application/json');
  };
}

export function openSingleQuestionReviewModal(
  title: string,
  scoreBanner: string,
  review: QuestionAnswerReview,
  buttonLabel: string,
  onContinue: () => void
): void {
  const isRight = review.answer.status === 'correct';
  const panel = showModalHtml(`
    <div class="modal-header">
      <div>
        <h2 class="modal-title">${escapeHtml(title)}</h2>
        <p class="modal-sub">${escapeHtml(scoreBanner)}</p>
      </div>
    </div>

    <div class="review-item ${isRight ? '' : 'wrong'}">
      <strong>${isRight ? 'Correct!' : review.answer.status === 'unanswered' ? 'Time Expired' : 'Not Quite'} — ${escapeHtml(review.topic)}</strong>
      <p style="margin:4px 0;">${escapeHtml(review.questionStem)}</p>
      <p style="margin:4px 0;"><strong>Your answer:</strong> ${escapeHtml(review.answer.selectedOptionText ?? 'No answer submitted')}</p>
      <p style="margin:4px 0;"><strong>Correct answer:</strong> ${escapeHtml(review.correctOptionText)}</p>
      <p style="margin:6px 0 0;">${escapeHtml(review.answer.reason)}</p>
      <div class="review-meta">${escapeHtml(review.sourceRef)}</div>
    </div>

    <div class="modal-actions">
      <button type="button" class="btn-primary gold" id="btn-single-review-continue">${escapeHtml(buttonLabel)}</button>
    </div>
  `);

  panel.querySelector<HTMLButtonElement>('#btn-single-review-continue')!.onclick = () => {
    closeModal();
    onContinue();
  };
}
