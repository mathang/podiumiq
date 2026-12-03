import './styles/main.css';
import { SoundEngine } from './game/audio/soundEngine';
import type { EventRuntimeController } from './game/core/eventContract';
import { SceneHost } from './game/core/sceneHost';
import { createEventRuntime } from './game/events/eventFactory';
import { type EventId, getEventByWeek } from './shared/rules/dodecathlonEvents';
import type { ShootingSimulation } from './shared/rules/shootingPhysics';
import {
  HAIR_PALETTES,
  KIT_PALETTES,
  loadProgress,
  type PlayerProgressState,
  recordEventSession,
  saveProgress,
  switchActiveCourse,
} from './shared/storage/progressStore';
import { EventHudController } from './ui/eventHud';
import { hideEventBriefing, showEventBriefing } from './ui/briefingView';
import { renderHub } from './ui/hubView';
import {
  closeModal,
  openLearningLogModal,
  openLockerModal,
  openSingleQuestionReviewModal,
} from './ui/modalsView';
import { openRadarModal } from './ui/radarView';
import { openEventResultsModal } from './ui/resultsView';

class PodiumIQApp {
  private progress: PlayerProgressState;
  private sound = new SoundEngine();
  private hud = new EventHudController();
  private host: SceneHost | null = null;
  private runtime: EventRuntimeController | null = null;
  private activeWeek = 4;
  private paused = false;
  private briefingOpen = false;
  private launching = false;
  private rafId = 0;
  private lastFrameMs = 0;
  private activePauseModalTag = '';
  private recordedCompletion = false;

  // Input states
  private keys = { left: false, right: false, up: false, down: false, breath: false, space: false };
  private pointerAim = { active: false, x: 0, y: 0 };
  private touchSteerX = 0;
  private touchBreath = false;
  private touchPrimaryHeld = false;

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

  private ensureHost(): SceneHost {
    if (!this.host) {
      const container = document.getElementById('canvas-container')!;
      this.host = new SceneHost(container, this.progress.settings.graphicsQuality);
    }
    this.host.clearScene();
    this.host.applyQuality(this.progress.settings.graphicsQuality);
    this.host.resize();
    return this.host;
  }

  private showHub(): void {
    this.teardownActiveEvent();
    document.getElementById('arena-screen')!.classList.add('hidden');
    document.getElementById('hub-screen')!.classList.remove('hidden');

    renderHub(this.progress, {
      onSwitchCourse: (course) => {
        this.save(switchActiveCourse(this.progress, course));
        this.showHub();
      },
      onLaunchEvent: (eventId, week) => void this.startEvent(eventId, week),
      onOpenRadar: () =>
        openRadarModal(this.progress, (w) => {
          const spec = getEventByWeek(w);
          void this.startEvent(spec.id, w);
        }),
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

  private teardownActiveEvent(): void {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    this.runtime?.dispose();
    this.runtime = null;
    this.host?.clearScene();
    this.hud.reset();
    hideEventBriefing();
    this.paused = false;
    this.briefingOpen = false;
    this.activePauseModalTag = '';
    this.recordedCompletion = false;
    this.touchSteerX = 0;
    this.touchPrimaryHeld = false;
  }

  public async startEvent(eventId: EventId, week: number): Promise<void> {
    if (this.launching) return;
    this.launching = true;
    try {
      closeModal();
      this.sound.unlock();
      this.teardownActiveEvent();
      this.activeWeek = week;

      document.getElementById('hub-screen')!.classList.add('hidden');
      document.getElementById('arena-screen')!.classList.remove('hidden');

      const host = this.ensureHost();
      const kit = KIT_PALETTES.find((k) => k.id === this.progress.kitPaletteId) ?? KIT_PALETTES[0];
      const hair = HAIR_PALETTES.find((h) => h.id === this.progress.hairPaletteId) ?? HAIR_PALETTES[1];

      this.runtime = await createEventRuntime(eventId, {
        host,
        sound: this.sound,
        progress: this.progress,
        course: this.progress.activeCourse,
        week,
        athlete: {
          modelId: this.progress.athleteModel,
          nickname: this.progress.nickname,
          primaryHex: kit.primary,
          accentHex: kit.accent,
          hairHex: hair.hex,
          bibNumber: this.progress.bibNumber,
        },
      });

      this.briefingOpen = true;
      const spec = getEventByWeek(week);
      const topic = this.progress.activeCourse === 'SPX100' ? spec.spx100Topic : spec.spx101Topic;
      this.runtime.step(
        0,
        { steerX: 0, steerY: 0, breathHeld: false, primaryHeld: false },
        this.progress.settings.cameraIndex,
        true
      );
      const initSnap = this.runtime.getHudSnapshot();
      this.hud.sync(initSnap, null, {
        onSelectOption: () => {},
        onPrimary: () => {},
        onSecondary: () => {},
        onCustom: () => {},
        onSteerChange: () => {},
      });
      showEventBriefing(spec, this.progress.activeCourse, topic, () => {
        this.sound.unlock();
        this.hud.reset();
        this.briefingOpen = false;
        this.lastFrameMs = performance.now();
      });

      this.updateTopButtons();
      this.lastFrameMs = performance.now();
      this.rafId = requestAnimationFrame((t) => this.tick(t));
    } finally {
      this.launching = false;
    }
  }

  private updateTopButtons(): void {
    const camBtn = document.getElementById('btn-hud-camera') as HTMLButtonElement;
    const muteBtn = document.getElementById('btn-hud-mute') as HTMLButtonElement;
    const names = this.runtime?.cameraNames ?? ['Chase'];
    const idx = this.progress.settings.cameraIndex % names.length;
    camBtn.textContent = `Cam: ${names[idx].split(' ')[0]}`;
    muteBtn.textContent = this.progress.settings.muted ? 'Sound: Off' : 'Sound: On';
  }

  private tick(nowMs: number): void {
    const dtSec = Math.min(0.1, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;

    if (this.runtime && !this.paused && !this.briefingOpen) {
      const steerX =
        (this.keys.right ? 1 : 0) -
        (this.keys.left ? 1 : 0) +
        (this.pointerAim.active ? this.pointerAim.x : 0) +
        this.touchSteerX;
      const steerY =
        (this.keys.up ? 1 : 0) -
        (this.keys.down ? 1 : 0) +
        (this.pointerAim.active ? this.pointerAim.y : 0);
      const breathHeld = this.keys.breath || this.touchBreath;
      const primaryHeld = this.keys.space || this.touchPrimaryHeld;

      this.runtime.step(
        dtSec,
        { steerX, steerY, breathHeld, primaryHeld },
        this.progress.settings.cameraIndex,
        this.progress.settings.reducedMotion
      );

      const snap = this.runtime.getHudSnapshot();
      const shootingSim =
        this.runtime.eventId === 'air-rifle-10m'
          ? ((this.runtime as unknown as { sim: ShootingSimulation }).sim ?? null)
          : null;

      this.hud.sync(snap, shootingSim, {
        onSelectOption: (optId) => this.runtime?.submitAnswer(optId),
        onPrimary: () => this.runtime?.triggerPrimaryAction(),
        onPrimaryHoldChange: (held) => {
          this.touchPrimaryHeld = held;
        },
        onSecondary: () => this.runtime?.triggerSecondaryAction?.(),
        onCustom: (actionId) => this.runtime?.selectCustomControl?.(actionId),
        onSteerChange: (val) => {
          this.touchSteerX = val;
        },
      });
      this.hud.syncTacticalOverlay(
        this.runtime.renderTacticalOverlay
          ? (ctx, w, h) => this.runtime?.renderTacticalOverlay?.(ctx, w, h)
          : undefined
      );

      if (snap.betweenRoundReview) {
        const tag = `${snap.betweenRoundReview.title}:${snap.betweenRoundReview.review.questionId}`;
        if (this.activePauseModalTag !== tag) {
          this.activePauseModalTag = tag;
          const r = snap.betweenRoundReview;
          openSingleQuestionReviewModal(r.title, r.banner, r.review, r.continueLabel, () => {
            this.activePauseModalTag = '';
            this.runtime?.continueFromPause();
          });
        }
      } else {
        this.activePauseModalTag = '';
      }

      if (this.runtime.isFinished() && !this.recordedCompletion) {
        this.recordedCompletion = true;
        const payload = this.runtime.buildCompletionPayload();
        const updated = recordEventSession(
          this.progress,
          {
            timestampIso: new Date().toISOString(),
            course: payload.course,
            eventId: payload.eventId,
            eventName: payload.eventName,
            week: payload.week,
            points: payload.points,
            medal: payload.medal,
            markLabel: payload.markLabel,
            reviews: payload.reviews,
          },
          payload.pbHurdlesSplitsSec,
          Boolean(payload.rossDefeated)
        );
        this.save(updated);

        const nextWeek = this.activeWeek < 12 ? this.activeWeek + 1 : null;
        openEventResultsModal(payload, this.progress, {
          onReplay: () => void this.startEvent(payload.eventId, payload.week),
          onNextWeek: nextWeek
            ? () => {
                const nextSpec = getEventByWeek(nextWeek);
                void this.startEvent(nextSpec.id, nextWeek);
              }
            : null,
          onHub: () => this.showHub(),
        });
      }
    } else if (this.runtime && this.briefingOpen) {
      this.host?.render();
    }

    if (this.runtime) {
      this.rafId = requestAnimationFrame((t) => this.tick(t));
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
      if (!this.runtime) return;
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

    document.getElementById('btn-fire-rifle')!.onclick = () => this.runtime?.triggerPrimaryAction();

    const breathBtn = document.getElementById('btn-hold-breath')!;
    breathBtn.addEventListener('pointerdown', () => { this.touchBreath = true; });
    breathBtn.addEventListener('pointerup', () => { this.touchBreath = false; });
    breathBtn.addEventListener('pointerleave', () => { this.touchBreath = false; });

    const aimPad = document.getElementById('shooting-aim-pad')!;
    const knob = document.getElementById('aim-pad-knob')!;
    const updatePad = (clientX: number, clientY: number) => {
      const rect = aimPad.getBoundingClientRect();
      const dx = (clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
      const dy = (rect.top + rect.height / 2 - clientY) / (rect.height / 2);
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
        if (modalOpen && !this.activePauseModalTag && !this.recordedCompletion) {
          closeModal();
          this.paused = false;
        } else if (this.runtime && !this.activePauseModalTag && !this.recordedCompletion) {
          document.getElementById('btn-hud-settings')!.click();
        }
        return;
      }

      if (this.briefingOpen) {
        if (e.code === 'Space' || e.code === 'Enter') {
          e.preventDefault();
          document.getElementById('btn-start-event')?.click();
        }
        return;
      }

      if (!this.runtime || this.paused) return;

      const snap = this.runtime.getHudSnapshot();
      const isFocusOpen = snap.phase === 'focus-reading' || snap.phase === 'focus-answering';

      if (isFocusOpen) {
        const keyMap: Record<string, number> = { Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3 };
        const idx = keyMap[e.code];
        if (idx !== undefined && snap.phase === 'focus-answering') {
          const opt = snap.activeQuestion?.options[idx];
          if (opt) this.runtime.submitAnswer(opt.id);
        }
        return;
      }

      if (e.code === 'KeyC') {
        document.getElementById('btn-hud-camera')!.click();
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        this.keys.space = true;
        this.runtime.triggerPrimaryAction();
        return;
      }
      if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && this.runtime.eventId === 'sport-climbing') {
        this.runtime.triggerSecondaryAction?.();
        return;
      }
      if (this.runtime.eventId === 'sport-climbing' && snap.phase === 'climbing') {
        if (e.code === 'KeyA' || e.code === 'ArrowLeft') this.runtime.selectCustomControl?.('LEFT');
        if (e.code === 'KeyW' || e.code === 'ArrowUp') this.runtime.selectCustomControl?.('UP');
        if (e.code === 'KeyD' || e.code === 'ArrowRight') this.runtime.selectCustomControl?.('RIGHT');
      }
      if (this.runtime.eventId === 'epee-fencing' && snap.phase === 'parry-window') {
        if (e.code === 'KeyW' || e.code === 'ArrowUp') this.runtime.selectCustomControl?.('HIGH');
        if (e.code === 'KeyS' || e.code === 'ArrowDown') this.runtime.selectCustomControl?.('LOW');
      }

      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.keys.breath = true;
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') this.keys.left = true;
      if (e.code === 'ArrowRight' || e.code === 'KeyD') this.keys.right = true;
      if (e.code === 'ArrowUp' || e.code === 'KeyW') this.keys.up = true;
      if (e.code === 'ArrowDown' || e.code === 'KeyS') this.keys.down = true;
    });

    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space') this.keys.space = false;
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.keys.breath = false;
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') this.keys.left = false;
      if (e.code === 'ArrowRight' || e.code === 'KeyD') this.keys.right = false;
      if (e.code === 'ArrowUp' || e.code === 'KeyW') this.keys.up = false;
      if (e.code === 'ArrowDown' || e.code === 'KeyS') this.keys.down = false;
    });
  }

  private installDebugHandle(): void {
    (window as unknown as Record<string, unknown>).__PODIUMIQ_DEBUG__ = {
      getState: () => {
        if (!this.runtime) {
          return { screen: 'hub', activeCourse: this.progress.activeCourse };
        }
        return { ...this.runtime.getDebugState(), briefingOpen: this.briefingOpen };
      },
    };
  }
}

new PodiumIQApp();
