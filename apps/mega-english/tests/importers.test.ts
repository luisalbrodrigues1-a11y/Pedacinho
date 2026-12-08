import { describe, expect, it } from 'vitest';
import { detectFormat, parseImport } from '../src/core/importers';
import { DuplicateIndex } from '../src/core/duplicates';

describe('importação JSON', () => {
  it('aceita objeto com cards e textos aninhados, com cerca markdown', () => {
    const raw = '```json\n' + JSON.stringify({
      cards: [{ sentence: 'It was sheer luck.', target: 'sheer', meaning: 'puro', tags: 'intensifier, adjective', level: 'c1' }],
      texts: [{ title: 'Story', content: 'Once upon a time.', level: 'B2', cards: [{ sentence: 'Once upon a time.', target: 'once upon a time', meaning: 'era uma vez' }] }],
    }) + '\n```';
    const r = parseImport(raw);
    expect(r.format).toBe('json');
    expect(r.fatal).toBeUndefined();
    expect(r.cards).toHaveLength(2);
    expect(r.cards[0].draft.tags).toEqual(['intensifier', 'adjective']);
    expect(r.cards[0].draft.level).toBe('C1');
    expect(r.cards[1].textIndex).toBe(0);
    expect(r.cards[1].draft.source).toBe('Story');
    expect(r.cards[1].draft.level).toBe('B2');
    expect(r.texts[0].errors).toEqual([]);
  });
  it('valida campos obrigatórios e avisos', () => {
    const r = parseImport(JSON.stringify([{ sentence: 'Hello there.' }, { target: 'x' }, { sentence: 'A cat sat.', target: 'dog', meaning: 'cão' }]));
    expect(r.cards[0].errors).toContain('Expressão-alvo ausente.');
    expect(r.cards[1].errors).toContain('Sentença em inglês ausente.');
    expect(r.cards[2].errors).toEqual([]);
    expect(r.cards[2].warnings.join(' ')).toMatch(/não localizada/);
  });
  it('JSON inválido gera erro fatal legível', () => {
    expect(parseImport('{"cards": [').fatal).toMatch(/JSON inválido/);
  });
  it('recusa backup completo na importação', () => {
    expect(parseImport(JSON.stringify({ format: 'mega-english-backup', schemaVersion: 1, cards: [], reviews: [] })).fatal).toMatch(/backup/);
  });
  it('aceita marcação **alvo** na sentença', () => {
    const r = parseImport(JSON.stringify({ cards: [{ sentence: 'His anger **gave way to** sadness.', target: 'give way to', meaning: 'dar lugar a' }] }));
    expect(r.cards[0].draft.sentence).toBe('His anger gave way to sadness.');
    expect(r.cards[0].draft.highlight).toBe('gave way to');
  });
});

describe('importação CSV/TSV', () => {
  it('CSV com cabeçalho em inglês, aspas e exemplos separados por |', () => {
    const csv = 'sentence,target,meaning,examples,tags\n"He said, ""fine.""",fine,bem,"It is fine. | Fine by me.",a;b';
    const r = parseImport(csv);
    expect(r.format).toBe('csv');
    expect(r.cards[0].draft.sentence).toBe('He said, "fine."');
    expect(r.cards[0].draft.examples).toEqual(['It is fine.', 'Fine by me.']);
    expect(r.cards[0].draft.tags).toEqual(['a', 'b']);
  });
  it('TSV colado de planilha com cabeçalho em português', () => {
    const tsv = 'Sentença\tExpressão-alvo\tSignificado\nThe instructions were straightforward.\tStraightforward\tSimples, direto';
    expect(detectFormat(tsv)).toBe('csv');
    const r = parseImport(tsv);
    expect(r.cards).toHaveLength(1);
    expect(r.cards[0].draft).toMatchObject({ target: 'Straightforward', meaning: 'Simples, direto' });
    expect(r.cards[0].errors).toEqual([]);
  });
  it('ponto e vírgula como delimitador', () => {
    const r = parseImport('frase;alvo;significado\nIt crumbled.;crumble;desmoronar');
    expect(r.cards[0].draft.target).toBe('crumble');
  });
});

describe('texto estruturado e linhas', () => {
  it('blocos Chave: valor com texto e cartões ligados', () => {
    const raw = `Title: The Storm
Content: The storm gave way to a calm morning.

It was beautiful.
Level: B2

Sentence: The storm gave way to a calm morning.
Target: give way to
Meaning: dar lugar a
Examples:
- Rain gave way to sun.
- Fear gave way to hope.

Sentence: It was beautiful.
Target: beautiful
Meaning: lindo`;
    const r = parseImport(raw);
    expect(r.format).toBe('text');
    expect(r.texts).toHaveLength(1);
    expect(r.texts[0].draft.content).toContain('It was beautiful.');
    expect(r.cards).toHaveLength(2);
    expect(r.cards[0].draft.examples).toEqual(['Rain gave way to sun.', 'Fear gave way to hope.']);
    expect(r.cards[0].textIndex).toBe(0);
    expect(r.cards[1].draft.target).toBe('beautiful');
  });
  it('linhas sentença | expressão | significado', () => {
    const r = parseImport('He clung to power. | cling to | agarrar-se a\nShe is sheer joy. | sheer | puro');
    expect(r.format).toBe('lines');
    expect(r.cards.map((c) => c.draft.target)).toEqual(['cling to', 'sheer']);
  });
  it('formato desconhecido', () => {
    expect(parseImport('apenas uma frase solta').fatal).toMatch(/não reconhecido/);
  });
});

describe('duplicatas', () => {
  const existing = [
    { sentence: 'The instructions were straightforward.', target: 'straightforward' },
    { sentence: 'His confidence began to crumble.', target: 'crumble' },
  ];
  const idx = new DuplicateIndex(existing);
  it('exata', () => {
    expect(idx.find({ sentence: 'the instructions were STRAIGHTFORWARD', target: 'Straightforward' })[0].kind).toBe('exact');
  });
  it('mesma sentença, alvo diferente', () => {
    expect(idx.find({ sentence: 'The instructions were straightforward.', target: 'instructions' })[0].kind).toBe('sentence');
  });
  it('mesma expressão em outra sentença', () => {
    expect(idx.find({ sentence: 'The wall began to fall apart.', target: 'crumble' })[0].kind).toBe('target');
  });
  it('sentença parecida', () => {
    expect(idx.find({ sentence: 'His confidence started to crumble.', target: 'start' })[0].kind).toBe('similar');
  });
  it('sem duplicata', () => {
    expect(idx.find({ sentence: 'A brand new idea.', target: 'brand new' })).toEqual([]);
  });
});
