/**
 * Modelo de dados do Mega English.
 * Tudo aqui é serializável em JSON (exceto MediaRecord.blob), para que
 * backups, sincronização e o servidor MCP compartilhem o mesmo formato.
 */

export const LEVELS = ['A2', 'B1', 'B2', 'C1', 'C2'] as const;
export type Level = (typeof LEVELS)[number];

/** Estados do FSRS (espelham o enum State do ts-fsrs). */
export const ST = { New: 0, Learning: 1, Review: 2, Relearning: 3 } as const;

/** Estado de agendamento FSRS de um cartão. Datas em epoch ms. */
export interface SrsState {
  due: number;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  learning_steps: number;
  reps: number;
  lapses: number;
  state: number;
  last_review: number | null;
}

export interface CardRecord {
  id: string;
  /** Sentença original em inglês. */
  sentence: string;
  /** Palavra ou expressão-alvo (forma de dicionário, ex.: "give way to"). */
  target: string;
  /** Forma exata como a expressão aparece na sentença (ex.: "gave way to"). Opcional. */
  highlight: string;
  /** Significado contextualizado em português. */
  meaning: string;
  /** Tradução natural da sentença inteira. */
  translation: string;
  /** Explicação de nuances semânticas. */
  nuance: string;
  examples: string[];
  ipa: string;
  /** Referência a um arquivo de áudio guardado em `media`. */
  audioId: string | null;
  /** Alternativa: URL externa de áudio. */
  audioUrl: string;
  source: string;
  textId: string | null;
  level: Level | '';
  tags: string[];
  createdAt: number;
  updatedAt: number;
  suspended: 0 | 1;
  /** Exclusão lógica (lixeira). Mantida para sincronização e para desfazer. */
  deletedAt: number | null;
  srs: SrsState;
  /** Espelhos indexados de srs.due / srs.state. */
  due: number;
  state: number;
}

export type ReviewMode = 'recognition' | 'listening' | 'cloze';
export type RatingValue = 1 | 2 | 3 | 4;

export interface ReviewRecord {
  id: string;
  cardId: string;
  rating: RatingValue;
  /** Estado do cartão ANTES da resposta. */
  state: number;
  /** Data em que o cartão estava agendado (antes da resposta). */
  due: number;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  last_elapsed_days: number;
  scheduled_days: number;
  learning_steps: number;
  /** Momento da revisão. */
  review: number;
  /** Tempo gasto no cartão (ms, limitado a 60s para não inflar com ociosidade). */
  durationMs: number;
  mode: ReviewMode;
  /** Resultado do agendamento: próxima data e intervalo. */
  nextDue: number;
  nextState: number;
  nextStability: number;
  nextDifficulty: number;
  nextScheduledDays: number;
  /** Estado anterior completo — permite desfazer a revisão com exatidão. */
  prevSrs: SrsState;
}

export interface TextRecord {
  id: string;
  title: string;
  content: string;
  level: Level | '';
  theme: string;
  audioId: string | null;
  audioUrl: string;
  /** Data de estudo (YYYY-MM-DD). */
  studiedAt: string;
  interpretation: string;
  corrections: string;
  notes: string;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface MediaRecord {
  id: string;
  blob: Blob;
  mime: string;
  name: string;
  size: number;
  createdAt: number;
}

export type StudyKind = 'review' | 'reading';

export interface StudyRecord {
  id: string;
  /** Dia de estudo (YYYY-MM-DD) já ajustado pela hora de virada do dia. */
  day: string;
  kind: StudyKind;
  ms: number;
  at: number;
}

export interface SnapshotRecord {
  id: string;
  createdAt: number;
  reason: string;
  /** Backup serializado (sem mídia). */
  data: string;
  cards: number;
  reviews: number;
}

export type ReviewOrder = 'due' | 'retrievability' | 'random';
export type ThemePref = 'system' | 'light' | 'dark';
export type DefaultMode = ReviewMode | 'mixed';

export interface Settings {
  name: string;
  newPerDay: number;
  maxReviewsPerDay: number;
  /** Reduz novas automaticamente quando há muitas revisões pendentes. */
  adaptiveNew: boolean;
  /** Limite de revisões pendentes a partir do qual as novas são reduzidas. */
  loadThreshold: number;
  reviewOrder: ReviewOrder;
  desiredRetention: number;
  maximumInterval: number;
  /** Hora (0–23) em que um novo dia de estudo começa. */
  dayStartHour: number;
  defaultMode: DefaultMode;
  accent: 'en-US' | 'en-GB';
  voiceURI: string;
  rate: number;
  autoPlay: boolean;
  theme: ThemePref;
  readerFontSize: number;
  readerSerif: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  name: 'Luís',
  newPerDay: 10,
  maxReviewsPerDay: 200,
  adaptiveNew: true,
  loadThreshold: 60,
  reviewOrder: 'due',
  desiredRetention: 0.9,
  maximumInterval: 3650,
  dayStartHour: 4,
  defaultMode: 'recognition',
  accent: 'en-US',
  voiceURI: '',
  rate: 0.95,
  autoPlay: true,
  theme: 'system',
  readerFontSize: 19,
  readerSerif: true,
};

/** Rascunho de cartão (antes de entrar no banco), usado em importação e no editor. */
export interface CardDraft {
  sentence: string;
  target: string;
  highlight?: string;
  meaning: string;
  translation?: string;
  nuance?: string;
  examples?: string[];
  ipa?: string;
  audioUrl?: string;
  source?: string;
  level?: Level | '';
  tags?: string[];
  textId?: string | null;
}

export interface TextDraft {
  title: string;
  content: string;
  level?: Level | '';
  theme?: string;
  audioUrl?: string;
  studiedAt?: string;
  interpretation?: string;
  corrections?: string;
  notes?: string;
  cards?: CardDraft[];
}
