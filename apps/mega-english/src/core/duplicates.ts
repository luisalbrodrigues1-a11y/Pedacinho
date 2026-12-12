import { normalize, normalizeTarget, similarity } from './text';

export type DuplicateKind = 'exact' | 'sentence' | 'target' | 'similar';

export interface DuplicateMatch<T> {
  kind: DuplicateKind;
  item: T;
  score: number;
}

export const DUPLICATE_LABEL: Record<DuplicateKind, string> = {
  exact: 'Duplicata exata',
  sentence: 'Mesma sentença',
  target: 'Mesma expressão',
  similar: 'Sentença parecida',
};

interface Comparable {
  sentence: string;
  target: string;
}

const SIMILAR_THRESHOLD = 0.75;

/**
 * Índice para detecção de duplicatas. Construído uma vez por lote,
 * para que a importação de centenas de cartões continue rápida.
 */
export class DuplicateIndex<T extends Comparable> {
  private bySentence = new Map<string, T[]>();
  private byTarget = new Map<string, T[]>();
  private all: { item: T; norm: string }[] = [];

  constructor(items: Iterable<T> = []) {
    for (const it of items) this.add(it);
  }

  add(item: T) {
    const ns = normalize(item.sentence);
    const nt = normalizeTarget(item.target);
    push(this.bySentence, ns, item);
    push(this.byTarget, nt, item);
    this.all.push({ item, norm: ns });
  }

  /** Devolve as correspondências mais relevantes, da mais forte para a mais fraca. */
  find(c: Comparable): DuplicateMatch<T>[] {
    const ns = normalize(c.sentence);
    const nt = normalizeTarget(c.target);
    const out: DuplicateMatch<T>[] = [];
    const seen = new Set<T>();
    for (const it of this.bySentence.get(ns) ?? []) {
      const sameTarget = normalizeTarget(it.target) === nt;
      out.push({ kind: sameTarget ? 'exact' : 'sentence', item: it, score: 1 });
      seen.add(it);
    }
    if (nt) {
      for (const it of this.byTarget.get(nt) ?? []) {
        if (seen.has(it)) continue;
        out.push({ kind: 'target', item: it, score: similarity(c.sentence, it.sentence) });
        seen.add(it);
      }
    }
    if (ns.length >= 12) {
      for (const { item, norm } of this.all) {
        if (seen.has(item)) continue;
        // Filtro barato antes do cálculo de similaridade.
        if (Math.abs(norm.length - ns.length) > ns.length * 0.35) continue;
        const score = similarity(ns, norm);
        if (score >= SIMILAR_THRESHOLD) {
          out.push({ kind: 'similar', item, score });
          seen.add(item);
        }
      }
    }
    const rank: Record<DuplicateKind, number> = { exact: 0, sentence: 1, target: 2, similar: 3 };
    return out.sort((a, b) => rank[a.kind] - rank[b.kind] || b.score - a.score);
  }
}

function push<K, V>(m: Map<K, V[]>, k: K, v: V) {
  const arr = m.get(k);
  if (arr) arr.push(v);
  else m.set(k, [v]);
}
