/**
 * Sincronização opcional entre dispositivos via GitHub Gist secreto.
 *
 * - Gratuita; exige apenas um token pessoal do GitHub com permissão de Gists.
 * - O token fica SOMENTE neste dispositivo (localStorage), nunca no código
 *   nem nos backups. As requisições vão direto do navegador para api.github.com.
 * - Conteúdo comprimido (gzip + base64). Áudios não são sincronizados.
 * - Mesclagem: cartões/textos pela edição/revisão mais recente; revisões por união.
 */
import { validateBackup, type BackupData } from '../core/backup';
import { db } from '../db/db';
import { exportBackup, getMeta, mergeData, setMeta } from '../db/repo';

export const SYNC_FILE = 'mega-english-sync.json.gz.b64';
export const SYNC_DESCRIPTION = 'Mega English — sincronização (não editar)';
const LS_KEY = 'me-sync';

export interface SyncConfig {
  token: string;
  gistId: string;
  auto: boolean;
  lastSyncAt: number;
  lastResult: string;
}

export function loadSyncConfig(): SyncConfig {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) return { token: '', gistId: '', auto: true, lastSyncAt: 0, lastResult: '', ...JSON.parse(raw) };
  } catch {
    /* ignore */
  }
  return { token: '', gistId: '', auto: true, lastSyncAt: 0, lastResult: '' };
}

export function saveSyncConfig(c: SyncConfig) {
  localStorage.setItem(LS_KEY, JSON.stringify(c));
  window.dispatchEvent(new Event('me-sync-changed'));
}

export interface SyncPayload extends BackupData {
  purgedIds: string[];
}

/* --------------------------- Codificação --------------------------------- */

async function gzip(text: string): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function gunzip(bytes: Uint8Array): Promise<string> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
}

function toB64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function fromB64(s: string): Uint8Array {
  const bin = atob(s.trim());
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function encodePayload(p: SyncPayload): Promise<string> {
  if (typeof CompressionStream === 'undefined') return JSON.stringify(p);
  return toB64(await gzip(JSON.stringify(p)));
}

export async function decodePayload(content: string): Promise<SyncPayload> {
  const t = content.trim();
  const json = t.startsWith('{') ? t : await gunzip(fromB64(t));
  return JSON.parse(json) as SyncPayload;
}

/* ------------------------------ GitHub ----------------------------------- */

async function gh(token: string, path: string, init: RequestInit = {}) {
  const res = await fetch(`https://api.github.com${path}`, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
    cache: 'no-store',
  });
  if (res.status === 401) throw new Error('Token inválido ou expirado.');
  if (res.status === 403) throw new Error('Sem permissão: o token precisa de acesso de leitura e escrita a Gists.');
  if (res.status === 404) throw new Error('Gist não encontrado.');
  if (!res.ok) throw new Error(`GitHub respondeu ${res.status}.`);
  return res.json();
}

interface GistFile {
  content?: string;
  truncated?: boolean;
  raw_url?: string;
}

async function readGistFile(token: string, gistId: string): Promise<string | null> {
  const g = await gh(token, `/gists/${gistId}`);
  const f: GistFile | undefined = g.files?.[SYNC_FILE];
  if (!f) return null;
  if (f.truncated && f.raw_url) {
    const r = await fetch(f.raw_url, { cache: 'no-store' });
    if (!r.ok) throw new Error('Falha ao baixar o arquivo de sincronização.');
    return r.text();
  }
  return f.content ?? null;
}

async function findGist(token: string): Promise<string | null> {
  for (let page = 1; page <= 5; page++) {
    const list = (await gh(token, `/gists?per_page=100&page=${page}`)) as { id: string; description: string; files: Record<string, unknown> }[];
    const hit = list.find((g) => g.files?.[SYNC_FILE] || g.description === SYNC_DESCRIPTION);
    if (hit) return hit.id;
    if (list.length < 100) break;
  }
  return null;
}

export async function testToken(token: string): Promise<string> {
  const u = await gh(token, '/user');
  return u.login as string;
}

/* ------------------------------ Sincronizar ------------------------------ */

let running: Promise<string> | null = null;

export function syncNow(): Promise<string> {
  if (!running) running = doSync().finally(() => (running = null));
  return running;
}

async function doSync(): Promise<string> {
  const cfg = loadSyncConfig();
  if (!cfg.token) throw new Error('Sincronização não configurada.');
  if (!navigator.onLine) throw new Error('Sem conexão.');
  let gistId = cfg.gistId || (await findGist(cfg.token)) || '';
  let summary = 'Enviado.';

  if (gistId) {
    const content = await readGistFile(cfg.token, gistId);
    if (content) {
      const remote = await decodePayload(content);
      const v = validateBackup(remote);
      if (!v.ok || !v.data) throw new Error(`Dados remotos inválidos: ${v.errors.join(' ')}`);
      // Exclusões definitivas propagam entre dispositivos.
      const localPurged = new Set(await getMeta<string[]>('purgedIds', []));
      const remotePurged = Array.isArray(remote.purgedIds) ? remote.purgedIds : [];
      const allPurged = [...new Set([...localPurged, ...remotePurged])];
      await setMeta('purgedIds', allPurged.slice(-5000));
      const purged = new Set(allPurged);
      const toDelete = (await db.cards.bulkGet([...purged])).filter(Boolean).map((c) => c!.id);
      if (toDelete.length) {
        await db.transaction('rw', db.cards, db.reviews, async () => {
          await db.cards.bulkDelete(toDelete);
          await db.reviews.where('cardId').anyOf(toDelete).delete();
        });
      }
      const stats = await mergeData({
        cards: v.data.cards.filter((c) => !purged.has(c.id)),
        texts: v.data.texts,
        reviews: v.data.reviews.filter((r) => !purged.has(r.cardId)),
        study: v.data.study,
      });
      const recv = stats.cardsAdded + stats.cardsUpdated + stats.textsAdded + stats.textsUpdated + stats.reviewsAdded;
      summary = recv
        ? `Recebidos: ${stats.cardsAdded} cartões novos, ${stats.cardsUpdated} atualizados, ${stats.reviewsAdded} revisões${stats.textsAdded + stats.textsUpdated ? `, ${stats.textsAdded + stats.textsUpdated} textos` : ''}.`
        : 'Tudo em dia.';
    }
  }

  const local = await exportBackup({ includeMedia: false });
  const payload: SyncPayload = { ...local, media: [], purgedIds: await getMeta<string[]>('purgedIds', []) };
  const body = { files: { [SYNC_FILE]: { content: await encodePayload(payload) } } };
  if (gistId) {
    await gh(cfg.token, `/gists/${gistId}`, { method: 'PATCH', body: JSON.stringify(body) });
  } else {
    const g = await gh(cfg.token, '/gists', { method: 'POST', body: JSON.stringify({ ...body, description: SYNC_DESCRIPTION, public: false }) });
    gistId = g.id;
    summary = 'Gist secreto criado e dados enviados.';
  }
  saveSyncConfig({ ...loadSyncConfig(), gistId, lastSyncAt: Date.now(), lastResult: summary });
  return summary;
}
