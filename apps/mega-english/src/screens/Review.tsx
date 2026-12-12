import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CircleCheck, Ellipsis, Headphones, Pause, Pencil, Trash2, Undo2, Volume2, X, Archive, Info } from 'lucide-react';
import { dayStart, formatDuration, formatInterval } from '../core/dates';
import { planDay, StudySession, type NextStep } from '../core/queue';
import { previewRatings, RATINGS } from '../core/scheduler';
import { clozeAnswerMatches, clozeParts } from '../core/text';
import type { CardRecord, DefaultMode, RatingValue, ReviewMode, ReviewRecord } from '../core/types';
import { db } from '../db/db';
import { recordReview, setSuspended, softDeleteCards, undoReview } from '../db/repo';
import { Sentence } from '../components/Sentence';
import { Segmented, Sheet, useConfirm } from '../components/ui';
import { CardEditor } from '../components/CardEditor';
import { playSource, stopAll } from '../lib/audio';
import { speak, ttsSupported } from '../lib/speech';
import { navigate } from '../lib/router';
import { useSettings } from '../lib/settings';
import { useToast } from '../lib/toast';
import { useDailyPlan } from '../lib/data';

const MODE_LABEL: Record<DefaultMode, string> = {
  recognition: 'Leitura',
  listening: 'Listening',
  cloze: 'Cloze',
  mixed: 'Misto',
};

function modeFor(card: CardRecord, chosen: DefaultMode): ReviewMode {
  const canCloze = Boolean(clozeParts(card.sentence, card.target, card.highlight));
  if (chosen === 'cloze') return canCloze ? 'cloze' : 'recognition';
  if (chosen !== 'mixed') return chosen;
  // Misto: varia por cartão e por repetição, de forma estável durante a exibição.
  let h = card.srs.reps;
  for (let i = 0; i < card.id.length; i++) h = (h * 31 + card.id.charCodeAt(i)) >>> 0;
  const modes: ReviewMode[] = canCloze ? ['recognition', 'listening', 'cloze'] : ['recognition', 'listening'];
  return modes[h % modes.length];
}

export default function Review() {
  const plan = useDailyPlan();
  const [started, setStarted] = useState(false);
  const [mode, setMode] = useState<DefaultMode | null>(null);
  const { settings } = useSettings();

  if (!plan) return <div className="main" aria-busy="true" />;
  const total = plan.reviews.length + plan.newCards.length;
  const chosen = mode ?? settings.defaultMode;

  if (!started) {
    return (
      <div className="main">
        <header className="page-head">
          <div className="grow">
            <h1>Revisão</h1>
            <p className="sub">
              {total ? `${plan.reviews.length} revisões e ${plan.newCards.length} novas para hoje.` : 'Nada pendente agora.'}
            </p>
          </div>
        </header>
        <div className="panel panel-pad stack">
          <div className="label">Modalidade</div>
          <Segmented
            label="Modalidade"
            value={chosen}
            onChange={(v) => setMode(v)}
            options={(['recognition', 'listening', 'cloze', 'mixed'] as DefaultMode[]).map((m) => ({ value: m, label: MODE_LABEL[m] }))}
          />
          <p className="hint small" style={{ margin: 0 }}>
            {chosen === 'recognition' && 'Leia a sentença e confira se entendeu a expressão destacada.'}
            {chosen === 'listening' && 'Ouça a sentença antes de ver o texto. Usa o áudio do cartão ou a voz do dispositivo.'}
            {chosen === 'cloze' && 'Complete a expressão omitida a partir do significado em português.'}
            {chosen === 'mixed' && 'Alterna entre leitura, listening e cloze ao longo da sessão.'}
          </p>
          {plan.adjustment && <p className="hint small" style={{ margin: 0 }}>{plan.adjustment}</p>}
          <button
            className="btn primary lg block"
            disabled={!total}
            onClick={() => {
              // O primeiro áudio precisa nascer de um toque no iPhone: "destrava" a síntese de voz.
              if (ttsSupported) speak(' ', { accent: settings.accent, voiceURI: settings.voiceURI, rate: 1 });
              setStarted(true);
            }}
          >
            Começar
          </button>
        </div>
        {!total && (
          <p className="hint" style={{ textAlign: 'center', marginTop: 24 }}>
            Volte mais tarde ou{' '}
            <a href="#/mine/new" onClick={(e) => (e.preventDefault(), navigate('/mine/new'))}>
              minere novas sentenças
            </a>
            .
          </p>
        )}
      </div>
    );
  }
  return <Session mode={chosen} />;
}

interface Answered {
  before: CardRecord;
  log: ReviewRecord;
}

function Session({ mode }: { mode: DefaultMode }) {
  const { settings } = useSettings();
  const toast = useToast();
  const confirm = useConfirm();
  const sessionRef = useRef<StudySession | null>(null);
  const [step, setStep] = useState<NextStep | null>(null);
  const [stage, setStage] = useState(0); // 0 frente · 1 (listening: texto visível) · 2 resposta
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<Answered[]>([]);
  const [playing, setPlaying] = useState(false);
  const [clozeInput, setClozeInput] = useState('');
  const [clozeResult, setClozeResult] = useState<boolean | null>(null);
  const [menu, setMenu] = useState(false);
  const [editing, setEditing] = useState<CardRecord | null>(null);
  const [now, setNow] = useState(Date.now());
  const shownAt = useRef(Date.now());
  const initialTotal = useRef(0);
  const stats = useRef({ again: 0, total: 0, ms: 0 });

  // Monta a sessão uma única vez com o plano do momento.
  useEffect(() => {
    let alive = true;
    (async () => {
      const [cards, today] = await Promise.all([
        db.cards.toArray(),
        db.reviews.where('review').aboveOrEqual(Date.now() - 36 * 3600_000).toArray(),
      ]);
      const plan = planDay(cards, today.filter((r) => r.review >= dayStart(Date.now(), settings.dayStartHour)), settings, Date.now());
      if (!alive) return;
      const s = new StudySession(plan);
      sessionRef.current = s;
      initialTotal.current = s.total;
      setStep(s.next(Date.now()));
      shownAt.current = Date.now();
    })();
    return () => {
      alive = false;
      stopAll();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const card = step?.type === 'card' ? step.card : null;
  const cardMode: ReviewMode = card ? modeFor(card, mode) : 'recognition';
  const cloze = card && cardMode === 'cloze' ? clozeParts(card.sentence, card.target, card.highlight) : null;
  const revealed = stage >= 2;

  const previews = useMemo(() => (card ? previewRatings(card.srs, settings, Date.now()) : []), [card, settings]);

  const play = useCallback(
    (text?: string) => {
      if (!card) return;
      const useCardAudio = !text || text === card.sentence;
      playSource(
        { audioId: useCardAudio ? card.audioId : null, audioUrl: useCardAudio ? card.audioUrl : '', text: text ?? card.sentence },
        settings,
        { onStart: () => setPlaying(true), onEnd: () => setPlaying(false) },
      );
    },
    [card, settings],
  );

  // Reprodução automática: listening na frente; demais modos ao revelar.
  useEffect(() => {
    if (!card || !settings.autoPlay) return;
    if (cardMode === 'listening' && stage === 0) play();
    if (cardMode !== 'listening' && stage === 2) play();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card?.id, stage]);

  // Atualiza o relógio quando estamos esperando um cartão de aprendizagem.
  useEffect(() => {
    if (step?.type !== 'wait') return;
    const t = window.setInterval(() => {
      const n = Date.now();
      setNow(n);
      if (n >= step.until && sessionRef.current) setStep(sessionRef.current.next(n));
    }, 1000);
    return () => window.clearInterval(t);
  }, [step]);

  const resetCardUi = () => {
    setStage(0);
    setClozeInput('');
    setClozeResult(null);
    setPlaying(false);
    shownAt.current = Date.now();
  };

  const reveal = useCallback(() => {
    if (!card) return;
    if (cardMode === 'listening' && stage === 0) setStage(1);
    else setStage(2);
  }, [card, cardMode, stage]);

  const checkCloze = () => {
    if (!cloze) return;
    setClozeResult(clozeInput.trim() ? clozeAnswerMatches(clozeInput, cloze.answer) : null);
    setStage(2);
  };

  const rate = useCallback(
    async (rating: RatingValue) => {
      const s = sessionRef.current;
      if (!card || !s || busy || !revealed) return;
      setBusy(true);
      stopAll();
      try {
        const durationMs = Date.now() - shownAt.current;
        const res = await recordReview(card, rating, settings, { durationMs, mode: cardMode });
        s.answer(card, res.card);
        stats.current.total++;
        stats.current.ms += res.log.durationMs;
        if (rating === 1) stats.current.again++;
        setHistory((h) => [...h.slice(-49), { before: card, log: res.log }]);
        resetCardUi();
        setStep(s.next(Date.now()));
      } catch (e) {
        toast(`Não foi possível salvar a revisão: ${(e as Error).message}`, { kind: 'error' });
      } finally {
        setBusy(false);
      }
    },
    [card, busy, revealed, settings, cardMode, toast],
  );

  const undo = useCallback(async () => {
    const last = history[history.length - 1];
    const s = sessionRef.current;
    if (!last || !s || busy) return;
    setBusy(true);
    try {
      const restored = await undoReview(last.log);
      s.restore(restored ?? last.before);
      stats.current.total = Math.max(0, stats.current.total - 1);
      stats.current.ms = Math.max(0, stats.current.ms - last.log.durationMs);
      if (last.log.rating === 1) stats.current.again = Math.max(0, stats.current.again - 1);
      setHistory((h) => h.slice(0, -1));
      resetCardUi();
      setStep({ type: 'card', card: restored ?? last.before, kind: 'review' });
      toast('Revisão desfeita.');
    } finally {
      setBusy(false);
    }
  }, [history, busy, toast]);

  // Atalhos de teclado (computador).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || editing || menu) return;
      if ((e.key === ' ' || e.key === 'Enter') && !revealed) {
        e.preventDefault();
        reveal();
      } else if (revealed && ['1', '2', '3', '4'].includes(e.key)) {
        rate(Number(e.key) as RatingValue);
      } else if (e.key === ' ' && revealed) {
        e.preventDefault();
        rate(3);
      } else if (e.key.toLowerCase() === 'r') play();
      else if (e.key.toLowerCase() === 'z' || e.key.toLowerCase() === 'u') undo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [revealed, reveal, rate, play, undo, editing, menu]);

  const finish = () => {
    stopAll();
    navigate('/', { replace: true });
  };

  if (!step) return <div className="main" aria-busy="true" />;

  const s = sessionRef.current!;
  const counts = s.counts();
  const done = initialTotal.current ? Math.min(1, s.answered / Math.max(1, s.answered + s.total)) : 1;

  return (
    <div className="main">
      <div className="review-top">
        <button className="icon-btn" onClick={finish} aria-label="Encerrar sessão" style={{ marginLeft: -10 }}>
          <X />
        </button>
        <div className="progress-track" aria-label={`Progresso: ${Math.round(done * 100)}%`}>
          <div style={{ width: `${done * 100}%` }} />
        </div>
        <div className="queue-counts" aria-label="Restantes">
          <span title="Novas">
            <b style={{ color: 'var(--accent-text)' }}>{counts.new}</b>
          </span>
          <span title="Aprendendo">
            <b style={{ color: 'var(--hard)' }}>{counts.learning}</b>
          </span>
          <span title="Revisões">
            <b style={{ color: 'var(--good)' }}>{counts.review}</b>
          </span>
        </div>
        <button className="icon-btn" onClick={undo} disabled={!history.length || busy} aria-label="Desfazer última resposta" style={{ opacity: history.length ? 1 : 0.35 }}>
          <Undo2 />
        </button>
        {card && (
          <button className="icon-btn" onClick={() => setMenu(true)} aria-label="Ações do cartão" style={{ marginRight: -10 }}>
            <Ellipsis />
          </button>
        )}
      </div>

      {step.type === 'done' && (
        <div className="panel done-screen">
          <div className="done-mark">
            <CircleCheck />
          </div>
          <h2>Sessão concluída</h2>
          <p className="hint" style={{ margin: '0 0 22px' }}>
            {stats.current.total
              ? `${stats.current.total} respostas · ${stats.current.total - stats.current.again} acertos · ${formatDuration(stats.current.ms)} de estudo`
              : 'Nenhum cartão pendente agora.'}
          </p>
          <div className="stack" style={{ maxWidth: 320, margin: '0 auto' }}>
            <button className="btn primary block" onClick={finish}>
              Voltar ao início
            </button>
            <button className="btn block" onClick={() => navigate('/progress', { replace: true })}>
              Ver progresso
            </button>
          </div>
        </div>
      )}

      {step.type === 'wait' && (
        <div className="panel done-screen">
          <div className="done-mark" style={{ background: 'var(--accent-soft)', color: 'var(--accent-text)' }}>
            <Pause />
          </div>
          <h2>Intervalo de aprendizagem</h2>
          <p className="hint" style={{ margin: '0 0 22px' }}>
            {counts.learning} {counts.learning === 1 ? 'cartão volta' : 'cartões voltam'} em {formatInterval(Math.max(0, step.until - now))}. O
            intervalo curto ajuda a fixar.
          </p>
          <div className="stack" style={{ maxWidth: 320, margin: '0 auto' }}>
            <button
              className="btn primary block"
              onClick={() => {
                const soon = s.soonestLearning();
                if (soon) setStep({ type: 'card', card: soon, kind: 'learning' });
              }}
            >
              Revisar agora
            </button>
            <button className="btn block" onClick={finish}>
              Encerrar por hoje
            </button>
          </div>
        </div>
      )}

      {card && (
        <div className="review-shell">
          <article
            className={`panel flash ${revealed ? 'revealed' : ''}`}
            onClick={(e) => {
              const t = e.target as HTMLElement;
              if (t.closest('button, input, a, textarea')) return;
              if (window.getSelection()?.toString()) return;
              if (!revealed && cardMode !== 'cloze') reveal();
            }}
            aria-live="polite"
          >
            <div className="meta-top">
              <span>
                {step.type === 'card' && step.kind === 'new' ? 'Nova' : step.type === 'card' && step.kind === 'learning' ? 'Aprendendo' : 'Revisão'} · {MODE_LABEL[cardMode]}
              </span>
              <span className="row" style={{ gap: 6 }}>
                {card.level && <span className="level">{card.level}</span>}
              </span>
            </div>

            <div className="front">
              {cardMode === 'listening' && stage === 0 ? (
                <>
                  <button className={`listen-btn ${playing ? 'playing' : ''}`} onClick={() => play()} aria-label="Ouvir a sentença">
                    <Headphones />
                  </button>
                  <p className="tap-hint" style={{ marginTop: 0 }}>
                    Ouça quantas vezes quiser. Toque no cartão para ver o texto.
                  </p>
                </>
              ) : cardMode === 'cloze' && cloze ? (
                <>
                  <div className="sentence">
                    {cloze.before}
                    <span className={`cloze-blank ${revealed ? 'revealed' : ''}`} aria-label={revealed ? cloze.answer : 'lacuna'}>
                      {revealed ? cloze.answer : cloze.answer.replace(/\S/g, '·')}
                    </span>
                    {cloze.after}
                  </div>
                  <div className="hint">
                    <span className="k" style={{ fontSize: 11.5, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text-3)' }}>
                      Significado
                    </span>
                    <div style={{ color: 'var(--text)', fontSize: 16 }}>{card.meaning || card.translation || '—'}</div>
                  </div>
                  {!revealed && (
                    <form
                      className="cloze-input"
                      onSubmit={(e) => {
                        e.preventDefault();
                        checkCloze();
                      }}
                    >
                      <input
                        className="input serif"
                        value={clozeInput}
                        onChange={(e) => setClozeInput(e.target.value)}
                        placeholder="Digite a expressão"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        enterKeyHint="go"
                        aria-label="Resposta do cloze"
                      />
                      <button className="btn primary" type="submit">
                        {clozeInput.trim() ? 'Verificar' : 'Mostrar'}
                      </button>
                    </form>
                  )}
                  {revealed && clozeResult !== null && (
                    <div className={`cloze-feedback ${clozeResult ? 'ok' : 'bad'}`}>
                      {clozeResult ? 'Correto.' : `Você escreveu “${clozeInput.trim()}”.`}
                    </div>
                  )}
                </>
              ) : (
                <Sentence sentence={card.sentence} target={card.target} highlight={card.highlight} />
              )}
            </div>

            {!revealed && cardMode !== 'cloze' && (
              <p className="tap-hint">
                {cardMode === 'listening' && stage === 1 ? 'Toque para ver o significado' : 'Toque para revelar'}{' '}
                <span className="kbd" aria-hidden>
                  espaço
                </span>
              </p>
            )}

            {revealed && (
              <div className="answer">
                <div className="row between" style={{ alignItems: 'flex-start' }}>
                  <div className="target-line">
                    <span className="target">{card.target}</span>
                    {card.ipa && <span className="ipa">{card.ipa}</span>}
                  </div>
                  <div className="row" style={{ gap: 0, marginTop: -8, marginRight: -10 }}>
                    <button className="icon-btn" onClick={() => speak(card.target, { accent: settings.accent, voiceURI: settings.voiceURI, rate: settings.rate })} aria-label="Pronunciar a expressão">
                      <Volume2 />
                    </button>
                  </div>
                </div>
                {cardMode === 'listening' && <Sentence sentence={card.sentence} target={card.target} highlight={card.highlight} />}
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
                      {card.examples.map((ex, i) => (
                        <li key={i}>
                          <button
                            style={{ textAlign: 'left' }}
                            onClick={() => speak(ex, { accent: settings.accent, voiceURI: settings.voiceURI, rate: settings.rate })}
                            title="Ouvir"
                          >
                            {ex}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {(card.source || card.tags.length > 0) && (
                  <div className="row wrap" style={{ gap: 6 }}>
                    {card.source && <span className="chip">{card.source}</span>}
                    {card.tags.map((t) => (
                      <span key={t} className="chip">
                        #{t}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </article>

          <div className="row" style={{ justifyContent: 'center', marginTop: 10 }}>
            <button className={`btn ghost sm ${playing ? 'accent' : ''}`} onClick={() => play()} aria-label="Ouvir sentença">
              <Volume2 /> Ouvir {card.audioId || card.audioUrl ? '' : '(voz do dispositivo)'}
            </button>
          </div>

          {revealed ? (
            <div className="ratings" role="group" aria-label="Avaliar">
              {RATINGS.map((r) => {
                const p = previews.find((x) => x.rating === r.value);
                return (
                  <button key={r.value} className={`rate r${r.value}`} onClick={() => rate(r.value)} disabled={busy}>
                    <span className="name">{r.label}</span>
                    <span className="pt">{r.pt}</span>
                    <span className="ivl">{p ? formatInterval(p.intervalMs) : ''}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            cardMode !== 'cloze' && (
              <div className="ratings" style={{ gridTemplateColumns: '1fr' }}>
                <button className="btn primary lg block" onClick={reveal}>
                  {cardMode === 'listening' && stage === 0 ? 'Mostrar texto' : 'Mostrar resposta'}
                </button>
              </div>
            )
          )}
        </div>
      )}

      <Sheet open={menu && !!card} onClose={() => setMenu(false)} title="Cartão" labelledBy="card-menu">
        {card && (
          <div className="list">
            <button
              className="list-row"
              onClick={() => {
                setMenu(false);
                setEditing(card);
              }}
            >
              <Pencil className="chev" /> <span className="title">Editar</span>
            </button>
            <button
              className="list-row"
              onClick={() => {
                setMenu(false);
                navigate(`/mine/${card.id}`);
              }}
            >
              <Info className="chev" /> <span className="title">Detalhes e histórico</span>
            </button>
            <button
              className="list-row"
              onClick={async () => {
                setMenu(false);
                await setSuspended([card.id], true);
                s.remove(card.id);
                resetCardUi();
                setStep(s.next(Date.now()));
                toast('Cartão suspenso.', {
                  action: { label: 'Desfazer', run: () => setSuspended([card.id], false) },
                });
              }}
            >
              <Archive className="chev" /> <span className="title">Suspender</span>
            </button>
            <button
              className="list-row"
              onClick={async () => {
                setMenu(false);
                if (!(await confirm({ title: 'Mover para a lixeira?', text: 'O histórico de revisões é mantido e você pode restaurar o cartão na Mineração.', confirm: 'Mover', danger: true }))) return;
                await softDeleteCards([card.id]);
                s.remove(card.id);
                resetCardUi();
                setStep(s.next(Date.now()));
                toast('Cartão movido para a lixeira.');
              }}
            >
              <Trash2 className="chev" style={{ color: 'var(--danger)' }} /> <span className="title" style={{ color: 'var(--danger)' }}>Excluir</span>
            </button>
          </div>
        )}
        <p className="hint small" style={{ marginTop: 14 }}>
          Atalhos: <span className="kbd">espaço</span> revelar · <span className="kbd">1</span>–<span className="kbd">4</span> responder ·{' '}
          <span className="kbd">R</span> ouvir · <span className="kbd">Z</span> desfazer
        </p>
      </Sheet>

      <Sheet open={!!editing} onClose={() => setEditing(null)} title="Editar cartão" labelledBy="edit-card">
        {editing && (
          <CardEditor
            card={editing}
            onSaved={async () => {
              const fresh = await db.cards.get(editing.id);
              if (fresh) {
                s.replace(fresh);
                if (step.type === 'card' && step.card.id === fresh.id) setStep({ ...step, card: { ...fresh, srs: step.card.srs, due: step.card.due, state: step.card.state } });
              }
              setEditing(null);
            }}
          />
        )}
      </Sheet>
    </div>
  );
}

