/**
 * Ponte app ⇄ servidor MCP: o app grava o payload de sincronização, o servidor
 * adiciona cartões no mesmo arquivo e o app os incorpora na sincronização seguinte.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { db } from '../../src/db/db';
import { DEFAULT_SETTINGS } from '../../src/core/types';
import * as repo from '../../src/db/repo';
import { decodePayload, encodePayload } from '../../src/lib/sync';
import { decode, encode, FileStore } from '../../server/store';
import { createMcpServer } from '../../server/tools';

beforeEach(async () => {
  await db.delete();
  await db.open();
});

async function connect(file: string) {
  const server = createMcpServer(new FileStore(file));
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '1.0.0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}

const textOf = (r: unknown) => ((r as { content: { text: string }[] }).content).map((c) => c.text).join('\n');

describe('app ⇄ servidor MCP', () => {
  it('codificação do app e do servidor são compatíveis nos dois sentidos', async () => {
    await repo.ensureSeeded();
    const local = { ...(await repo.exportBackup({ includeMedia: false })), purgedIds: ['x'] };
    const fromApp = decode(await encodePayload(local));
    expect(fromApp.cards).toHaveLength(10);
    expect(fromApp.purgedIds).toEqual(['x']);
    const fromServer = await decodePayload(encode(fromApp));
    expect(fromServer.cards.map((c) => c.id).sort()).toEqual(local.cards.map((c) => c.id).sort());
  });

  it('cartões adicionados pelo servidor chegam ao app; duplicatas são ignoradas', async () => {
    await repo.ensureSeeded();
    const file = join(mkdtempSync(join(tmpdir(), 'me-rt-')), 'sync.txt');
    writeFileSync(file, await encodePayload({ ...(await repo.exportBackup({ includeMedia: false })), purgedIds: [] }));

    const client = await connect(file);
    const out = textOf(
      await client.callTool({
        name: 'add_cards',
        arguments: {
          cards: [
            { sentence: 'The deal fell through at the last minute.', target: 'fall through', highlight: 'fell through', meaning: 'não se concretizar', level: 'B2' },
            { sentence: 'His argument was riddled with errors.', target: 'riddled with', meaning: 'repleto de' },
          ],
        },
      }),
    );
    expect(out).toMatch(/Adicionados: 1/);
    await client.close();

    const remote = await decodePayload(readFileSync(file, 'utf8'));
    const stats = await repo.mergeData(remote);
    expect(stats).toBeTruthy();
    const cards = await db.cards.toArray();
    expect(cards).toHaveLength(11);
    const added = cards.find((c) => c.target === 'fall through')!;
    expect(added.state).toBe(0);
    expect(added.srs.reps).toBe(0);
    expect(added.highlight).toBe('fell through');
  });

  it('get_weak_vocabulary e get_due_cards leem o estado sincronizado', async () => {
    await repo.ensureSeeded();
    let [c] = await db.cards.toArray();
    const t0 = Date.now() - 3 * 86_400_000;
    for (let i = 0; i < 3; i++) c = (await repo.recordReview(c, 1, DEFAULT_SETTINGS, { mode: 'recognition', durationMs: 4000, now: t0 + i * 600_000 })).card;
    const file = join(mkdtempSync(join(tmpdir(), 'me-rt-')), 'sync.txt');
    writeFileSync(file, await encodePayload({ ...(await repo.exportBackup({ includeMedia: false })), purgedIds: [] }));

    const client = await connect(file);
    expect(textOf(await client.callTool({ name: 'get_weak_vocabulary', arguments: {} }))).toContain(c.target);
    const due = JSON.parse(textOf(await client.callTool({ name: 'get_due_cards', arguments: {} })));
    expect(due.new_available).toBeGreaterThan(0);
    await client.close();
  });
});
