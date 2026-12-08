/**
 * Ferramentas MCP do Mega English. Reutilizam o núcleo do app (validação,
 * duplicatas, FSRS, estatísticas e relatórios) — a lógica é uma só.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { DAY, dayKey, formatInterval } from '../src/core/dates';
import { DuplicateIndex } from '../src/core/duplicates';
import { draftToCard, draftToText } from '../src/core/factory';
import { buildCard, buildText } from '../src/core/importers';
import { planDay } from '../src/core/queue';
import { difficultyReport, performanceReport } from '../src/core/report';
import { STATE_LABEL, retrievability } from '../src/core/scheduler';
import { buildDayMap, maturity, retention, streaks, weakVocabulary } from '../src/core/stats';
import { normalize } from '../src/core/text';
import { DEFAULT_SETTINGS, type CardRecord, type Settings } from '../src/core/types';
import type { Payload, Store } from './store';

const cardInput = z.object({
  sentence: z.string().describe('Sentença original em inglês.'),
  target: z.string().describe('Expressão-alvo na forma de dicionário, ex.: "give way to".'),
  highlight: z.string().optional().describe('Forma exata na sentença, ex.: "gave way to".'),
  meaning: z.string().describe('Significado da expressão neste contexto, em português.'),
  translation: z.string().optional().describe('Tradução natural da sentença.'),
  nuance: z.string().optional().describe('Nuances, registro, colocações.'),
  examples: z.array(z.string()).optional().describe('2–3 exemplos adicionais em inglês.'),
  ipa: z.string().optional(),
  level: z.enum(['A2', 'B1', 'B2', 'C1', 'C2']).optional(),
  tags: z.array(z.string()).optional(),
  source: z.string().optional(),
});

function text(t: string) {
  return { content: [{ type: 'text' as const, text: t }] };
}

function settingsOf(p: Payload): Settings {
  return { ...DEFAULT_SETTINGS, ...p.settings };
}

function cardSummary(c: CardRecord, s: Settings, now: number) {
  const r = retrievability(c.srs, s, now);
  return {
    id: c.id,
    target: c.target,
    sentence: c.sentence,
    meaning: c.meaning,
    state: c.suspended ? 'Suspenso' : STATE_LABEL[c.state],
    due: c.state === 0 ? null : new Date(c.due).toISOString(),
    lapses: c.srs.lapses,
    reps: c.srs.reps,
    retrievability: r === null ? null : Math.round(r * 100) / 100,
    tags: c.tags,
  };
}

/** Serializa escritas para evitar condições de corrida dentro do processo. */
let chain: Promise<unknown> = Promise.resolve();
function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const next = chain.then(fn, fn);
  chain = next.catch(() => {});
  return next;
}

export function createMcpServer(store: Store) {
  const server = new McpServer({ name: 'mega-english', version: '1.0.0' });

  server.registerTool(
    'add_cards',
    {
      title: 'Adicionar sentenças',
      description:
        'Adiciona sentenças mineradas ao Mega English do aluno. Valida os campos e ignora duplicatas exatas (mesma sentença). Os cartões entram como novos, sem histórico. Aparecem no app após a próxima sincronização.',
      inputSchema: { cards: z.array(cardInput).min(1).max(100), text_title: z.string().optional().describe('Título de um texto já salvo ao qual ligar os cartões.') },
      annotations: { destructiveHint: false, idempotentHint: false },
    },
    async ({ cards, text_title }) =>
      exclusive(async () => {
        const p = await store.load();
        const live = p.cards.filter((c) => !c.deletedAt);
        const idx = new DuplicateIndex(live);
        const linked = text_title ? p.texts.find((t) => !t.deletedAt && normalize(t.title) === normalize(text_title)) : undefined;
        const added: CardRecord[] = [];
        const skipped: string[] = [];
        const warnings: string[] = [];
        const now = Date.now();
        cards.forEach((raw, i) => {
          const pc = buildCard(raw as Record<string, unknown>, `cartão ${i + 1}`);
          if (pc.errors.length) return skipped.push(`${raw.target || raw.sentence}: ${pc.errors.join(' ')}`);
          const dup = idx.find(pc.draft)[0];
          if (dup && (dup.kind === 'exact' || dup.kind === 'sentence')) return skipped.push(`${pc.draft.target}: duplicata de “${dup.item.sentence}”`);
          if (dup) warnings.push(`${pc.draft.target}: ${dup.kind === 'target' ? 'expressão já minerada em outra sentença' : 'sentença parecida já existe'}`);
          warnings.push(...pc.warnings.map((w) => `${pc.draft.target}: ${w}`));
          const card = draftToCard({ ...pc.draft, textId: linked?.id ?? null }, now, added.length);
          added.push(card);
          idx.add(card);
        });
        if (added.length) {
          p.cards.push(...added);
          await store.save(p);
        }
        return text(
          [
            `Adicionados: ${added.length}.`,
            added.length ? `→ ${added.map((c) => c.target).join(', ')}` : '',
            skipped.length ? `Ignorados (${skipped.length}):\n- ${skipped.join('\n- ')}` : '',
            warnings.length ? `Avisos:\n- ${warnings.join('\n- ')}` : '',
            linked ? `Ligados ao texto “${linked.title}”.` : text_title ? `Texto “${text_title}” não encontrado; cartões salvos sem vínculo.` : '',
          ]
            .filter(Boolean)
            .join('\n'),
        );
      }),
  );

  server.registerTool(
    'add_text',
    {
      title: 'Salvar texto estudado',
      description: 'Salva um texto na biblioteca do aluno, com interpretação, correções e (opcionalmente) as sentenças mineradas dele.',
      inputSchema: {
        title: z.string(),
        content: z.string().describe('Texto completo em inglês.'),
        level: z.enum(['A2', 'B1', 'B2', 'C1', 'C2']).optional(),
        theme: z.string().optional(),
        studied_at: z.string().optional().describe('YYYY-MM-DD'),
        interpretation: z.string().optional(),
        corrections: z.string().optional(),
        cards: z.array(cardInput).max(100).optional(),
      },
    },
    async (a) =>
      exclusive(async () => {
        const p = await store.load();
        const pt = buildText({ title: a.title, content: a.content, level: a.level, theme: a.theme, studiedAt: a.studied_at, interpretation: a.interpretation, corrections: a.corrections }, 'texto');
        if (pt.errors.length) return text(`Texto inválido: ${pt.errors.join(' ')}`);
        const t = draftToText(pt.draft);
        p.texts.push(t);
        const idx = new DuplicateIndex(p.cards.filter((c) => !c.deletedAt));
        const added: string[] = [];
        const now = Date.now();
        for (const raw of a.cards ?? []) {
          const pc = buildCard({ source: t.title, level: t.level, ...raw } as Record<string, unknown>, 'cartão');
          const dup = idx.find(pc.draft)[0];
          if (pc.errors.length || (dup && (dup.kind === 'exact' || dup.kind === 'sentence'))) continue;
          const c = draftToCard({ ...pc.draft, textId: t.id }, now, added.length);
          p.cards.push(c);
          idx.add(c);
          added.push(c.target);
        }
        await store.save(p);
        return text(`Texto “${t.title}” salvo.${added.length ? ` ${added.length} sentença(s) minerada(s): ${added.join(', ')}.` : ''}`);
      }),
  );

  server.registerTool(
    'search_vocabulary',
    {
      title: 'Buscar vocabulário',
      description: 'Procura expressões já mineradas (sentença, expressão, significado ou tag). Use antes de sugerir novas, para não repetir.',
      inputSchema: { query: z.string(), limit: z.number().int().min(1).max(100).optional() },
      annotations: { readOnlyHint: true },
    },
    async ({ query, limit }) => {
      const p = await store.load();
      const s = settingsOf(p);
      const q = normalize(query);
      const now = Date.now();
      const hits = p.cards
        .filter((c) => !c.deletedAt)
        .filter((c) => normalize([c.sentence, c.target, c.meaning, c.translation, c.tags.join(' ')].join(' ')).includes(q))
        .slice(0, limit ?? 20)
        .map((c) => cardSummary(c, s, now));
      return text(hits.length ? JSON.stringify(hits, null, 2) : `Nada encontrado para “${query}”.`);
    },
  );

  server.registerTool(
    'get_due_cards',
    {
      title: 'Revisões pendentes',
      description: 'Lista os cartões vencidos hoje e as novas liberadas, segundo o último estado sincronizado do app.',
      inputSchema: { limit: z.number().int().min(1).max(200).optional() },
      annotations: { readOnlyHint: true },
    },
    async ({ limit }) => {
      const p = await store.load();
      const s = settingsOf(p);
      const now = Date.now();
      const todayReviews = p.reviews.filter((r) => dayKey(r.review, s.dayStartHour) === dayKey(now, s.dayStartHour));
      const plan = planDay(p.cards, todayReviews, s, now);
      const n = limit ?? 50;
      return text(
        JSON.stringify(
          {
            synced_at: p.exportedAt,
            due_total: plan.dueTotal,
            new_available: plan.newCards.length,
            note: plan.adjustment,
            due: plan.reviews.slice(0, n).map((c) => ({ ...cardSummary(c, s, now), overdue: c.due < now ? formatInterval(now - c.due) : null })),
            new: plan.newCards.slice(0, n).map((c) => cardSummary(c, s, now)),
          },
          null,
          2,
        ),
      );
    },
  );

  server.registerTool(
    'get_review_history',
    {
      title: 'Histórico de revisões',
      description: 'Histórico de respostas (Again/Hard/Good/Easy) dos últimos dias, opcionalmente filtrado por expressão.',
      inputSchema: { days: z.number().int().min(1).max(365).optional(), target: z.string().optional(), limit: z.number().int().min(1).max(500).optional() },
      annotations: { readOnlyHint: true },
    },
    async ({ days, target, limit }) => {
      const p = await store.load();
      const since = Date.now() - (days ?? 14) * DAY;
      const byId = new Map(p.cards.map((c) => [c.id, c]));
      const nt = target ? normalize(target) : '';
      const label = ['', 'Again', 'Hard', 'Good', 'Easy'];
      const rows = p.reviews
        .filter((r) => r.review >= since && byId.has(r.cardId))
        .filter((r) => !nt || normalize(byId.get(r.cardId)!.target).includes(nt))
        .sort((a, b) => b.review - a.review)
        .slice(0, limit ?? 100)
        .map((r) => ({
          date: new Date(r.review).toISOString(),
          target: byId.get(r.cardId)!.target,
          rating: label[r.rating],
          mode: r.mode,
          state_before: STATE_LABEL[r.state],
          next_interval: formatInterval(r.nextDue - r.review),
          seconds: Math.round(r.durationMs / 1000),
        }));
      return text(rows.length ? JSON.stringify(rows, null, 2) : 'Nenhuma revisão no período.');
    },
  );

  server.registerTool(
    'get_learning_statistics',
    {
      title: 'Estatísticas de aprendizado',
      description: 'Relatório completo de desempenho (retenção, maturidade, sequência, vocabulário fraco, erros recentes), pronto para planejar a próxima aula.',
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => {
      const p = await store.load();
      const s = settingsOf(p);
      const now = Date.now();
      const live = p.cards.filter((c) => !c.deletedAt);
      const dayMap = buildDayMap(p.reviews, p.study, s.dayStartHour);
      const summary = {
        synced_at: p.exportedAt,
        cards: maturity(live),
        retention_30d: retention(p.reviews, now - 30 * DAY),
        streak: streaks(dayMap, dayKey(now, s.dayStartHour)),
        reviews_total: p.reviews.length,
        texts: p.texts.filter((t) => !t.deletedAt).length,
      };
      return text(`${JSON.stringify(summary, null, 2)}\n\n${performanceReport({ cards: p.cards, reviews: p.reviews, study: p.study, texts: p.texts, settings: s, now })}`);
    },
  );

  server.registerTool(
    'get_weak_vocabulary',
    {
      title: 'Vocabulário fraco',
      description: 'Expressões que o aluno ainda não consolidou (lapsos, erros recentes, baixa retenção). Use para escrever o próximo texto i+1.',
      inputSchema: { limit: z.number().int().min(1).max(100).optional() },
      annotations: { readOnlyHint: true },
    },
    async ({ limit }) => {
      const p = await store.load();
      const s = settingsOf(p);
      const now = Date.now();
      const weak = weakVocabulary(p.cards.filter((c) => !c.deletedAt), p.reviews, s, now, limit ?? 25);
      if (!weak.length) return text(difficultyReport({ cards: p.cards, reviews: p.reviews, study: p.study, texts: p.texts, settings: s, now }));
      return text(
        JSON.stringify(
          weak.map((w) => ({ target: w.card.target, meaning: w.card.meaning, sentence: w.card.sentence, lapses: w.lapses, errors_30d: w.again30, retrievability: w.retrievability === null ? null : Math.round(w.retrievability * 100) / 100 })),
          null,
          2,
        ),
      );
    },
  );

  return server;
}
