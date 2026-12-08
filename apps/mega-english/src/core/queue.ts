/**
 * Planejamento diário e fila da sessão de estudo.
 *
 * - Revisões vencidas (incluindo atrasadas) vêm antes, na ordem escolhida.
 * - Novas são limitadas pela meta diária e reduzidas quando a carga está alta.
 * - Cartões em aprendizagem (passos curtos) voltam na mesma sessão quando vencem.
 */
import { dayEnd, dayKey, MINUTE } from './dates';
import { retrievability } from './scheduler';
import type { CardRecord, ReviewRecord, Settings } from './types';

export function isActive(c: CardRecord): boolean {
  return !c.deletedAt && !c.suspended;
}

export interface DailyPlan {
  /** Cartões em revisão/aprendizagem vencidos até o fim do dia de estudo. */
  reviews: CardRecord[];
  /** Novos cartões liberados para hoje. */
  newCards: CardRecord[];
  /** Total de revisões vencidas (antes do teto diário). */
  dueTotal: number;
  /** Quantas revisões ficaram de fora pelo teto diário. */
  cappedOut: number;
  newGoal: number;
  /** Meta de novas após o ajuste por carga. */
  newLimit: number;
  newDoneToday: number;
  reviewsDoneToday: number;
  /** Novas remanescentes no baralho (independente da meta). */
  newInDeck: number;
  /** Explicação do ajuste automático, quando houver. */
  adjustment: string | null;
  dayEnd: number;
}

export function adjustedNewLimit(settings: Settings, dueCount: number): { limit: number; note: string | null } {
  const goal = Math.max(0, Math.round(settings.newPerDay));
  if (!settings.adaptiveNew || goal === 0) return { limit: goal, note: null };
  const t = Math.max(1, settings.loadThreshold);
  if (dueCount > t * 2) {
    return { limit: 0, note: `Novas pausadas: ${dueCount} revisões pendentes (limite ${t * 2}).` };
  }
  if (dueCount > t) {
    const half = Math.floor(goal / 2);
    return { limit: half, note: `Novas reduzidas para ${half}: ${dueCount} revisões pendentes.` };
  }
  return { limit: goal, note: null };
}

export function planDay(
  cards: CardRecord[],
  reviewsToday: ReviewRecord[],
  settings: Settings,
  now = Date.now(),
): DailyPlan {
  const end = dayEnd(now, settings.dayStartHour);
  const active = cards.filter(isActive);
  const learning = active.filter((c) => (c.state === 1 || c.state === 3) && c.due < end);
  let reviews = active.filter((c) => c.state === 2 && c.due < end);
  const dueTotal = learning.length + reviews.length;

  reviews = sortReviews(reviews, settings, now);
  const reviewsDoneToday = reviewsToday.filter((r) => r.state === 2).length;
  const room = Math.max(0, settings.maxReviewsPerDay - reviewsDoneToday);
  const cappedOut = Math.max(0, reviews.length - room);
  reviews = reviews.slice(0, room);

  const newDoneToday = new Set(reviewsToday.filter((r) => r.state === 0).map((r) => r.cardId)).size;
  const { limit, note } = adjustedNewLimit(settings, dueTotal);
  const newPool = active.filter((c) => c.state === 0).sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  const newCards = newPool.slice(0, Math.max(0, limit - newDoneToday));

  learning.sort((a, b) => a.due - b.due);
  return {
    reviews: [...learning, ...reviews],
    newCards,
    dueTotal,
    cappedOut,
    newGoal: settings.newPerDay,
    newLimit: limit,
    newDoneToday,
    reviewsDoneToday,
    newInDeck: newPool.length,
    adjustment: note,
    dayEnd: end,
  };
}

export function sortReviews(list: CardRecord[], settings: Settings, now: number): CardRecord[] {
  const arr = [...list];
  if (settings.reviewOrder === 'random') {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }
  if (settings.reviewOrder === 'retrievability') {
    const r = new Map(arr.map((c) => [c.id, retrievability(c.srs, settings, now) ?? 1]));
    return arr.sort((a, b) => (r.get(a.id)! - r.get(b.id)!) || a.due - b.due);
  }
  // 'due': as mais atrasadas primeiro.
  return arr.sort((a, b) => a.due - b.due);
}

export type NextStep =
  | { type: 'card'; card: CardRecord; kind: 'learning' | 'review' | 'new' }
  | { type: 'wait'; until: number }
  | { type: 'done' };

/**
 * Fila de uma sessão. Mantida em memória durante a sessão; o estado
 * persistente fica nos cartões e no histórico de revisões.
 */
export class StudySession {
  private learning: CardRecord[] = [];
  private reviews: CardRecord[] = [];
  private news: CardRecord[] = [];
  private sinceNew = 0;
  readonly learnAheadMs: number;
  readonly dayEnd: number;
  answered = 0;

  constructor(plan: Pick<DailyPlan, 'reviews' | 'newCards' | 'dayEnd'>, opts: { learnAheadMs?: number } = {}) {
    this.learnAheadMs = opts.learnAheadMs ?? 20 * MINUTE;
    this.dayEnd = plan.dayEnd;
    for (const c of plan.reviews) {
      if (c.state === 1 || c.state === 3) this.learning.push(c);
      else this.reviews.push(c);
    }
    this.news = [...plan.newCards];
  }

  counts() {
    return { learning: this.learning.length, review: this.reviews.length, new: this.news.length };
  }

  get total() {
    return this.learning.length + this.reviews.length + this.news.length;
  }

  next(now = Date.now()): NextStep {
    const dueLearning = this.learning.filter((c) => c.due <= now).sort((a, b) => a.due - b.due);
    if (dueLearning.length) return { type: 'card', card: dueLearning[0], kind: 'learning' };

    const ratio = this.news.length ? Math.max(1, Math.floor(this.reviews.length / this.news.length)) : Infinity;
    if (this.news.length && (this.sinceNew >= ratio || !this.reviews.length)) {
      return { type: 'card', card: this.news[0], kind: 'new' };
    }
    if (this.reviews.length) return { type: 'card', card: this.reviews[0], kind: 'review' };

    if (this.learning.length) {
      const soonest = [...this.learning].sort((a, b) => a.due - b.due)[0];
      if (soonest.due <= now + this.learnAheadMs) return { type: 'card', card: soonest, kind: 'learning' };
      return { type: 'wait', until: soonest.due };
    }
    return { type: 'done' };
  }

  /** Próximo cartão em aprendizagem, ignorando o tempo de espera ("revisar agora"). */
  soonestLearning(): CardRecord | null {
    return [...this.learning].sort((a, b) => a.due - b.due)[0] ?? null;
  }

  /** Registra a resposta: remove o cartão das filas e reinsere se ainda estiver aprendendo hoje. */
  answer(before: CardRecord, after: CardRecord) {
    const wasNew = this.news.some((c) => c.id === before.id);
    const wasReview = this.reviews.some((c) => c.id === before.id);
    this.remove(before.id);
    if (wasNew) this.sinceNew = 0;
    else if (wasReview) this.sinceNew++;
    if ((after.state === 1 || after.state === 3) && after.due < this.dayEnd) this.learning.push(after);
    this.answered++;
  }

  /** Desfaz a última resposta, devolvendo o cartão (no estado anterior) à frente da fila. */
  restore(card: CardRecord) {
    this.remove(card.id);
    if (card.state === 0) this.news.unshift(card);
    else if (card.state === 2) this.reviews.unshift(card);
    else this.learning.unshift({ ...card, due: Math.min(card.due, Date.now()) });
    this.answered = Math.max(0, this.answered - 1);
  }

  /** Remove um cartão da sessão (ex.: suspenso ou excluído durante a revisão). */
  remove(id: string) {
    this.learning = this.learning.filter((c) => c.id !== id);
    this.reviews = this.reviews.filter((c) => c.id !== id);
    this.news = this.news.filter((c) => c.id !== id);
  }

  /** Substitui os dados de um cartão (após edição durante a sessão). */
  replace(card: CardRecord) {
    const swap = (arr: CardRecord[]) => arr.map((c) => (c.id === card.id ? { ...card, srs: c.srs, due: c.due, state: c.state } : c));
    this.learning = swap(this.learning);
    this.reviews = swap(this.reviews);
    this.news = swap(this.news);
  }
}

export function todayKey(settings: Settings, now = Date.now()) {
  return dayKey(now, settings.dayStartHour);
}
