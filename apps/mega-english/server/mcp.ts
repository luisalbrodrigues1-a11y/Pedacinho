/**
 * Servidor MCP (Streamable HTTP) do Mega English.
 *
 * Variáveis de ambiente:
 *   MCP_SECRET    obrigatório, ≥ 24 caracteres. Aceito como "Authorization: Bearer <secret>"
 *                 ou no caminho /mcp/<secret> (para clientes que só aceitam URL).
 *   GITHUB_TOKEN  token com permissão de Gists (read/write) — o mesmo tipo usado no app.
 *   GIST_ID       ID do Gist de sincronização (Ajustes → Sincronização no app).
 *   DATA_FILE     alternativa ao Gist: arquivo local (desenvolvimento/testes).
 *   PORT          porta HTTP (padrão 8787).
 */
import { createServer, type IncomingMessage } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { FileStore, GistStore, type Store } from './store';
import { createMcpServer } from './tools';

const SECRET = process.env.MCP_SECRET ?? '';
if (SECRET.length < 24) {
  console.error('Defina MCP_SECRET com pelo menos 24 caracteres (ex.: openssl rand -hex 24).');
  process.exit(1);
}

let store: Store;
if (process.env.GITHUB_TOKEN && process.env.GIST_ID) store = new GistStore(process.env.GITHUB_TOKEN, process.env.GIST_ID);
else if (process.env.DATA_FILE) store = new FileStore(process.env.DATA_FILE);
else {
  console.error('Configure GITHUB_TOKEN + GIST_ID (produção) ou DATA_FILE (desenvolvimento).');
  process.exit(1);
}

function safeEqual(a: string, b: string) {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

function authorized(req: IncomingMessage, url: URL): boolean {
  const auth = req.headers.authorization ?? '';
  if (auth.startsWith('Bearer ') && safeEqual(auth.slice(7).trim(), SECRET)) return true;
  const m = url.pathname.match(/^\/mcp\/([^/]+)\/?$/);
  return Boolean(m && safeEqual(decodeURIComponent(m[1]), SECRET));
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > 2 * 1024 * 1024) throw new Error('Corpo grande demais.');
    chunks.push(c as Buffer);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : undefined;
}

const http = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (url.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok');
    return;
  }
  if (!url.pathname.startsWith('/mcp')) {
    res.writeHead(404).end();
    return;
  }
  if (!authorized(req, url)) {
    res.writeHead(401, { 'Content-Type': 'application/json', 'WWW-Authenticate': 'Bearer' }).end(JSON.stringify({ error: 'unauthorized' }));
    return;
  }
  if (req.method !== 'POST') {
    // Modo sem estado: sem stream GET/DELETE de sessão.
    res.writeHead(405, { Allow: 'POST' }).end();
    return;
  }
  try {
    const body = await readBody(req);
    const server = createMcpServer(store);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => {
      transport.close();
      server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, body);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: (e as Error).message }));
  }
});

const port = Number(process.env.PORT ?? 8787);
http.listen(port, () => console.log(`Mega English MCP ouvindo em :${port} (${store.describe()})`));
