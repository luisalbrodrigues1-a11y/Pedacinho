import { useMemo, useState } from 'react';
import { Archive, ArchiveRestore, Check, ListChecks, Pickaxe, Plus, Search, Tag, Trash2, Upload, RotateCcw } from 'lucide-react';
import { DAY, formatDateShort, formatInterval } from '../core/dates';
import { DuplicateIndex } from '../core/duplicates';
import { normalize } from '../core/text';
import type { CardRecord } from '../core/types';
import { addTagToCards, purgeCards, restoreCards, setSuspended, softDeleteCards } from '../db/repo';
import { Empty, PageHead, Sheet, useConfirm } from '../components/ui';
import { useCards } from '../lib/data';
import { navigate, useRoute } from '../lib/router';
import { useToast } from '../lib/toast';

type FilterKey = 'all' | 'new' | 'learning' | 'review' | 'mature' | 'hard' | 'suspended' | 'dupes' | 'trash';

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: 'Todas' },
  { key: 'new', label: 'Novas' },
  { key: 'learning', label: 'Aprendendo' },
  { key: 'review', label: 'Em revisão' },
  { key: 'mature', label: 'Maduras' },
  { key: 'hard', label: 'Difíceis' },
  { key: 'suspended', label: 'Suspensas' },
  { key: 'dupes', label: 'Duplicatas' },
  { key: 'trash', label: 'Lixeira' },
];

type SortKey = 'recent' | 'oldest' | 'az' | 'due' | 'difficulty';

const PAGE = 80;

export function dueLabel(c: CardRecord, now = Date.now()) {
  if (c.suspended) return 'suspenso';
  if (c.state === 0) return 'nova';
  const diff = c.due - now;
  if (diff <= 0) return 'vencida';
  return `em ${formatInterval(diff)}`;
}

export default function Mining() {
  const cards = useCards();
  const { query } = useRoute();
  const toast = useToast();
  const confirm = useConfirm();
  const [q, setQ] = useState(query.get('q') ?? '');
  const [filter, setFilter] = useState<FilterKey>((query.get('f') as FilterKey) || 'all');
  const [tag, setTag] = useState<string>(query.get('tag') ?? '');
  const [sort, setSort] = useState<SortKey>('recent');
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [limit, setLimit] = useState(PAGE);
  const [tagSheet, setTagSheet] = useState(false);
  const [newTag, setNewTag] = useState('');

  const live = useMemo(() => (cards ?? []).filter((c) => !c.deletedAt), [cards]);
  const allTags = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of live) for (const t of c.tags) m.set(t, (m.get(t) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [live]);

  const dupeIds = useMemo(() => {
    if (filter !== 'dupes') return new Set<string>();
    const ids = new Set<string>();
    const idx = new DuplicateIndex<CardRecord>();
    for (const c of [...live].sort((a, b) => a.createdAt - b.createdAt)) {
      const m = idx.find(c).filter((x) => x.kind !== 'similar' || x.score > 0.85);
      if (m.length) {
        ids.add(c.id);
        for (const x of m) ids.add(x.item.id);
      }
      idx.add(c);
    }
    return ids;
  }, [live, filter]);

  const list = useMemo(() => {
    if (!cards) return [];
    const now = Date.now();
    const nq = normalize(q);
    let xs = filter === 'trash' ? cards.filter((c) => c.deletedAt) : live;
    xs = xs.filter((c) => {
      switch (filter) {
        case 'new':
          return c.state === 0 && !c.suspended;
        case 'learning':
          return (c.state === 1 || c.state === 3) && !c.suspended;
        case 'review':
          return c.state === 2 && !c.suspended;
        case 'mature':
          return c.state === 2 && c.srs.scheduled_days >= 21 && !c.suspended;
        case 'hard':
          return c.srs.lapses >= 2 || (c.srs.difficulty >= 7.5 && c.srs.reps > 0);
        case 'suspended':
          return c.suspended === 1;
        case 'dupes':
          return dupeIds.has(c.id);
        default:
          return true;
      }
    });
    if (tag) xs = xs.filter((c) => c.tags.includes(tag));
    if (nq) {
      xs = xs.filter((c) =>
        normalize([c.sentence, c.target, c.meaning, c.translation, c.source, c.tags.join(' ')].join(' ')).includes(nq),
      );
    }
    const sorted = [...xs];
    switch (sort) {
      case 'oldest':
        sorted.sort((a, b) => a.createdAt - b.createdAt);
        break;
      case 'az':
        sorted.sort((a, b) => a.target.localeCompare(b.target));
        break;
      case 'due':
        sorted.sort((a, b) => (a.state === 0 ? Infinity : a.due) - (b.state === 0 ? Infinity : b.due));
        break;
      case 'difficulty':
        sorted.sort((a, b) => b.srs.lapses - a.srs.lapses || b.srs.difficulty - a.srs.difficulty);
        break;
      default:
        sorted.sort((a, b) => b.createdAt - a.createdAt);
    }
    if (filter === 'dupes') sorted.sort((a, b) => normalize(a.target).localeCompare(normalize(b.target)));
    void now;
    return sorted;
  }, [cards, live, q, filter, tag, sort, dupeIds]);

  if (!cards) return <div className="main" aria-busy="true" />;

  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const ids = [...selected];
  const endSelect = () => {
    setSelecting(false);
    setSelected(new Set());
  };
  const allSuspended = ids.length > 0 && ids.every((id) => cards.find((c) => c.id === id)?.suspended);

  return (
    <div className="main">
      <PageHead
        title="Mineração"
        sub={`${live.length} ${live.length === 1 ? 'expressão' : 'expressões'} · ${live.filter((c) => c.createdAt > Date.now() - 7 * DAY).length} esta semana`}
        actions={
          <>
            <button className="icon-btn" aria-label="Importar em lote" onClick={() => navigate('/mine/import')}>
              <Upload />
            </button>
            <button className="icon-btn filled" aria-label="Nova sentença" onClick={() => navigate('/mine/new')}>
              <Plus />
            </button>
          </>
        }
      />

      <div className="search">
        <Search />
        <input
          className="input"
          type="search"
          placeholder="Buscar sentença, expressão, significado ou tag"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setLimit(PAGE);
          }}
          aria-label="Buscar"
          autoCapitalize="none"
        />
      </div>

      <div className="chips scroll" style={{ marginTop: 12 }}>
        {FILTERS.map((f) => (
          <button
            key={f.key}
            className="chip"
            aria-pressed={filter === f.key}
            onClick={() => {
              setFilter(f.key);
              setLimit(PAGE);
              endSelect();
            }}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div className="row" style={{ marginTop: 12, gap: 8 }}>
        <select className="select" value={tag} onChange={(e) => setTag(e.target.value)} aria-label="Filtrar por tag" style={{ minHeight: 38, padding: '6px 34px 6px 12px', fontSize: 14 }}>
          <option value="">Todas as tags</option>
          {allTags.map(([t, n]) => (
            <option key={t} value={t}>
              #{t} ({n})
            </option>
          ))}
        </select>
        <select className="select" value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Ordenar" style={{ minHeight: 38, padding: '6px 34px 6px 12px', fontSize: 14 }}>
          <option value="recent">Mais recentes</option>
          <option value="oldest">Mais antigas</option>
          <option value="az">A–Z</option>
          <option value="due">Próxima revisão</option>
          <option value="difficulty">Mais difíceis</option>
        </select>
        <button className="icon-btn" aria-pressed={selecting} aria-label="Selecionar vários" onClick={() => (selecting ? endSelect() : setSelecting(true))}>
          <ListChecks />
        </button>
      </div>

      <div style={{ marginTop: 14 }}>
        {list.length === 0 ? (
          <div className="panel">
            {live.length === 0 && filter === 'all' ? (
              <Empty
                icon={<Pickaxe />}
                title="Nenhuma sentença ainda"
                text="Minere a partir de um texto, crie manualmente ou importe o JSON preparado pelo seu professor no ChatGPT."
                action={
                  <div className="row" style={{ justifyContent: 'center' }}>
                    <button className="btn" onClick={() => navigate('/mine/import')}>
                      Importar
                    </button>
                    <button className="btn primary" onClick={() => navigate('/mine/new')}>
                      Nova sentença
                    </button>
                  </div>
                }
              />
            ) : (
              <Empty title={filter === 'trash' ? 'Lixeira vazia' : filter === 'dupes' ? 'Nenhuma duplicata encontrada' : 'Nada encontrado'} text={q ? 'Tente outra busca.' : undefined} />
            )}
          </div>
        ) : (
          <div className="list">
            {list.slice(0, limit).map((c) => (
              <button
                key={c.id}
                className="card-row"
                onClick={() => (selecting ? toggle(c.id) : navigate(`/mine/${c.id}`))}
                aria-pressed={selecting ? selected.has(c.id) : undefined}
              >
                {selecting ? (
                  <span className={`checkbox ${selected.has(c.id) ? 'on' : ''}`}>{selected.has(c.id) && <Check />}</span>
                ) : (
                  <span className={`state-dot ${c.suspended ? 'susp' : `s${c.state}`}`} aria-hidden />
                )}
                <span className="grow">
                  <span className="row between" style={{ alignItems: 'baseline' }}>
                    <span className="t">{c.target}</span>
                    <span className="small muted" style={{ flexShrink: 0 }}>
                      {filter === 'trash' ? `excluído ${formatDateShort(c.deletedAt!)}` : dueLabel(c)}
                    </span>
                  </span>
                  <span className="s">{c.sentence}</span>
                  {c.meaning && <span className="m" style={{ display: 'block' }}>{c.meaning}</span>}
                </span>
              </button>
            ))}
          </div>
        )}
        {list.length > limit && (
          <button className="btn block" style={{ marginTop: 12 }} onClick={() => setLimit((l) => l + PAGE)}>
            Mostrar mais ({list.length - limit})
          </button>
        )}
        {list.length > 0 && (
          <p className="hint small" style={{ textAlign: 'center', marginTop: 12 }}>
            {list.length} {list.length === 1 ? 'resultado' : 'resultados'}
          </p>
        )}
      </div>

      {selecting && (
        <div className="bulkbar" role="toolbar" aria-label="Ações em lote">
          <span className="small grow">
            {ids.length} {ids.length === 1 ? 'selecionado' : 'selecionados'}
            <button className="btn ghost sm" style={{ marginLeft: 4 }} onClick={() => setSelected(new Set(list.map((c) => c.id)))}>
              Todos
            </button>
          </span>
          {filter === 'trash' ? (
            <>
              <button
                className="btn sm"
                disabled={!ids.length}
                onClick={async () => {
                  await restoreCards(ids);
                  toast(`${ids.length} restaurado(s).`);
                  endSelect();
                }}
              >
                <RotateCcw /> Restaurar
              </button>
              <button
                className="btn sm danger"
                disabled={!ids.length}
                onClick={async () => {
                  if (!(await confirm({ title: 'Excluir definitivamente?', text: `${ids.length} cartão(ões) e todo o histórico de revisões serão apagados. Isso não pode ser desfeito.`, confirm: 'Excluir', danger: true })))
                    return;
                  await purgeCards(ids);
                  toast('Excluídos definitivamente.');
                  endSelect();
                }}
              >
                <Trash2 />
              </button>
            </>
          ) : (
            <>
              <button className="icon-btn" disabled={!ids.length} aria-label="Adicionar tag" onClick={() => setTagSheet(true)}>
                <Tag />
              </button>
              <button
                className="icon-btn"
                disabled={!ids.length}
                aria-label={allSuspended ? 'Reativar' : 'Suspender'}
                onClick={async () => {
                  await setSuspended(ids, !allSuspended);
                  toast(allSuspended ? 'Reativados.' : 'Suspensos.', { action: { label: 'Desfazer', run: () => setSuspended(ids, allSuspended) } });
                  endSelect();
                }}
              >
                {allSuspended ? <ArchiveRestore /> : <Archive />}
              </button>
              <button
                className="icon-btn"
                disabled={!ids.length}
                aria-label="Mover para a lixeira"
                style={{ color: 'var(--danger)' }}
                onClick={async () => {
                  await softDeleteCards(ids);
                  toast(`${ids.length} na lixeira.`, { action: { label: 'Desfazer', run: () => restoreCards(ids) } });
                  endSelect();
                }}
              >
                <Trash2 />
              </button>
            </>
          )}
        </div>
      )}

      <Sheet open={tagSheet} onClose={() => setTagSheet(false)} title="Adicionar tag" className="dialog" labelledBy="tag-sheet">
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!newTag.trim()) return;
            await addTagToCards(ids, newTag);
            toast(`Tag adicionada a ${ids.length} cartão(ões).`);
            setNewTag('');
            setTagSheet(false);
            endSelect();
          }}
        >
          <input className="input" value={newTag} onChange={(e) => setNewTag(e.target.value)} placeholder="ex.: phrasal-verb" autoCapitalize="none" autoFocus />
          {allTags.length > 0 && (
            <div className="chips">
              {allTags.slice(0, 12).map(([t]) => (
                <button type="button" key={t} className="chip" onClick={() => setNewTag(t)}>
                  #{t}
                </button>
              ))}
            </div>
          )}
          <button className="btn primary" type="submit">
            Adicionar
          </button>
        </form>
      </Sheet>
    </div>
  );
}
