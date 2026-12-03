import type { QuestionItem } from '../content/question-schema';
import type { PlayerAnswerRecord } from './timing';

export interface StudentAnswerFeedback {
  readonly status: 'correct' | 'incorrect' | 'unanswered';
  readonly selectedOptionId: string | null;
  readonly selectedOptionText: string | null;
  readonly reason: string;
}

export interface QuestionAnswerReview {
  readonly questionId: string;
  readonly week: number;
  readonly topic: string;
  readonly questionStem: string;
  readonly correctOptionId: string;
  readonly correctOptionText: string;
  readonly explanation: string;
  readonly sourceRef: string;
  readonly answer: StudentAnswerFeedback;
  readonly responseTimeMs: number | null;
  readonly speedScore: number;
}

export function buildStudentAnswerFeedback(
  q: QuestionItem,
  answer: PlayerAnswerRecord | null
): StudentAnswerFeedback {
  const selected = answer ? q.options.find((o) => o.id === answer.optionId) : undefined;
  const status = !answer ? 'unanswered' : answer.isCorrect ? 'correct' : 'incorrect';
  return {
    status,
    selectedOptionId: selected?.id ?? null,
    selectedOptionText: selected?.text ?? null,
    reason:
      status === 'incorrect' && answer
        ? q.optionFeedback?.[answer.optionId] ?? q.explanation
        : q.explanation,
  };
}

export function buildQuestionAnswerReview(
  q: QuestionItem,
  answer: PlayerAnswerRecord | null,
  speedScore: number
): QuestionAnswerReview {
  return {
    questionId: q.id,
    week: q.week,
    topic: q.topic,
    questionStem: q.stem,
    correctOptionId: q.correctOptionId,
    correctOptionText: q.options.find((o) => o.id === q.correctOptionId)?.text ?? '',
    explanation: q.explanation,
    sourceRef: q.sourceRef,
    answer: buildStudentAnswerFeedback(q, answer),
    responseTimeMs: answer ? Math.round(answer.acceptedTimeMs) : null,
    speedScore,
  };
}
