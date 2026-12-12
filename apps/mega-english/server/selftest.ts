/** Teste do servidor MCP com o cliente oficial do SDK. Uso: npm run mcp:test */
import { spawn } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { decode } from './store';

const SECRET = 'test-secret-0123456789abcdef';
const PORT = 8799;
const dir = mkdtempSync(join(tmpdir(), 'me-mcp-'));
const file = join(dir, 'data.txt');
if (process.argv[2]) copyFileSync(process.argv[2], file);

const child = spawn(process.execPath, ['--import', 'tsx', 'server/mcp.ts'], {
  env: { ...process.env, MCP_SECRET: SECRET, DATA_FILE: file, PORT: String(PORT), GITHUB_TOKEN: '', GIST_ID: '' },
  stdio: ['ignore', 'pipe', 'inherit'],
});
await new Promise<void>((r) => child.stdout!.on('data', (d) => String(d).includes('ouvindo') && r()));

const text = (r: any) => (r.content as { text: string }[]).map((c) => c.text).join('\n');
try {
  const denied = await fetch(`http://localhost:${PORT}/mcp`, { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } });
  assert.equal(denied.status, 401);
  const wrong = await fetch(`http://localhost:${PORT}/mcp/errado`, { method: 'POST', body: '{}' });
  assert.equal(wrong.status, 401);
  console.log('✓ sem segredo → 401');

  for (const mode of ['bearer', 'path'] as const) {
    const url = new URL(mode === 'bearer' ? `http://localhost:${PORT}/mcp` : `http://localhost:${PORT}/mcp/${SECRET}`);
    const transport = new StreamableHTTPClientTransport(url, mode === 'bearer' ? { requestInit: { headers: { Authorization: `Bearer ${SECRET}` } } } : {});
    const client = new Client({ name: 'selftest', version: '1.0.0' });
    await client.connect(transport);
    const tools = (await client.listTools()).tools.map((t) => t.name).sort();
    assert.deepEqual(tools, ['add_cards', 'add_text', 'get_due_cards', 'get_learning_statistics', 'get_review_history', 'get_weak_vocabulary', 'search_vocabulary']);
    console.log(`✓ ${mode}: ${tools.length} ferramentas`);
    await client.close();
  }

  const client = new Client({ name: 'selftest', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`http://localhost:${PORT}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${SECRET}` } } }));
  const before = decode(readFileSync(file, 'utf8')).cards.length;

  const add = text(
    await client.callTool({
      name: 'add_cards',
      arguments: {
        cards: [
          { sentence: 'His argument was riddled with errors.', target: 'riddled with', meaning: 'repleto de' },
          { sentence: 'The deal fell through at the last minute.', target: 'fall through', highlight: 'fell through', meaning: 'não se concretizar', level: 'B2', tags: ['phrasal-verb'] },
        ],
      },
    }),
  );
  assert.match(add, /Adicionados: 1/);
  assert.match(add, /Ignorados \(1\)/);
  assert.equal(decode(readFileSync(file, 'utf8')).cards.length, before + 1);
  console.log('✓ add_cards (1 novo, 1 duplicata ignorada)');

  const t = text(await client.callTool({ name: 'add_text', arguments: { title: 'The Deal', content: 'The deal fell through. They walked away.', level: 'B2', cards: [{ sentence: 'They walked away.', target: 'walk away', highlight: 'walked away', meaning: 'ir embora, desistir' }] } }));
  assert.match(t, /1 sentença/);
  console.log('✓ add_text');

  assert.match(text(await client.callTool({ name: 'search_vocabulary', arguments: { query: 'fell through' } })), /fall through/);
  console.log('✓ search_vocabulary');
  const due = JSON.parse(text(await client.callTool({ name: 'get_due_cards', arguments: {} })));
  assert.ok(typeof due.due_total === 'number' && Array.isArray(due.new));
  console.log(`✓ get_due_cards (${due.due_total} vencidas, ${due.new_available} novas)`);
  text(await client.callTool({ name: 'get_review_history', arguments: { days: 30 } }));
  console.log('✓ get_review_history');
  assert.match(text(await client.callTool({ name: 'get_learning_statistics', arguments: {} })), /relatório de desempenho/);
  console.log('✓ get_learning_statistics');
  text(await client.callTool({ name: 'get_weak_vocabulary', arguments: {} }));
  console.log('✓ get_weak_vocabulary');
  await client.close();
  console.log(`arquivo resultante: ${file}`);
} finally {
  child.kill();
}
