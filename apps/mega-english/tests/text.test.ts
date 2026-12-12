import { describe, expect, it } from 'vitest';
import { clozeParts, locateTarget, sentenceAround, splitSentences, similarity, normalize } from '../src/core/text';
import { SEED_CARDS } from '../src/core/seed';

describe('locateTarget', () => {
  it('encontra todas as expressões do diagnóstico inicial', () => {
    for (const c of SEED_CARDS) {
      const span = locateTarget(c.sentence, c.target, c.highlight);
      expect(span, c.target).not.toBeNull();
    }
  });
  it('lida com flexões, irregulares e palavras intercaladas sem highlight', () => {
    const s = (sent: string, t: string) => {
      const sp = locateTarget(sent, t);
      return sp ? sent.slice(sp.start, sp.end) : null;
    };
    expect(s('She still clings to the hope.', 'cling to')).toBe('clings to');
    expect(s('His anger gave way to sadness.', 'give way to')).toBe('gave way to');
    expect(s('He went to great lengths to help.', 'go to great lengths')).toBe('went to great lengths');
    expect(s('His curiosity is what sets him apart.', 'set apart')).toBe('sets him apart');
    expect(s('Their resistance crumbled quickly.', 'crumble')).toBe('crumbled');
    expect(s('She made up her mind.', "make up one's mind")).toBe('made up her mind');
    expect(s('Nothing to see here.', 'banana')).toBeNull();
  });
  it('gera partes do cloze', () => {
    const p = clozeParts('His anger slowly gave way to sadness.', 'give way to', 'gave way to');
    expect(p).toEqual({ before: 'His anger slowly ', answer: 'gave way to', after: ' sadness.' });
  });
});

describe('sentenças', () => {
  it('divide respeitando abreviações', () => {
    const t = 'Mr. Smith arrived late. He was tired! Was he? Yes.';
    const spans = splitSentences(t).map((s) => t.slice(s.start, s.end));
    expect(spans).toEqual(['Mr. Smith arrived late.', 'He was tired!', 'Was he?', 'Yes.']);
  });
  it('extrai a sentença ao redor de uma seleção', () => {
    const t = 'First one here. The building was riddled with holes. Last.';
    const i = t.indexOf('riddled');
    expect(sentenceAround(t, i, i + 7)).toBe('The building was riddled with holes.');
  });
  it('similaridade e normalização', () => {
    expect(normalize('“It’s  GREAT!”')).toBe("it's great");
    expect(similarity('The instructions were straightforward.', 'the instructions were straightforward')).toBe(1);
    expect(similarity('The instructions were straightforward.', 'The instruction was straightforward.')).toBeGreaterThan(0.8);
    expect(similarity('Cats are nice.', 'Quantum physics is hard.')).toBeLessThan(0.4);
  });
});
