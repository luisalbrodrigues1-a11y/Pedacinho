/**
 * Importação em lote: JSON, CSV/TSV e texto estruturado.
 * Tudo é validado e normalizado para CardDraft/TextDraft antes de tocar no banco.
 */
import Papa from 'papaparse';
import { isValidDateKey } from './dates';
import { LEVELS, type CardDraft, type Level, type TextDraft } from './types';
import { locateTarget } from './text';

export type ImportFormat = 'json' | 'csv' | 'text' | 'lines';

export interface ParsedCard {
  draft: CardDraft;
  errors: string[];
  warnings: string[];
  /** Posição de origem (linha, item ou bloco), para mensagens. */
  ref: string;
  /** Índice do texto (em `texts`) ao qual o cartão pertence, se veio aninhado. */
  textIndex?: number;
}

export interface ParsedText {
  draft: TextDraft;
  errors: string[];
  warnings: string[];
  ref: string;
}

export interface ParseResult {
  format: ImportFormat | null;
  cards: ParsedCard[];
  texts: ParsedText[];
  /** Erro que impede a leitura do conteúdo como um todo. */
  fatal?: string;
}

const CARD_ALIASES: Record<string, keyof CardDraft> = {};
const TEXT_ALIASES: Record<string, keyof TextDraft> = {};

function alias<T>(map: Record<string, T>, field: T, names: string[]) {
  for (const n of names) map[headerKey(n)] = field;
}

alias(CARD_ALIASES, 'sentence', ['sentence', 'sentenca', 'sentença', 'frase', 'english', 'en', 'original', 'sentence_en', 'front']);
alias(CARD_ALIASES, 'target', ['target', 'expression', 'expressao', 'expressão', 'expressao-alvo', 'expressão-alvo', 'word', 'palavra', 'alvo', 'term', 'termo', 'vocabulary', 'vocab']);
alias(CARD_ALIASES, 'highlight', ['highlight', 'form', 'forma', 'cloze', 'inflected', 'surface']);
alias(CARD_ALIASES, 'meaning', ['meaning', 'significado', 'definicao', 'definição', 'definition', 'pt', 'sentido', 'back']);
alias(CARD_ALIASES, 'translation', ['translation', 'traducao', 'tradução', 'sentence_pt', 'traducao natural', 'tradução natural']);
alias(CARD_ALIASES, 'nuance', ['nuance', 'nuances', 'explanation', 'explicacao', 'explicação', 'notes', 'notas', 'note', 'nota', 'usage', 'uso']);
alias(CARD_ALIASES, 'examples', ['examples', 'exemplos', 'example', 'exemplo', 'more examples']);
alias(CARD_ALIASES, 'ipa', ['ipa', 'pronunciation', 'pronuncia', 'pronúncia', 'phonetic']);
alias(CARD_ALIASES, 'audioUrl', ['audio', 'audiourl', 'audio_url', 'audio url']);
alias(CARD_ALIASES, 'source', ['source', 'fonte', 'origem', 'reference']);
alias(CARD_ALIASES, 'level', ['level', 'nivel', 'nível', 'difficulty', 'dificuldade', 'cefr']);
alias(CARD_ALIASES, 'tags', ['tags', 'tag', 'etiquetas', 'labels']);

alias(TEXT_ALIASES, 'title', ['title', 'titulo', 'título']);
alias(TEXT_ALIASES, 'content', ['content', 'conteudo', 'conteúdo', 'text', 'texto', 'body']);
alias(TEXT_ALIASES, 'level', ['level', 'nivel', 'nível', 'difficulty', 'dificuldade', 'cefr']);
alias(TEXT_ALIASES, 'theme', ['theme', 'tema', 'topic', 'assunto']);
alias(TEXT_ALIASES, 'audioUrl', ['audio', 'audiourl', 'audio_url']);
alias(TEXT_ALIASES, 'studiedAt', ['studiedat', 'studied_at', 'date', 'data', 'studied']);
alias(TEXT_ALIASES, 'interpretation', ['interpretation', 'interpretacao', 'interpretação', 'summary', 'resumo']);
alias(TEXT_ALIASES, 'corrections', ['corrections', 'correcoes', 'correções', 'feedback', 'correction', 'correcao', 'correção']);
alias(TEXT_ALIASES, 'notes', ['notes', 'notas']);
alias(TEXT_ALIASES, 'cards', ['cards', 'sentences', 'sentencas', 'sentenças', 'cartoes', 'cartões', 'items']);

export function headerKey(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/** Remove cercas de código markdown (```json … ```) comuns em respostas do ChatGPT. */
export function stripFences(input: string): string {
  const s = input.trim().replace(/^﻿/, '');
  const m = s.match(/```[a-zA-Z]*\s*\n([\s\S]*?)\n?```/);
  return (m ? m[1] : s).trim();
}

export function detectFormat(raw: string): ImportFormat | null {
  const s = stripFences(raw);
  if (!s) return null;
  if (s.startsWith('{') || s.startsWith('[')) return 'json';
  const lines = s.split(/\r?\n/).filter((l) => l.trim());
  const first = lines[0] ?? '';
  const keyLines = lines.filter((l) => /^\s*[A-Za-zÀ-ú_ -]{2,30}\s*:/.test(l) && isKnownKey(l.split(':')[0]));
  if (keyLines.length >= 2 && keyLines.length >= lines.length * 0.3) return 'text';
  for (const delim of ['\t', ';', ',']) {
    if (first.includes(delim)) {
      const cols = first.split(delim).map(headerKey);
      if (cols.filter((c) => c in CARD_ALIASES).length >= 2) return 'csv';
    }
  }
  if (lines.some((l) => l.includes(' | ') || l.split('|').length >= 3)) return 'lines';
  if (first.includes('\t')) return 'csv';
  return null;
}

function isKnownKey(k: string) {
  const h = headerKey(k);
  return h in CARD_ALIASES || h in TEXT_ALIASES;
}

export function parseImport(raw: string, forced?: ImportFormat): ParseResult {
  const format = forced ?? detectFormat(raw);
  const body = stripFences(raw);
  if (!body) return { format: null, cards: [], texts: [], fatal: 'Nada para importar.' };
  if (!format) {
    return {
      format: null,
      cards: [],
      texts: [],
      fatal: 'Formato não reconhecido. Use JSON, CSV com cabeçalho, texto estruturado (Chave: valor) ou linhas "sentença | expressão | significado".',
    };
  }
  try {
    switch (format) {
      case 'json':
        return parseJson(body);
      case 'csv':
        return parseCsv(body);
      case 'text':
        return parseStructured(body);
      case 'lines':
        return parseLines(body);
    }
  } catch (e) {
    return { format, cards: [], texts: [], fatal: `Não foi possível ler o conteúdo: ${(e as Error).message}` };
  }
}

/* ------------------------------- JSON ------------------------------------ */

function parseJson(body: string): ParseResult {
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch (e) {
    const msg = (e as Error).message;
    return { format: 'json', cards: [], texts: [], fatal: `JSON inválido: ${msg}` };
  }
  const res: ParseResult = { format: 'json', cards: [], texts: [] };
  if (isObj(data) && (data.format === 'mega-english-backup' || (Array.isArray(data.reviews) && data.schemaVersion))) {
    res.fatal = 'Este arquivo é um backup completo. Use Ajustes → Backup → Restaurar.';
    return res;
  }
  let cards: unknown[] = [];
  let texts: unknown[] = [];
  if (Array.isArray(data)) {
    // Lista mista: itens com "content" são textos.
    for (const it of data) (isObj(it) && hasTextShape(it) ? texts : cards).push(it);
  } else if (isObj(data)) {
    const c = pick(data, ['cards', 'sentences', 'sentencas', 'items']);
    const t = pick(data, ['texts', 'textos']);
    const single = pick(data, ['text', 'texto']);
    if (Array.isArray(c)) cards = c;
    if (Array.isArray(t)) texts = t;
    if (isObj(single)) texts.push(single);
    if (!cards.length && !texts.length) {
      if (hasTextShape(data)) texts.push(data);
      else if (pick(data, ['sentence', 'sentenca', 'frase'])) cards.push(data);
    }
  }
  if (!cards.length && !texts.length) {
    res.fatal = 'Nenhum cartão ou texto encontrado. Esperado: {"cards": [...]} ou {"texts": [...]}.';
    return res;
  }
  cards.forEach((c, i) => res.cards.push(buildCard(isObj(c) ? c : {}, `item ${i + 1}`, isObj(c) ? undefined : 'Item não é um objeto.')));
  texts.forEach((t, i) => {
    const obj = isObj(t) ? t : {};
    const ref = `texto ${i + 1}`;
    const parsed = buildText(obj, ref);
    const idx = res.texts.push(parsed) - 1;
    const nested = pick(obj, ['cards', 'sentences', 'sentencas', 'items']);
    if (Array.isArray(nested)) {
      nested.forEach((c, j) => {
        const pc = buildCard(isObj(c) ? c : {}, `${ref}, cartão ${j + 1}`);
        pc.textIndex = idx;
        if (!pc.draft.source) pc.draft.source = parsed.draft.title;
        if (!pc.draft.level && parsed.draft.level) pc.draft.level = parsed.draft.level;
        res.cards.push(pc);
      });
    }
  });
  return res;
}

function hasTextShape(o: Record<string, unknown>) {
  return Boolean(pick(o, ['content', 'conteudo', 'body']) || (pick(o, ['title', 'titulo']) && pick(o, ['text', 'texto'])));
}

/* -------------------------------- CSV ------------------------------------ */

function parseCsv(body: string): ParseResult {
  const firstLine = body.split(/\r?\n/)[0];
  const delimiter = firstLine.includes('\t') ? '\t' : undefined;
  const parsed = Papa.parse<string[]>(body, { delimiter, skipEmptyLines: 'greedy' });
  const rows = parsed.data.filter((r) => r.some((c) => String(c).trim()));
  const res: ParseResult = { format: 'csv', cards: [], texts: [] };
  if (!rows.length) {
    res.fatal = 'CSV vazio.';
    return res;
  }
  const header = rows[0].map(headerKey);
  const known = header.filter((h) => h in CARD_ALIASES).length >= 2;
  const positional: (keyof CardDraft)[] = ['sentence', 'target', 'meaning', 'translation', 'nuance', 'examples', 'tags'];
  const start = known ? 1 : 0;
  for (let i = start; i < rows.length; i++) {
    const row = rows[i];
    const obj: Record<string, unknown> = {};
    row.forEach((cell, j) => {
      const key = known ? CARD_ALIASES[header[j]] : positional[j];
      if (key && String(cell).trim()) obj[key] = String(cell).trim();
    });
    res.cards.push(buildCard(obj, `linha ${i + 1}`));
  }
  if (parsed.errors.length) {
    const e = parsed.errors[0];
    res.cards.forEach((c, i) => {
      if (e.row === i + start) c.warnings.push(`CSV: ${e.message}`);
    });
  }
  return res;
}

/* --------------------------- Texto estruturado ---------------------------- */

function parseStructured(body: string): ParseResult {
  const res: ParseResult = { format: 'text', cards: [], texts: [] };
  const blocks = splitBlocks(body);
  let currentText: number | undefined;
  blocks.forEach((block, bi) => {
    const fields = readKeyValues(block);
    const keys = Object.keys(fields).map(headerKey);
    const isText = keys.some((k) => TEXT_ALIASES[k] === 'title') && keys.some((k) => TEXT_ALIASES[k] === 'content');
    if (isText) {
      const t = buildText(fields, `bloco ${bi + 1}`);
      currentText = res.texts.push(t) - 1;
      return;
    }
    const pc = buildCard(fields, `bloco ${bi + 1}`);
    if (currentText !== undefined) {
      pc.textIndex = currentText;
      const t = res.texts[currentText].draft;
      if (!pc.draft.source) pc.draft.source = t.title;
      if (!pc.draft.level && t.level) pc.draft.level = t.level;
    }
    res.cards.push(pc);
  });
  return res;
}

function keyOfLine(line: string): string | null {
  const m = line.match(/^\s*([A-Za-zÀ-ú_ -]{2,30})\s*:/);
  return m && isKnownKey(m[1]) ? headerKey(m[1]) : null;
}

function isStartKey(k: string) {
  return CARD_ALIASES[k] === 'sentence' || TEXT_ALIASES[k] === 'title';
}

/**
 * Divide em blocos: por separadores (---) ou quando uma chave inicial
 * (Sentence/Title) ou uma chave repetida aparece. Linhas em branco são
 * mantidas para permitir parágrafos dentro de "Content:".
 */
function splitBlocks(body: string): string[] {
  const blocks: string[][] = [[]];
  const keys: Set<string>[] = [new Set()];
  for (const line of body.split(/\r?\n/)) {
    if (/^\s*(-{3,}|={3,}|\*{3,})\s*$/.test(line)) {
      blocks.push([]);
      keys.push(new Set());
      continue;
    }
    const k = keyOfLine(line);
    const curKeys = keys[keys.length - 1];
    if (k && (curKeys.has(k) || (isStartKey(k) && [...curKeys].some(isStartKey)))) {
      blocks.push([]);
      keys.push(new Set());
    }
    if (k) keys[keys.length - 1].add(k);
    blocks[blocks.length - 1].push(line);
  }
  return blocks.map((b) => b.join('\n').trim()).filter(Boolean);
}

function readKeyValues(block: string): Record<string, string> {
  const out: Record<string, string> = {};
  let key: string | null = null;
  for (const line of block.split('\n')) {
    const m = line.match(/^\s*([A-Za-zÀ-ú_ -]{2,30})\s*:\s?(.*)$/);
    if (m && isKnownKey(m[1])) {
      key = m[1].trim();
      out[key] = m[2];
    } else if (key) {
      out[key] += `\n${line}`;
    }
  }
  for (const k of Object.keys(out)) out[k] = out[k].trim();
  return out;
}

/* ---------------------------- Linhas com "|" ------------------------------ */

function parseLines(body: string): ParseResult {
  const res: ParseResult = { format: 'lines', cards: [], texts: [] };
  body.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim() || /^\s*#/.test(line)) return;
    const parts = line.split('|').map((p) => p.trim());
    const [sentence, target, meaning, translation, nuance] = parts;
    res.cards.push(buildCard({ sentence, target, meaning, translation, nuance }, `linha ${i + 1}`));
  });
  return res;
}

/* --------------------------- Normalização --------------------------------- */

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function pick(o: Record<string, unknown>, names: string[]): unknown {
  const wanted = new Set(names.map(headerKey));
  for (const [k, v] of Object.entries(o)) if (wanted.has(headerKey(k))) return v;
  return undefined;
}

function mapFields<T>(o: Record<string, unknown>, aliases: Record<string, T>): Map<T, unknown> {
  const m = new Map<T, unknown>();
  for (const [k, v] of Object.entries(o)) {
    const f = aliases[headerKey(k)];
    if (f !== undefined && !m.has(f)) m.set(f, v);
  }
  return m;
}

function str(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) return v.map(str).filter(Boolean).join('\n');
  return String(v).trim();
}

function list(v: unknown, sep: RegExp): string[] {
  if (Array.isArray(v)) return v.map(str).filter(Boolean);
  const s = str(v);
  if (!s) return [];
  return s
    .split(sep)
    .map((x) => x.replace(/^\s*[-•*]\s+/, '').trim())
    .filter(Boolean);
}

export function normalizeLevel(v: unknown): Level | '' {
  const s = str(v).toUpperCase();
  if (!s) return '';
  const m = s.match(/[ABC][12]/);
  if (m && (LEVELS as readonly string[]).includes(m[0])) return m[0] as Level;
  const n = Number(s);
  if (Number.isInteger(n) && n >= 1 && n <= 5) return LEVELS[n - 1];
  return '';
}

export function normalizeTags(v: unknown): string[] {
  const tags = list(v, /[,;#\n]+/)
    .map((t) => t.toLowerCase().trim().replace(/\s+/g, '-'))
    .filter((t) => t && t.length <= 40);
  return [...new Set(tags)];
}

/** Extrai a marcação **alvo** ou [[alvo]] da sentença. */
function extractMarkup(sentence: string): { clean: string; marked: string | null } {
  const m = sentence.match(/\*\*(.+?)\*\*|\[\[(.+?)\]\]|\{\{(.+?)\}\}/);
  if (!m) return { clean: sentence, marked: null };
  const marked = m[1] ?? m[2] ?? m[3];
  const clean = sentence.replace(/\*\*(.+?)\*\*|\[\[(.+?)\]\]|\{\{(.+?)\}\}/g, (_x, a, b, c) => a ?? b ?? c);
  return { clean, marked };
}

export function buildCard(o: Record<string, unknown>, ref: string, presetError?: string): ParsedCard {
  const f = mapFields(o, CARD_ALIASES);
  const errors: string[] = presetError ? [presetError] : [];
  const warnings: string[] = [];
  const { clean, marked } = extractMarkup(str(f.get('sentence')).replace(/\s+/g, ' '));
  let target = str(f.get('target'));
  let highlight = str(f.get('highlight'));
  if (marked) {
    if (!target) target = marked;
    if (!highlight) highlight = marked;
  }
  const examples = list(f.get('examples'), /\n|\s\|\s|(?<=[.!?])\s*;\s*/);
  const draft: CardDraft = {
    sentence: clean,
    target,
    highlight,
    meaning: str(f.get('meaning')),
    translation: str(f.get('translation')),
    nuance: str(f.get('nuance')),
    examples,
    ipa: str(f.get('ipa')),
    audioUrl: str(f.get('audioUrl')),
    source: str(f.get('source')),
    level: normalizeLevel(f.get('level')),
    tags: normalizeTags(f.get('tags')),
  };
  if (!draft.sentence) errors.push('Sentença em inglês ausente.');
  if (!draft.target) errors.push('Expressão-alvo ausente.');
  if (draft.sentence.length > 1000) errors.push('Sentença longa demais (máx. 1000 caracteres).');
  if (draft.target.length > 120) errors.push('Expressão-alvo longa demais (máx. 120 caracteres).');
  if (!draft.meaning) warnings.push('Sem significado em português.');
  if (draft.sentence && draft.target && !locateTarget(draft.sentence, draft.target, draft.highlight)) {
    warnings.push('Expressão não localizada na sentença: o destaque e o cloze ficarão indisponíveis (informe "highlight").');
  }
  if (str(f.get('level')) && !draft.level) warnings.push(`Nível "${str(f.get('level'))}" não reconhecido (use A2–C2).`);
  if (draft.audioUrl && !/^https?:\/\//i.test(draft.audioUrl)) {
    warnings.push('URL de áudio ignorada (precisa começar com http/https).');
    draft.audioUrl = '';
  }
  return { draft, errors, warnings, ref };
}

export function buildText(o: Record<string, unknown>, ref: string): ParsedText {
  const f = mapFields(o, TEXT_ALIASES);
  const errors: string[] = [];
  const warnings: string[] = [];
  let studiedAt = str(f.get('studiedAt'));
  if (studiedAt && !isValidDateKey(studiedAt)) {
    const d = new Date(studiedAt);
    if (!Number.isNaN(d.getTime())) {
      studiedAt = d.toISOString().slice(0, 10);
    } else {
      warnings.push(`Data "${studiedAt}" inválida; será usada a data de hoje.`);
      studiedAt = '';
    }
  }
  const draft: TextDraft = {
    title: str(f.get('title')),
    content: str(f.get('content')),
    level: normalizeLevel(f.get('level')),
    theme: str(f.get('theme')),
    audioUrl: str(f.get('audioUrl')),
    studiedAt,
    interpretation: str(f.get('interpretation')),
    corrections: str(f.get('corrections')),
    notes: str(f.get('notes')),
  };
  if (!draft.title) errors.push('Título ausente.');
  if (!draft.content) errors.push('Conteúdo do texto ausente.');
  if (draft.audioUrl && !/^https?:\/\//i.test(draft.audioUrl)) {
    warnings.push('URL de áudio ignorada (precisa começar com http/https).');
    draft.audioUrl = '';
  }
  return { draft, errors, warnings, ref };
}
