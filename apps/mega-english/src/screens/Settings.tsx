import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ChevronRight, Cloud, Copy, Download, HardDrive, RefreshCw, RotateCcw, ShieldCheck, Upload, Volume2, FileText } from 'lucide-react';
import { formatDateTime } from '../core/dates';
import { validateBackup, type BackupData } from '../core/backup';
import type { DefaultMode, ReviewOrder, ThemePref } from '../core/types';
import { db } from '../db/db';
import { createSnapshot, exportBackup, getMeta, restoreBackup, setMeta, type RestoreMode } from '../db/repo';
import { BackRow, Field, PageHead, Segmented, Sheet, Switch, useConfirm } from '../components/ui';
import { copyText, saveFile, timestampName } from '../lib/files';
import { isIOS, isStandalone, requestPersistence, storageEstimate } from '../lib/platform';
import { navigate } from '../lib/router';
import { useSettings } from '../lib/settings';
import { speak, ttsSupported, useVoices } from '../lib/speech';
import { loadSyncConfig, saveSyncConfig, syncNow, testToken, type SyncConfig } from '../lib/sync';
import { useToast } from '../lib/toast';

export default function Settings() {
  const { settings, update } = useSettings();
  const voices = useVoices(settings.accent);
  const [name, setName] = useState(settings.name);
  useEffect(() => setName(settings.name), [settings.name]);

  return (
    <div className="main">
      <BackRow fallback="/" label="Início" />
      <PageHead title="Ajustes" />

      <div className="list">
        <button className="list-row" onClick={() => navigate('/settings/backup')}>
          <HardDrive className="chev" style={{ color: 'var(--text-2)' }} />
          <span className="grow">
            <span className="title">Backup e dados</span>
            <span className="desc" style={{ display: 'block' }}>
              Exportar, restaurar, cópias automáticas
            </span>
          </span>
          <ChevronRight className="chev" />
        </button>
        <button className="list-row" onClick={() => navigate('/settings/sync')}>
          <Cloud className="chev" style={{ color: 'var(--text-2)' }} />
          <span className="grow">
            <span className="title">Sincronização</span>
            <span className="desc" style={{ display: 'block' }}>
              iPhone ⇄ computador via GitHub Gist (opcional)
            </span>
          </span>
          <ChevronRight className="chev" />
        </button>
        <button className="list-row" onClick={() => navigate('/settings/guide')}>
          <FileText className="chev" style={{ color: 'var(--text-2)' }} />
          <span className="grow">
            <span className="title">Guia e formato de importação</span>
            <span className="desc" style={{ display: 'block' }}>
              Fluxo com o ChatGPT, instalação no iPhone
            </span>
          </span>
          <ChevronRight className="chev" />
        </button>
      </div>

      <h2 className="section-title">Perfil</h2>
      <div className="panel panel-pad">
        <Field label="Seu nome" htmlFor="st-name">
          <input id="st-name" className="input" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && update({ name: name.trim() })} />
        </Field>
      </div>

      <h2 className="section-title">Estudo diário</h2>
      <div className="panel panel-pad stack" style={{ gap: 18 }}>
        <Stepper label="Novas sentenças por dia" value={settings.newPerDay} min={0} max={100} onChange={(v) => update({ newPerDay: v })} />
        <Stepper label="Máximo de revisões por dia" value={settings.maxReviewsPerDay} min={10} max={2000} step={10} onChange={(v) => update({ maxReviewsPerDay: v })} />
        <div className="row between">
          <div className="grow">
            <div style={{ fontWeight: 500 }}>Reduzir novas com carga alta</div>
            <div className="hint small">
              Acima de {settings.loadThreshold} revisões pendentes, novas caem pela metade; acima de {settings.loadThreshold * 2}, pausam.
            </div>
          </div>
          <Switch checked={settings.adaptiveNew} onChange={(v) => update({ adaptiveNew: v })} label="Reduzir novas com carga alta" />
        </div>
        {settings.adaptiveNew && <Stepper label="Limite de carga" value={settings.loadThreshold} min={10} max={500} step={10} onChange={(v) => update({ loadThreshold: v })} />}
        <div className="field">
          <span className="label">Ordem das revisões</span>
          <Segmented<ReviewOrder>
            label="Ordem das revisões"
            value={settings.reviewOrder}
            onChange={(v) => update({ reviewOrder: v })}
            options={[
              { value: 'due', label: 'Atrasadas primeiro' },
              { value: 'retrievability', label: 'Mais esquecidas' },
              { value: 'random', label: 'Aleatória' },
            ]}
          />
        </div>
        <div className="field">
          <span className="label">Modalidade padrão</span>
          <Segmented<DefaultMode>
            label="Modalidade padrão"
            value={settings.defaultMode}
            onChange={(v) => update({ defaultMode: v })}
            options={[
              { value: 'recognition', label: 'Leitura' },
              { value: 'listening', label: 'Listening' },
              { value: 'cloze', label: 'Cloze' },
              { value: 'mixed', label: 'Misto' },
            ]}
          />
        </div>
        <div className="field">
          <span className="label">Retenção desejada (FSRS): {Math.round(settings.desiredRetention * 100)}%</span>
          <input
            type="range"
            min={80}
            max={97}
            step={1}
            value={Math.round(settings.desiredRetention * 100)}
            onChange={(e) => update({ desiredRetention: Number(e.target.value) / 100 })}
            aria-label="Retenção desejada"
          />
          <div className="help">90% é o equilíbrio recomendado. Valores maiores aumentam bastante a carga de revisões.</div>
        </div>
        <Stepper label="Novo dia começa às (h)" value={settings.dayStartHour} min={0} max={12} onChange={(v) => update({ dayStartHour: v })} />
      </div>

      <h2 className="section-title">Voz e áudio</h2>
      <div className="panel panel-pad stack" style={{ gap: 18 }}>
        {!ttsSupported && <p className="hint">Este navegador não oferece síntese de voz.</p>}
        <div className="field">
          <span className="label">Sotaque</span>
          <Segmented
            label="Sotaque"
            value={settings.accent}
            onChange={(v) => update({ accent: v, voiceURI: '' })}
            options={[
              { value: 'en-US', label: 'Americano' },
              { value: 'en-GB', label: 'Britânico' },
            ]}
          />
        </div>
        <Field label="Voz" htmlFor="st-voice" help="No iPhone, baixe vozes melhores em Ajustes → Acessibilidade → Conteúdo Falado → Vozes → Inglês.">
          <select id="st-voice" className="select" value={settings.voiceURI} onChange={(e) => update({ voiceURI: e.target.value })}>
            <option value="">Automática (melhor disponível)</option>
            {voices.map((v) => (
              <option key={v.voiceURI} value={v.voiceURI}>
                {v.name} ({v.lang})
              </option>
            ))}
          </select>
        </Field>
        <div className="field">
          <span className="label">Velocidade: {settings.rate.toFixed(2)}×</span>
          <input type="range" min={0.6} max={1.3} step={0.05} value={settings.rate} onChange={(e) => update({ rate: Number(e.target.value) })} aria-label="Velocidade da voz" />
        </div>
        <div className="row between">
          <span>Reproduzir automaticamente</span>
          <Switch checked={settings.autoPlay} onChange={(v) => update({ autoPlay: v })} label="Reproduzir automaticamente" />
        </div>
        <button className="btn" onClick={() => speak('His curiosity is what sets him apart.', { accent: settings.accent, voiceURI: settings.voiceURI, rate: settings.rate })}>
          <Volume2 /> Testar voz
        </button>
      </div>

      <h2 className="section-title">Aparência</h2>
      <div className="panel panel-pad">
        <Segmented<ThemePref>
          label="Tema"
          value={settings.theme}
          onChange={(v) => update({ theme: v })}
          options={[
            { value: 'system', label: 'Sistema' },
            { value: 'light', label: 'Claro' },
            { value: 'dark', label: 'Escuro' },
          ]}
        />
      </div>

      <p className="hint small" style={{ textAlign: 'center', marginTop: 28 }}>
        Mega English {__APP_VERSION__} · dados guardados neste dispositivo
      </p>
    </div>
  );
}

function Stepper({ label, value, min, max, step = 1, onChange }: { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void }) {
  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  return (
    <div className="row between">
      <span>{label}</span>
      <div className="row" style={{ gap: 4 }}>
        <button className="icon-btn filled" style={{ width: 36, height: 36 }} aria-label={`Diminuir ${label}`} onClick={() => onChange(clamp(value - step))}>
          −
        </button>
        <input
          className="input"
          style={{ width: 64, minHeight: 36, padding: '4px 6px', textAlign: 'center' }}
          inputMode="numeric"
          value={value}
          aria-label={label}
          onChange={(e) => {
            const n = Number(e.target.value.replace(/\D/g, ''));
            if (!Number.isNaN(n)) onChange(clamp(n));
          }}
        />
        <button className="icon-btn filled" style={{ width: 36, height: 36 }} aria-label={`Aumentar ${label}`} onClick={() => onChange(clamp(value + step))}>
          +
        </button>
      </div>
    </div>
  );
}

/* ------------------------------- Backup ---------------------------------- */

export function BackupSettings() {
  const toast = useToast();
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{ data: BackupData; warnings: string[]; name: string } | null>(null);
  const [est, setEst] = useState<{ usage: number; quota: number } | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const snapshots = useLiveQuery(() => db.snapshots.orderBy('createdAt').reverse().toArray(), []);
  const lastBackup = useLiveQuery(() => getMeta<number>('lastBackupAt', 0), []);
  const counts = useLiveQuery(async () => ({ cards: await db.cards.count(), reviews: await db.reviews.count(), texts: await db.texts.count(), media: await db.media.count() }), []);

  useEffect(() => {
    storageEstimate().then(setEst);
    navigator.storage?.persisted?.().then(setPersisted).catch(() => setPersisted(null));
  }, []);

  const doExport = async (includeMedia: boolean) => {
    setBusy(true);
    try {
      const data = await exportBackup({ includeMedia });
      const res = await saveFile(timestampName('mega-english-backup', 'json'), JSON.stringify(data), 'application/json');
      await setMeta('lastBackupAt', Date.now());
      toast(res === 'shared' ? 'Backup pronto: escolha “Salvar em Arquivos”.' : 'Backup baixado.');
    } catch (e) {
      if ((e as DOMException).name !== 'AbortError') toast(`Falha no backup: ${(e as Error).message}`, { kind: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const doRestore = async (mode: RestoreMode) => {
    if (!pending) return;
    if (
      mode === 'replace' &&
      !(await confirm({
        title: 'Substituir todos os dados?',
        text: 'Os dados atuais serão trocados pelos do backup. Uma cópia de segurança interna é criada antes, para você poder voltar.',
        confirm: 'Substituir',
        danger: true,
      }))
    )
      return;
    setBusy(true);
    try {
      const s = await restoreBackup(pending.data, mode);
      toast(mode === 'replace' ? `Restaurado: ${s.cardsAdded} cartões, ${s.reviewsAdded} revisões.` : `Mesclado: +${s.cardsAdded} cartões, ${s.cardsUpdated} atualizados, +${s.reviewsAdded} revisões.`);
      setPending(null);
    } catch (e) {
      toast(`Falha ao restaurar: ${(e as Error).message}`, { kind: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;

  return (
    <div className="main">
      <BackRow fallback="/settings" label="Ajustes" />
      <PageHead title="Backup e dados" sub={lastBackup ? `Último backup: ${formatDateTime(lastBackup)}` : 'Nenhum backup exportado ainda.'} />

      <div className="panel panel-pad stack">
        <div className="notice">
          <ShieldCheck />
          <div className="grow small">
            <b>Onde ficam seus dados.</b> No banco local do navegador (IndexedDB), apenas neste dispositivo — nada é enviado a servidores. Limitações: apagar os
            dados do site, reinstalar o app ou trocar de aparelho remove tudo; no iPhone, o Safari pode apagar dados de sites não usados por 7 dias,{' '}
            <b>exceto</b> quando o app está na Tela de Início. Por isso: instale o app e exporte backups regularmente (ex.: para o iCloud Drive).
          </div>
        </div>
        <dl className="kv">
          <dt>Cartões · revisões · textos · áudios</dt>
          <dd>{counts ? `${counts.cards} · ${counts.reviews} · ${counts.texts} · ${counts.media}` : '…'}</dd>
          <dt>Espaço usado</dt>
          <dd>{est ? `${mb(est.usage)} de ${mb(est.quota)}` : '—'}</dd>
          <dt>Armazenamento persistente</dt>
          <dd>{persisted === null ? 'não informado' : persisted ? 'sim' : 'não'}</dd>
          <dt>Instalado como app</dt>
          <dd>{isStandalone() ? 'sim' : 'não'}</dd>
        </dl>
        {persisted === false && (
          <button
            className="btn sm"
            onClick={async () => {
              const ok = await requestPersistence();
              setPersisted(ok);
              await setMeta('storagePersisted', ok);
              toast(ok ? 'Armazenamento persistente ativado.' : 'O navegador recusou. Instalar o app na Tela de Início ajuda.');
            }}
          >
            Pedir armazenamento persistente
          </button>
        )}
        {isIOS() && !isStandalone() && (
          <p className="hint small" style={{ margin: 0 }}>
            Para instalar: no Safari, toque em Compartilhar → <b>Adicionar à Tela de Início</b>.
          </p>
        )}
      </div>

      <h2 className="section-title">Exportar</h2>
      <div className="panel panel-pad stack">
        <button className="btn primary" disabled={busy} onClick={() => doExport(true)}>
          <Download /> Exportar backup completo
        </button>
        <button className="btn" disabled={busy} onClick={() => doExport(false)}>
          Exportar sem áudios (menor)
        </button>
        <p className="hint small" style={{ margin: 0 }}>
          Arquivo JSON com cartões, histórico completo de revisões (FSRS), textos, tempo de estudo, ajustes e áudios. Não inclui o token de sincronização.
        </p>
      </div>

      <h2 className="section-title">Restaurar</h2>
      <div className="panel panel-pad stack">
        <button className="btn" disabled={busy} onClick={() => fileRef.current?.click()}>
          <Upload /> Escolher arquivo de backup
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            try {
              const v = validateBackup(JSON.parse(await f.text()));
              if (!v.ok || !v.data) return toast(v.errors.join(' '), { kind: 'error' });
              setPending({ data: v.data, warnings: v.warnings, name: f.name });
            } catch {
              toast('Arquivo inválido: não é um JSON legível.', { kind: 'error' });
            }
          }}
        />
        <p className="hint small" style={{ margin: 0 }}>
          “Mesclar” combina o backup com os dados atuais (mantém o progresso mais recente de cada cartão). “Substituir” troca tudo.
        </p>
      </div>

      <h2 className="section-title">
        <span>Cópias automáticas</span>
        <button
          className="link"
          style={{ color: 'var(--accent-text)' }}
          onClick={async () => {
            await createSnapshot('Manual');
            toast('Cópia criada.');
          }}
        >
          Criar agora
        </button>
      </h2>
      <div className="list">
        {!snapshots?.length ? (
          <p className="hint" style={{ padding: 16, margin: 0 }}>
            Criadas automaticamente uma vez por dia e antes de importações e restaurações (últimas 10, sem áudio). Protegem contra erros de uso — não contra a perda
            do armazenamento do navegador.
          </p>
        ) : (
          snapshots.map((s) => (
            <div key={s.id} className="list-row">
              <span className="grow">
                <span className="title">{formatDateTime(s.createdAt)}</span>
                <span className="desc" style={{ display: 'block' }}>
                  {s.reason} · {s.cards} cartões · {s.reviews} revisões
                </span>
              </span>
              <button
                className="btn sm"
                onClick={async () => {
                  if (!(await confirm({ title: 'Voltar a esta cópia?', text: 'Cartões, revisões e textos voltam ao estado desta cópia. Os áudios atuais são mantidos. Uma nova cópia do estado atual é criada antes.', confirm: 'Restaurar', danger: true })))
                    return;
                  const v = validateBackup(JSON.parse(s.data));
                  if (!v.data) return toast('Cópia corrompida.', { kind: 'error' });
                  await restoreBackup(v.data, 'replace', { keepMedia: true });
                  toast('Dados restaurados.');
                }}
              >
                <RotateCcw /> Restaurar
              </button>
            </div>
          ))
        )}
      </div>

      <Sheet open={!!pending} onClose={() => setPending(null)} title="Restaurar backup" labelledBy="restore-sheet" className="dialog">
        {pending && (
          <div className="stack">
            <dl className="kv">
              <dt>Arquivo</dt>
              <dd style={{ wordBreak: 'break-all' }}>{pending.name}</dd>
              <dt>Criado em</dt>
              <dd>{formatDateTime(Date.parse(pending.data.exportedAt))}</dd>
              <dt>Cartões</dt>
              <dd>{pending.data.cards.length}</dd>
              <dt>Revisões</dt>
              <dd>{pending.data.reviews.length}</dd>
              <dt>Textos · áudios</dt>
              <dd>
                {pending.data.texts.length} · {pending.data.media.length}
              </dd>
            </dl>
            {pending.warnings.length > 0 && (
              <div className="issues">
                {pending.warnings.slice(0, 5).map((w, i) => (
                  <span key={i} className="w">
                    {w}
                  </span>
                ))}
              </div>
            )}
            <div className="grid-2">
              <button className="btn" disabled={busy} onClick={() => doRestore('merge')}>
                Mesclar
              </button>
              <button className="btn danger" disabled={busy} onClick={() => doRestore('replace')}>
                Substituir
              </button>
            </div>
          </div>
        )}
      </Sheet>
    </div>
  );
}

/* ----------------------------- Sincronização ----------------------------- */

export function SyncSettings() {
  const toast = useToast();
  const confirm = useConfirm();
  const [cfg, setCfg] = useState<SyncConfig>(loadSyncConfig);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const on = () => setCfg(loadSyncConfig());
    window.addEventListener('me-sync-changed', on);
    return () => window.removeEventListener('me-sync-changed', on);
  }, []);

  const connect = async () => {
    setBusy(true);
    try {
      const login = await testToken(token.trim());
      saveSyncConfig({ ...loadSyncConfig(), token: token.trim() });
      setToken('');
      toast(`Conectado como ${login}. Sincronizando…`);
      const r = await syncNow();
      toast(r);
    } catch (e) {
      toast((e as Error).message, { kind: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="main">
      <BackRow fallback="/settings" label="Ajustes" />
      <PageHead title="Sincronização" sub="Opcional, gratuita e sob seu controle." />

      {!cfg.token ? (
        <div className="panel panel-pad stack">
          <p className="hint" style={{ margin: 0 }}>
            Mantém iPhone e computador com os mesmos dados usando um <b>Gist secreto</b> na sua conta do GitHub. O token fica guardado somente neste dispositivo e
            os dados vão direto do navegador para o GitHub.
          </p>
          <ol className="hint small" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7 }}>
            <li>
              Em github.com → Settings → Developer settings → <b>Fine-grained tokens</b>, crie um token.
            </li>
            <li>
              Em <i>Account permissions</i>, dê a <b>Gists</b> acesso “Read and write”. Nenhuma outra permissão é necessária.
            </li>
            <li>Cole o token abaixo. Repita em cada dispositivo (o mesmo Gist é encontrado automaticamente).</li>
          </ol>
          <input
            className="input"
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="github_pat_…"
            autoCapitalize="none"
            autoComplete="off"
            aria-label="Token do GitHub"
          />
          <button className="btn primary" disabled={busy || token.trim().length < 20} onClick={connect}>
            Conectar e sincronizar
          </button>
          <p className="hint small" style={{ margin: 0 }}>
            Áudios anexados não são sincronizados (use o backup completo para levá-los).
          </p>
        </div>
      ) : (
        <div className="panel panel-pad stack">
          <dl className="kv">
            <dt>Gist</dt>
            <dd style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }}>
              {cfg.gistId ? (
                <button
                  className="link-btn"
                  title="Copiar ID do Gist (usado pelo servidor MCP)"
                  onClick={async () => toast((await copyText(cfg.gistId)) ? 'ID do Gist copiado.' : 'Não foi possível copiar.')}
                >
                  {cfg.gistId.slice(0, 10)}… <Copy size={12} aria-hidden />
                </button>
              ) : (
                'será criado'
              )}
            </dd>
            <dt>Última sincronização</dt>
            <dd>{cfg.lastSyncAt ? formatDateTime(cfg.lastSyncAt) : 'nunca'}</dd>
          </dl>
          {cfg.lastResult && <p className="hint small" style={{ margin: 0 }}>{cfg.lastResult}</p>}
          <div className="row between">
            <span>Sincronizar automaticamente</span>
            <Switch checked={cfg.auto} onChange={(v) => saveSyncConfig({ ...cfg, auto: v })} label="Sincronizar automaticamente" />
          </div>
          <p className="hint small" style={{ margin: 0 }}>Ao abrir o app e ao sair dele (quando houver conexão).</p>
          <button
            className="btn primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                toast(await syncNow());
              } catch (e) {
                toast((e as Error).message, { kind: 'error' });
              } finally {
                setBusy(false);
              }
            }}
          >
            <RefreshCw /> Sincronizar agora
          </button>
          <button
            className="btn ghost danger"
            onClick={async () => {
              if (!(await confirm({ title: 'Desconectar?', text: 'O token é apagado deste dispositivo. Seus dados locais e o Gist continuam intactos.', confirm: 'Desconectar', danger: true }))) return;
              saveSyncConfig({ token: '', gistId: '', auto: true, lastSyncAt: 0, lastResult: '' });
            }}
          >
            Desconectar este dispositivo
          </button>
        </div>
      )}
    </div>
  );
}
