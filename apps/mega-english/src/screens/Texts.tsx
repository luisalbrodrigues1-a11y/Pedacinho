import { useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { BookOpen, Plus, Search, Trash2, Upload, Play } from 'lucide-react';
import { formatDateShort, keyToDate, localDateKey } from '../core/dates';
import { normalize } from '../core/text';
import { LEVELS, type Level, type TextRecord } from '../core/types';
import { db } from '../db/db';
import { addText, deleteMedia, restoreText, saveMedia, softDeleteText, updateText } from '../db/repo';
import { BackRow, Empty, Field, PageHead, Segmented, useConfirm } from '../components/ui';
import { useCards, useTexts } from '../lib/data';
import { back, navigate } from '../lib/router';
import { useToast } from '../lib/toast';
import { playSource } from '../lib/audio';
import { useSettings } from '../lib/settings';

export function wordCount(s: string) {
  return s.split(/\s+/).filter(Boolean).length;
}

export default function Texts() {
  const texts = useTexts();
  const cards = useCards();
  const [q, setQ] = useState('');
  const [level, setLevel] = useState<Level | ''>('');
  const minedByText = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of cards ?? []) if (c.textId && !c.deletedAt) m.set(c.textId, (m.get(c.textId) ?? 0) + 1);
    return m;
  }, [cards]);

  const list = useMemo(() => {
    const nq = normalize(q);
    return (texts ?? [])
      .filter((t) => !t.deletedAt)
      .filter((t) => !level || t.level === level)
      .filter((t) => !nq || normalize(`${t.title} ${t.theme} ${t.content}`).includes(nq))
      .sort((a, b) => b.studiedAt.localeCompare(a.studiedAt) || b.createdAt - a.createdAt);
  }, [texts, q, level]);

  if (!texts) return <div className="main" aria-busy="true" />;
  const live = texts.filter((t) => !t.deletedAt);

  return (
    <div className="main">
      <PageHead
        title="Textos"
        sub={`${live.length} ${live.length === 1 ? 'texto estudado' : 'textos estudados'}`}
        actions={
          <>
            <button className="icon-btn" aria-label="Importar textos" onClick={() => navigate('/mine/import')}>
              <Upload />
            </button>
            <button className="icon-btn filled" aria-label="Novo texto" onClick={() => navigate('/texts/new')}>
              <Plus />
            </button>
          </>
        }
      />
      {live.length > 0 && (
        <>
          <div className="search">
            <Search />
            <input className="input" type="search" placeholder="Buscar por título, tema ou conteúdo" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar textos" />
          </div>
          <div className="chips scroll" style={{ marginTop: 12 }}>
            {(['', ...LEVELS] as (Level | '')[]).map((l) => (
              <button key={l || 'all'} className="chip" aria-pressed={level === l} onClick={() => setLevel(l)}>
                {l || 'Todos os níveis'}
              </button>
            ))}
          </div>
        </>
      )}
      <div className="stack" style={{ marginTop: 14, gap: 10 }}>
        {list.length === 0 ? (
          <div className="panel">
            <Empty
              icon={<BookOpen />}
              title={live.length ? 'Nada encontrado' : 'Sua biblioteca está vazia'}
              text={live.length ? undefined : 'Guarde aqui os textos que você estuda com o ChatGPT: leitura confortável, áudio, interpretação, correções e mineração por toque.'}
              action={
                !live.length && (
                  <button className="btn primary" onClick={() => navigate('/texts/new')}>
                    Adicionar texto
                  </button>
                )
              }
            />
          </div>
        ) : (
          list.map((t) => (
            <button key={t.id} className="panel panel-pad" style={{ textAlign: 'left', width: '100%' }} onClick={() => navigate(`/texts/${t.id}`)}>
              <div className="row between" style={{ alignItems: 'baseline' }}>
                <span style={{ fontFamily: 'var(--font-serif)', fontSize: 19, fontWeight: 600, letterSpacing: '-0.01em' }}>{t.title}</span>
                {t.level && <span className="level">{t.level}</span>}
              </div>
              <p className="hint small" style={{ margin: '4px 0 8px', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', fontFamily: 'var(--font-serif)', fontSize: 14.5 }}>
                {t.content}
              </p>
              <div className="small muted">
                {[formatDateShort(keyToDate(t.studiedAt)), t.theme, `${wordCount(t.content)} palavras`, `${minedByText.get(t.id) ?? 0} mineradas`, t.audioId || t.audioUrl ? 'com áudio' : '']
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            </button>
          ))
        )}
      </div>
      <TrashedTexts texts={texts} />
    </div>
  );
}

function TrashedTexts({ texts }: { texts: TextRecord[] }) {
  const trashed = texts.filter((t) => t.deletedAt);
  const toast = useToast();
  if (!trashed.length) return null;
  return (
    <details style={{ marginTop: 24 }}>
      <summary className="small muted" style={{ cursor: 'pointer' }}>
        Lixeira ({trashed.length})
      </summary>
      <div className="list" style={{ marginTop: 10 }}>
        {trashed.map((t) => (
          <div key={t.id} className="list-row">
            <span className="grow title">{t.title}</span>
            <button className="btn sm" onClick={() => restoreText(t.id).then(() => toast('Texto restaurado.'))}>
              Restaurar
            </button>
          </div>
        ))}
      </div>
    </details>
  );
}

/* ------------------------------ Editor ----------------------------------- */

export function TextEditor({ id }: { id?: string }) {
  const existing = useLiveQuery(async () => (id ? ((await db.texts.get(id)) ?? null) : null), [id]);
  if (id && existing === undefined) return <div className="main" aria-busy="true" />;
  return <TextForm key={existing?.id ?? 'new'} text={existing ?? null} />;
}

function TextForm({ text }: { text: TextRecord | null }) {
  const toast = useToast();
  const confirm = useConfirm();
  const { settings } = useSettings();
  const [title, setTitle] = useState(text?.title ?? '');
  const [content, setContent] = useState(text?.content ?? '');
  const [level, setLevel] = useState<Level | ''>(text?.level ?? '');
  const [theme, setTheme] = useState(text?.theme ?? '');
  const [studiedAt, setStudiedAt] = useState(text?.studiedAt ?? localDateKey(new Date()));
  const [interpretation, setInterpretation] = useState(text?.interpretation ?? '');
  const [corrections, setCorrections] = useState(text?.corrections ?? '');
  const [notes, setNotes] = useState(text?.notes ?? '');
  const [audioUrl, setAudioUrl] = useState(text?.audioUrl ?? '');
  const [audioId, setAudioId] = useState<string | null>(text?.audioId ?? null);
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const save = async () => {
    if (!title.trim() || !content.trim()) return;
    setSaving(true);
    try {
      let aid = audioId;
      if (file) {
        aid = await saveMedia(file, file.name);
        if (text?.audioId) await deleteMedia(text.audioId);
      } else if (text?.audioId && !audioId) await deleteMedia(text.audioId);
      const fields = { title: title.trim(), content: content.trim(), level, theme: theme.trim(), studiedAt, interpretation, corrections, notes, audioUrl: audioUrl.trim() };
      if (text) {
        await updateText(text.id, { ...fields, audioId: aid });
        toast('Texto salvo.');
        back(`/texts/${text.id}`);
      } else {
        const t = await addText(fields);
        if (aid) await updateText(t.id, { audioId: aid });
        toast('Texto adicionado.');
        navigate(`/texts/${t.id}`, { replace: true });
      }
    } catch (e) {
      toast(`Erro ao salvar: ${(e as Error).message}`, { kind: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="main">
      <BackRow fallback="/texts" label="Cancelar" />
      <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 28, letterSpacing: '-0.02em', margin: '0 0 18px' }}>{text ? 'Editar texto' : 'Novo texto'}</h1>
      <form
        className="stack"
        style={{ gap: 16 }}
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <Field label="Título" htmlFor="tx-title">
          <input id="tx-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} required autoFocus={!text} />
        </Field>
        <Field label="Conteúdo em inglês" htmlFor="tx-content" help={`${wordCount(content)} palavras`}>
          <textarea id="tx-content" className="textarea serif" rows={12} value={content} onChange={(e) => setContent(e.target.value)} required />
        </Field>
        <div className="field">
          <span className="label">Nível</span>
          <Segmented label="Nível" value={level} onChange={setLevel} options={[{ value: '' as Level | '', label: '—' }, ...LEVELS.map((l) => ({ value: l as Level | '', label: l }))]} />
        </div>
        <div className="grid-2">
          <Field label="Tema" htmlFor="tx-theme">
            <input id="tx-theme" className="input" value={theme} onChange={(e) => setTheme(e.target.value)} placeholder="ciência, ficção…" />
          </Field>
          <Field label="Data de estudo" htmlFor="tx-date">
            <input id="tx-date" className="input" type="date" value={studiedAt} onChange={(e) => setStudiedAt(e.target.value || localDateKey(new Date()))} />
          </Field>
        </div>
        <div className="field">
          <span className="label">Áudio</span>
          <div className="row wrap">
            {audioId || file ? (
              <>
                <span className="chip ok">{file ? file.name : 'Áudio anexado'}</span>
                <button type="button" className="btn sm" onClick={() => (file ? new Audio(URL.createObjectURL(file)).play() : playSource({ audioId, text: '' }, settings))}>
                  <Play /> Ouvir
                </button>
                <button
                  type="button"
                  className="btn sm ghost danger"
                  onClick={() => {
                    setFile(null);
                    setAudioId(null);
                  }}
                >
                  <Trash2 /> Remover
                </button>
              </>
            ) : (
              <button type="button" className="btn sm" onClick={() => fileRef.current?.click()}>
                <Upload /> Anexar arquivo de áudio
              </button>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="audio/*"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                if (f.size > 60 * 1024 * 1024) toast('Arquivo grande demais (máx. 60 MB).', { kind: 'error' });
                else setFile(f);
              }}
            />
          </div>
          <input className="input" value={audioUrl} onChange={(e) => setAudioUrl(e.target.value)} placeholder="ou URL de áudio (https://…)" inputMode="url" autoCapitalize="none" style={{ marginTop: 4 }} />
          <div className="help">Sem áudio, o leitor usa a voz do dispositivo, sentença por sentença.</div>
        </div>
        <Field label="Minha interpretação" htmlFor="tx-int">
          <textarea id="tx-int" className="textarea" rows={4} value={interpretation} onChange={(e) => setInterpretation(e.target.value)} />
        </Field>
        <Field label="Correções do ChatGPT" htmlFor="tx-cor">
          <textarea id="tx-cor" className="textarea" rows={4} value={corrections} onChange={(e) => setCorrections(e.target.value)} />
        </Field>
        <Field label="Notas" htmlFor="tx-notes">
          <textarea id="tx-notes" className="textarea" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <div className="row" style={{ position: 'sticky', bottom: 'calc(var(--tabbar-h) + var(--safe-bottom) + 8px)', background: 'var(--bg)', padding: '10px 0' }}>
          {text && (
            <button
              type="button"
              className="btn danger"
              onClick={async () => {
                if (!(await confirm({ title: 'Mover texto para a lixeira?', text: 'As sentenças mineradas dele continuam no seu baralho.', confirm: 'Mover', danger: true }))) return;
                await softDeleteText(text.id);
                toast('Texto movido para a lixeira.', { action: { label: 'Desfazer', run: () => restoreText(text.id) } });
                navigate('/texts', { replace: true });
              }}
            >
              <Trash2 />
            </button>
          )}
          <button type="submit" className="btn primary grow" disabled={saving || !title.trim() || !content.trim()}>
            Salvar
          </button>
        </div>
      </form>
    </div>
  );
}
