import { useMemo } from 'react';
import { tokenize } from '../core/text';

export interface Range {
  start: number;
  end: number;
}

/**
 * Seleção de palavras por toque: o primeiro toque marca uma palavra,
 * o segundo estende a seleção até a palavra tocada. Tocar dentro da seleção limpa.
 * Mais confiável no iPhone do que a seleção nativa de texto.
 */
export function TokenPicker({ text, value, onChange, className = 'token-picker' }: { text: string; value: Range | null; onChange: (r: Range | null) => void; className?: string }) {
  const tokens = useMemo(() => tokenize(text), [text]);
  return (
    <div className={className}>
      {tokens.map((t, i) =>
        t.isWord ? (
          <span
            key={i}
            role="button"
            tabIndex={0}
            className={`tok ${value && t.start >= value.start && t.end <= value.end ? 'sel' : ''}`}
            onClick={() => onChange(nextRange(value, t))}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onChange(nextRange(value, t));
              }
            }}
          >
            {t.text}
          </span>
        ) : (
          <span key={i}>{t.text}</span>
        ),
      )}
    </div>
  );
}

export function nextRange(value: Range | null, t: { start: number; end: number }): Range | null {
  if (!value) return { start: t.start, end: t.end };
  if (t.start >= value.start && t.end <= value.end) {
    // Toque em uma palavra já selecionada: se for seleção de uma palavra, limpa.
    return value.end - value.start === t.end - t.start ? null : { start: t.start, end: t.end };
  }
  return { start: Math.min(value.start, t.start), end: Math.max(value.end, t.end) };
}
