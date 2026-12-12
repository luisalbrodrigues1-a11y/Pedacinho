/** Criação de registros a partir de rascunhos (compartilhado entre app e servidor MCP). */
import { localDateKey } from './dates';
import { uid } from './ids';
import { newSrs } from './scheduler';
import type { CardDraft, CardRecord, TextDraft, TextRecord } from './types';

/** `order` desloca o createdAt em ms para preservar a ordem de introdução das novas. */
export function draftToCard(d: CardDraft, now = Date.now(), order = 0): CardRecord {
  const srs = newSrs(now);
  return {
    id: uid(),
    sentence: d.sentence.trim(),
    target: d.target.trim(),
    highlight: (d.highlight ?? '').trim(),
    meaning: (d.meaning ?? '').trim(),
    translation: (d.translation ?? '').trim(),
    nuance: (d.nuance ?? '').trim(),
    examples: (d.examples ?? []).map((e) => e.trim()).filter(Boolean),
    ipa: (d.ipa ?? '').trim(),
    audioId: null,
    audioUrl: (d.audioUrl ?? '').trim(),
    source: (d.source ?? '').trim(),
    textId: d.textId ?? null,
    level: d.level ?? '',
    tags: [...new Set((d.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean))],
    createdAt: now + order,
    updatedAt: now,
    suspended: 0,
    deletedAt: null,
    srs,
    due: srs.due,
    state: srs.state,
  };
}

export function draftToText(d: TextDraft, now = Date.now()): TextRecord {
  return {
    id: uid(),
    title: d.title.trim(),
    content: d.content.trim(),
    level: d.level ?? '',
    theme: (d.theme ?? '').trim(),
    audioId: null,
    audioUrl: (d.audioUrl ?? '').trim(),
    studiedAt: d.studiedAt || localDateKey(new Date(now)),
    interpretation: (d.interpretation ?? '').trim(),
    corrections: (d.corrections ?? '').trim(),
    notes: (d.notes ?? '').trim(),
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
}

