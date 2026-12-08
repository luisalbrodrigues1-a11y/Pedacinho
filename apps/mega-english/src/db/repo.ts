/**
 * Operações de dados. Toda escrita passa por aqui, em transações,
 * para manter os índices (due/state) e os carimbos de tempo consistentes.
 */
import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  mergeInto,
  sanitizeSettings,
  type BackupData,
  type MergeStats,
} from '../core/backup';
import { dayKey } from '../core/dates';
import { uid } from '../core/ids';
import { applyRating, resetSrs } from '../core/scheduler';
import { SEED_CARDS, SEED_SOURCE } from '../core/seed';
import {
  DEFAULT_SETTINGS,
  type CardDraft,
  type CardRecord,
  type MediaRecord,
  type RatingValue,
  type ReviewMode,
  type ReviewRecord,
  type Settings,
  type TextDraft,
  type TextRecord,
} from '../core/types';
import { db } from './db';
import { draftToCard, draftToText } from '../core/factory';

export { draftToCard, draftToText };

/* -------------------------------- Meta ----------------------------------- */

export async function getMeta<T>(key: string, fallback: T): Promise<T> {
  const r = await db.meta.get(key);
  return r ? (r.value as T) : fallback;
}

export async function setMeta(key: string, value: unknown) {
  await db.meta.put({ key, value });
}

export async function getSettings(): Promise<Settings> {
  const stored = await getMeta<Partial<Settings>>('settings', {});
  return { ...DEFAULT_SETTINGS, ...sanitizeSettings(stored as Record<string, unknown>) };
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const current = await getSettings();
  const next = { ...current, ...patch };
  await setMeta('settings', next);
  return next;
}

/* ------------------------------- Cartões ---------------------------------- */

export async function addCards(drafts: CardDraft[], now = Date.now()): Promise<CardRecord[]> {
  const cards = drafts.map((d, i) => draftToCard(d, now, i));
  await db.cards.bulkAdd(cards);
  return cards;
}

export async function updateCard(id: string, patch: Partial<CardRecord>) {
  const now = Date.now();
  await db.transaction('rw', db.cards, async () => {
    const c = await db.cards.get(id);
    if (!c) throw new Error('Cartão não encontrado.');
    const next: CardRecord = { ...c, ...patch, id, updatedAt: now };
    next.due = next.srs.due;
    next.state = next.srs.state;
    await db.cards.put(next);
  });
}

async function modifyCards(ids: string[], fn: (c: CardRecord) => void) {
  const now = Date.now();
  await db.transaction('rw', db.cards, async () => {
    const list = (await db.cards.bulkGet(ids)).filter(Boolean) as CardRecord[];
    for (const c of list) {
      fn(c);
      c.updatedAt = now;
      c.due = c.srs.due;
      c.state = c.srs.state;
    }
    await db.cards.bulkPut(list);
  });
}

export const setSuspended = (ids: string[], suspended: boolean) =>
  modifyCards(ids, (c) => {
    c.suspended = suspended ? 1 : 0;
  });

export const softDeleteCards = (ids: string[]) =>
  modifyCards(ids, (c) => {
    c.deletedAt = Date.now();
  });

export const restoreCards = (ids: string[]) =>
  modifyCards(ids, (c) => {
    c.deletedAt = null;
  });

export const resetCards = (ids: string[]) =>
  modifyCards(ids, (c) => {
    c.srs = resetSrs();
  });

export const addTagToCards = (ids: string[], tag: string) =>
  modifyCards(ids, (c) => {
    const t = tag.trim().toLowerCase().replace(/\s+/g, '-');
    if (t && !c.tags.includes(t)) c.tags = [...c.tags, t];
  });

/** Exclusão definitiva (da lixeira): remove cartão, histórico e áudio próprio. */
export async function purgeCards(ids: string[]) {
  await db.transaction('rw', db.cards, db.reviews, db.media, db.meta, async () => {
    const cards = (await db.cards.bulkGet(ids)).filter(Boolean) as CardRecord[];
    const mediaIds = cards.map((c) => c.audioId).filter(Boolean) as string[];
    await db.reviews.where('cardId').anyOf(ids).delete();
    await db.media.bulkDelete(mediaIds);
    await db.cards.bulkDelete(ids);
    // Registro para que a exclusão definitiva também valha nos outros dispositivos.
    const purged = await getMeta<string[]>('purgedIds', []);
    await setMeta('purgedIds', [...purged, ...ids].slice(-5000));
  });
}

/* ------------------------------- Revisões --------------------------------- */

export async function recordReview(
  card: CardRecord,
  rating: RatingValue,
  settings: Settings,
  opts: { durationMs: number; mode: ReviewMode; now?: number },
): Promise<{ card: CardRecord; log: ReviewRecord }> {
  return db.transaction('rw', db.cards, db.reviews, async () => {
    const fresh = (await db.cards.get(card.id)) ?? card;
    const result = applyRating(fresh, rating, settings, opts);
    await db.cards.put(result.card);
    await db.reviews.add(result.log);
    return result;
  });
}

/** Desfaz uma revisão: restaura o estado FSRS anterior e apaga o registro. */
export async function undoReview(log: ReviewRecord): Promise<CardRecord | undefined> {
  return db.transaction('rw', db.cards, db.reviews, async () => {
    const c = await db.cards.get(log.cardId);
    await db.reviews.delete(log.id);
    if (!c) return undefined;
    const restored: CardRecord = { ...c, srs: log.prevSrs, due: log.prevSrs.due, state: log.prevSrs.state, updatedAt: Date.now() };
    await db.cards.put(restored);
    return restored;
  });
}

export function reviewsSince(ts: number) {
  return db.reviews.where('review').aboveOrEqual(ts).toArray();
}

/* -------------------------------- Textos ---------------------------------- */

export async function addText(d: TextDraft): Promise<TextRecord> {
  const t = draftToText(d);
  await db.texts.add(t);
  return t;
}

export async function updateText(id: string, patch: Partial<TextRecord>) {
  await db.transaction('rw', db.texts, async () => {
    const t = await db.texts.get(id);
    if (!t) throw new Error('Texto não encontrado.');
    await db.texts.put({ ...t, ...patch, id, updatedAt: Date.now() });
  });
}

export async function softDeleteText(id: string) {
  await updateText(id, { deletedAt: Date.now() });
}

export async function restoreText(id: string) {
  await updateText(id, { deletedAt: null });
}

/* -------------------------------- Mídia ----------------------------------- */

export async function saveMedia(file: Blob, name = 'audio'): Promise<string> {
  const rec: MediaRecord = {
    id: uid(),
    blob: file,
    mime: file.type || 'audio/mpeg',
    name,
    size: file.size,
    createdAt: Date.now(),
  };
  await db.media.add(rec);
  return rec.id;
}

const urlCache = new Map<string, string>();

export async function mediaUrl(id: string): Promise<string | null> {
  const cached = urlCache.get(id);
  if (cached) return cached;
  const rec = await db.media.get(id);
  if (!rec) return null;
  const url = URL.createObjectURL(rec.blob);
  urlCache.set(id, url);
  return url;
}

export async function deleteMedia(id: string) {
  const url = urlCache.get(id);
  if (url) URL.revokeObjectURL(url);
  urlCache.delete(id);
  await db.media.delete(id);
}

/* ---------------------------- Tempo de estudo ----------------------------- */

export async function addStudyTime(kind: 'reading' | 'review', ms: number, settings: Settings, at = Date.now()) {
  if (ms < 5_000) return;
  await db.study.add({ id: uid(), day: dayKey(at, settings.dayStartHour), kind, ms: Math.round(ms), at });
}

/* ------------------------------ Importação -------------------------------- */

export interface ImportPlan {
  texts: { draft: TextDraft; index: number }[];
  cards: { draft: CardDraft; textIndex?: number }[];
}

export async function importPlan(plan: ImportPlan): Promise<{ cards: number; texts: number }> {
  const now = Date.now();
  return db.transaction('rw', db.cards, db.texts, async () => {
    const textIds = new Map<number, string>();
    const texts = plan.texts.map(({ draft, index }) => {
      const t = draftToText(draft, now);
      textIds.set(index, t.id);
      return t;
    });
    await db.texts.bulkAdd(texts);
    const cards = plan.cards.map(({ draft, textIndex }, i) =>
      draftToCard({ ...draft, textId: textIndex !== undefined ? textIds.get(textIndex) ?? null : draft.textId ?? null }, now, i),
    );
    await db.cards.bulkAdd(cards);
    return { cards: cards.length, texts: texts.length };
  });
}

/* ------------------------------ Dados iniciais ---------------------------- */

export async function ensureSeeded(): Promise<boolean> {
  const seeded = await getMeta('seeded', false);
  if (seeded) return false;
  const count = await db.cards.count();
  if (count === 0) await addCards(SEED_CARDS.map((c) => ({ ...c, source: SEED_SOURCE })));
  await setMeta('seeded', true);
  if (!(await getMeta('deviceId', ''))) await setMeta('deviceId', uid());
  return count === 0;
}

/* ------------------------------ Backup ------------------------------------ */

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < buf.length; i += CHUNK) bin += String.fromCharCode(...buf.subarray(i, i + CHUNK));
  return btoa(bin);
}

function base64ToBlob(b64: string, mime: string): Blob {
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

export async function exportBackup(opts: { includeMedia?: boolean } = {}): Promise<BackupData> {
  const [cards, reviews, texts, study, settings, media] = await Promise.all([
    db.cards.toArray(),
    db.reviews.toArray(),
    db.texts.toArray(),
    db.study.toArray(),
    getSettings(),
    opts.includeMedia === false ? Promise.resolve([]) : db.media.toArray(),
  ]);
  return {
    format: BACKUP_FORMAT,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    app: 'Mega English',
    exportedAt: new Date().toISOString(),
    device: typeof navigator !== 'undefined' ? navigator.userAgent : undefined,
    settings,
    cards,
    reviews,
    texts,
    study,
    media: await Promise.all(media.map(async (m) => ({ id: m.id, mime: m.mime, name: m.name, data: await blobToBase64(m.blob) }))),
  };
}

export type RestoreMode = 'replace' | 'merge';

export async function restoreBackup(
  data: BackupData,
  mode: RestoreMode,
  opts: { keepMedia?: boolean; skipSnapshot?: boolean } = {},
): Promise<MergeStats> {
  if (!opts.skipSnapshot) await createSnapshot(mode === 'replace' ? 'Antes de restaurar backup (substituir)' : 'Antes de restaurar backup (mesclar)');
  const media: MediaRecord[] = data.media.map((m) => {
    const blob = base64ToBlob(m.data, m.mime);
    return { id: m.id, blob, mime: m.mime, name: m.name, size: blob.size, createdAt: Date.now() };
  });
  return db.transaction('rw', [db.cards, db.reviews, db.texts, db.study, db.media, db.meta], async () => {
    if (mode === 'replace') {
      await Promise.all([db.cards.clear(), db.reviews.clear(), db.texts.clear(), db.study.clear()]);
      if (!opts.keepMedia) await db.media.clear();
      await db.cards.bulkPut(data.cards);
      await db.reviews.bulkPut(data.reviews);
      await db.texts.bulkPut(data.texts);
      await db.study.bulkPut(data.study);
      await db.media.bulkPut(media);
      if (Object.keys(data.settings).length) {
        const current = await getSettings();
        await setMeta('settings', { ...current, ...data.settings });
      }
      await setMeta('seeded', true);
      return {
        cardsAdded: data.cards.length,
        cardsUpdated: 0,
        textsAdded: data.texts.length,
        textsUpdated: 0,
        reviewsAdded: data.reviews.length,
        studyAdded: data.study.length,
      };
    }
    const stats = await mergeData(data);
    const existingMedia = new Set(await db.media.toCollection().primaryKeys());
    await db.media.bulkPut(media.filter((m) => !existingMedia.has(m.id)));
    return stats;
  });
}

/** Mescla dados externos no banco local (sem mídia). Usado por restauração e sincronização. */
export async function mergeData(data: Pick<BackupData, 'cards' | 'texts' | 'reviews' | 'study'>): Promise<MergeStats> {
  return db.transaction('rw', db.cards, db.texts, db.reviews, db.study, async () => {
    const [cards, texts, reviewIds, studyIds] = await Promise.all([
      db.cards.toArray(),
      db.texts.toArray(),
      db.reviews.toCollection().primaryKeys(),
      db.study.toCollection().primaryKeys(),
    ]);
    const res = mergeInto(
      { cards, texts, reviewIds: new Set(reviewIds), studyIds: new Set(studyIds) },
      { cards: data.cards, texts: data.texts, reviews: data.reviews, study: data.study },
    );
    await db.cards.bulkPut(res.cards);
    await db.texts.bulkPut(res.texts);
    await db.reviews.bulkPut(res.reviews);
    await db.study.bulkPut(res.study);
    return res.stats;
  });
}

/* ---------------------------- Snapshots internos -------------------------- */

const MAX_SNAPSHOTS = 10;

/**
 * Cópia de segurança interna (sem áudio), criada automaticamente uma vez por dia
 * e antes de operações arriscadas. Protege contra erros de uso — NÃO contra a
 * perda do armazenamento do navegador (para isso, exporte backups).
 */
export async function createSnapshot(reason: string): Promise<void> {
  const data = await exportBackup({ includeMedia: false });
  await db.snapshots.add({
    id: uid(),
    createdAt: Date.now(),
    reason,
    data: JSON.stringify(data),
    cards: data.cards.filter((c) => !c.deletedAt).length,
    reviews: data.reviews.length,
  });
  const all = await db.snapshots.orderBy('createdAt').toArray();
  if (all.length > MAX_SNAPSHOTS) await db.snapshots.bulkDelete(all.slice(0, all.length - MAX_SNAPSHOTS).map((s) => s.id));
}

export async function dailySnapshot(settings: Settings) {
  const today = dayKey(Date.now(), settings.dayStartHour);
  const last = await getMeta('lastSnapshotDay', '');
  if (last === today) return;
  if ((await db.cards.count()) === 0) return;
  await createSnapshot('Automático diário');
  await setMeta('lastSnapshotDay', today);
}
