/**
 * Formato de backup (puro, sem acesso ao banco): validação, migração
 * entre versões do formato e mesclagem (usada na restauração "mesclar"
 * e na sincronização entre dispositivos).
 */
import type { CardRecord, ReviewRecord, Settings, StudyRecord, TextRecord } from './types';
import { DEFAULT_SETTINGS } from './types';

export const BACKUP_FORMAT = 'mega-english-backup';
export const BACKUP_SCHEMA_VERSION = 1;

export interface MediaExport {
  id: string;
  mime: string;
  name: string;
  /** Conteúdo em base64 (sem prefixo data:). */
  data: string;
}

export interface BackupData {
  format: typeof BACKUP_FORMAT;
  schemaVersion: number;
  app: 'Mega English';
  exportedAt: string;
  device?: string;
  settings: Partial<Settings>;
  cards: CardRecord[];
  reviews: ReviewRecord[];
  texts: TextRecord[];
  study: StudyRecord[];
  media: MediaExport[];
}

export interface ValidationResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  data?: BackupData;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string';

/** Migra backups de versões anteriores do formato para a atual. */
export function migrateBackup(raw: Record<string, unknown>): Record<string, unknown> {
  const v = Number(raw.schemaVersion ?? 1);
  const out = { ...raw };
  // v1 é a versão inicial. Novas versões adicionam passos aqui, em sequência:
  // if (v < 2) { ...; out.schemaVersion = 2 }
  if (v > BACKUP_SCHEMA_VERSION) {
    // Não bloqueia: versões futuras mantêm compatibilidade aditiva.
    out.__newerVersion = v;
  }
  return out;
}

export function validateBackup(input: unknown): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!isObj(input)) return { ok: false, errors: ['O arquivo não contém um objeto JSON.'], warnings };
  if (input.format !== BACKUP_FORMAT) {
    return { ok: false, errors: ['Este arquivo não é um backup do Mega English.'], warnings };
  }
  const raw = migrateBackup(input);
  if (raw.__newerVersion) warnings.push('Backup criado por uma versão mais nova do app; campos desconhecidos serão ignorados.');
  for (const key of ['cards', 'reviews', 'texts', 'study', 'media'] as const) {
    if (raw[key] !== undefined && !Array.isArray(raw[key])) errors.push(`Campo "${key}" deveria ser uma lista.`);
  }
  if (errors.length) return { ok: false, errors, warnings };

  const cards = ((raw.cards as unknown[]) ?? []).filter((c, i) => {
    const ok = isObj(c) && isStr(c.id) && isStr(c.sentence) && isStr(c.target) && isObj(c.srs) && isNum((c.srs as Record<string, unknown>).due);
    if (!ok) warnings.push(`Cartão ${i + 1} inválido foi ignorado.`);
    return ok;
  }) as CardRecord[];
  const reviews = ((raw.reviews as unknown[]) ?? []).filter((r, i) => {
    const ok = isObj(r) && isStr(r.id) && isStr(r.cardId) && isNum(r.rating) && isNum(r.review);
    if (!ok) warnings.push(`Revisão ${i + 1} inválida foi ignorada.`);
    return ok;
  }) as ReviewRecord[];
  const texts = ((raw.texts as unknown[]) ?? []).filter((t, i) => {
    const ok = isObj(t) && isStr(t.id) && isStr(t.title) && isStr(t.content);
    if (!ok) warnings.push(`Texto ${i + 1} inválido foi ignorado.`);
    return ok;
  }) as TextRecord[];
  const study = ((raw.study as unknown[]) ?? []).filter((s) => isObj(s) && isStr(s.id) && isStr(s.day) && isNum(s.ms)) as StudyRecord[];
  const media = ((raw.media as unknown[]) ?? []).filter((m) => isObj(m) && isStr(m.id) && isStr(m.data)) as MediaExport[];

  const data: BackupData = {
    format: BACKUP_FORMAT,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    app: 'Mega English',
    exportedAt: isStr(raw.exportedAt) ? raw.exportedAt : new Date().toISOString(),
    device: isStr(raw.device) ? raw.device : undefined,
    settings: isObj(raw.settings) ? sanitizeSettings(raw.settings) : {},
    cards: cards.map(repairCard),
    reviews,
    texts: texts.map(repairText),
    study,
    media,
  };
  return { ok: true, errors, warnings, data };
}

/** Mantém apenas chaves conhecidas e com o tipo correto. */
export function sanitizeSettings(s: Record<string, unknown>): Partial<Settings> {
  const out: Partial<Settings> = {};
  for (const [k, def] of Object.entries(DEFAULT_SETTINGS)) {
    const v = s[k];
    if (v !== undefined && typeof v === typeof def) (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

/** Preenche campos ausentes (dados de versões antigas ou editados à mão). */
export function repairCard(c: CardRecord): CardRecord {
  const srs = { ...c.srs, learning_steps: c.srs.learning_steps ?? 0, last_review: c.srs.last_review ?? null };
  const defaults = {
    highlight: '',
    meaning: '',
    translation: '',
    nuance: '',
    ipa: '',
    audioId: null,
    audioUrl: '',
    source: '',
    textId: null,
    level: '',
    createdAt: Date.now(),
    deletedAt: null,
  };
  return {
    ...defaults,
    ...c,
    examples: Array.isArray(c.examples) ? c.examples.filter(isStr) : [],
    tags: Array.isArray(c.tags) ? c.tags.filter(isStr) : [],
    suspended: c.suspended ? 1 : 0,
    updatedAt: isNum(c.updatedAt) ? c.updatedAt : c.createdAt ?? Date.now(),
    srs,
    due: srs.due,
    state: srs.state,
  };
}

export function repairText(t: TextRecord): TextRecord {
  const defaults = {
    level: '',
    theme: '',
    audioId: null,
    audioUrl: '',
    studiedAt: new Date().toISOString().slice(0, 10),
    interpretation: '',
    corrections: '',
    notes: '',
    createdAt: Date.now(),
    deletedAt: null,
  };
  return {
    ...defaults,
    ...t,
    updatedAt: isNum(t.updatedAt) ? t.updatedAt : t.createdAt ?? Date.now(),
  };
}

export interface MergeStats {
  cardsAdded: number;
  cardsUpdated: number;
  textsAdded: number;
  textsUpdated: number;
  reviewsAdded: number;
  studyAdded: number;
}

export interface MergeResult {
  cards: CardRecord[];
  texts: TextRecord[];
  reviews: ReviewRecord[];
  study: StudyRecord[];
  stats: MergeStats;
}

/**
 * Mescla dois conjuntos: cartões e textos pela edição mais recente (updatedAt,
 * incluindo exclusões lógicas); revisões e registros de estudo por união (id).
 * Devolve apenas o que precisa ser gravado no lado local.
 */
export function mergeInto(
  local: { cards: CardRecord[]; texts: TextRecord[]; reviewIds: Set<string>; studyIds: Set<string> },
  incoming: { cards: CardRecord[]; texts: TextRecord[]; reviews: ReviewRecord[]; study: StudyRecord[] },
): MergeResult {
  const stats: MergeStats = { cardsAdded: 0, cardsUpdated: 0, textsAdded: 0, textsUpdated: 0, reviewsAdded: 0, studyAdded: 0 };
  const lc = new Map(local.cards.map((c) => [c.id, c]));
  const lt = new Map(local.texts.map((t) => [t.id, t]));
  const cards: CardRecord[] = [];
  for (const c of incoming.cards) {
    const mine = lc.get(c.id);
    if (!mine) {
      cards.push(c);
      stats.cardsAdded++;
      continue;
    }
    const merged = mergeCard(c, mine);
    if (merged) {
      cards.push(merged);
      stats.cardsUpdated++;
    }
  }
  const texts: TextRecord[] = [];
  for (const t of incoming.texts) {
    const mine = lt.get(t.id);
    if (!mine) {
      texts.push(t);
      stats.textsAdded++;
    } else if (t.updatedAt > mine.updatedAt) {
      texts.push(t);
      stats.textsUpdated++;
    }
  }
  const reviews = incoming.reviews.filter((r) => !local.reviewIds.has(r.id));
  const study = incoming.study.filter((s) => !local.studyIds.has(s.id));
  stats.reviewsAdded = reviews.length;
  stats.studyAdded = study.length;
  return { cards, texts, reviews, study, stats };
}

/**
 * Mescla campo a campo: o conteúdo (texto, tags, suspensão, exclusão) vem da
 * edição mais recente; o estado FSRS vem da revisão mais recente. Assim, editar
 * um cartão no computador não apaga uma revisão feita no iPhone, e vice-versa.
 * Devolve null quando a versão local já é a mais atual.
 */
export function mergeCard(incoming: CardRecord, mine: CardRecord): CardRecord | null {
  const contentFrom = incoming.updatedAt > mine.updatedAt ? incoming : mine;
  const ir = incoming.srs.last_review ?? 0;
  const mr = mine.srs.last_review ?? 0;
  const srsFrom = ir > mr || (ir === mr && incoming.srs.reps > mine.srs.reps) ? incoming : mine;
  if (contentFrom === mine && srsFrom === mine) return null;
  return {
    ...contentFrom,
    srs: srsFrom.srs,
    due: srsFrom.srs.due,
    state: srsFrom.srs.state,
    updatedAt: Math.max(incoming.updatedAt, mine.updatedAt),
  };
}
