import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Minus, Pause, Pencil, Pickaxe, Play, Plus, Type, Volume2, X, Gauge } from 'lucide-react';
import { formatDateShort, keyToDate } from '../core/dates';
import { escapeRegExp, sentenceAround, splitSentences, tokenize, type Span } from '../core/text';
import type { CardRecord, TextRecord } from '../core/types';
import { db } from '../db/db';
import { addStudyTime, mediaUrl, updateText } from '../db/repo';
import { CardEditor } from '../components/CardEditor';
import { BackRow, Empty, Sheet } from '../components/ui';
import { nextRange, type Range } from '../components/TokenPicker';
import { stopAll } from '../lib/audio';
import { speak, stopSpeaking } from '../lib/speech';
import { navigate } from '../lib/router';
import { useSettings } from '../lib/settings';
import { useToast } from '../lib/toast';
import { wordCount } from './Texts';

export default function Reader({ id }: { id: string }) {
  const text = useLiveQuery(() => db.texts.get(id), [id]);
  const mined = useLiveQuery(() => db.cards.where('textId').equals(id).filter((c) => !c.deletedAt).toArray(), [id]);
  if (text === undefined) return <div className="main" aria-busy="true" />;
  if (!text || text.deletedAt)
    return (
      <div className="main">
        <BackRow fallback="/texts" />
        <Empty title="Texto não encontrado" />
      </div>
    );
  return <ReaderView text={text} mined={mined ?? []} />;
}

function ReaderView({ text, mined }: { text: TextRecord; mined: CardRecord[] }) {
  const { settings, update } = useSettings();
  const toast = useToast();
  const [sel, setSel] = useState<Range | null>(null);
  const [mining, setMining] = useState(false);
  const [speaking, setSpeaking] = useState<number | null>(null);
  const [audioSrc, setAudioSrc] = useState<string | null>(null);
  const [rate, setRate] = useState(settings.rate);
  const playingRef = useRef(false);
  const audioRef = useRef<HTMLAudioElement>(null);
  const fontSize = settings.readerFontSize;

  const sentences = useMemo(() => splitSentences(text.content), [text.content]);
  const paragraphs = useMemo(() => {
    const ps: number[][] = [];
    sentences.forEach((s, i) => {
      const prev = sentences[i - 1];
      if (!prev || text.content.slice(prev.end, s.start).includes('\n')) ps.push([i]);
      else ps[ps.length - 1].push(i);
    });
    return ps;
  }, [sentences, text.content]);

  // Expressões já mineradas deste texto ficam sublinhadas.
  const minedRanges = useMemo(() => {
    const out: Span[] = [];
    const lower = text.content.toLowerCase();
    for (const c of mined) {
      for (const cand of [c.highlight, c.target]) {
        if (!cand) continue;
        const re = new RegExp(`(^|[^a-z0-9])(${escapeRegExp(cand.toLowerCase())})(?![a-z0-9])`, 'g');
        let m: RegExpExecArray | null;
        let found = false;
        while ((m = re.exec(lower))) {
          const start = m.index + m[1].length;
          out.push({ start, end: start + m[2].length });
          found = true;
        }
        if (found) break;
      }
    }
    return out;
  }, [mined, text.content]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const url = text.audioId ? await mediaUrl(text.audioId) : text.audioUrl || null;
      if (alive) setAudioSrc(url);
    })();
    return () => {
      alive = false;
    };
  }, [text.audioId, text.audioUrl]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = rate;
  }, [rate, audioSrc]);

  // Tempo de leitura: conta só períodos com a tela visível e alguma atividade recente.
  useEffect(() => {
    let active = 0;
    let lastActivity = Date.now();
    const mark = () => (lastActivity = Date.now());
    const evs = ['scroll', 'touchstart', 'pointerdown', 'keydown'];
    evs.forEach((e) => window.addEventListener(e, mark, { passive: true }));
    const tick = window.setInterval(() => {
      const listening = playingRef.current || (audioRef.current && !audioRef.current.paused);
      if (document.visibilityState === 'visible' && (Date.now() - lastActivity < 90_000 || listening)) active += 5000;
    }, 5000);
    return () => {
      evs.forEach((e) => window.removeEventListener(e, mark));
      window.clearInterval(tick);
      addStudyTime('reading', Math.min(active, 90 * 60_000), settings);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text.id]);

  const stop = useCallback(() => {
    playingRef.current = false;
    setSpeaking(null);
    stopSpeaking();
  }, []);

  useEffect(() => () => {
    playingRef.current = false;
    stopAll();
  }, []);

  const speakFrom = useCallback(
    (i: number) => {
      if (i >= sentences.length) return stop();
      playingRef.current = true;
      setSpeaking(i);
      const s = sentences[i];
      speak(text.content.slice(s.start, s.end), {
        accent: settings.accent,
        voiceURI: settings.voiceURI,
        rate,
        onEnd: () => {
          if (playingRef.current) speakFrom(i + 1);
        },
      });
      document.querySelector(`[data-sent="${i}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    },
    [sentences, text.content, settings.accent, settings.voiceURI, rate, stop],
  );

  const toggleTts = () => {
    if (speaking !== null) return stop();
    audioRef.current?.pause();
    const start = sel ? Math.max(0, sentences.findIndex((s) => sel.start >= s.start && sel.start < s.end)) : 0;
    speakFrom(start);
  };

  const selected = sel ? text.content.slice(sel.start, sel.end) : '';
  const isMined = (t: { start: number; end: number }) => minedRanges.some((r) => t.start >= r.start && t.end <= r.end);

  return (
    <div className="main">
      <BackRow
        fallback="/texts"
        label="Textos"
        right={
          <button className="btn sm" onClick={() => navigate(`/texts/${text.id}/edit`)}>
            <Pencil /> Editar
          </button>
        }
      />
      <header style={{ marginBottom: 18 }}>
        <h1 style={{ fontFamily: 'var(--font-serif)', fontSize: 30, lineHeight: 1.18, letterSpacing: '-0.015em', margin: '0 0 6px', fontWeight: 600 }}>{text.title}</h1>
        <p className="hint small" style={{ margin: 0 }}>
          {[text.level, text.theme, formatDateShort(keyToDate(text.studiedAt)), `${wordCount(text.content)} palavras`, `~${Math.max(1, Math.round(wordCount(text.content) / 200))} min`]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </header>

      <div className="reader-toolbar" role="toolbar" aria-label="Leitura">
        <button className="icon-btn" aria-label="Diminuir fonte" onClick={() => update({ readerFontSize: Math.max(14, fontSize - 1) })}>
          <Minus />
        </button>
        <span className="small muted" style={{ minWidth: 24, textAlign: 'center', fontVariantNumeric: 'tabular-nums' }}>
          {fontSize}
        </span>
        <button className="icon-btn" aria-label="Aumentar fonte" onClick={() => update({ readerFontSize: Math.min(30, fontSize + 1) })}>
          <Plus />
        </button>
        <button className="icon-btn" aria-label="Alternar serifa" aria-pressed={settings.readerSerif} onClick={() => update({ readerSerif: !settings.readerSerif })}>
          <Type />
        </button>
        <span className="sep" />
        <button className="icon-btn" aria-label={`Velocidade ${rate.toFixed(2)}x`} onClick={() => setRate((r) => (r >= 1.1 ? 0.75 : r >= 0.95 ? 1.15 : r >= 0.85 ? 1 : 0.9))}>
          <Gauge />
        </button>
        <span className="small muted" style={{ minWidth: 34, fontVariantNumeric: 'tabular-nums' }}>
          {rate.toFixed(2).replace(/0$/, '')}×
        </span>
        <span style={{ flex: 1 }} />
        <button className={`btn sm ${speaking !== null ? 'accent' : 'primary'}`} onClick={toggleTts} aria-label={speaking !== null ? 'Parar leitura' : 'Ler em voz alta'}>
          {speaking !== null ? <Pause /> : <Volume2 />} {speaking !== null ? 'Parar' : 'Ouvir'}
        </button>
      </div>

      {audioSrc && (
        <div className="panel" style={{ padding: 10, marginBottom: 18 }}>
          <audio
            ref={audioRef}
            src={audioSrc}
            controls
            preload="metadata"
            onPlay={() => {
              stop();
              if (audioRef.current) audioRef.current.playbackRate = rate;
            }}
            onError={() => toast('Não foi possível carregar o áudio do texto.', { kind: 'error' })}
          />
        </div>
      )}

      <article className={`reader ${settings.readerSerif ? '' : 'sans'}`} style={{ fontSize }} lang="en">
        {paragraphs.map((p, pi) => (
          <p key={pi}>
            {p.map((si) => {
              const s = sentences[si];
              const toks = tokenize(text.content.slice(s.start, s.end), s.start);
              return (
                <span key={si}>
                  <span className={`sent ${speaking === si ? 'speaking' : ''}`} data-sent={si}>
                    {toks.map((t, ti) =>
                      t.isWord ? (
                        <span
                          key={ti}
                          className={`tok ${sel && t.start >= sel.start && t.end <= sel.end ? 'sel' : ''} ${isMined(t) ? 'mined' : ''}`}
                          onClick={() => setSel((v) => nextRange(v, t))}
                        >
                          {t.text}
                        </span>
                      ) : (
                        <span key={ti}>{t.text}</span>
                      ),
                    )}
                  </span>{' '}
                </span>
              );
            })}
          </p>
        ))}
      </article>
      <p className="hint small" style={{ textAlign: 'center', margin: '8px 0 0' }}>
        Toque em uma palavra para selecionar; toque em outra para estender a seleção.
      </p>

      <TextNotes text={text} />

      <h2 className="section-title">Expressões mineradas ({mined.length})</h2>
      {mined.length === 0 ? (
        <p className="hint" style={{ margin: '0 4px' }}>
          Nenhuma ainda.
        </p>
      ) : (
        <div className="list">
          {mined
            .sort((a, b) => a.createdAt - b.createdAt)
            .map((c) => (
              <button key={c.id} className="card-row" onClick={() => navigate(`/mine/${c.id}`)}>
                <span className={`state-dot ${c.suspended ? 'susp' : `s${c.state}`}`} aria-hidden />
                <span className="grow">
                  <span className="t">{c.target}</span>
                  {c.meaning && <span className="m" style={{ display: 'block' }}>{c.meaning}</span>}
                </span>
              </button>
            ))}
        </div>
      )}

      {sel && !mining && (
        <div className="mine-bar" role="region" aria-label="Seleção">
          <button className="icon-btn" aria-label="Limpar seleção" onClick={() => setSel(null)} style={{ marginLeft: -8 }}>
            <X />
          </button>
          <span className="grow sel-text">{selected}</span>
          <button className="icon-btn" aria-label="Ouvir seleção" onClick={() => speak(selected, { accent: settings.accent, voiceURI: settings.voiceURI, rate })}>
            <Play />
          </button>
          <button className="btn primary sm" onClick={() => setMining(true)}>
            <Pickaxe /> Minerar
          </button>
        </div>
      )}

      <Sheet open={mining && !!sel} onClose={() => setMining(false)} title="Minerar sentença" labelledBy="mine-sheet">
        {sel && (
          <CardEditor
            initial={{
              sentence: sentenceAround(text.content, sel.start, sel.end).replace(/\s+/g, ' '),
              target: selected.toLowerCase(),
              highlight: selected,
              source: text.title,
              level: text.level,
              textId: text.id,
            }}
            textId={text.id}
            onSaved={() => {
              setMining(false);
              setSel(null);
            }}
          />
        )}
      </Sheet>
    </div>
  );
}

function TextNotes({ text }: { text: TextRecord }) {
  const toast = useToast();
  const [interp, setInterp] = useState(text.interpretation);
  const [corr, setCorr] = useState(text.corrections);
  const save = async (patch: Partial<TextRecord>) => {
    await updateText(text.id, patch);
    toast('Salvo.');
  };
  return (
    <>
      <h2 className="section-title">Minha interpretação</h2>
      <textarea
        className="textarea"
        rows={4}
        value={interp}
        onChange={(e) => setInterp(e.target.value)}
        onBlur={() => interp !== text.interpretation && save({ interpretation: interp })}
        placeholder="Escreva com suas palavras o que entendeu do texto."
        aria-label="Minha interpretação"
      />
      <h2 className="section-title">Correções do ChatGPT</h2>
      <textarea
        className="textarea"
        rows={4}
        value={corr}
        onChange={(e) => setCorr(e.target.value)}
        onBlur={() => corr !== text.corrections && save({ corrections: corr })}
        placeholder="Cole aqui o feedback do professor."
        aria-label="Correções do ChatGPT"
      />
    </>
  );
}
