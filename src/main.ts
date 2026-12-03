import './styles/main.css';
import { SoundEngine } from './game/audio/soundEngine';
import { SceneHost } from './game/core/sceneHost';
import { HURDLES_CAMERA_NAMES, HurdlesScene3D } from './game/events/hurdlesScene';
import { SHOOTING_CAMERA_NAMES, ShootingScene3D } from './game/events/shootingScene';
import { getWeekPack } from './shared/content/packRegistry';
import { getEventById } from './shared/rules/dodecathlonEvents';
import { HurdlesSimulation } from './shared/rules/hurdlesPhysics';
import { QuestionDeck } from './shared/rules/questionDeck';
import { ShootingSimulation } from './shared/rules/shootingPhysics';
import {
  HAIR_PALETTES,
  KIT_PALETTES,
  loadProgress,
  type PlayerProgressState,
  recordEventSession,
  saveProgress,
} from './shared/storage/progressStore';
import { EventHudController } from './ui/eventHud';
import { renderHub } from './ui/hubView';
import {
  closeModal,
  openLearningLogModal,
  openLockerModal,
  openSingleQuestionReviewModal,
  openWeekPreviewModal,
} from './ui/modalsView';
import { openHurdlesResultsModal, openShootingResultsModal } from './ui/resultsView';

type ActiveEventRuntime =
  | {
      kind: 'hurdles-110m';
      week: number;
      sim: HurdlesSimulation;
      scene: HurdlesScene3D;
      lastPhase: string;
      recorded: boolean;
    }
  | {
      kind: 'air-rifle-10m';
      week: number;
      sim: ShootingSimulation;
      scene: ShootingScene3D;
      lastShotFeedbackIdx: number;
      recorded: boolean;
    };

class PodiumIQApp {
  private progress: PlayerProgressState;
  private sound = new SoundEngine();
  private hud = new EventHudController();
  private host: SceneHost | null = null;
  private active: ActiveEventRuntime | null = null;
  private paused = false;
  private rafId = 0;
  private lastFrameMs = 0;

  // Shooting aiming input state
  private steerKeys = { left: false, right: false, up: false, down: false, breath: false };
  private pointerAim = { active: false, x: 0, y: 0 };
  private touchBreath = false;

  constructor() {
    this.progress = loadProgress();
    this.sound.setMuted(this.progress.settings.muted);
    this.wireGlobalControls();
    this.showHub();
    this.installDebugHandle();
  }

  private save(next: PlayerProgressState): void {
    this.progress = next;
    saveProgress(next);
    this.sound.setMuted(next.settings.muted);
    this.host?.applyQuality(next.settings.graphicsQuality);
  }

  private showHub(): void {
    this.teardownArena();
    document.getElementById('arena-screen')!.classList.add('hidden');
    document.getElementById('hub-screen')!.classList.remove('hidden');

    renderHub(this.progress, {
      onLaunchEvent: (eventId, weekOverride) => this.startEvent(eventId, weekOverride),
      onInspectWeek: (spec) =>
        openWeekPreviewModal(spec, (eventId, week) => this.startEvent(eventId, week)),
      onOpenLocker: () =>
        openLockerModal(this.progress, (updated) => {
          this.save(updated);
          this.showHub();
        }),
      onOpenLog: () => openLearningLogModal(this.progress),
      onToggleMute: () => {
        this.sound.unlock();
        this.save({
          ...this.progress,
          settings: { ...this.progress.settings, muted: !this.progress.settings.muted },
        });
        this.showHub();
      },
    });
  }

  private teardownArena(): void {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    this.active?.scene.dispose();
    this.active = null;
    this.host?.dispose();
    this.host = null;
    this.hud.reset();
    this.paused = false;
  }

  public startEvent(eventId: 'hurdles-110m' | 'air-rifle-10m', weekOverride?: number): void {
    closeModal();
    this.sound.unlock();
    this.teardownArena();

    const week = weekOverride ?? (eventId === 'hurdles-110m' ? 4 : 5);
    const pack = getWeekPack(week);
    const deck = new QuestionDeck(pack);
    const kit = KIT_PALETTES.find((k) => k.id === this.progress.kitPaletteId) ?? KIT_PALETTES[0];
    const hair = HAIR_PALETTES.find((h) => h.id === this.progress.hairPaletteId) ?? HAIR_PALETTES[1];

    document.getElementById('hub-screen')!.classList.add('hidden');
    document.getElementById('arena-screen')!.classList.remove('hidden');

    const container = document.getElementById('canvas-container')!;
    this.host = new SceneHost(container, this.progress.settings.graphicsQuality);

    if (eventId === 'hurdles-110m') {
      const pbSplits = this.progress.eventBests['hurdles-110m']?.pbHurdlesSplitsSec;
      const sim = new HurdlesSimulation(deck, {
        presetId: this.progress.settings.timingPreset,
        adaptiveTimingEnabled: this.progress.settings.adaptiveTimingEnabled,
        studyPauseInRaces: this.progress.settings.studyPauseInRaces,
        pbSplitsSec: pbSplits,
      });
      const scene = new HurdlesScene3D(this.host, {
        modelId: this.progress.athleteModel,
        nickname: this.progress.nickname,
        primaryHex: kit.primary,
        accentHex: kit.accent,
        hairHex: hair.hex,
        bibNumber: this.progress.bibNumber,
        hasGhost: Boolean(pbSplits && pbSplits.length === 9),
      });
      this.hud.setHeader('110M HURDLES', `W${week} · ${pack.title.replace(/^SPX101 Week \d+:\s*/i, '')}`);
      this.active = {
        kind: 'hurdles-110m',
        week,
        sim,
        scene,
        lastPhase: sim.phase,
        recorded: false,
      };
    } else {
      const sim = new ShootingSimulation(deck, {
        presetId: this.progress.settings.timingPreset,
        adaptiveTimingEnabled: this.progress.settings.adaptiveTimingEnabled,
      });
      const scene = new ShootingScene3D(this.host);
      this.hud.setHeader('10M AIR RIFLE', `W${week} · ${pack.title.replace(/^SPX101 Week \d+:\s*/i, '')}`);
      this.active = {
        kind: 'air-rifle-10m',
        week,
        sim,
        scene,
        lastShotFeedbackIdx: -1,
        recorded: false,
      };
    }

    this.updateTopButtons();
    this.lastFrameMs = performance.now();
    this.rafId = requestAnimationFrame((t) => this.tick(t));
  }

  private updateTopButtons(): void {
    const camBtn = document.getElementById('btn-hud-camera') as HTMLButtonElement;
    const muteBtn = document.getElementById('btn-hud-mute') as HTMLButtonElement;
    const names = this.active?.kind === 'air-rifle-10m' ? SHOOTING_CAMERA_NAMES : HURDLES_CAMERA_NAMES;
    const idx = this.progress.settings.cameraIndex % names.length;
    camBtn.textContent = `Cam: ${names[idx].split(' ')[0]}`;
    muteBtn.textContent = this.progress.settings.muted ? 'Sound: Off' : 'Sound: On';
  }

  private tick(nowMs: number): void {
    const dtSec = Math.min(0.1, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;

    if (this.active && !this.paused) {
      if (this.active.kind === 'hurdles-110m') {
        const rt = this.active;
        const sim = rt.sim;
        const prevPhase = sim.phase;
        sim.step(dtSec);

        if (sim.phase !== prevPhase) {
          if (sim.phase === 'countdown-set') this.sound.playSetTone();
          if (sim.phase === 'running' && prevPhase === 'countdown-set') this.sound.playStarterGun();
          if (sim.phase === 'focus-reading') this.sound.playFocusEnter();
          if (sim.phase === 'hurdle-clear') this.sound.playHurdleSnap();
          if (sim.phase === 'hurdle-crash') this.sound.playHurdleCrash();
          if (sim.phase === 'study-pause' && sim.reviews.length > 0) {
            const latest = sim.reviews[sim.reviews.length - 1];
            openSingleQuestionReviewModal(
              'Hurdle Biomechanics Review',
              sim.verdictFlash?.title ?? 'Hurdle Check',
              latest,
              'Continue Race',
              () => sim.continueStudyPause()
            );
          }
          if (sim.phase === 'finished' && !rt.recorded) {
            rt.recorded = true;
            const summary = sim.getResultSummary();
            this.sound.playFinishFanfare(summary.medal === 'gold' || summary.medal === 'silver');
            const evSpec = getEventById('hurdles-110m');
            const updated = recordEventSession(
              this.progress,
              {
                timestampIso: new Date().toISOString(),
                eventId: 'hurdles-110m',
                eventName: evSpec.name,
                week: rt.week,
                points: summary.points,
                medal: summary.medal,
                markLabel: `${summary.officialTimeSec.toFixed(2)}s`,
                reviews: summary.reviews,
              },
              summary.pbSplitsSec
            );
            this.save(updated);
            openHurdlesResultsModal(getWeekPack(rt.week).title, summary, this.progress, {
              onReplay: () => this.startEvent('hurdles-110m', rt.week),
              onHub: () => this.showHub(),
            });
          }
        }

        const camIdx = this.progress.settings.cameraIndex % HURDLES_CAMERA_NAMES.length;
        rt.scene.sync(sim, dtSec, camIdx, this.progress.settings.reducedMotion);
        this.hud.syncHurdles(sim, (optId) => {
          this.sound.unlock();
          sim.submitAnswer(optId);
        });
      } else {
        const rt = this.active;
        const sim = rt.sim;
        const steerX =
          (this.steerKeys.right ? 1 : 0) -
          (this.steerKeys.left ? 1 : 0) +
          (this.pointerAim.active ? this.pointerAim.x : 0);
        const steerY =
          (this.steerKeys.up ? 1 : 0) -
          (this.steerKeys.down ? 1 : 0) +
          (this.pointerAim.active ? this.pointerAim.y : 0);
        const holdingBreath = this.steerKeys.breath || this.touchBreath;

        sim.step(dtSec, steerX, steerY, holdingBreath);

        if (
          sim.phase === 'shot-feedback' &&
          sim.lastShotRecord &&
          rt.lastShotFeedbackIdx !== sim.lastShotRecord.shotNumber
        ) {
          rt.lastShotFeedbackIdx = sim.lastShotRecord.shotNumber;
          rt.scene.triggerRecoil();
          this.sound.playAirRifleShot(sim.lastShotRecord.score);
          const shot = sim.lastShotRecord;
          openSingleQuestionReviewModal(
            `Shot ${shot.shotNumber}/5 · Scored ${shot.score.toFixed(1)}`,
            `Wobble Tier: ${shot.wobbleLabel}`,
            shot.review,
            shot.shotNumber >= 5 ? 'View Measurement Quality Report' : `Load Shot ${shot.shotNumber + 1}/5`,
            () => sim.continueAfterShot()
          );
        }

        if (sim.phase === 'finished' && !rt.recorded) {
          rt.recorded = true;
          const summary = sim.getResultSummary();
          this.sound.playFinishFanfare(summary.medal === 'gold' || summary.medal === 'silver');
          const evSpec = getEventById('air-rifle-10m');
          const updated = recordEventSession(this.progress, {
            timestampIso: new Date().toISOString(),
            eventId: 'air-rifle-10m',
            eventName: evSpec.name,
            week: rt.week,
            points: summary.points,
            medal: summary.medal,
            markLabel: `${summary.totalScore.toFixed(1)} / 54.5`,
            reviews: summary.reviews,
          });
          this.save(updated);
          openShootingResultsModal(getWeekPack(rt.week).title, summary, this.progress, {
            onReplay: () => this.startEvent('air-rifle-10m', rt.week),
            onHub: () => this.showHub(),
          });
        }

        const camIdx = this.progress.settings.cameraIndex % SHOOTING_CAMERA_NAMES.length;
        rt.scene.sync(sim, dtSec, camIdx, this.progress.settings.reducedMotion);
        this.hud.syncShooting(sim, (optId) => {
          this.sound.unlock();
          sim.submitAnswer(optId);
        });
      }
    }

    if (this.active) {
      this.rafId = requestAnimationFrame((t) => this.tick(t));
    }
  }

  private triggerPrimaryPhysicalAction(): void {
    if (!this.active || this.paused) return;
    this.sound.unlock();
    if (this.active.kind === 'hurdles-110m') {
      const res = this.active.sim.handlePrimaryAction();
      if (res === 'started') this.sound.playStarterGun();
      if (res === 'cadence-boost') this.sound.playFootstep(1.2);
    } else if (this.active.sim.phase === 'aiming') {
      this.active.sim.fireShot();
    }
  }

  private wireGlobalControls(): void {
    document.getElementById('btn-hud-exit')!.onclick = () => {
      closeModal();
      this.showHub();
    };
    document.getElementById('btn-hud-camera')!.onclick = () => {
      this.save({
        ...this.progress,
        settings: { ...this.progress.settings, cameraIndex: (this.progress.settings.cameraIndex + 1) % 3 },
      });
      this.updateTopButtons();
    };
    document.getElementById('btn-hud-mute')!.onclick = () => {
      this.sound.unlock();
      this.save({
        ...this.progress,
        settings: { ...this.progress.settings, muted: !this.progress.settings.muted },
      });
      this.updateTopButtons();
    };
    document.getElementById('btn-hud-settings')!.onclick = () => {
      if (!this.active) return;
      this.paused = true;
      openLockerModal(
        this.progress,
        (updated) => {
          this.save(updated);
          this.updateTopButtons();
        },
        () => {
          this.paused = false;
        }
      );
    };

    document.getElementById('btn-hurdles-action')!.onclick = () => this.triggerPrimaryPhysicalAction();
    document.getElementById('btn-fire-rifle')!.onclick = () => this.triggerPrimaryPhysicalAction();

    const breathBtn = document.getElementById('btn-hold-breath')!;
    breathBtn.addEventListener('pointerdown', () => { this.touchBreath = true; });
    breathBtn.addEventListener('pointerup', () => { this.touchBreath = false; });
    breathBtn.addEventListener('pointerleave', () => { this.touchBreath = false; });

    // Touch / drag aim pad for 10m Air Rifle
    const aimPad = document.getElementById('shooting-aim-pad')!;
    const knob = document.getElementById('aim-pad-knob')!;
    const updatePad = (clientX: number, clientY: number) => {
      const rect = aimPad.getBoundingClientRect();
      const dx = (clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
      const dy = ((rect.top + rect.height / 2) - clientY) / (rect.height / 2);
      const len = Math.hypot(dx, dy);
      const nx = len > 1 ? dx / len : dx;
      const ny = len > 1 ? dy / len : dy;
      this.pointerAim = { active: true, x: nx, y: ny };
      knob.style.left = `${50 + nx * 36}%`;
      knob.style.top = `${50 - ny * 36}%`;
    };
    aimPad.addEventListener('pointerdown', (e) => {
      aimPad.setPointerCapture(e.pointerId);
      updatePad(e.clientX, e.clientY);
    });
    aimPad.addEventListener('pointermove', (e) => {
      if (this.pointerAim.active) updatePad(e.clientX, e.clientY);
    });
    const resetPad = () => {
      this.pointerAim = { active: false, x: 0, y: 0 };
      knob.style.left = '50%';
      knob.style.top = '50%';
    };
    aimPad.addEventListener('pointerup', resetPad);
    aimPad.addEventListener('pointercancel', resetPad);

    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;

      if (e.code === 'Escape') {
        const modalOpen = !document.getElementById('modal-backdrop')!.classList.contains('hidden');
        if (modalOpen) {
          closeModal();
          this.paused = false;
        } else if (this.active) {
          document.getElementById('btn-hud-settings')!.click();
        }
        return;
      }

      if (!this.active || this.paused) return;

      const isFocusOpen =
        this.active.sim.phase === 'focus-reading' || this.active.sim.phase === 'focus-answering';

      // Input safeguard: physical keys ignored while Focus question is open
      if (isFocusOpen) {
        const keyMap: Record<string, number> = { Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3 };
        const idx = keyMap[e.code];
        if (idx !== undefined && this.active.sim.phase === 'focus-answering') {
          const opt = this.active.sim.activeQuestion?.options[idx];
          if (opt) {
            this.sound.unlock();
            this.active.sim.submitAnswer(opt.id);
          }
        }
        return;
      }

      if (e.code === 'KeyC') {
        document.getElementById('btn-hud-camera')!.click();
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        this.triggerPrimaryPhysicalAction();
        return;
      }

      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.steerKeys.breath = true;
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') this.steerKeys.left = true;
      if (e.code === 'ArrowRight' || e.code === 'KeyD') this.steerKeys.right = true;
      if (e.code === 'ArrowUp' || e.code === 'KeyW') this.steerKeys.up = true;
      if (e.code === 'ArrowDown' || e.code === 'KeyS') this.steerKeys.down = true;
    });

    window.addEventListener('keyup', (e) => {
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.steerKeys.breath = false;
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') this.steerKeys.left = false;
      if (e.code === 'ArrowRight' || e.code === 'KeyD') this.steerKeys.right = false;
      if (e.code === 'ArrowUp' || e.code === 'KeyW') this.steerKeys.up = false;
      if (e.code === 'ArrowDown' || e.code === 'KeyS') this.steerKeys.down = false;
    });
  }

  private installDebugHandle(): void {
    (window as unknown as Record<string, unknown>).__PODIUMIQ_DEBUG__ = {
      getState: () => {
        if (!this.active) return { screen: 'hub' };
        if (this.active.kind === 'hurdles-110m') {
          const s = this.active.sim;
          return {
            screen: 'arena',
            event: 'hurdles-110m',
            phase: s.phase,
            playerZ: Number(s.playerZ.toFixed(2)),
            displayedTimeSec: Number(s.displayedTimeSec.toFixed(2)),
            penaltySec: s.penaltySec,
            nextHurdleIndex: s.nextHurdleIndex,
            activeQuestionId: s.activeQuestion?.question.id ?? null,
            correctOptionId: s.activeQuestion?.question.correctOptionId ?? null,
            splitsCount: s.splits.length,
          };
        }
        const s = this.active.sim;
        return {
          screen: 'arena',
          event: 'air-rifle-10m',
          phase: s.phase,
          shotNumber: s.currentShotNumber,
          wobbleTier: s.currentWobble?.tier ?? null,
          wobbleLabel: s.currentWobble?.label ?? null,
          runningTotalScore: s.runningTotalScore,
          activeQuestionId: s.activeQuestion?.question.id ?? null,
          correctOptionId: s.activeQuestion?.question.correctOptionId ?? null,
          shotsCount: s.shots.length,
        };
      },
    };
  }
}

new PodiumIQApp();
