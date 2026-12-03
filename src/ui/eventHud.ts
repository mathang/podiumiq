import { clamp } from '../shared/rules/timing';
import type { QuestionItem, QuestionOption } from '../shared/content/question-schema';
import type { HurdlesSimulation } from '../shared/rules/hurdlesPhysics';
import { scoreHurdlesPoints, scoreShootingPoints } from '../shared/rules/scoring';
import type { ShootingSimulation } from '../shared/rules/shootingPhysics';

export interface FocusQuestionRenderState {
  readonly week: number;
  readonly topic: string;
  readonly question: QuestionItem;
  readonly options: readonly QuestionOption[];
  readonly readingMs: number;
  readonly answerWindowMs: number;
  readonly elapsedMs: number;
  readonly untimed: boolean;
  readonly lockedForReading: boolean;
  readonly pacePercent: number;
}

export class EventHudController {
  private lastQuestionId: string | null = null;
  private lastShotSvgCount = -1;
  private diopterCanvas = document.getElementById('diopter-overlay') as HTMLCanvasElement;

  public reset(): void {
    this.lastQuestionId = null;
    this.lastShotSvgCount = -1;
    this.hideFocusDock();
    document.getElementById('hurdles-callout')!.classList.add('hidden');
    document.getElementById('verdict-toast')!.classList.add('hidden');
    document.getElementById('hurdles-touch-bar')!.classList.add('hidden');
    document.getElementById('shooting-touch-bar')!.classList.add('hidden');
    document.getElementById('shooting-telemetry-stack')!.classList.add('hidden');
    this.diopterCanvas.classList.add('hidden');
  }

  public setHeader(eventTitle: string, weekPill: string): void {
    document.getElementById('hud-event-title')!.textContent = eventTitle;
    document.getElementById('hud-week-pill')!.textContent = weekPill;
  }

  public syncHurdles(
    sim: HurdlesSimulation,
    onSelectOption: (optionId: string) => void
  ): void {
    document.getElementById('shooting-telemetry-stack')!.classList.add('hidden');
    document.getElementById('shooting-touch-bar')!.classList.add('hidden');
    this.diopterCanvas.classList.add('hidden');

    const timeSec = sim.displayedTimeSec;
    document.getElementById('hud-clock')!.textContent = `${timeSec.toFixed(2)}s`;
    if (sim.phase === 'finished') {
      document.getElementById('hud-points')!.textContent = `${scoreHurdlesPoints(timeSec)} PTS`;
    } else if (sim.playerZ < 12) {
      document.getElementById('hud-points')!.textContent = `H1/8 · RACE`;
    } else {
      const projected = clamp(
        sim.raceClockSec * (110 / Math.max(12, sim.playerZ)) + sim.penaltySec,
        12.6,
        24
      );
      const hurdleBadge = Math.min(8, sim.nextHurdleIndex + 1);
      document.getElementById('hud-points')!.textContent = `H${hurdleBadge}/8 · ~${scoreHurdlesPoints(projected)} PTS`;
    }

    const callout = document.getElementById('hurdles-callout')!;
    if (sim.falseStartFlashSec > 0) {
      callout.textContent = 'FALSE START — WAIT FOR THE GUN!';
      callout.classList.remove('hidden');
    } else if (sim.phase === 'countdown-ready') {
      callout.textContent = 'ON YOUR MARKS…';
      callout.classList.remove('hidden');
    } else if (sim.phase === 'countdown-set') {
      callout.textContent =
        sim.countdownElapsedSec >= sim.setTriggerDelaySec ? 'GO! PRESS SPACE / TAP!' : 'SET…';
      callout.classList.remove('hidden');
    } else if (sim.canDipNow) {
      callout.textContent = 'FINISH TAPE — PRESS SPACE / DIP NOW!';
      callout.classList.remove('hidden');
    } else {
      callout.classList.add('hidden');
    }

    const toast = document.getElementById('verdict-toast')!;
    if (sim.verdictFlash) {
      toast.classList.remove('hidden');
      toast.classList.toggle('bad', !sim.verdictFlash.isCorrect);
      toast.innerHTML = `<strong>${sim.verdictFlash.title}</strong><span>${sim.verdictFlash.detail}</span>`;
    } else {
      toast.classList.add('hidden');
    }

    const touchBar = document.getElementById('hurdles-touch-bar')!;
    const actionBtn = document.getElementById('btn-hurdles-action') as HTMLButtonElement;
    const cursor = document.getElementById('cadence-cursor') as HTMLElement;
    const isFocus =
      sim.phase === 'focus-reading' || sim.phase === 'focus-answering' || sim.phase === 'study-pause';

    if (isFocus || sim.phase === 'finished') {
      touchBar.classList.add('hidden');
    } else {
      touchBar.classList.remove('hidden');
      cursor.style.left = `${Math.round(sim.cadencePhase * 92)}%`;
      if (sim.phase === 'countdown-ready' || sim.phase === 'countdown-set') {
        actionBtn.textContent =
          sim.phase === 'countdown-set' && sim.countdownElapsedSec >= sim.setTriggerDelaySec
            ? 'SPRINT! [SPACE]'
            : 'HOLD FOR GUN…';
      } else if (sim.canDipNow) {
        actionBtn.textContent = 'CHEST DIP! [SPACE]';
      } else {
        actionBtn.textContent = 'STRIDE PULSE [SPACE]';
      }
    }

    if ((sim.phase === 'focus-reading' || sim.phase === 'focus-answering') && sim.activeQuestion) {
      const q = sim.activeQuestion;
      this.renderFocusDock(
        {
          week: q.question.week,
          topic: q.question.topic,
          question: q.question,
          options: q.options,
          readingMs: q.readingMs,
          answerWindowMs: q.answerWindowMs,
          elapsedMs: q.elapsedMs,
          untimed: q.untimed,
          lockedForReading: sim.phase === 'focus-reading',
          pacePercent: sim.adaptiveTiming.pacePercent,
        },
        onSelectOption
      );
    } else {
      this.hideFocusDock();
    }
  }

  public syncShooting(
    sim: ShootingSimulation,
    onSelectOption: (optionId: string) => void
  ): void {
    document.getElementById('hurdles-callout')!.classList.add('hidden');
    document.getElementById('verdict-toast')!.classList.add('hidden');
    document.getElementById('hurdles-touch-bar')!.classList.add('hidden');

    const total = sim.runningTotalScore;
    document.getElementById('hud-clock')!.textContent = `SHOT ${Math.min(5, sim.currentShotNumber)}/5`;
    document.getElementById('hud-points')!.textContent = `${scoreShootingPoints(total)} PTS`;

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

    const breathFill = document.getElementById('breath-fill') as HTMLElement;
    breathFill.style.width = `${Math.round((sim.breathRemainingSec / 1.5) * 100)}%`;
    document.getElementById('aim-clock-label')!.textContent = `${sim.aimRemainingSec.toFixed(1)}s`;
    document.getElementById('shot-count-label')!.textContent = `${sim.shots.length}/5`;
    document.getElementById('shot-score-label')!.textContent = total.toFixed(1);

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

    if ((sim.phase === 'focus-reading' || sim.phase === 'focus-answering') && sim.activeQuestion) {
      const q = sim.activeQuestion;
      this.renderFocusDock(
        {
          week: q.question.week,
          topic: q.question.topic,
          question: q.question,
          options: q.options,
          readingMs: q.readingMs,
          answerWindowMs: q.answerWindowMs,
          elapsedMs: q.elapsedMs,
          untimed: q.untimed,
          lockedForReading: sim.phase === 'focus-reading',
          pacePercent: sim.adaptiveTiming.pacePercent,
        },
        onSelectOption
      );
    } else {
      this.hideFocusDock();
    }
  }

  private renderLiveTargetSvg(sim: ShootingSimulation): void {
    const wrap = document.getElementById('live-target-svg-wrap')!;
    const cx = 50;
    const cy = 50;
    const scale = 6.2; // 6 rings radius = 37px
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
    // Matches 12.5° optical FOV at 10.16m range where 1 ring = 0.03266m
    const ringPx = h * 0.01467;

    // Machined dark diopter housing ring + knurled turret silhouettes around optical sight
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.arc(cx, cy, apertureR, 0, Math.PI * 2, true);
    ctx.fillStyle = 'rgba(7, 13, 24, 0.34)';
    ctx.fill();

    // Knurled top, left, right & lower-left elevation/windage turrets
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

    // Clip wobble trace & sight reticle inside optical aperture
    ctx.beginPath();
    ctx.arc(cx, cy, apertureR - 8, 0, Math.PI * 2);
    ctx.clip();

    const colour = sim.currentWobble?.accentColour ?? '#22d3ee';

    // Glowing wobble trace path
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

    // Live diopter foresight ring & hairline cross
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
    q: FocusQuestionRenderState,
    onSelectOption: (optionId: string) => void
  ): void {
    const dock = document.getElementById('focus-question-dock')!;
    dock.classList.remove('hidden');

    document.getElementById('focus-week-badge')!.textContent = `WEEK ${q.week} · ${q.topic.toUpperCase()}`;
    document.getElementById('focus-pace-badge')!.textContent = q.untimed
      ? 'Untimed Practice'
      : `Pace ${q.pacePercent}%`;
    document.getElementById('focus-stem')!.textContent = q.question.stem;

    const timerLabel = document.getElementById('focus-timer-label')!;
    const timerFill = document.getElementById('focus-timer-fill')!;
    if (q.lockedForReading) {
      const frac = Math.min(1, q.elapsedMs / Math.max(1, q.readingMs));
      timerLabel.textContent = 'READING PERIOD…';
      timerFill.className = 'focus-timer-fill reading';
      timerFill.style.width = `${Math.round(frac * 100)}%`;
    } else if (q.untimed) {
      timerLabel.textContent = 'ACCURACY MODE';
      timerFill.className = 'focus-timer-fill';
      timerFill.style.width = '100%';
    } else {
      const rem = Math.max(0, 1 - (q.elapsedMs - q.readingMs) / Math.max(1, q.answerWindowMs - q.readingMs));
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
        btn.onclick = () => onSelectOption(opt.id);
        grid.appendChild(btn);
      });
    }

    grid.querySelectorAll<HTMLButtonElement>('button.focus-option-btn').forEach((btn) => {
      btn.disabled = q.lockedForReading;
    });
  }

  private hideFocusDock(): void {
    const dock = document.getElementById('focus-question-dock')!;
    dock.classList.add('hidden');
    this.lastQuestionId = null;
  }
}
