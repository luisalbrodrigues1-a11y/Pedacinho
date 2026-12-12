import { useEffect, useMemo, useRef, useState } from 'react';
import { CircleAlert, Play, Trash2, Upload } from 'lucide-react';
import { DuplicateIndex, DUPLICATE_LABEL } from '../core/duplicates';
import { locateTarget } from '../core/text';
import { LEVELS, type CardDraft, type CardRecord, type Level } from '../core/types';
import { addCards, deleteMedia, saveMedia, updateCard } from '../db/repo';
import { useLiveCards } from '../lib/data';
import { playSource } from '../lib/audio';
import { useSettings } from '../lib/settings';
import { useToast } from '../lib/toast';
import { Field, Segmented, TagInput } from './ui';
import { TokenPicker, type Range } from './TokenPicker';

interface Props {
  /** Cartão existente (edição). */
  card?: CardRecord;
  /** Valores iniciais (novo cartão, ex.: mineração a partir de um texto). */
  initial?: Partial<CardDraft>;
  textId?: string | null;
  onSaved?: (card: CardRecord | null) => void;
  /** Mostra o botão "Salvar e adicionar outro". */
  allowAnother?: boolean;
}

interface FormState {
  sentence: string;
  target: string;
  highlight: string;
  meaning: string;
  translation: string;
  nuance: string;
  examples: string;
  ipa: string;
  source: string;
  level: Level | '';
  tags: string[];
  audioUrl: string;
  audioId: string | null;
}

function toForm(c?: Partial<CardDraft & CardRecord>): FormState {
  return {
    sentence: c?.sentence ?? '',
    target: c?.target ?? '',
    highlight: c?.highlight ?? '',
    meaning: c?.meaning ?? '',
    translation: c?.translation ?? '',
    nuance: c?.nuance ?? '',
    examples: (c?.examples ?? []).join('\n'),
    ipa: c?.ipa ?? '',
    source: c?.source ?? '',
    level: c?.level ?? '',
    tags: c?.tags ?? [],
    audioUrl: c?.audioUrl ?? '',
    audioId: (c as CardRecord | undefined)?.audioId ?? null,
  };
}

export function CardEditor({ card, initial, textId = null, onSaved, allowAnother }: Props) {
  const { settings } = useSettings();
  const toast = useToast();
  const cards = useLiveCards();
  const [f, setF] = useState<FormState>(() => toForm(card ?? initial));
  const [saving, setSaving] = useState(false);
  const [newAudio, setNewAudio] = useState<File | null>(null);
  // Enquanto o usuário não digitar a expressão, ela acompanha as palavras marcadas na sentença.
  const [autoTarget, setAutoTarget] = useState(() => !(card ?? initial)?.target);
  const fileRef = useRef<HTMLInputElement>(null);
  const firstRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!card && !initial?.sentence) firstRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((s) => ({ ...s, [k]: v }));

  const span = useMemo(() => locateTarget(f.sentence, f.target, f.highlight), [f.sentence, f.target, f.highlight]);
  const allTags = useMemo(() => [...new Set((cards ?? []).flatMap((c) => c.tags))].sort(), [cards]);

  const dupes = useMemo(() => {
    if (!cards || !f.sentence.trim() || !f.target.trim()) return [];
    const idx = new DuplicateIndex(cards.filter((c) => c.id !== card?.id));
    return idx.find({ sentence: f.sentence, target: f.target }).slice(0, 3);
  }, [cards, f.sentence, f.target, card?.id]);

  const onPick = (r: Range | null) => {
    if (!r) {
      set('highlight', '');
      return;
    }
    const picked = f.sentence.slice(r.start, r.end);
    setF((s) => ({ ...s, highlight: picked, target: autoTarget || !s.target.trim() ? picked.toLowerCase() : s.target }));
  };

  const valid = f.sentence.trim() && f.target.trim();

  async function save(another = false) {
    if (!valid || saving) return;
    setSaving(true);
    try {
      let audioId = f.audioId;
      if (newAudio) {
        audioId = await saveMedia(newAudio, newAudio.name);
        if (card?.audioId && card.audioId !== audioId) await deleteMedia(card.audioId);
      } else if (card?.audioId && !f.audioId) {
        await deleteMedia(card.audioId);
      }
      // Só guarda o highlight se ele de fato existir na sentença.
      const highlight = f.highlight && f.sentence.toLowerCase().includes(f.highlight.toLowerCase()) ? f.highlight : '';
      const fields = {
        sentence: f.sentence.trim().replace(/\s+/g, ' '),
        target: f.target.trim(),
        highlight,
        meaning: f.meaning.trim(),
        translation: f.translation.trim(),
        nuance: f.nuance.trim(),
        examples: f.examples
          .split('\n')
          .map((x) => x.replace(/^\s*[-•*]\s*/, '').trim())
          .filter(Boolean),
        ipa: f.ipa.trim(),
        source: f.source.trim(),
        level: f.level,
        tags: f.tags,
        audioUrl: f.audioUrl.trim(),
      };
      if (card) {
        await updateCard(card.id, { ...fields, audioId });
        toast('Cartão atualizado.');
        onSaved?.({ ...card, ...fields, audioId });
      } else {
        const [created] = await addCards([{ ...fields, textId: textId ?? initial?.textId ?? null }]);
        if (audioId) await updateCard(created.id, { audioId });
        toast('Sentença minerada.');
        if (another) {
          setF({ ...toForm({ source: f.source, level: f.level, tags: f.tags }) });
          setAutoTarget(true);
          setNewAudio(null);
          firstRef.current?.focus();
        }
        onSaved?.(another ? null : created);
      }
    } catch (e) {
      toast(`Erro ao salvar: ${(e as Error).message}`, { kind: 'error' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="stack"
      style={{ gap: 16 }}
      onSubmit={(e) => {
        e.preventDefault();
        save(false);
      }}
    >
      <Field label="Sentença em inglês" htmlFor="ce-sentence">
        <textarea
          id="ce-sentence"
          ref={firstRef}
          className="textarea serif"
          rows={3}
          value={f.sentence}
          onChange={(e) => set('sentence', e.target.value)}
          placeholder="His anger slowly gave way to sadness."
          autoCapitalize="sentences"
          required
        />
      </Field>

      {f.sentence.trim() && (
        <div className="field">
          <span className="label">Toque nas palavras para marcar a expressão</span>
          <div className="panel" style={{ padding: '10px 14px' }}>
            <TokenPicker text={f.sentence} value={span} onChange={onPick} />
          </div>
          {!span && f.target.trim() && (
            <div className="help" style={{ color: 'var(--warning)' }}>
              A expressão não foi localizada na sentença: marque-a acima para habilitar o destaque e o cloze.
            </div>
          )}
        </div>
      )}

      <div className="grid-2">
        <Field label="Expressão-alvo" htmlFor="ce-target" help="Forma de dicionário">
          <input id="ce-target" className="input" value={f.target} onChange={(e) => {
              set('target', e.target.value);
              setAutoTarget(!e.target.value.trim());
            }}
            placeholder="give way to" autoCapitalize="none" required />
        </Field>
        <Field label="Pronúncia (IPA)" htmlFor="ce-ipa">
          <input id="ce-ipa" className="input" value={f.ipa} onChange={(e) => set('ipa', e.target.value)} placeholder="/ɡɪv weɪ tuː/" autoCapitalize="none" />
        </Field>
      </div>

      {dupes.length > 0 && (
        <div className="notice warn">
          <CircleAlert />
          <div className="grow">
            <b>Possível duplicata.</b>
            {dupes.map((d) => (
              <div key={d.item.id} className="small" style={{ marginTop: 4 }}>
                {DUPLICATE_LABEL[d.kind]}: <span style={{ fontFamily: 'var(--font-serif)' }}>“{d.item.sentence}”</span> — {d.item.target}
              </div>
            ))}
          </div>
        </div>
      )}

      <Field label="Significado no contexto" htmlFor="ce-meaning">
        <input id="ce-meaning" className="input" value={f.meaning} onChange={(e) => set('meaning', e.target.value)} placeholder="dar lugar a" />
      </Field>
      <Field label="Tradução natural da sentença" htmlFor="ce-tr">
        <textarea id="ce-tr" className="textarea" rows={2} value={f.translation} onChange={(e) => set('translation', e.target.value)} />
      </Field>
      <Field label="Nuances" htmlFor="ce-nuance">
        <textarea id="ce-nuance" className="textarea" rows={3} value={f.nuance} onChange={(e) => set('nuance', e.target.value)} placeholder="Registro, colocações, diferenças de sinônimos…" />
      </Field>
      <Field label="Exemplos adicionais" htmlFor="ce-ex" help="Um por linha">
        <textarea id="ce-ex" className="textarea serif" rows={3} value={f.examples} onChange={(e) => set('examples', e.target.value)} />
      </Field>

      <div className="field">
        <span className="label">Nível</span>
        <Segmented
          label="Nível"
          value={f.level}
          onChange={(v) => set('level', v)}
          options={[{ value: '' as Level | '', label: '—' }, ...LEVELS.map((l) => ({ value: l as Level | '', label: l }))]}
        />
      </div>

      <div className="field">
        <span className="label">Tags</span>
        <TagInput value={f.tags} onChange={(v) => set('tags', v)} suggestions={allTags} />
      </div>

      <Field label="Fonte" htmlFor="ce-source">
        <input id="ce-source" className="input" value={f.source} onChange={(e) => set('source', e.target.value)} placeholder="Texto, livro, série, aula…" />
      </Field>

      <div className="field">
        <span className="label">Áudio</span>
        <div className="row wrap">
          {f.audioId || newAudio ? (
            <>
              <span className="chip ok">{newAudio ? newAudio.name : 'Áudio anexado'}</span>
              <button
                type="button"
                className="btn sm"
                onClick={() => {
                  if (newAudio) new Audio(URL.createObjectURL(newAudio)).play();
                  else playSource({ audioId: f.audioId, text: f.sentence }, settings);
                }}
              >
                <Play /> Ouvir
              </button>
              <button
                type="button"
                className="btn sm ghost danger"
                onClick={() => {
                  setNewAudio(null);
                  set('audioId', null);
                }}
              >
                <Trash2 /> Remover
              </button>
            </>
          ) : (
            <button type="button" className="btn sm" onClick={() => fileRef.current?.click()}>
              <Upload /> Anexar arquivo
            </button>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="audio/*"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                if (file.size > 15 * 1024 * 1024) toast('Arquivo grande demais (máx. 15 MB).', { kind: 'error' });
                else setNewAudio(file);
              }
              e.target.value = '';
            }}
          />
        </div>
        <input
          className="input"
          value={f.audioUrl}
          onChange={(e) => set('audioUrl', e.target.value)}
          placeholder="ou URL de áudio (https://…)"
          inputMode="url"
          autoCapitalize="none"
          style={{ marginTop: 4 }}
        />
        <div className="help">Sem áudio, o app usa a voz do dispositivo ({settings.accent === 'en-GB' ? 'britânica' : 'americana'}).</div>
      </div>

      <div className="row" style={{ position: 'sticky', bottom: 0, background: 'var(--bg)', padding: '10px 0 4px', marginTop: 4 }}>
        {allowAnother && !card && (
          <button type="button" className="btn grow" disabled={!valid || saving} onClick={() => save(true)}>
            Salvar e outro
          </button>
        )}
        <button type="submit" className="btn primary grow" disabled={!valid || saving}>
          {card ? 'Salvar alterações' : 'Salvar cartão'}
        </button>
      </div>
    </form>
  );
}
