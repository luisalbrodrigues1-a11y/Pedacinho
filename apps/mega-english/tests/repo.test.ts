import { beforeEach, describe, expect, it } from 'vitest';
import { db, MegaDB } from '../src/db/db';
import * as repo from '../src/db/repo';
import { validateBackup } from '../src/core/backup';
import { DEFAULT_SETTINGS } from '../src/core/types';
import { performanceReport } from '../src/core/report';
import { parseImport } from '../src/core/importers';

beforeEach(async () => {
  await db.delete();
  await db.open();
});

describe('dados iniciais', () => {
  it('cria os 10 cartões do diagnóstico como novos, sem histórico, uma única vez', async () => {
    expect(await repo.ensureSeeded()).toBe(true);
    const cards = await db.cards.toArray();
    expect(cards).toHaveLength(10);
    expect(cards.every((c) => c.state === 0 && c.srs.reps === 0 && c.srs.last_review === null)).toBe(true);
    expect(cards.every((c) => c.translation && c.nuance && c.examples.length >= 2)).toBe(true);
    expect(await db.reviews.count()).toBe(0);
    expect(await repo.ensureSeeded()).toBe(false);
    expect(await db.cards.count()).toBe(10);
  });
});

describe('persistência', () => {
  it('dados sobrevivem ao fechar e reabrir o banco', async () => {
    await repo.ensureSeeded();
    const [c] = await db.cards.toArray();
    await repo.recordReview(c, 3, DEFAULT_SETTINGS, { durationMs: 8000, mode: 'recognition' });
    await repo.saveSettings({ newPerDay: 15 });
    db.close();
    const reopened = new MegaDB();
    await reopened.open();
    expect(await reopened.cards.count()).toBe(10);
    expect(await reopened.reviews.count()).toBe(1);
    const again = await reopened.cards.get(c.id);
    expect(again!.srs.reps).toBe(1);
    expect(((await reopened.meta.get('settings'))!.value as { newPerDay: number }).newPerDay).toBe(15);
    reopened.close();
    await db.open();
  });
  it('desfazer revisão restaura o estado exato', async () => {
    await repo.ensureSeeded();
    const [c] = await db.cards.toArray();
    const { log } = await repo.recordReview(c, 1, DEFAULT_SETTINGS, { durationMs: 1000, mode: 'cloze' });
    const restored = await repo.undoReview(log);
    expect(restored!.srs).toEqual(c.srs);
    expect(await db.reviews.count()).toBe(0);
  });
  it('lixeira, restauração e exclusão definitiva', async () => {
    await repo.ensureSeeded();
    const [a, b] = await db.cards.toArray();
    await repo.recordReview(a, 3, DEFAULT_SETTINGS, { durationMs: 1000, mode: 'recognition' });
    await repo.softDeleteCards([a.id, b.id]);
    expect((await db.cards.get(a.id))!.deletedAt).not.toBeNull();
    await repo.restoreCards([b.id]);
    expect((await db.cards.get(b.id))!.deletedAt).toBeNull();
    await repo.purgeCards([a.id]);
    expect(await db.cards.get(a.id)).toBeUndefined();
    expect(await db.reviews.where('cardId').equals(a.id).count()).toBe(0);
  });
});

describe('backup', () => {
  it('exporta, valida e restaura integralmente (incluindo áudio)', async () => {
    await repo.ensureSeeded();
    const cards = await db.cards.toArray();
    await repo.recordReview(cards[0], 3, DEFAULT_SETTINGS, { durationMs: 5000, mode: 'recognition' });
    const audioId = await repo.saveMedia(new Blob([new Uint8Array([1, 2, 3, 250])], { type: 'audio/mpeg' }), 'a.mp3');
    await repo.updateCard(cards[1].id, { audioId });
    await repo.addText({ title: 'T', content: 'Some text.' });
    const backup = await repo.exportBackup();
    const json = JSON.stringify(backup);

    await db.delete();
    await db.open();
    expect(await db.cards.count()).toBe(0);

    const v = validateBackup(JSON.parse(json));
    expect(v.ok).toBe(true);
    await repo.restoreBackup(v.data!, 'replace');
    expect(await db.cards.count()).toBe(10);
    expect(await db.reviews.count()).toBe(1);
    expect(await db.texts.count()).toBe(1);
    const media = await db.media.get(audioId);
    expect(new Uint8Array(await media!.blob.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 250]));
    expect(await db.snapshots.count()).toBe(1); // cópia de segurança antes de restaurar
  });
  it('rejeita arquivos inválidos e ignora registros corrompidos', () => {
    expect(validateBackup({ foo: 1 }).ok).toBe(false);
    expect(validateBackup('x').ok).toBe(false);
    const v = validateBackup({ format: 'mega-english-backup', schemaVersion: 1, cards: [{ id: 'x' }], reviews: [], texts: [] });
    expect(v.ok).toBe(true);
    expect(v.data!.cards).toHaveLength(0);
    expect(v.warnings.length).toBe(1);
  });
  it('mesclar mantém o progresso mais recente de cada lado', async () => {
    await repo.ensureSeeded();
    const [a, b] = await db.cards.toArray();
    const snapshot = await repo.exportBackup({ includeMedia: false });
    // Dispositivo "local" revisa A; o "remoto" (snapshot alterado) edita B e revisa com data posterior.
    await repo.recordReview(a, 3, DEFAULT_SETTINGS, { durationMs: 1000, mode: 'recognition' });
    const remoteB = snapshot.cards.find((c) => c.id === b.id)!;
    remoteB.meaning = 'editado remotamente';
    remoteB.updatedAt = Date.now() + 5000;
    const stats = await repo.mergeData(snapshot);
    expect(stats.cardsUpdated).toBe(1);
    expect((await db.cards.get(b.id))!.meaning).toBe('editado remotamente');
    expect((await db.cards.get(a.id))!.srs.reps).toBe(1); // revisão local preservada
  });
});

describe('importação → banco', () => {
  it('importa textos com cartões ligados', async () => {
    const r = parseImport(JSON.stringify({ texts: [{ title: 'Story', content: 'It crumbled.', cards: [{ sentence: 'It crumbled.', target: 'crumble', meaning: 'desmoronar' }] }] }));
    const res = await repo.importPlan({
      texts: r.texts.map((t, index) => ({ draft: t.draft, index })),
      cards: r.cards.map((c) => ({ draft: c.draft, textIndex: c.textIndex })),
    });
    expect(res).toEqual({ cards: 1, texts: 1 });
    const t = (await db.texts.toArray())[0];
    expect((await db.cards.toArray())[0].textId).toBe(t.id);
  });
});

describe('relatório para o ChatGPT', () => {
  it('usa dados reais e lista dificuldades', async () => {
    await repo.ensureSeeded();
    const cards = await db.cards.toArray();
    let c = cards[0];
    const t0 = Date.now() - 10 * 86400000;
    c = (await repo.recordReview(c, 4, DEFAULT_SETTINGS, { durationMs: 1000, mode: 'recognition', now: t0 })).card;
    c = (await repo.recordReview(c, 1, DEFAULT_SETTINGS, { durationMs: 1000, mode: 'recognition', now: c.due + 1000 })).card;
    const report = performanceReport({
      cards: await db.cards.toArray(), reviews: await db.reviews.toArray(), study: [], texts: [], settings: DEFAULT_SETTINGS,
    });
    expect(report).toContain('Expressões mineradas: 10');
    expect(report).toContain(c.target);
    expect(report).toMatch(/Vocabulário ainda não consolidado/);
  });
});
