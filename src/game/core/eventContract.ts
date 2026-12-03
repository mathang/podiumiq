import type { CourseCode } from '../../shared/content/packRegistry';
import type { EventId } from '../../shared/rules/dodecathlonEvents';
import type { FocusPromptState } from '../../shared/rules/focusQuestionSession';
import type { QuestionAnswerReview } from '../../shared/rules/learningFeedback';
import type { MedalTier } from '../../shared/rules/scoring';
import type { AthleteModelId, PlayerProgressState } from '../../shared/storage/progressStore';
import type { SoundEngine } from '../audio/soundEngine';
import type { SceneHost } from './sceneHost';

export interface LiveEventInput {
  readonly steerX: number;
  readonly steerY: number;
  readonly breathHeld: boolean;
  readonly primaryHeld?: boolean;
}

export interface EventVerdictToast {
  readonly title: string;
  readonly detail: string;
  readonly isGood: boolean;
}

export interface EventGaugeConfig {
  readonly label: string;
  readonly pct: number;
  readonly accent?: string;
}

export interface EventActionControlsConfig {
  readonly mode:
    | 'none'
    | 'primary-cadence'
    | 'steer-boost'
    | 'parry-duel'
    | 'fencing-footwork'
    | 'climb-holds'
    | 'weight-select'
    | 'aim-fire'
    | 'chalk-climb';
  readonly primaryLabel?: string;
  readonly secondaryLabel?: string;
  readonly leftLabel?: string;
  readonly rightLabel?: string;
  readonly cadenceCursorPct?: number;
  readonly customOptions?: ReadonlyArray<{ id: string; label: string; sub?: string }>;
}

export interface EventHudSnapshot {
  readonly eventId: EventId;
  readonly eventTitle: string;
  readonly weekPill: string;
  readonly clockText: string;
  readonly rightStatText: string;
  readonly phase: string;
  readonly activeQuestion: FocusPromptState | null;
  readonly pacePercent: number;
  readonly calloutText: string | null;
  readonly toast: EventVerdictToast | null;
  readonly gauge: EventGaugeConfig | null;
  readonly secondaryGauge?: EventGaugeConfig | null;
  readonly controls: EventActionControlsConfig;
  readonly commentaryText?: string | null;
  readonly betweenRoundReview?: {
    readonly title: string;
    readonly banner: string;
    readonly review: QuestionAnswerReview;
    readonly continueLabel: string;
  } | null;
}

export interface EventResultTile {
  readonly label: string;
  readonly value: string;
}

export interface EventCompletionPayload {
  readonly eventId: EventId;
  readonly eventName: string;
  readonly week: number;
  readonly course: CourseCode;
  readonly markLabel: string;
  readonly points: number;
  readonly medal: MedalTier;
  readonly summaryTiles: readonly EventResultTile[];
  readonly labTitle: string;
  readonly labSummary: string;
  readonly labSvgHtml: string;
  readonly reviews: readonly QuestionAnswerReview[];
  readonly pbHurdlesSplitsSec?: readonly number[];
  readonly rossDefeated?: boolean;
  readonly coachQuote?: string;
}

export interface EventLaunchContext {
  readonly host: SceneHost;
  readonly sound: SoundEngine;
  readonly progress: PlayerProgressState;
  readonly course: CourseCode;
  readonly week: number;
  readonly athlete: {
    readonly modelId: AthleteModelId;
    readonly nickname: string;
    readonly primaryHex: string;
    readonly accentHex: string;
    readonly hairHex: string;
    readonly bibNumber: number;
  };
}

export interface EventRuntimeController {
  readonly eventId: EventId;
  readonly cameraNames: readonly string[];
  step(dtSec: number, input: LiveEventInput, cameraIndex: number, reducedMotion: boolean): void;
  getHudSnapshot(): EventHudSnapshot;
  renderTacticalOverlay?(ctx: CanvasRenderingContext2D, width: number, height: number): void;
  submitAnswer(optionId: string): void;
  triggerPrimaryAction(): void;
  triggerSecondaryAction?(): void;
  selectCustomControl?(actionId: string): void;
  continueFromPause(): void;
  isFinished(): boolean;
  buildCompletionPayload(): EventCompletionPayload;
  getDebugState(): Record<string, unknown>;
  dispose(): void;
}
