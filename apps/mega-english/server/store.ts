/**
 * Armazenamento do servidor MCP: o MESMO arquivo que o app sincroniza
 * (Gist secreto, gzip + base64). O servidor lê, altera e grava de volta;
 * o app incorpora as mudanças na próxima sincronização.
 */
import { gunzipSync, gzipSync } from 'node:zlib';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { BACKUP_FORMAT, BACKUP_SCHEMA_VERSION, validateBackup, type BackupData } from '../src/core/backup';

export const SYNC_FILE = 'mega-english-sync.json.gz.b64';
export const SYNC_DESCRIPTION = 'Mega English — sincronização (não editar)';

export interface Payload extends BackupData {
  purgedIds: string[];
}

export interface Store {
  load(): Promise<Payload>;
  save(p: Payload): Promise<void>;
  describe(): string;
}

export function emptyPayload(): Payload {
  return {
    format: BACKUP_FORMAT,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    app: 'Mega English',
    exportedAt: new Date().toISOString(),
    settings: {},
    cards: [],
    reviews: [],
    texts: [],
    study: [],
    media: [],
    purgedIds: [],
  };
}

export function decode(content: string): Payload {
  const t = content.trim();
  const json = t.startsWith('{') ? t : gunzipSync(Buffer.from(t, 'base64')).toString('utf8');
  const raw = JSON.parse(json);
  const v = validateBackup(raw);
  if (!v.ok || !v.data) throw new Error(`Dados inválidos: ${v.errors.join(' ')}`);
  return { ...v.data, purgedIds: Array.isArray(raw.purgedIds) ? raw.purgedIds : [] };
}

export function encode(p: Payload): string {
  return gzipSync(Buffer.from(JSON.stringify({ ...p, exportedAt: new Date().toISOString(), device: 'mcp-server' }))).toString('base64');
}

/** Arquivo local (desenvolvimento e testes). */
export class FileStore implements Store {
  constructor(private path: string) {}
  async load() {
    return existsSync(this.path) ? decode(readFileSync(this.path, 'utf8')) : emptyPayload();
  }
  async save(p: Payload) {
    writeFileSync(this.path, encode(p));
  }
  describe() {
    return `arquivo ${this.path}`;
  }
}

/** Gist secreto do GitHub (produção). Token e ID ficam em variáveis de ambiente do servidor. */
export class GistStore implements Store {
  constructor(
    private token: string,
    private gistId: string,
  ) {}

  private async gh(path: string, init: RequestInit = {}) {
    const res = await fetch(`https://api.github.com${path}`, {
      ...init,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${this.token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'mega-english-mcp',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      },
    });
    if (!res.ok) throw new Error(`GitHub ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return res.json() as Promise<Record<string, any>>;
  }

  async load() {
    const g = await this.gh(`/gists/${this.gistId}`);
    const f = g.files?.[SYNC_FILE];
    if (!f) return emptyPayload();
    let content: string = f.content ?? '';
    if (f.truncated && f.raw_url) content = await (await fetch(f.raw_url)).text();
    return decode(content);
  }

  async save(p: Payload) {
    await this.gh(`/gists/${this.gistId}`, { method: 'PATCH', body: JSON.stringify({ files: { [SYNC_FILE]: { content: encode(p) } } }) });
  }

  describe() {
    return `gist ${this.gistId.slice(0, 8)}…`;
  }
}
