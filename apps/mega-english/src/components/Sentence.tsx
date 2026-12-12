import { locateTarget } from '../core/text';

/** Sentença com destaque discreto na expressão-alvo. */
export function Sentence({ sentence, target, highlight, className = 'sentence' }: { sentence: string; target: string; highlight?: string; className?: string }) {
  const span = locateTarget(sentence, target, highlight);
  if (!span) return <span className={className}>{sentence}</span>;
  return (
    <span className={className}>
      {sentence.slice(0, span.start)}
      <mark className="hl" style={{ color: 'inherit' }}>
        {sentence.slice(span.start, span.end)}
      </mark>
      {sentence.slice(span.end)}
    </span>
  );
}
