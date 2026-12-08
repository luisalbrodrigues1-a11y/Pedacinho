import { useLiveQuery } from 'dexie-react-hooks';
import { Archive, ArchiveRestore, BookOpen, Pencil, RotateCcw, Trash2, Volume2 } from 'lucide-react';
import { formatDateTime, formatInterval } from '../core/dates';
import { RATINGS, retrievability, STATE_LABEL } from '../core/scheduler';
import { db } from '../db/db';
import { purgeCards, resetCards, restoreCards, setSuspended, softDeleteCards } from '../db/repo';
import { Sentence } from '../components/Sentence';
import { CardEditor } from '../components/CardEditor';
import { BackRow, Empty } from '../components/ui';
import { useConfirm } from '../components/ui';
import { playSource } from '../lib/audio';
import { back, navigate } from '../lib/router';
import { useSettings } from '../lib/settings';
import { useToast } from '../lib/toast';
import { speak } from '../lib/speech';

const MODE: Record<string, string> = { recognition: 'leitura', listening: 'listening', cloze: 'cloze' };

export default function CardDetail({ id, edit }: { id: string; edit?: boolean }) {
  const card = useLiveQuery(() => db.cards.get(id), [id]);
  const reviews = useLiveQuery(() => db.reviews.where('cardId').equals(id).sortBy('review'), [id]);
  const text = useLiveQuery(async () => {
    const c = await db.cards.get(id);
    return c?.textId ? db.texts.get(c.textId) : undefined;
  }, [id]);
  const { settings } = useSettings();
  const toast = useToast();
  const confirm = useConfirm();

  if (card === undefined && reviews === undefined) return <div className="main" aria-busy="true" />;
  if (!card)
    return (
      <div className="main">
        <BackRow fallback="/mine" />
        <Empty title="Cartão não encontrado" text="Ele pode ter sido excluído definitivamente." />
      </div>
    );

  if (edit) {
    return (
      <div className="main">
        <BackRow fallback={`/mine/${id}`} label="Cancelar" />
        <h1 className="page-head" style={{ fontSize: 26, fontWeight: 700, letterSpacing: '-0.02em', margin: '0 0 18px' }}>
          Editar cartão
        </h1>
        <CardEditor card={card} onSaved={() => back(`/mine/${id}`)} />
      </div>
    );
  }

  const r = retrievability(card.srs, settings);
  const now = Date.now();

  return (
    <div className="main">
      <BackRow
        fallback="/mine"
        label="Mineração"
        right={
          <button className="btn sm" onClick={() => navigate(`/mine/${id}/edit`)}>
            <Pencil /> Editar
          </button>
        }
      />

      {card.deletedAt && (
        <div className="notice warn" style={{ marginBottom: 12 }}>
          <Trash2 />
          <div className="grow">
            <b>Na lixeira.</b> Este cartão não aparece nas revisões.
          </div>
          <button className="btn sm" onClick={() => restoreCards([id])}>
            Restaurar
          </button>
        </div>
      )}

      <article className="panel panel-pad stack" style={{ gap: 14 }}>
        <div className="row between">
          <span className="small muted">
            {card.suspended ? 'Suspenso' : STATE_LABEL[card.state]}
            {card.level && (
              <>
                {' '}
                · <span className="level">{card.level}</span>
              </>
            )}
          </span>
          <button className="icon-btn" aria-label="Ouvir" style={{ margin: '-10px -10px -10px 0' }} onClick={() => playSource({ audioId: card.audioId, audioUrl: card.audioUrl, text: card.sentence }, settings)}>
            <Volume2 />
          </button>
        </div>
        <Sentence sentence={card.sentence} target={card.target} highlight={card.highlight} className="sentence" />
        <div className="answer" style={{ marginTop: 0, animation: 'none' }}>
          <div className="target-line">
            <button className="target" onClick={() => speak(card.target, { accent: settings.accent, voiceURI: settings.voiceURI, rate: settings.rate })}>
              {card.target}
            </button>
            {card.ipa && <span className="ipa">{card.ipa}</span>}
          </div>
          {card.meaning && <div className="meaning">{card.meaning}</div>}
          {card.translation && <div className="translation">{card.translation}</div>}
          {card.nuance && (
            <div>
              <div className="k">Nuance</div>
              <div className="nuance">{card.nuance}</div>
            </div>
          )}
          {card.examples.length > 0 && (
            <div>
              <div className="k">Exemplos</div>
              <ul className="examples">
                {card.examples.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="row wrap" style={{ gap: 6 }}>
            {card.source && <span className="chip">{card.source}</span>}
            {card.tags.map((t) => (
              <button key={t} className="chip" onClick={() => navigate(`/mine?tag=${encodeURIComponent(t)}`)}>
                #{t}
              </button>
            ))}
          </div>
          {text && (
            <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => navigate(`/texts/${text.id}`)}>
              <BookOpen /> {text.title}
            </button>
          )}
        </div>
      </article>

      <h2 className="section-title">Agendamento (FSRS)</h2>
      <div className="panel panel-pad">
        <dl className="kv">
          <dt>Próxima revisão</dt>
          <dd>{card.state === 0 ? 'quando for introduzida' : `${formatDateTime(card.due)}${card.due < now ? ' (vencida)' : ` · em ${formatInterval(card.due - now)}`}`}</dd>
          <dt>Intervalo atual</dt>
          <dd>{card.state === 0 ? '—' : `${card.srs.scheduled_days} d`}</dd>
          <dt>Estabilidade</dt>
          <dd>{card.state === 0 ? '—' : `${card.srs.stability.toFixed(1)} d`}</dd>
          <dt>Dificuldade</dt>
          <dd>{card.state === 0 ? '—' : `${card.srs.difficulty.toFixed(1)} / 10`}</dd>
          <dt>Chance de lembrar agora</dt>
          <dd>{r === null ? '—' : `${Math.round(r * 100)}%`}</dd>
          <dt>Repetições · lapsos</dt>
          <dd>
            {card.srs.reps} · {card.srs.lapses}
          </dd>
          <dt>Minerada em</dt>
          <dd>{formatDateTime(card.createdAt)}</dd>
        </dl>
      </div>

      <h2 className="section-title">Histórico de revisões</h2>
      <div className="panel">
        {!reviews?.length ? (
          <p className="hint" style={{ padding: 18, margin: 0 }}>
            Ainda não revisado.
          </p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Resposta</th>
                  <th>Modo</th>
                  <th>Próximo</th>
                  <th>Tempo</th>
                </tr>
              </thead>
              <tbody>
                {[...reviews].reverse().map((rv) => {
                  const rt = RATINGS.find((x) => x.value === rv.rating)!;
                  return (
                    <tr key={rv.id}>
                      <td>{formatDateTime(rv.review)}</td>
                      <td style={{ color: `var(--${['', 'again', 'hard', 'good', 'easy'][rv.rating]})`, fontWeight: 600 }}>{rt.label}</td>
                      <td>{MODE[rv.mode] ?? rv.mode}</td>
                      <td>{formatInterval(rv.nextDue - rv.review)}</td>
                      <td>{Math.round(rv.durationMs / 1000)} s</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <h2 className="section-title">Ações</h2>
      <div className="list">
        <button className="list-row" onClick={() => setSuspended([id], !card.suspended).then(() => toast(card.suspended ? 'Cartão reativado.' : 'Cartão suspenso.'))}>
          {card.suspended ? <ArchiveRestore className="chev" /> : <Archive className="chev" />}
          <span className="grow">
            <span className="title">{card.suspended ? 'Reativar' : 'Suspender'}</span>
            <span className="desc" style={{ display: 'block' }}>
              {card.suspended ? 'Volta às revisões.' : 'Sai das revisões sem perder o progresso.'}
            </span>
          </span>
        </button>
        <button
          className="list-row"
          onClick={async () => {
            if (!(await confirm({ title: 'Redefinir progresso?', text: 'O cartão volta a ser novo. O histórico de revisões continua guardado.', confirm: 'Redefinir', danger: true }))) return;
            await resetCards([id]);
            toast('Progresso redefinido.');
          }}
        >
          <RotateCcw className="chev" />
          <span className="grow">
            <span className="title">Redefinir progresso</span>
            <span className="desc" style={{ display: 'block' }}>
              Recomeça como cartão novo.
            </span>
          </span>
        </button>
        {card.deletedAt ? (
          <button
            className="list-row"
            onClick={async () => {
              if (!(await confirm({ title: 'Excluir definitivamente?', text: 'O cartão e todo o seu histórico serão apagados.', confirm: 'Excluir', danger: true }))) return;
              await purgeCards([id]);
              navigate('/mine?f=trash', { replace: true });
            }}
          >
            <Trash2 className="chev" style={{ color: 'var(--danger)' }} />
            <span className="title" style={{ color: 'var(--danger)' }}>
              Excluir definitivamente
            </span>
          </button>
        ) : (
          <button
            className="list-row"
            onClick={async () => {
              await softDeleteCards([id]);
              toast('Movido para a lixeira.', { action: { label: 'Desfazer', run: () => restoreCards([id]) } });
              back('/mine');
            }}
          >
            <Trash2 className="chev" style={{ color: 'var(--danger)' }} />
            <span className="title" style={{ color: 'var(--danger)' }}>
              Mover para a lixeira
            </span>
          </button>
        )}
      </div>
    </div>
  );
}
