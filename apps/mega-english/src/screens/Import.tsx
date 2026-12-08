import { useMemo, useRef, useState } from 'react';
import { Check, ClipboardPaste, Copy, FileUp } from 'lucide-react';
import { DuplicateIndex, DUPLICATE_LABEL, type DuplicateKind } from '../core/duplicates';
import { parseImport, type ImportFormat, type ParseResult } from '../core/importers';
import { IMPORT_FORMAT_PROMPT } from '../core/report';
import { createSnapshot, importPlan } from '../db/repo';
import { BackRow, Segmented } from '../components/ui';
import { useCards, useTexts } from '../lib/data';
import { copyText } from '../lib/files';
import { navigate } from '../lib/router';
import { useToast } from '../lib/toast';
import { normalize } from '../core/text';

type FormatChoice = 'auto' | ImportFormat;

interface Row {
  key: string;
  dup: { kind: DuplicateKind; with: string; inBatch: boolean } | null;
}

export default function Import() {
  const cards = useCards();
  const texts = useTexts();
  const toast = useToast();
  const [raw, setRaw] = useState('');
  const [format, setFormat] = useState<FormatChoice>('auto');
  const [result, setResult] = useState<ParseResult | null>(null);
  const [include, setInclude] = useState<Set<string>>(new Set());
  const [includeTexts, setIncludeTexts] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const rows: Row[] = useMemo(() => {
    if (!result || !cards) return [];
    const idx = new DuplicateIndex(cards.filter((c) => !c.deletedAt).map((c) => ({ sentence: c.sentence, target: c.target, src: 'db' as const })));
    return result.cards.map((pc, i) => {
      const key = `c${i}`;
      if (pc.errors.length) return { key, dup: null };
      const m = idx.find(pc.draft)[0];
      const row: Row = { key, dup: m ? { kind: m.kind, with: `“${m.item.sentence}” (${m.item.target})`, inBatch: (m.item as { src: string }).src === 'batch' } : null };
      idx.add({ sentence: pc.draft.sentence, target: pc.draft.target, src: 'batch' as unknown as 'db' });
      return row;
    });
  }, [result, cards]);

  const existingTitles = useMemo(() => new Set((texts ?? []).filter((t) => !t.deletedAt).map((t) => normalize(t.title))), [texts]);

  function preview() {
    const r = parseImport(raw, format === 'auto' ? undefined : format);
    setResult(r);
    if (r.fatal) return;
    const idx = new DuplicateIndex((cards ?? []).filter((c) => !c.deletedAt));
    const inc = new Set<string>();
    r.cards.forEach((pc, i) => {
      if (pc.errors.length) return;
      const m = idx.find(pc.draft)[0];
      if (!m || (m.kind !== 'exact' && m.kind !== 'sentence')) inc.add(`c${i}`);
      idx.add({ ...pc.draft } as never);
    });
    setInclude(inc);
    setIncludeTexts(new Set(r.texts.map((t, i) => (t.errors.length ? -1 : i)).filter((i) => i >= 0)));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function doImport() {
    if (!result) return;
    setBusy(true);
    try {
      await createSnapshot('Antes de importação em lote');
      const plan = {
        texts: result.texts.map((t, index) => ({ draft: t.draft, index })).filter((t) => includeTexts.has(t.index)),
        cards: result.cards
          .map((c, i) => ({ c, i }))
          .filter(({ i }) => include.has(`c${i}`))
          .map(({ c }) => ({ draft: c.draft, textIndex: c.textIndex !== undefined && includeTexts.has(c.textIndex) ? c.textIndex : undefined })),
      };
      const res = await importPlan(plan);
      toast(`Importados: ${res.cards} cartões${res.texts ? ` e ${res.texts} texto(s)` : ''}.`);
      navigate('/mine', { replace: true });
    } catch (e) {
      toast(`Falha na importação: ${(e as Error).message}`, { kind: 'error' });
    } finally {
      setBusy(false);
    }
  }

  if (result && !result.fatal) {
    const valid = result.cards.filter((c) => !c.errors.length).length;
    const withErrors = result.cards.length - valid;
    const dupCount = rows.filter((r) => r.dup).length;
    return (
      <div className="main">
        <BackRow fallback="/mine" label="Editar entrada" right={null} />
        <header className="page-head">
          <div className="grow">
            <h1>Pré-visualização</h1>
            <p className="sub">
              Formato {result.format?.toUpperCase()} · {result.cards.length} cartões{result.texts.length ? ` · ${result.texts.length} texto(s)` : ''}
            </p>
          </div>
        </header>

        <div className="stats" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
          <div className="stat">
            <div className="label">Válidos</div>
            <div className="value">{valid}</div>
          </div>
          <div className="stat">
            <div className="label">Com erro</div>
            <div className="value" style={{ color: withErrors ? 'var(--danger)' : undefined }}>
              {withErrors}
            </div>
          </div>
          <div className="stat">
            <div className="label">Duplicatas</div>
            <div className="value" style={{ color: dupCount ? 'var(--warning)' : undefined }}>
              {dupCount}
            </div>
          </div>
        </div>
        <p className="hint small" style={{ margin: '10px 4px 0' }}>
          Duplicatas exatas e sentenças repetidas vêm desmarcadas. Mesma expressão em outra sentença é permitido — muitas vezes é exatamente o que você quer
          (novo contexto).
        </p>

        {result.texts.length > 0 && (
          <>
            <h2 className="section-title">Textos</h2>
            <div className="list">
              {result.texts.map((t, i) => {
                const on = includeTexts.has(i);
                const exists = existingTitles.has(normalize(t.draft.title));
                return (
                  <button
                    key={i}
                    className={`preview-item ${on ? '' : 'skip'}`}
                    style={{ width: '100%', textAlign: 'left' }}
                    disabled={t.errors.length > 0}
                    onClick={() =>
                      setIncludeTexts((s) => {
                        const n = new Set(s);
                        if (n.has(i)) n.delete(i);
                        else n.add(i);
                        return n;
                      })
                    }
                  >
                    <span className={`checkbox ${on ? 'on' : ''}`}>{on && <Check />}</span>
                    <span className="grow">
                      <span className="t" style={{ fontWeight: 600 }}>
                        {t.draft.title || '(sem título)'}
                      </span>
                      <span className="small muted" style={{ display: 'block' }}>
                        {[t.draft.level, t.draft.theme, `${t.draft.content.split(/\s+/).filter(Boolean).length} palavras`].filter(Boolean).join(' · ')}
                      </span>
                      <Issues errors={t.errors} warnings={[...t.warnings, ...(exists ? ['Já existe um texto com este título.'] : [])]} />
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        )}

        <h2 className="section-title">
          <span>Cartões</span>
          <span className="row" style={{ gap: 4 }}>
            <button className="link" style={{ color: 'var(--accent-text)' }} onClick={() => setInclude(new Set(result.cards.map((c, i) => (c.errors.length ? '' : `c${i}`)).filter(Boolean)))}>
              Marcar todos
            </button>
            <span className="muted">·</span>
            <button className="link" style={{ color: 'var(--accent-text)' }} onClick={() => setInclude(new Set())}>
              Nenhum
            </button>
          </span>
        </h2>
        <div className="list">
          {result.cards.map((pc, i) => {
            const key = `c${i}`;
            const on = include.has(key);
            const dup = rows[i]?.dup;
            return (
              <button
                key={key}
                className={`preview-item ${on ? '' : 'skip'}`}
                style={{ width: '100%', textAlign: 'left' }}
                disabled={pc.errors.length > 0}
                onClick={() =>
                  setInclude((s) => {
                    const n = new Set(s);
                    if (n.has(key)) n.delete(key);
                    else n.add(key);
                    return n;
                  })
                }
              >
                <span className={`checkbox ${on ? 'on' : ''}`}>{on && <Check />}</span>
                <span className="grow" style={{ minWidth: 0 }}>
                  <span className="row between" style={{ alignItems: 'baseline' }}>
                    <span style={{ fontWeight: 600 }}>{pc.draft.target || '—'}</span>
                    <span className="small muted">{pc.ref}</span>
                  </span>
                  <span style={{ display: 'block', fontFamily: 'var(--font-serif)', color: 'var(--text-2)', fontSize: 15 }}>{pc.draft.sentence || '—'}</span>
                  {pc.draft.meaning && <span className="small muted" style={{ display: 'block' }}>{pc.draft.meaning}</span>}
                  {dup && (
                    <span className={`chip ${dup.kind === 'exact' || dup.kind === 'sentence' ? 'danger' : 'warn'}`} style={{ marginTop: 6 }}>
                      {DUPLICATE_LABEL[dup.kind]}
                      {dup.inBatch ? ' (no próprio lote)' : ''}
                    </span>
                  )}
                  {dup && <span className="small muted" style={{ display: 'block', marginTop: 2 }}>{dup.with}</span>}
                  <Issues errors={pc.errors} warnings={pc.warnings} />
                </span>
              </button>
            );
          })}
        </div>

        <div className="ratings" style={{ gridTemplateColumns: '1fr', marginTop: 20 }}>
          <button className="btn primary lg block" disabled={busy || (!include.size && !includeTexts.size)} onClick={doImport}>
            Importar {include.size} {include.size === 1 ? 'cartão' : 'cartões'}
            {includeTexts.size ? ` e ${includeTexts.size} texto(s)` : ''}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="main">
      <BackRow fallback="/mine" label="Mineração" />
      <header className="page-head">
        <div className="grow">
          <h1>Importar em lote</h1>
          <p className="sub">JSON, CSV/TSV, texto estruturado ou linhas “sentença | expressão | significado”.</p>
        </div>
      </header>

      <div className="panel panel-pad stack">
        <Segmented
          label="Formato"
          value={format}
          onChange={setFormat}
          options={[
            { value: 'auto', label: 'Auto' },
            { value: 'json', label: 'JSON' },
            { value: 'csv', label: 'CSV' },
            { value: 'text', label: 'Texto' },
            { value: 'lines', label: 'Linhas' },
          ]}
        />
        <textarea
          className="textarea"
          rows={10}
          value={raw}
          onChange={(e) => setRaw(e.target.value)}
          placeholder={'Cole aqui a resposta do ChatGPT (pode incluir o bloco ```json).'}
          style={{ fontFamily: 'var(--font-mono)', fontSize: 13.5 }}
          spellCheck={false}
          autoCapitalize="none"
          aria-label="Conteúdo para importar"
        />
        {result?.fatal && (
          <div className="notice danger">
            <span className="grow">{result.fatal}</span>
          </div>
        )}
        <div className="row wrap">
          <button
            className="btn sm"
            onClick={async () => {
              try {
                const t = await navigator.clipboard.readText();
                if (t) setRaw(t);
              } catch {
                toast('Sem acesso à área de transferência. Cole manualmente no campo.');
              }
            }}
          >
            <ClipboardPaste /> Colar
          </button>
          <button className="btn sm" onClick={() => fileRef.current?.click()}>
            <FileUp /> Abrir arquivo
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,.csv,.tsv,.txt,.md,application/json,text/csv,text/plain"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              if (f.size > 10 * 1024 * 1024) return toast('Arquivo grande demais (máx. 10 MB).', { kind: 'error' });
              setRaw(await f.text());
              if (/\.json$/i.test(f.name)) setFormat('json');
              else if (/\.(csv|tsv)$/i.test(f.name)) setFormat('csv');
            }}
          />
        </div>
        <button className="btn primary lg block" disabled={!raw.trim()} onClick={preview}>
          Pré-visualizar
        </button>
      </div>

      <h2 className="section-title">Para o seu professor</h2>
      <div className="panel panel-pad stack">
        <p className="hint" style={{ margin: 0 }}>
          Cole estas instruções no ChatGPT uma vez por conversa. Ele passará a devolver as sentenças no formato que o Mega English importa direto, com validação e
          detecção de duplicatas.
        </p>
        <button
          className="btn"
          onClick={async () => {
            const ok = await copyText(IMPORT_FORMAT_PROMPT);
            toast(ok ? 'Instruções copiadas.' : 'Não foi possível copiar.');
          }}
        >
          <Copy /> Copiar instruções de formato
        </button>
        <details>
          <summary className="small muted" style={{ cursor: 'pointer' }}>
            Ver instruções e exemplos de CSV e texto
          </summary>
          <pre className="code" style={{ marginTop: 10 }}>
            {IMPORT_FORMAT_PROMPT}
          </pre>
          <pre className="code" style={{ marginTop: 10 }}>{`CSV (cabeçalho obrigatório; exemplos separados por " | ", tags por ";"):
sentence,target,meaning,translation,examples,tags
"His argument was riddled with errors.",riddled with,repleto de,"O argumento dele estava cheio de erros.","The report was riddled with mistakes. | The boat was riddled with holes.",collocation;c1

Texto estruturado (um bloco por cartão):
Sentence: His confidence began to crumble.
Target: crumble
Meaning: desmoronar
Translation: A confiança dele começou a desmoronar.
Examples:
- The old wall had started to crumble.
Tags: verb, emotions

Linhas rápidas:
She still clings to the hope. | cling to | agarrar-se a`}</pre>
        </details>
      </div>
    </div>
  );
}

function Issues({ errors, warnings }: { errors: string[]; warnings: string[] }) {
  if (!errors.length && !warnings.length) return null;
  return (
    <span className="issues">
      {errors.map((e, i) => (
        <span key={`e${i}`} className="e">
          {e}
        </span>
      ))}
      {warnings.map((w, i) => (
        <span key={`w${i}`} className="w">
          {w}
        </span>
      ))}
    </span>
  );
}
