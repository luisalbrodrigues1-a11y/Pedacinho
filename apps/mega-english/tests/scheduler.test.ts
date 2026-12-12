import { describe, expect, it } from 'vitest';
import { applyRating, newSrs, previewRatings, retrievability } from '../src/core/scheduler';
import { planDay, StudySession, adjustedNewLimit } from '../src/core/queue';
import { DEFAULT_SETTINGS, type CardRecord } from '../src/core/types';
import { DAY, MINUTE, dayEnd } from '../src/core/dates';

const S = { ...DEFAULT_SETTINGS };
let n = 0;
function card(over: Partial<CardRecord> = {}, now = Date.now()): CardRecord {
  const srs = newSrs(now);
  return {
    id: `c${++n}`, sentence: 's', target: 't', highlight: '', meaning: '', translation: '', nuance: '', examples: [], ipa: '',
    audioId: null, audioUrl: '', source: '', textId: null, level: '', tags: [], createdAt: now + n, updatedAt: now, suspended: 0,
    deletedAt: null, srs, due: srs.due, state: srs.state, ...over,
  };
}

describe('FSRS (ts-fsrs)', () => {
  const now = new Date('2026-12-08T12:00:00').getTime();
  it('cartão novo: intervalos crescentes Again < Hard < Good < Easy', () => {
    const p = previewRatings(newSrs(now), S, now);
    expect(p.map((x) => x.rating)).toEqual([1, 2, 3, 4]);
    for (let i = 1; i < 4; i++) expect(p[i].intervalMs).toBeGreaterThanOrEqual(p[i - 1].intervalMs);
    expect(p[0].intervalMs).toBeLessThan(10 * MINUTE); // Again: passo curto
    expect(p[3].intervalMs).toBeGreaterThanOrEqual(DAY); // Easy: já sai para dias
  });
  it('registra histórico completo e permite reconstruir o estado anterior', () => {
    const c = card({}, now);
    const { card: after, log } = applyRating(c, 3, S, { now, durationMs: 120_000, mode: 'cloze' });
    expect(log.state).toBe(0);
    expect(log.rating).toBe(3);
    expect(log.durationMs).toBe(60_000); // limitado
    expect(log.mode).toBe('cloze');
    expect(log.prevSrs).toEqual(c.srs);
    expect(after.srs.reps).toBe(1);
    expect(after.due).toBe(after.srs.due);
    expect(log.nextDue).toBe(after.srs.due);
  });
  it('lapso: Again em cartão de revisão incrementa lapses e entra em reaprendizagem', () => {
    let c = card({}, now);
    let t = now;
    c = applyRating(c, 4, S, { now: t }).card; // Easy → revisão
    expect(c.state).toBe(2);
    t = c.due + 1000;
    const r = applyRating(c, 1, S, { now: t });
    expect(r.card.srs.lapses).toBe(1);
    expect(r.card.state).toBe(3);
    expect(retrievability(r.card.srs, S, t)).not.toBeNull();
  });
  it('intervalos crescem com acertos sucessivos', () => {
    let c = card({}, now);
    let t = now;
    const intervals: number[] = [];
    for (let i = 0; i < 6; i++) {
      c = applyRating(c, 3, S, { now: t }).card;
      intervals.push(c.due - t);
      t = c.due;
    }
    const tail = intervals.slice(2);
    for (let i = 1; i < tail.length; i++) expect(tail[i]).toBeGreaterThan(tail[i - 1]);
  });
});

describe('plano diário', () => {
  const now = new Date('2026-12-08T12:00:00').getTime();
  it('limita novas à meta e descontas as já estudadas hoje', () => {
    const cards = Array.from({ length: 25 }, () => card({}, now - DAY));
    const plan = planDay(cards, [], S, now);
    expect(plan.newCards).toHaveLength(10);
    expect(plan.newInDeck).toBe(25);
    const fakeLogs = [0, 1, 2].map((i) => ({ cardId: cards[i].id, state: 0 })) as never[];
    expect(planDay(cards, fakeLogs, S, now).newCards).toHaveLength(7);
  });
  it('ignora suspensos e excluídos; inclui atrasados primeiro', () => {
    const mk = (dueOffset: number, over: Partial<CardRecord> = {}) => {
      const c = card({}, now);
      c.srs = { ...c.srs, state: 2, due: now + dueOffset, last_review: now - 10 * DAY, stability: 5, scheduled_days: 5 };
      c.state = 2;
      c.due = c.srs.due;
      return { ...c, ...over };
    };
    const a = mk(-5 * DAY);
    const b = mk(-1 * DAY);
    const c = mk(2 * 60 * MINUTE); // ainda hoje
    const d = mk(3 * DAY); // futuro
    const e = mk(-DAY, { suspended: 1 });
    const f = mk(-DAY, { deletedAt: now });
    const plan = planDay([c, b, a, d, e, f], [], S, now);
    expect(plan.reviews.map((x) => x.id)).toEqual([a.id, b.id, c.id]);
  });
  it('reduz novas com carga alta', () => {
    expect(adjustedNewLimit(S, 10).limit).toBe(10);
    expect(adjustedNewLimit(S, 61).limit).toBe(5);
    expect(adjustedNewLimit(S, 121).limit).toBe(0);
    expect(adjustedNewLimit({ ...S, adaptiveNew: false }, 500).limit).toBe(10);
  });
});

describe('sessão', () => {
  const now = new Date('2026-12-08T12:00:00').getTime();
  it('Again devolve o cartão à fila de aprendizagem na mesma sessão', () => {
    const cards = [card({}, now), card({}, now)];
    const plan = planDay(cards, [], S, now);
    const s = new StudySession(plan);
    let step = s.next(now);
    expect(step.type).toBe('card');
    const first = (step as { card: CardRecord }).card;
    const r = applyRating(first, 1, S, { now });
    s.answer(first, r.card);
    step = s.next(now);
    expect((step as { card: CardRecord }).card.id).not.toBe(first.id); // mostra outro antes
    const second = (step as { card: CardRecord }).card;
    s.answer(second, applyRating(second, 4, S, { now }).card);
    // Só resta o cartão em aprendizagem: aparece com antecedência (learn ahead).
    step = s.next(now);
    expect(step.type).toBe('card');
    expect((step as { card: CardRecord }).card.id).toBe(first.id);
    const again = (step as { card: CardRecord }).card;
    s.answer(again, applyRating(again, 4, S, { now: now + MINUTE }).card);
    expect(s.next(now).type).toBe('done');
    expect(s.answered).toBe(3);
  });
  it('intercala novas entre revisões', () => {
    const reviews = Array.from({ length: 6 }, () => {
      const c = card({}, now);
      c.srs = { ...c.srs, state: 2, due: now - DAY, last_review: now - 5 * DAY, stability: 4 };
      c.state = 2;
      c.due = c.srs.due;
      return c;
    });
    const news = [card({}, now), card({}, now)];
    const s = new StudySession({ reviews, newCards: news, dayEnd: dayEnd(now) });
    const kinds: string[] = [];
    for (;;) {
      const st = s.next(now);
      if (st.type !== 'card') break;
      kinds.push(st.kind);
      s.answer(st.card, { ...st.card, state: 2, due: now + 10 * DAY });
    }
    expect(kinds.filter((k) => k === 'new')).toHaveLength(2);
    expect(kinds[0]).toBe('review');
    expect(kinds.indexOf('new')).toBeLessThan(5);
  });
  it('espera quando só restam cartões de aprendizagem distantes', () => {
    const c = card({}, now);
    const learning = { ...c, state: 1, due: now + 60 * MINUTE, srs: { ...c.srs, state: 1, due: now + 60 * MINUTE } };
    const s = new StudySession({ reviews: [learning], newCards: [], dayEnd: dayEnd(now) });
    expect(s.next(now)).toEqual({ type: 'wait', until: now + 60 * MINUTE });
  });
});
