/**
 * Camada fina sobre o ts-fsrs (implementação mantida do FSRS).
 * Não reimplementamos o algoritmo: apenas convertemos entre o formato
 * persistido (datas em epoch ms) e o formato da biblioteca.
 */
import {
  createEmptyCard,
  fsrs,
  generatorParameters,
  Rating,
  type Card,
  type FSRS,
  type Grade,
} from 'ts-fsrs';
import type { CardRecord, RatingValue, ReviewMode, ReviewRecord, Settings, SrsState } from './types';
import { uid } from './ids';

export const RATINGS: { value: RatingValue; label: string; pt: string; key: string }[] = [
  { value: 1, label: 'Again', pt: 'Errei', key: '1' },
  { value: 2, label: 'Hard', pt: 'Difícil', key: '2' },
  { value: 3, label: 'Good', pt: 'Bom', key: '3' },
  { value: 4, label: 'Easy', pt: 'Fácil', key: '4' },
];

export const STATE_LABEL: Record<number, string> = {
  0: 'Novo',
  1: 'Aprendendo',
  2: 'Revisão',
  3: 'Reaprendendo',
};

const cache = new Map<string, FSRS>();

export function getScheduler(settings: Pick<Settings, 'desiredRetention' | 'maximumInterval'>): FSRS {
  const key = `${settings.desiredRetention}|${settings.maximumInterval}`;
  let f = cache.get(key);
  if (!f) {
    f = fsrs(
      generatorParameters({
        request_retention: clamp(settings.desiredRetention, 0.7, 0.99),
        maximum_interval: Math.max(30, Math.round(settings.maximumInterval)),
        enable_fuzz: true,
        enable_short_term: true,
      }),
    );
    cache.set(key, f);
  }
  return f;
}

function clamp(n: number, a: number, b: number) {
  return Math.min(b, Math.max(a, n));
}

export function newSrs(now = Date.now()): SrsState {
  return fromFsrs(createEmptyCard(new Date(now)));
}

export function toFsrs(s: SrsState): Card {
  return {
    due: new Date(s.due),
    stability: s.stability,
    difficulty: s.difficulty,
    elapsed_days: s.elapsed_days,
    scheduled_days: s.scheduled_days,
    learning_steps: s.learning_steps ?? 0,
    reps: s.reps,
    lapses: s.lapses,
    state: s.state,
    last_review: s.last_review ? new Date(s.last_review) : undefined,
  };
}

export function fromFsrs(c: Card): SrsState {
  return {
    due: c.due.getTime(),
    stability: c.stability,
    difficulty: c.difficulty,
    elapsed_days: c.elapsed_days,
    scheduled_days: c.scheduled_days,
    learning_steps: c.learning_steps ?? 0,
    reps: c.reps,
    lapses: c.lapses,
    state: c.state,
    last_review: c.last_review ? c.last_review.getTime() : null,
  };
}

export interface RatingPreview {
  rating: RatingValue;
  due: number;
  intervalMs: number;
}

/** Calcula, sem gravar, quando o cartão voltaria para cada resposta. */
export function previewRatings(srs: SrsState, settings: Settings, now = Date.now()): RatingPreview[] {
  const f = getScheduler(settings);
  const rec = f.repeat(toFsrs(srs), new Date(now));
  return ([Rating.Again, Rating.Hard, Rating.Good, Rating.Easy] as Grade[]).map((g) => {
    const due = rec[g].card.due.getTime();
    return { rating: g as RatingValue, due, intervalMs: Math.max(0, due - now) };
  });
}

export interface ReviewResult {
  card: CardRecord;
  log: ReviewRecord;
}

/** Aplica uma resposta e devolve o cartão atualizado + o registro completo da revisão. */
export function applyRating(
  card: CardRecord,
  rating: RatingValue,
  settings: Settings,
  opts: { now?: number; durationMs?: number; mode?: ReviewMode } = {},
): ReviewResult {
  const now = opts.now ?? Date.now();
  const f = getScheduler(settings);
  const { card: next, log } = f.next(toFsrs(card.srs), new Date(now), rating as Grade);
  const srs = fromFsrs(next);
  const updated: CardRecord = { ...card, srs, due: srs.due, state: srs.state, updatedAt: now };
  const record: ReviewRecord = {
    id: uid(),
    cardId: card.id,
    rating,
    state: log.state,
    due: log.due.getTime(),
    stability: log.stability,
    difficulty: log.difficulty,
    elapsed_days: log.elapsed_days,
    last_elapsed_days: log.last_elapsed_days,
    scheduled_days: log.scheduled_days,
    learning_steps: log.learning_steps,
    review: now,
    durationMs: Math.min(60_000, Math.max(0, Math.round(opts.durationMs ?? 0))),
    mode: opts.mode ?? 'recognition',
    nextDue: srs.due,
    nextState: srs.state,
    nextStability: srs.stability,
    nextDifficulty: srs.difficulty,
    nextScheduledDays: srs.scheduled_days,
    prevSrs: card.srs,
  };
  return { card: updated, log: record };
}

/** Probabilidade atual de lembrar (0..1). Cartões novos devolvem null. */
export function retrievability(srs: SrsState, settings: Settings, now = Date.now()): number | null {
  if (srs.state === 0 || !srs.last_review) return null;
  return getScheduler(settings).get_retrievability(toFsrs(srs), new Date(now), false);
}

/** "Esquece" o cartão: volta a ser novo (mantendo o histórico de revisões). */
export function resetSrs(now = Date.now()): SrsState {
  return newSrs(now);
}
