import {
  type QuestionItem,
  type QuestionOption,
  type QuestionPack,
  shuffleQuestionOptions,
} from '../content/question-schema';

export interface ActiveQuestionPrompt {
  readonly question: QuestionItem;
  readonly options: readonly QuestionOption[];
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const cycleKey = (packId: string, version: number) =>
  `podiumiq.question-cycle.${packId}.v${version}`;

export function readQuestionCycle(packId: string, version: number, storage?: StorageLike): string[] {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    if (!store) return [];
    const raw = store.getItem(cycleKey(packId, version));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function saveQuestionCycle(
  packId: string,
  version: number,
  ids: readonly string[],
  storage?: StorageLike
): void {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    if (!store) return;
    store.setItem(cycleKey(packId, version), JSON.stringify(ids));
  } catch {
    // Play stays functional if storage is disabled.
  }
}

function shuffleInPlace<T>(items: T[], rng: () => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = items[i];
    items[i] = items[j];
    items[j] = tmp;
  }
  return items;
}

/**
 * Draws approved questions from a pack without immediate repeats across rounds.
 */
export class QuestionDeck {
  private readonly approved: readonly QuestionItem[];
  private queue: QuestionItem[] = [];
  private seenIds: Set<string>;

  constructor(
    private readonly pack: QuestionPack,
    private readonly rng: () => number = Math.random,
    private readonly storage?: StorageLike
  ) {
    this.approved = pack.questions.filter((q) => q.status === 'approved');
    const validIds = new Set(this.approved.map((q) => q.id));
    const persisted = readQuestionCycle(pack.packId, pack.packVersion, storage).filter((id) =>
      validIds.has(id)
    );
    this.seenIds = new Set(persisted);
    this.refillQueue();
  }

  private refillQueue(): void {
    let remaining = this.approved.filter((q) => !this.seenIds.has(q.id));
    if (remaining.length === 0) {
      this.seenIds.clear();
      remaining = [...this.approved];
    }
    this.queue = shuffleInPlace([...remaining], this.rng);
  }

  public draw(): ActiveQuestionPrompt {
    if (this.queue.length === 0) {
      this.refillQueue();
    }
    const question = this.queue.shift()!;
    this.seenIds.add(question.id);
    saveQuestionCycle(this.pack.packId, this.pack.packVersion, [...this.seenIds], this.storage);
    return {
      question,
      options: shuffleQuestionOptions(question, this.rng),
    };
  }
}
