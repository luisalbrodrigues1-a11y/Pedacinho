/**
 * Relatórios em texto para o ChatGPT (professor): desempenho, dificuldades
 * e instruções do formato de importação.
 */
import { addDaysKey, dayKey, DAY, formatDuration, localDateKey } from './dates';
import { buildDayMap, maturity, retention, streaks, sumMs, weakVocabulary } from './stats';
import type { CardRecord, ReviewRecord, Settings, StudyRecord, TextRecord } from './types';

export interface ReportInput {
  cards: CardRecord[];
  reviews: ReviewRecord[];
  study: StudyRecord[];
  texts: TextRecord[];
  settings: Settings;
  now?: number;
}

const pct = (x: number | null) => (x === null ? '—' : `${Math.round(x * 100)}%`);

function oneLine(s: string) {
  return s.replace(/\s+/g, ' ').trim();
}

export function performanceReport({ cards, reviews, study, texts, settings, now = Date.now() }: ReportInput): string {
  const live = cards.filter((c) => !c.deletedAt);
  const byId = new Map(live.map((c) => [c.id, c]));
  const today = dayKey(now, settings.dayStartHour);
  const dayMap = buildDayMap(reviews, study, settings.dayStartHour);
  const m = maturity(live);
  const r7 = retention(reviews, now - 7 * DAY);
  const r30 = retention(reviews, now - 30 * DAY);
  const st = streaks(dayMap, today);
  const reviews7 = reviews.filter((r) => r.review >= now - 7 * DAY);
  const weak = weakVocabulary(live, reviews, settings, now, 25);
  const mature = live
    .filter((c) => c.state === 2 && c.srs.scheduled_days >= 21 && !c.suspended)
    .sort((a, b) => b.srs.stability - a.srs.stability);
  const learningNow = live.filter((c) => !c.suspended && (c.state === 1 || c.state === 3 || (c.state === 2 && c.srs.scheduled_days < 21)));
  const recentTexts = texts.filter((t) => !t.deletedAt).sort((a, b) => b.studiedAt.localeCompare(a.studiedAt)).slice(0, 5);

  const L: string[] = [];
  L.push(`# Mega English — relatório de desempenho`);
  L.push(`Aluno: ${settings.name} · Gerado em ${localDateKey(new Date(now))} · Nível estimado: B2 → C1 (leitura)`);
  L.push('');
  L.push('## Resumo');
  L.push(`- Expressões mineradas: ${m.total} (novas ${m.new}, aprendendo ${m.learning}, jovens ${m.young}, maduras ${m.mature}, suspensas ${m.suspended})`);
  L.push(`- Revisões nos últimos 7 dias: ${reviews7.length} · erros (Again): ${reviews7.filter((r) => r.rating === 1).length}`);
  L.push(`- Retenção real: 7 dias ${pct(r7.rate)} (n=${r7.n}) · 30 dias ${pct(r30.rate)} (n=${r30.n}) · meta FSRS ${Math.round(settings.desiredRetention * 100)}%`);
  L.push(`- Sequência atual: ${st.current} dia(s) · tempo de estudo (7 dias): ${formatDuration(sumMs(dayMap, addDaysKey(today, -6), today))}`);
  L.push('');

  L.push('## Vocabulário ainda não consolidado (prioridade para os próximos textos)');
  if (!weak.length) {
    L.push('_Ainda não há dados suficientes de revisão para apontar dificuldades._');
  } else {
    L.push('| Expressão | Sentença de origem | Lapsos | Erros (30d) | Retenção atual |');
    L.push('|---|---|---|---|---|');
    for (const w of weak) {
      L.push(
        `| ${w.card.target} | ${oneLine(w.card.sentence)} | ${w.lapses} | ${w.again30} | ${pct(w.retrievability)} |`,
      );
    }
  }
  L.push('');

  const errors = reviews
    .filter((r) => r.rating === 1 && r.review >= now - 14 * DAY && byId.has(r.cardId))
    .sort((a, b) => b.review - a.review);
  L.push('## Erros recentes (14 dias)');
  if (!errors.length) L.push('_Nenhum erro registrado no período._');
  const seen = new Set<string>();
  for (const e of errors) {
    if (seen.has(e.cardId)) continue;
    seen.add(e.cardId);
    const c = byId.get(e.cardId)!;
    L.push(`- **${c.target}** — "${oneLine(c.sentence)}" (${c.meaning || 'sem significado'}) · modo ${modeLabel(e.mode)}`);
    if (seen.size >= 15) break;
  }
  L.push('');

  L.push('## Em aprendizagem (bom reforçar em contexto)');
  L.push(learningNow.length ? learningNow.slice(0, 40).map((c) => c.target).join(', ') : '_Nenhuma._');
  L.push('');
  L.push('## Consolidadas (maduras — não precisam de reforço)');
  L.push(mature.length ? mature.slice(0, 60).map((c) => c.target).join(', ') : '_Nenhuma ainda._');
  L.push('');

  if (recentTexts.length) {
    L.push('## Textos estudados recentemente');
    for (const t of recentTexts) L.push(`- ${t.studiedAt} — ${t.title}${t.level ? ` (${t.level})` : ''}${t.theme ? ` · ${t.theme}` : ''}`);
    L.push('');
  }

  L.push('## Todas as expressões já mineradas (não repetir como novas)');
  L.push(live.map((c) => c.target).sort((a, b) => a.localeCompare(b)).join('; ') || '_Nenhuma._');
  L.push('');
  L.push('## Pedido ao professor');
  L.push(
    'Com base nos dados acima, prepare o próximo texto i+1 (nível B2/C1) reutilizando naturalmente as expressões ainda não consolidadas, ' +
      'sem explicá-las de antemão. Depois, sugira de 8 a 12 novas sentenças para mineração no formato JSON do Mega English ' +
      '(objeto com "cards", campos sentence, target, highlight, meaning, translation, nuance, examples, ipa, level, tags, source). ' +
      'Não inclua expressões que já aparecem na lista de mineradas.',
  );
  return L.join('\n');
}

function modeLabel(m: string) {
  return m === 'listening' ? 'listening' : m === 'cloze' ? 'cloze' : 'reconhecimento';
}

/** Relatório só de dificuldades (curto), para colar no início de uma aula. */
export function difficultyReport(input: ReportInput): string {
  const now = input.now ?? Date.now();
  const weak = weakVocabulary(input.cards.filter((c) => !c.deletedAt), input.reviews, input.settings, now, 30);
  const L = ['# Mega English — vocabulário que ainda não consolidei', ''];
  if (!weak.length) L.push('Ainda não há dificuldades registradas.');
  for (const w of weak) {
    L.push(`- ${w.card.target} — ${w.card.meaning || '?'} — exemplo: "${oneLine(w.card.sentence)}" (lapsos ${w.lapses}, erros 30d ${w.again30})`);
  }
  L.push('');
  L.push('Por favor, escreva um texto (B2/C1) que reutilize essas expressões em contextos novos e me faça perguntas de interpretação.');
  return L.join('\n');
}

/** Instruções completas do formato de importação, para colar no ChatGPT. */
export const IMPORT_FORMAT_PROMPT = `Você é meu professor de inglês. Quando preparar sentenças para eu minerar, devolva SOMENTE um bloco de código JSON neste formato, compatível com o meu aplicativo Mega English:

\`\`\`json
{
  "cards": [
    {
      "sentence": "His anger slowly gave way to sadness.",
      "target": "give way to",
      "highlight": "gave way to",
      "meaning": "dar lugar a, ser substituído por",
      "translation": "A raiva dele aos poucos deu lugar à tristeza.",
      "nuance": "Indica uma transição gradual em que uma coisa substitui outra. Comum com emoções e mudanças de estado.",
      "examples": ["The rain gave way to sunshine.", "Panic gave way to relief when the call came."],
      "ipa": "/ɡɪv weɪ tuː/",
      "level": "B2",
      "tags": ["phrasal-verb", "emotions"],
      "source": "Texto: The Lighthouse Keeper"
    }
  ],
  "texts": [
    {
      "title": "The Lighthouse Keeper",
      "content": "Texto completo em inglês...",
      "level": "C1",
      "theme": "literature",
      "studiedAt": "2026-12-08",
      "interpretation": "Minha interpretação (se eu já tiver escrito).",
      "corrections": "Suas correções sobre a minha interpretação.",
      "cards": []
    }
  ]
}
\`\`\`

Regras:
- "sentence" (obrigatório): a sentença original em inglês, natural e completa.
- "target" (obrigatório): a palavra/expressão-alvo na forma de dicionário (ex.: "give way to").
- "highlight" (recomendado quando a forma na frase é diferente): exatamente como aparece na sentença (ex.: "gave way to"). Usado no destaque e no exercício de lacuna.
- "meaning": significado da expressão NESTE contexto, em português.
- "translation": tradução natural da sentença inteira para o português.
- "nuance": explicação curta de nuances, registro, colocações e diferenças de sinônimos.
- "examples": 2 ou 3 exemplos adicionais curtos em inglês.
- "ipa": pronúncia em IPA da expressão (opcional).
- "level": A2, B1, B2, C1 ou C2.
- "tags": lista curta em minúsculas, com hífens (ex.: "phrasal-verb", "formal").
- "texts" é opcional. Cartões dentro de "texts[].cards" ficam ligados ao texto.
- Uma sentença por cartão; nada de sentenças artificiais ou exageradamente longas.`;
