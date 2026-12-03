import type { QuestionItem, QuestionOption } from '../content/question-schema';
import {
  type AdaptiveQuestionTimingState,
  adaptiveQuestionWindowMs,
  createAdaptiveQuestionTimingState,
  updateAdaptiveQuestionTiming,
} from './adaptiveQuestionTiming';
import { buildQuestionAnswerReview, type QuestionAnswerReview } from './learningFeedback';
import type { QuestionDeck } from './questionDeck';
import {
  computeSpeedScore,
  type PlayerAnswerRecord,
  TIMING_PRESETS,
  type TimingPresetId,
} from './timing';

export type FocusQuestionPhase = 'idle' | 'focus-reading' | 'focus-answering';

export interface FocusPromptState {
  readonly index: number;
  readonly question: QuestionItem;
  readonly options: readonly QuestionOption[];
  readonly readingMs: number;
  readonly answerWindowMs: number;
  readonly untimed: boolean;
  elapsedMs: number;
}

export interface FocusResolutionResult {
  readonly isCorrect: boolean;
  readonly isTimeout: boolean;
  readonly isFast: boolean;
  readonly speedScore: number;
  readonly review: QuestionAnswerReview;
}

/**
 * Shared protected-reading & adaptive-timing controller reused across all 12 events.
 */
export class FocusQuestionController {
  public phase: FocusQuestionPhase = 'idle';
  public active: FocusPromptState | null = null;
  public adaptiveTiming: AdaptiveQuestionTimingState = createAdaptiveQuestionTimingState();
  public readonly reviews: QuestionAnswerReview[] = [];
  private promptCount = 0;

  constructor(
    private readonly deck: QuestionDeck,
    private readonly presetId: TimingPresetId,
    private readonly adaptiveEnabled: boolean,
    private readonly fastThreshold = 0.50
  ) {}

  public openNextPrompt(): FocusPromptState {
    const drawn = this.deck.draw();
    const preset = TIMING_PRESETS[this.presetId];
    const baseReading =
      this.presetId === 'extended'
        ? Math.max(preset.readingMs, Math.min(4000, drawn.question.readingMs))
        : preset.readingMs;
    const baseWindow = preset.untimed
      ? preset.answerWindowMs
      : Math.max(baseReading + 6000, preset.answerWindowMs);
    const effectiveWindow =
      !preset.untimed && this.adaptiveEnabled
        ? adaptiveQuestionWindowMs(baseWindow, baseReading, this.adaptiveTiming)
        : baseWindow;

    this.promptCount++;
    this.active = {
      index: this.promptCount,
      question: drawn.question,
      options: drawn.options,
      readingMs: baseReading,
      answerWindowMs: effectiveWindow,
      untimed: preset.untimed,
      elapsedMs: 0,
    };
    this.phase = 'focus-reading';
    return this.active;
  }

  public step(dtSec: number): FocusResolutionResult | null {
    if (!this.active) return null;
    this.active.elapsedMs += dtSec * 1000;

    if (this.phase === 'focus-reading') {
      if (this.active.elapsedMs >= this.active.readingMs) {
        this.phase = 'focus-answering';
      }
      return null;
    }

    if (this.phase === 'focus-answering' && !this.active.untimed) {
      if (this.active.elapsedMs >= this.active.answerWindowMs) {
        return this.resolve(null);
      }
    }
    return null;
  }

  public submit(
    optionId: string
  ): { accepted: boolean; reason?: string; result?: FocusResolutionResult } {
    if (this.phase === 'focus-reading') {
      return { accepted: false, reason: 'reading-period-protected' };
    }
    if (this.phase !== 'focus-answering' || !this.active) {
      return { accepted: false, reason: 'no-active-question' };
    }
    if (!this.active.options.some((o) => o.id === optionId)) {
      return { accepted: false, reason: 'invalid-option' };
    }
    const record: PlayerAnswerRecord = {
      optionId,
      acceptedTimeMs: this.active.elapsedMs,
      isCorrect: optionId === this.active.question.correctOptionId,
      locked: true,
    };
    return { accepted: true, result: this.resolve(record) };
  }

  private resolve(answer: PlayerAnswerRecord | null): FocusResolutionResult {
    const q = this.active!;
    const speedScore = !answer
      ? 0
      : q.untimed
        ? answer.isCorrect
          ? 1
          : 0
        : computeSpeedScore(answer.acceptedTimeMs, q.readingMs, q.answerWindowMs);

    if (!q.untimed && this.adaptiveEnabled) {
      this.adaptiveTiming = updateAdaptiveQuestionTiming(
        this.adaptiveTiming,
        answer,
        q.readingMs,
        q.answerWindowMs
      );
    }

    const review = buildQuestionAnswerReview(q.question, answer, speedScore);
    this.reviews.push(review);
    this.active = null;
    this.phase = 'idle';

    const isCorrect = Boolean(answer?.isCorrect);
    const isFast = isCorrect && (q.untimed || speedScore >= this.fastThreshold);
    return {
      isCorrect,
      isTimeout: answer === null,
      isFast,
      speedScore,
      review,
    };
  }
}
