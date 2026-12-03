import type { EventActionControlsConfig, EventHudSnapshot } from '../game/core/eventContract';
import type { FocusPromptState } from '../shared/rules/focusQuestionSession';
import type { ShootingSimulation } from '../shared/rules/shootingPhysics';

export interface HudActionCallbacks {
  onSelectOption: (optionId: string) => void;
  onPrimary: () => void;
  onPrimaryHoldChange?: (held: boolean) => void;
  onSecondary: () => void;
  onCustom: (actionId: string) => void;
  onSteerChange: (steerX: number) => void;
}

export class EventHudController {
  private lastQuestionId: string | null = null;
  private lastControlsSignature = '';
  private lastShotSvgCount = -1;
  private currentOnSelectOption: (optionId: string) => void = () => {};
  private activeCallbacks: HudActionCallbacks = {
    onSelectOption: () => {},
    onPrimary: () => {},
    onSecondary: () => {},
    onCustom: () => {},
    onSteerChange: () => {},
  };
  private diopterCanvas = document.getElementById('diopter-overlay') as HTMLCanvasElement;
  private tacticalCanvas = document.getElementById('tactical-overlay') as HTMLCanvasElement;

  public reset(): void {
    this.lastQuestionId = null;
    this.lastControlsSignature = '';
    this.lastShotSvgCount = -1;
    this.hideFocusDock();
    document.getElementById('hurdles-callout')!.classList.add('hidden');
    document.getElementById('verdict-toast')!.classList.add('hidden');
    document.getElementById('commentary-ticker')!.classList.add('hidden');
    document.getElementById('event-gauge-strip')!.classList.add('hidden');
    document.getElementById('event-controls-bar')!.classList.add('hidden');
    document.getElementById('shooting-touch-bar')!.classList.add('hidden');
    document.getElementById('shooting-telemetry-stack')!.classList.add('hidden');
    this.diopterCanvas.classList.add('hidden');
    this.tacticalCanvas.classList.add('hidden');
  }

  public syncTacticalOverlay(
    renderer?: (ctx: CanvasRenderingContext2D, width: number, height: number) => void
  ): void {
    if (!renderer) {
      this.tacticalCanvas.classList.add('hidden');
      return;
    }
    this.tacticalCanvas.classList.remove('hidden');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.tacticalCanvas.clientWidth || window.innerWidth;
    const h = this.tacticalCanvas.clientHeight || window.innerHeight;
    if (this.tacticalCanvas.width !== Math.round(w * dpr) || this.tacticalCanvas.height !== Math.round(h * dpr)) {
      this.tacticalCanvas.width = Math.round(w * dpr);
      this.tacticalCanvas.height = Math.round(h * dpr);
    }
    const ctx = this.tacticalCanvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    renderer(ctx, w, h);
  }

  public sync(
    snap: EventHudSnapshot,
    shootingSim: ShootingSimulation | null,
    callbacks: HudActionCallbacks
  ): void {
    this.activeCallbacks = callbacks;
    document.getElementById('hud-event-title')!.textContent = snap.eventTitle;
    document.getElementById('hud-week-pill')!.textContent = snap.weekPill;
    document.getElementById('hud-clock')!.textContent = snap.clockText;
    document.getElementById('hud-points')!.textContent = snap.rightStatText;

    // Commentary ticker
    const ticker = document.getElementById('commentary-ticker')!;
    if (snap.commentaryText) {
      ticker.textContent = snap.commentaryText;
      ticker.classList.remove('hidden');
    } else {
      ticker.classList.add('hidden');
    }

    // Callout banner
    const callout = document.getElementById('hurdles-callout')!;
    if (snap.calloutText) {
      callout.textContent = snap.calloutText;
      callout.classList.remove('hidden');
    } else {
      callout.classList.add('hidden');
    }

    // Verdict toast
    const toast = document.getElementById('verdict-toast')!;
    if (snap.toast) {
      toast.classList.remove('hidden');
      toast.classList.toggle('bad', !snap.toast.isGood);
      toast.innerHTML = `<strong>${snap.toast.title}</strong><span>${snap.toast.detail}</span>`;
    } else {
      toast.classList.add('hidden');
    }

    // Live metric gauge strip
    const gaugeEl = document.getElementById('event-gauge-strip')!;
    if (snap.gauge) {
      gaugeEl.classList.remove('hidden');
      const g2 = snap.secondaryGauge
        ? `<div class="gauge-item"><span>${snap.secondaryGauge.label}</span><div class="gauge-track"><div class="gauge-fill" style="width:${Math.round(snap.secondaryGauge.pct)}%;background:${snap.secondaryGauge.accent ?? '#34d399'}"></div></div></div>`
        : '';
      gaugeEl.innerHTML = `
        <div class="gauge-item">
          <span>${snap.gauge.label}</span>
          <div class="gauge-track"><div class="gauge-fill" style="width:${Math.round(snap.gauge.pct)}%;background:${snap.gauge.accent ?? '#fbbf24'}"></div></div>
        </div>${g2}
      `;
    } else {
      gaugeEl.classList.add('hidden');
    }

    // Shooting special optical overlay + right telemetry cards
    if (shootingSim) {
      this.syncShootingOverlay(shootingSim);
    } else {
      document.getElementById('shooting-telemetry-stack')!.classList.add('hidden');
      document.getElementById('shooting-touch-bar')!.classList.add('hidden');
      this.diopterCanvas.classList.add('hidden');
    }

    // Polymorphic controls bar (for non-aim-fire events)
    this.syncControlsBar(snap.controls, callbacks);

    // Protected-reading Focus dock
    if (snap.activeQuestion && (snap.phase === 'focus-reading' || snap.phase === 'focus-answering')) {
      this.renderFocusDock(
        snap.activeQuestion,
        snap.phase === 'focus-reading',
        snap.pacePercent,
        callbacks.onSelectOption
      );
    } else {
      this.hideFocusDock();
    }
  }

  private syncControlsBar(cfg: EventActionControlsConfig, callbacks: HudActionCallbacks): void {
    const bar = document.getElementById('event-controls-bar')!;
    if (cfg.mode === 'none' || cfg.mode === 'aim-fire') {
      bar.classList.add('hidden');
      this.lastControlsSignature = '';
      return;
    }

    bar.classList.remove('hidden');
    const sig = JSON.stringify({
      mode: cfg.mode,
      p: cfg.primaryLabel,
      s: cfg.secondaryLabel,
      l: cfg.leftLabel,
      r: cfg.rightLabel,
      c: cfg.customOptions,
    });
    void callbacks;

    if (sig !== this.lastControlsSignature) {
      this.lastControlsSignature = sig;
      bar.replaceChildren();

      if (cfg.mode === 'primary-cadence') {
        bar.innerHTML = `
          <div class="cadence-meter">
            <span>TIMING ZONE</span>
            <div class="cadence-track">
              <div class="cadence-sweet-spot"></div>
              <div class="cadence-cursor" id="cadence-cursor"></div>
            </div>
          </div>
          <button type="button" class="action-trigger-btn" id="dyn-primary-btn">${cfg.primaryLabel ?? 'ACTION [SPACE]'}</button>
        `;
        const pBtn = bar.querySelector<HTMLButtonElement>('#dyn-primary-btn')!;
        pBtn.onclick = () => this.activeCallbacks.onPrimary();
        pBtn.addEventListener('pointerdown', () => this.activeCallbacks.onPrimaryHoldChange?.(true));
        pBtn.addEventListener('pointerup', () => this.activeCallbacks.onPrimaryHoldChange?.(false));
        pBtn.addEventListener('pointerleave', () => this.activeCallbacks.onPrimaryHoldChange?.(false));
        pBtn.addEventListener('pointercancel', () => this.activeCallbacks.onPrimaryHoldChange?.(false));
      } else if (cfg.mode === 'fencing-footwork') {
        bar.innerHTML = `
          <div class="steer-pad-row">
            <button type="button" class="action-trigger-btn secondary" id="dyn-left-btn">${cfg.leftLabel ?? 'RETREAT [A]'}</button>
            <button type="button" class="action-trigger-btn secondary" id="dyn-right-btn">${cfg.rightLabel ?? 'ADVANCE [D]'}</button>
          </div>
          <button type="button" class="action-trigger-btn" id="dyn-primary-btn">${cfg.primaryLabel ?? 'LUNGE! [SPACE]'}</button>
        `;
        const leftBtn = bar.querySelector<HTMLButtonElement>('#dyn-left-btn')!;
        const rightBtn = bar.querySelector<HTMLButtonElement>('#dyn-right-btn')!;
        leftBtn.addEventListener('pointerdown', () => this.activeCallbacks.onSteerChange(-1));
        leftBtn.addEventListener('pointerup', () => this.activeCallbacks.onSteerChange(0));
        leftBtn.addEventListener('pointerleave', () => this.activeCallbacks.onSteerChange(0));
        rightBtn.addEventListener('pointerdown', () => this.activeCallbacks.onSteerChange(1));
        rightBtn.addEventListener('pointerup', () => this.activeCallbacks.onSteerChange(0));
        rightBtn.addEventListener('pointerleave', () => this.activeCallbacks.onSteerChange(0));
        bar.querySelector<HTMLButtonElement>('#dyn-primary-btn')!.onclick = () => this.activeCallbacks.onPrimary();
      } else if (cfg.mode === 'climb-holds') {
        bar.innerHTML = `
          <div class="steer-pad-row">
            <button type="button" class="action-trigger-btn secondary" id="dyn-climb-left">HOLD LEFT [A]</button>
            <button type="button" class="action-trigger-btn" id="dyn-climb-up">REACH UP [W]</button>
            <button type="button" class="action-trigger-btn secondary" id="dyn-climb-right">HOLD RIGHT [D]</button>
          </div>
          <button type="button" class="action-trigger-btn secondary" id="dyn-secondary-btn">${cfg.secondaryLabel ?? 'CHALK [SHIFT]'}</button>
        `;
        bar.querySelector<HTMLButtonElement>('#dyn-climb-left')!.onclick = () => this.activeCallbacks.onCustom('LEFT');
        bar.querySelector<HTMLButtonElement>('#dyn-climb-up')!.onclick = () => this.activeCallbacks.onCustom('UP');
        bar.querySelector<HTMLButtonElement>('#dyn-climb-right')!.onclick = () => this.activeCallbacks.onCustom('RIGHT');
        bar.querySelector<HTMLButtonElement>('#dyn-secondary-btn')!.onclick = () => this.activeCallbacks.onSecondary();
      } else if (cfg.mode === 'steer-boost') {
        bar.innerHTML = `
          <div class="steer-pad-row">
            <button type="button" class="action-trigger-btn secondary" id="dyn-left-btn">${cfg.leftLabel ?? 'LEFT'}</button>
            <button type="button" class="action-trigger-btn secondary" id="dyn-right-btn">${cfg.rightLabel ?? 'RIGHT'}</button>
          </div>
          <button type="button" class="action-trigger-btn" id="dyn-primary-btn">${cfg.primaryLabel ?? 'BOOST [SPACE]'}</button>
        `;
        const leftBtn = bar.querySelector<HTMLButtonElement>('#dyn-left-btn')!;
        const rightBtn = bar.querySelector<HTMLButtonElement>('#dyn-right-btn')!;
        leftBtn.addEventListener('pointerdown', () => this.activeCallbacks.onSteerChange(-1));
        leftBtn.addEventListener('pointerup', () => this.activeCallbacks.onSteerChange(0));
        leftBtn.addEventListener('pointerleave', () => this.activeCallbacks.onSteerChange(0));
        rightBtn.addEventListener('pointerdown', () => this.activeCallbacks.onSteerChange(1));
        rightBtn.addEventListener('pointerup', () => this.activeCallbacks.onSteerChange(0));
        rightBtn.addEventListener('pointerleave', () => this.activeCallbacks.onSteerChange(0));
        bar.querySelector<HTMLButtonElement>('#dyn-primary-btn')!.onclick = () => this.activeCallbacks.onPrimary();
      } else if (cfg.mode === 'parry-duel') {
        bar.innerHTML = `
          <div class="steer-pad-row">
            <button type="button" class="action-trigger-btn secondary" id="dyn-parry-high">${cfg.leftLabel ?? 'PARRY HIGH'}</button>
            <button type="button" class="action-trigger-btn secondary" id="dyn-parry-low">${cfg.rightLabel ?? 'PARRY LOW'}</button>
          </div>
          ${cfg.primaryLabel ? `<button type="button" class="action-trigger-btn" id="dyn-primary-btn">${cfg.primaryLabel}</button>` : ''}
        `;
        bar.querySelector<HTMLButtonElement>('#dyn-parry-high')!.onclick = () => this.activeCallbacks.onCustom('HIGH');
        bar.querySelector<HTMLButtonElement>('#dyn-parry-low')!.onclick = () => this.activeCallbacks.onCustom('LOW');
        const pb = bar.querySelector<HTMLButtonElement>('#dyn-primary-btn');
        if (pb) pb.onclick = () => this.activeCallbacks.onPrimary();
      } else if (cfg.mode === 'chalk-climb') {
        bar.innerHTML = `
          <button type="button" class="action-trigger-btn secondary" id="dyn-secondary-btn">${cfg.secondaryLabel ?? 'CHALK [SHIFT]'}</button>
          <button type="button" class="action-trigger-btn" id="dyn-primary-btn">${cfg.primaryLabel ?? 'CLIMB [SPACE]'}</button>
        `;
        bar.querySelector<HTMLButtonElement>('#dyn-secondary-btn')!.onclick = () => this.activeCallbacks.onSecondary();
        bar.querySelector<HTMLButtonElement>('#dyn-primary-btn')!.onclick = () => this.activeCallbacks.onPrimary();
      } else if (cfg.mode === 'weight-select' && cfg.customOptions) {
        bar.innerHTML = `<div class="weight-select-row">${cfg.customOptions
          .map(
            (opt) =>
              `<button type="button" class="action-trigger-btn" data-weight-id="${opt.id}"><strong>${opt.label}</strong><small style="display:block;font-size:11px;font-weight:600">${opt.sub ?? ''}</small></button>`
          )
          .join('')}</div>`;
        bar.querySelectorAll<HTMLButtonElement>('button[data-weight-id]').forEach((b) => {
          b.onclick = () => this.activeCallbacks.onCustom(b.dataset.weightId!);
        });
      }
    }

    if (cfg.mode === 'primary-cadence' && cfg.cadenceCursorPct !== undefined) {
      const cur = bar.querySelector<HTMLElement>('#cadence-cursor');
      if (cur) cur.style.left = `${cfg.cadenceCursorPct}%`;
    }
  }

  private syncShootingOverlay(sim: ShootingSimulation): void {
    const stack = document.getElementById('shooting-telemetry-stack')!;
    stack.classList.remove('hidden');

    const badge = document.getElementById('wobble-tier-label')!;
    if (sim.phase === 'focus-reading' || sim.phase === 'focus-answering') {
      badge.className = 'wobble-badge';
      badge.textContent = 'PREPARE SHOT · FOCUS CHECK';
    } else if (sim.currentWobble) {
      badge.className = `wobble-badge ${sim.currentWobble.tier === 'micro' ? '' : sim.currentWobble.tier}`;
      badge.textContent = sim.currentWobble.label;
    }

    (document.getElementById('breath-fill') as HTMLElement).style.width = `${Math.round((sim.breathRemainingSec / 1.5) * 100)}%`;
    document.getElementById('aim-clock-label')!.textContent = `${sim.aimRemainingSec.toFixed(1)}s`;
    document.getElementById('shot-count-label')!.textContent = `${sim.shots.length}/5`;
    document.getElementById('shot-score-label')!.textContent = sim.runningTotalScore.toFixed(1);

    if (sim.shots.length !== this.lastShotSvgCount) {
      this.lastShotSvgCount = sim.shots.length;
      this.renderLiveTargetSvg(sim);
    }

    const touchBar = document.getElementById('shooting-touch-bar')!;
    if (sim.phase === 'aiming') {
      touchBar.classList.remove('hidden');
      this.diopterCanvas.classList.remove('hidden');
      this.drawDiopterReticle(sim);
    } else {
      touchBar.classList.add('hidden');
      this.diopterCanvas.classList.add('hidden');
    }
  }

  private renderLiveTargetSvg(sim: ShootingSimulation): void {
    const wrap = document.getElementById('live-target-svg-wrap')!;
    const cx = 50;
    const cy = 50;
    const scale = 6.2;
    const circles = [6, 4, 2, 1]
      .map(
        (r) =>
          `<circle cx="${cx}" cy="${cy}" r="${r * scale}" fill="${r === 6 ? '#0f172a' : 'none'}" stroke="rgba(226,232,240,0.4)" stroke-width="0.9"/>`
      )
      .join('');
    const dots = sim.shots
      .map((s) => {
        const x = cx + Math.max(-7, Math.min(7, s.xRings)) * scale;
        const y = cy - Math.max(-7, Math.min(7, s.yRings)) * scale;
        const col =
          s.wobbleTier === 'micro' ? '#22d3ee' : s.wobbleTier === 'moderate' ? '#fbbf24' : '#f43f5e';
        return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.2" fill="${col}" stroke="#ffffff" stroke-width="0.9"/>`;
      })
      .join('');
    wrap.innerHTML = `<svg viewBox="0 0 100 100" width="94" height="94" aria-label="Live shot group">
      <rect x="4" y="4" width="92" height="92" rx="8" fill="#1e293b" stroke="rgba(148,163,184,0.3)"/>
      <line x1="50" y1="8" x2="50" y2="92" stroke="rgba(148,163,184,0.22)" stroke-width="0.7"/>
      <line x1="8" y1="50" x2="92" y2="50" stroke="rgba(148,163,184,0.22)" stroke-width="0.7"/>
      ${circles}${dots}
    </svg>`;
  }

  private drawDiopterReticle(sim: ShootingSimulation): void {
    const rect = this.diopterCanvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.max(320, Math.round(rect.width * dpr));
    const targetH = Math.max(200, Math.round(rect.height * dpr));
    if (this.diopterCanvas.width !== targetW || this.diopterCanvas.height !== targetH) {
      this.diopterCanvas.width = targetW;
      this.diopterCanvas.height = targetH;
    }

    const ctx = this.diopterCanvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const w = rect.width;
    const h = rect.height;
    ctx.clearRect(0, 0, w, h);

    const cx = w * 0.5;
    const cy = h * 0.5;
    const apertureR = Math.min(w, h) * 0.25;
    const ringPx = h * 0.01467;

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.arc(cx, cy, apertureR, 0, Math.PI * 2, true);
    ctx.fillStyle = 'rgba(7, 13, 24, 0.34)';
    ctx.fill();

    const tubeWall = Math.max(14, apertureR * 0.14);
    ctx.fillStyle = '#0c1526';
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.35)';
    ctx.lineWidth = 1.5;

    const turretTopW = apertureR * 0.34;
    const turretTopH = apertureR * 0.20;
    ctx.fillRect(cx - turretTopW * 0.5, cy - apertureR - turretTopH + 4, turretTopW, turretTopH);
    ctx.strokeRect(cx - turretTopW * 0.5, cy - apertureR - turretTopH + 4, turretTopW, turretTopH);

    const turretSideW = apertureR * 0.19;
    const turretSideH = apertureR * 0.32;
    ctx.fillRect(cx - apertureR - turretSideW + 4, cy - turretSideH * 0.5, turretSideW, turretSideH);
    ctx.strokeRect(cx - apertureR - turretSideW + 4, cy - turretSideH * 0.5, turretSideW, turretSideH);
    ctx.fillRect(cx + apertureR - 4, cy - turretSideH * 0.5, turretSideW, turretSideH);
    ctx.strokeRect(cx + apertureR - 4, cy - turretSideH * 0.5, turretSideW, turretSideH);

    ctx.beginPath();
    ctx.arc(cx, cy, apertureR, 0, Math.PI * 2);
    ctx.lineWidth = tubeWall;
    ctx.strokeStyle = '#09111f';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, apertureR - tubeWall * 0.48, 0, Math.PI * 2);
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.45)';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, apertureR - 8, 0, Math.PI * 2);
    ctx.clip();

    const colour = sim.currentWobble?.accentColour ?? '#22d3ee';
    if (sim.sightTrail.length > 1) {
      ctx.beginPath();
      sim.sightTrail.forEach((pt, idx) => {
        const px = cx + pt.x * ringPx;
        const py = cy - pt.y * ringPx;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.strokeStyle = colour;
      ctx.lineWidth = 2.6;
      ctx.shadowColor = colour;
      ctx.shadowBlur = 10;
      ctx.stroke();
      ctx.shadowBlur = 0;
    }

    const rx = cx + sim.reticleX * ringPx;
    const ry = cy - sim.reticleY * ringPx;
    ctx.beginPath();
    ctx.arc(rx, ry, ringPx * 0.92, 0, Math.PI * 2);
    ctx.strokeStyle = colour;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(rx - 14, ry);
    ctx.lineTo(rx - 5, ry);
    ctx.moveTo(rx + 5, ry);
    ctx.lineTo(rx + 14, ry);
    ctx.moveTo(rx, ry - 14);
    ctx.lineTo(rx, ry - 5);
    ctx.moveTo(rx, ry + 5);
    ctx.lineTo(rx, ry + 14);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.restore();
  }

  private renderFocusDock(
    q: FocusPromptState,
    lockedForReading: boolean,
    pacePercent: number,
    onSelectOption: (optionId: string) => void
  ): void {
    this.currentOnSelectOption = onSelectOption;
    const dock = document.getElementById('focus-question-dock')!;
    dock.classList.remove('hidden');

    document.getElementById('focus-week-badge')!.textContent =
      `WEEK ${q.question.week} · ${q.question.topic.toUpperCase()}`;
    document.getElementById('focus-pace-badge')!.textContent = q.untimed
      ? 'Untimed Practice'
      : `Pace ${pacePercent}%`;
    document.getElementById('focus-stem')!.textContent = q.question.stem;

    const timerLabel = document.getElementById('focus-timer-label')!;
    const timerFill = document.getElementById('focus-timer-fill')!;
    if (lockedForReading) {
      const frac = Math.min(1, q.elapsedMs / Math.max(1, q.readingMs));
      timerLabel.textContent = 'READING PERIOD…';
      timerFill.className = 'focus-timer-fill reading';
      timerFill.style.width = `${Math.round(frac * 100)}%`;
    } else if (q.untimed) {
      timerLabel.textContent = 'ACCURACY MODE';
      timerFill.className = 'focus-timer-fill';
      timerFill.style.width = '100%';
    } else {
      const rem = Math.max(
        0,
        1 - (q.elapsedMs - q.readingMs) / Math.max(1, q.answerWindowMs - q.readingMs)
      );
      timerLabel.textContent = 'SPEED-BONUS TIMER';
      timerFill.className = 'focus-timer-fill';
      timerFill.style.width = `${Math.round(rem * 100)}%`;
    }

    const grid = document.getElementById('focus-options-grid')!;
    if (this.lastQuestionId !== q.question.id) {
      this.lastQuestionId = q.question.id;
      grid.replaceChildren();
      const letters = ['A', 'B', 'C', 'D'];
      q.options.forEach((opt, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'focus-option-btn';
        btn.dataset.optionId = opt.id;
        btn.dataset.optionIndex = String(idx + 1);
        btn.innerHTML = `<span class="opt-key">${letters[idx]}</span><span>${opt.text}</span>`;
        btn.onclick = () => this.currentOnSelectOption(opt.id);
        grid.appendChild(btn);
      });
    }

    grid.querySelectorAll<HTMLButtonElement>('button.focus-option-btn').forEach((btn) => {
      btn.disabled = lockedForReading;
    });
  }

  private hideFocusDock(): void {
    document.getElementById('focus-question-dock')!.classList.add('hidden');
    this.lastQuestionId = null;
  }
}
