/**
 * Estatísticas calculadas exclusivamente a partir dos dados reais
 * (cartões, histórico de revisões e registros de estudo).
 */
import { addDaysKey, dayKey, DAY, keyToDate, localDateKey } from './dates';
import { retrievability } from './scheduler';
import type { CardRecord, ReviewRecord, Settings, StudyRecord } from './types';

export interface DayStat {
  day: string;
  reviews: number;
  newCards: number;
  again: number;
  /** Revisões de cartões em estado Review (base da retenção verdadeira). */
  matureReviews: number;
  maturePass: number;
  reviewMs: number;
  readingMs: number;
}

export function emptyDay(day: string): DayStat {
  return { day, reviews: 0, newCards: 0, again: 0, matureReviews: 0, maturePass: 0, reviewMs: 0, readingMs: 0 };
}

export function buildDayMap(reviews: ReviewRecord[], study: StudyRecord[], dayStartHour: number): Map<string, DayStat> {
  const m = new Map<string, DayStat>();
  const get = (k: string) => {
    let d = m.get(k);
    if (!d) m.set(k, (d = emptyDay(k)));
    return d;
  };
  for (const r of reviews) {
    const d = get(dayKey(r.review, dayStartHour));
    d.reviews++;
    if (r.state === 0) d.newCards++;
    if (r.rating === 1) d.again++;
    if (r.state === 2) {
      d.matureReviews++;
      if (r.rating > 1) d.maturePass++;
    }
    d.reviewMs += r.durationMs || 0;
  }
  for (const s of study) {
    if (s.kind === 'reading') get(s.day).readingMs += s.ms;
  }
  return m;
}

export function totalMs(d: DayStat | undefined) {
  return d ? d.reviewMs + d.readingMs : 0;
}

/** Dias consecutivos com estudo. Hoje ainda sem estudo não quebra a sequência. */
export function streaks(dayMap: Map<string, DayStat>, today: string): { current: number; longest: number; studiedToday: boolean } {
  const studied = (k: string) => {
    const d = dayMap.get(k);
    return Boolean(d && (d.reviews > 0 || d.readingMs >= 60_000));
  };
  const studiedToday = studied(today);
  let current = 0;
  let k = studiedToday ? today : addDaysKey(today, -1);
  while (studied(k)) {
    current++;
    k = addDaysKey(k, -1);
  }
  const days = [...dayMap.keys()].filter(studied).sort();
  let longest = 0;
  let run = 0;
  let prev: string | null = null;
  for (const d of days) {
    run = prev && addDaysKey(prev, 1) === d ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = d;
  }
  return { current, longest: Math.max(longest, current), studiedToday };
}

/** Retenção verdadeira: acertos (Hard/Good/Easy) em cartões que já estavam em revisão. */
export function retention(reviews: ReviewRecord[], since: number, until = Infinity): { rate: number | null; n: number } {
  let n = 0;
  let pass = 0;
  for (const r of reviews) {
    if (r.state !== 2 || r.review < since || r.review >= until) continue;
    n++;
    if (r.rating > 1) pass++;
  }
  return { rate: n ? pass / n : null, n };
}

export interface Maturity {
  new: number;
  learning: number;
  young: number;
  mature: number;
  suspended: number;
  total: number;
}

/** Jovem: intervalo < 21 dias; maduro: ≥ 21 dias (convenção do Anki). */
export function maturity(cards: CardRecord[]): Maturity {
  const m: Maturity = { new: 0, learning: 0, young: 0, mature: 0, suspended: 0, total: 0 };
  for (const c of cards) {
    if (c.deletedAt) continue;
    m.total++;
    if (c.suspended) m.suspended++;
    else if (c.state === 0) m.new++;
    else if (c.state === 1 || c.state === 3) m.learning++;
    else if (c.srs.scheduled_days >= 21) m.mature++;
    else m.young++;
  }
  return m;
}

/** Revisões previstas por dia (dia 0 inclui as atrasadas). */
export function forecast(cards: CardRecord[], settings: Settings, now: number, days = 30): { day: string; count: number }[] {
  const today = dayKey(now, settings.dayStartHour);
  const out = Array.from({ length: days }, (_, i) => ({ day: addDaysKey(today, i), count: 0 }));
  const idx = new Map(out.map((d, i) => [d.day, i]));
  for (const c of cards) {
    if (c.deletedAt || c.suspended || c.state === 0) continue;
    const k = dayKey(c.due, settings.dayStartHour);
    if (k < today) out[0].count++;
    else {
      const i = idx.get(k);
      if (i !== undefined) out[i].count++;
    }
  }
  return out;
}

export interface HeatCell {
  day: string;
  count: number;
  ms: number;
  future: boolean;
}

/** Calendário em semanas (colunas) × dias (linhas, domingo a sábado). */
export function heatmap(dayMap: Map<string, DayStat>, today: string, weeks = 18): HeatCell[][] {
  const t = keyToDate(today);
  const end = new Date(t);
  end.setDate(t.getDate() + (6 - t.getDay()));
  const start = new Date(end);
  start.setDate(end.getDate() - weeks * 7 + 1);
  const cols: HeatCell[][] = [];
  const d = new Date(start);
  for (let w = 0; w < weeks; w++) {
    const col: HeatCell[] = [];
    for (let i = 0; i < 7; i++) {
      const k = localDateKey(d);
      const s = dayMap.get(k);
      col.push({ day: k, count: s?.reviews ?? 0, ms: totalMs(s), future: k > today });
      d.setDate(d.getDate() + 1);
    }
    cols.push(col);
  }
  return cols;
}

export interface PeriodStat {
  key: string;
  label: string;
  start: string;
  reviews: number;
  newCards: number;
  again: number;
  retention: number | null;
  ms: number;
  mined: number;
}

/** Evolução semanal (segunda a domingo) ou mensal. */
export function periodSeries(
  dayMap: Map<string, DayStat>,
  cards: CardRecord[],
  today: string,
  period: 'week' | 'month',
  count: number,
  dayStartHour: number,
): PeriodStat[] {
  const startOf = (k: string) => {
    const d = keyToDate(k);
    if (period === 'month') return localDateKey(new Date(d.getFullYear(), d.getMonth(), 1));
    const dow = (d.getDay() + 6) % 7; // segunda = 0
    d.setDate(d.getDate() - dow);
    return localDateKey(d);
  };
  const buckets: PeriodStat[] = [];
  let cur = startOf(today);
  for (let i = 0; i < count; i++) {
    const d = keyToDate(cur);
    const label =
      period === 'month'
        ? d.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '')
        : `${d.getDate()}/${d.getMonth() + 1}`;
    buckets.unshift({ key: cur, label, start: cur, reviews: 0, newCards: 0, again: 0, retention: null, ms: 0, mined: 0 });
    const prev = keyToDate(cur);
    if (period === 'month') prev.setMonth(prev.getMonth() - 1);
    else prev.setDate(prev.getDate() - 7);
    cur = localDateKey(prev);
  }
  const byKey = new Map(buckets.map((b) => [b.key, b]));
  const pass = new Map<string, [number, number]>();
  for (const s of dayMap.values()) {
    const b = byKey.get(startOf(s.day));
    if (!b) continue;
    b.reviews += s.reviews;
    b.newCards += s.newCards;
    b.again += s.again;
    b.ms += s.reviewMs + s.readingMs;
    const p = pass.get(b.key) ?? [0, 0];
    p[0] += s.maturePass;
    p[1] += s.matureReviews;
    pass.set(b.key, p);
  }
  for (const c of cards) {
    if (c.deletedAt) continue;
    const b = byKey.get(startOf(dayKey(c.createdAt, dayStartHour)));
    if (b) b.mined++;
  }
  for (const b of buckets) {
    const p = pass.get(b.key);
    b.retention = p && p[1] ? p[0] / p[1] : null;
  }
  return buckets;
}

export interface WeakItem {
  card: CardRecord;
  score: number;
  lapses: number;
  again30: number;
  reviews: number;
  retrievability: number | null;
  difficulty: number;
  lastAgain: number | null;
}

/** Expressões com mais dificuldade: lapsos, erros recentes, dificuldade FSRS e retenção atual. */
export function weakVocabulary(
  cards: CardRecord[],
  reviews: ReviewRecord[],
  settings: Settings,
  now: number,
  limit = 20,
): WeakItem[] {
  const since = now - 30 * DAY;
  const per = new Map<string, { again30: number; hard30: number; reviews: number; lastAgain: number | null }>();
  for (const r of reviews) {
    let p = per.get(r.cardId);
    if (!p) per.set(r.cardId, (p = { again30: 0, hard30: 0, reviews: 0, lastAgain: null }));
    p.reviews++;
    if (r.rating === 1) p.lastAgain = Math.max(p.lastAgain ?? 0, r.review);
    if (r.review >= since) {
      if (r.rating === 1) p.again30++;
      if (r.rating === 2) p.hard30++;
    }
  }
  const items: WeakItem[] = [];
  for (const c of cards) {
    if (c.deletedAt || c.state === 0) continue;
    const p = per.get(c.id) ?? { again30: 0, hard30: 0, reviews: 0, lastAgain: null };
    const r = retrievability(c.srs, settings, now);
    const score =
      c.srs.lapses * 3 +
      p.again30 * 2 +
      p.hard30 * 0.5 +
      Math.max(0, c.srs.difficulty - 5) * 0.6 +
      (r !== null && r < 0.85 ? (0.85 - r) * 10 : 0);
    if (score < 1) continue;
    items.push({
      card: c,
      score,
      lapses: c.srs.lapses,
      again30: p.again30,
      reviews: p.reviews,
      retrievability: r,
      difficulty: c.srs.difficulty,
      lastAgain: p.lastAgain,
    });
  }
  return items.sort((a, b) => b.score - a.score).slice(0, limit);
}

export function recentErrors(reviews: ReviewRecord[], cardsById: Map<string, CardRecord>, limit = 30) {
  return reviews
    .filter((r) => r.rating === 1 && cardsById.get(r.cardId) && !cardsById.get(r.cardId)!.deletedAt)
    .sort((a, b) => b.review - a.review)
    .slice(0, limit)
    .map((r) => ({ review: r, card: cardsById.get(r.cardId)! }));
}

export function sumMs(dayMap: Map<string, DayStat>, fromKey: string, toKey: string) {
  let ms = 0;
  for (const d of dayMap.values()) if (d.day >= fromKey && d.day <= toKey) ms += d.reviewMs + d.readingMs;
  return ms;
}
