import type { CardDraft } from './types';

/**
 * Sentenças do diagnóstico inicial. Entram como cartões novos,
 * sem nenhum histórico artificial de revisão.
 */
export const SEED_SOURCE = 'Diagnóstico inicial';

export const SEED_CARDS: CardDraft[] = [
  {
    sentence: 'The instructions were straightforward.',
    target: 'straightforward',
    meaning: 'simples, direto, descomplicado',
    translation: 'As instruções eram simples.',
    nuance:
      'Descreve algo fácil de entender ou de fazer, sem complicações escondidas. Aplicado a pessoas, significa "franco, direto, sem rodeios" (a straightforward person). Mais neutro e positivo que "simple", que às vezes soa como "simplório".',
    examples: [
      'The process is fairly straightforward once you get started.',
      'She gave me a straightforward answer.',
      "It's not as straightforward as it looks.",
    ],
    ipa: '/ˌstreɪtˈfɔːrwərd/',
    level: 'B2',
    tags: ['adjective', 'diagnostic'],
  },
  {
    sentence: 'There was something unsettling about his silence.',
    target: 'unsettling',
    meaning: 'inquietante, perturbador',
    translation: 'Havia algo de inquietante no silêncio dele.',
    nuance:
      'Causa um desconforto difuso, uma sensação de que algo não está certo — mais sutil que "scary" ou "disturbing". A estrutura "there is something + adjetivo + about" é muito comum para impressões difíceis de explicar.',
    examples: [
      'The film has an unsettling ending.',
      'It was unsettling to find the door wide open.',
      'There is something unsettling about how calm she is.',
    ],
    ipa: '/ʌnˈsetlɪŋ/',
    level: 'B2',
    tags: ['adjective', 'emotions', 'diagnostic'],
  },
  {
    sentence: 'I was amazed by the sheer size of the building.',
    target: 'sheer',
    meaning: 'puro, absoluto — intensifica a magnitude de algo',
    translation: 'Fiquei impressionado com o tamanho descomunal do prédio.',
    nuance:
      'Usado antes de substantivos para enfatizar quão grande, intenso ou absoluto algo é: "the sheer size/number/volume", "sheer luck", "sheer determination". Não tem tradução literal; costuma virar "puro", "simplesmente" ou um adjetivo forte. Também significa "íngreme" (a sheer cliff) e "transparente" (sheer fabric).',
    examples: [
      'They won through sheer determination.',
      'The sheer number of applications surprised us.',
      'It was sheer luck that nobody got hurt.',
    ],
    ipa: '/ʃɪr/',
    level: 'C1',
    tags: ['adjective', 'intensifier', 'diagnostic'],
  },
  {
    sentence: 'His argument was riddled with errors.',
    target: 'riddled with',
    meaning: 'repleto de, crivado de (algo negativo)',
    translation: 'O argumento dele estava cheio de erros.',
    nuance:
      'Quase sempre com coisas ruins: errors, holes, bullets, corruption, guilt, doubt. A imagem original é de algo "crivado de buracos". Mais expressivo e crítico que "full of".',
    examples: [
      'The report was riddled with mistakes.',
      'The old boat was riddled with holes.',
      'She was riddled with guilt after the argument.',
    ],
    ipa: '/ˈrɪdld wɪð/',
    level: 'C1',
    tags: ['collocation', 'diagnostic'],
  },
  {
    sentence: 'His confidence began to crumble.',
    target: 'crumble',
    meaning: 'desmoronar, ruir aos poucos',
    translation: 'A confiança dele começou a desmoronar.',
    nuance:
      'Literalmente, esfarelar-se em pedaços pequenos (bolo, pedra, muro velho). Em sentido figurado, algo que se desfaz gradualmente: confidence, resistance, an empire, a relationship. Sugere desgaste progressivo, não um colapso súbito.',
    examples: [
      'The old wall had started to crumble.',
      'Their resistance crumbled under pressure.',
      'Crumble the cheese over the salad.',
    ],
    ipa: '/ˈkrʌmbl/',
    level: 'B2',
    tags: ['verb', 'diagnostic'],
  },
  {
    sentence: 'She still clings to the hope that he will return.',
    target: 'cling to',
    highlight: 'clings to',
    meaning: 'agarrar-se a, apegar-se a',
    translation: 'Ela ainda se agarra à esperança de que ele volte.',
    nuance:
      'Segurar com força — física ou emocionalmente —, muitas vezes por medo de perder. No sentido figurado (cling to hope, to the past, to power, to a belief) costuma sugerir que a pessoa resiste a aceitar a realidade. Passado irregular: clung.',
    examples: [
      'The child clung to her mother.',
      'He clung to power for decades.',
      'Wet clothes cling to your body.',
    ],
    ipa: '/klɪŋ tuː/',
    level: 'B2',
    tags: ['verb', 'emotions', 'diagnostic'],
  },
  {
    sentence: 'His anger slowly gave way to sadness.',
    target: 'give way to',
    highlight: 'gave way to',
    meaning: 'dar lugar a, ser substituído por',
    translation: 'A raiva dele aos poucos deu lugar à tristeza.',
    nuance:
      'Indica uma transição em que uma coisa cede espaço a outra, geralmente de forma gradual: emoções, clima, estações, paisagens. "Give way" sozinho também significa "ceder, desabar" (the bridge gave way) e, no trânsito britânico, "dar a preferência".',
    examples: [
      'The rain finally gave way to sunshine.',
      'Panic gave way to relief when the call came.',
      'The floor gave way under their weight.',
    ],
    ipa: '/ɡɪv weɪ tuː/',
    level: 'C1',
    tags: ['phrasal-verb', 'emotions', 'diagnostic'],
  },
  {
    sentence: 'Confidence is often a byproduct of experience.',
    target: 'byproduct',
    meaning: 'subproduto, consequência secundária',
    translation: 'A confiança muitas vezes é consequência da experiência.',
    nuance:
      'Algo que surge como efeito colateral de outro processo, sem ser o objetivo principal. Vem da química/indústria (subproduto de uma reação), mas é muito usado em sentido abstrato. Também se escreve "by-product".',
    examples: [
      'Happiness is often a byproduct of meaningful work.',
      'Sawdust is a byproduct of woodworking.',
      'The discovery was a happy byproduct of the research.',
    ],
    ipa: '/ˈbaɪˌprɑːdʌkt/',
    level: 'B2',
    tags: ['noun', 'diagnostic'],
  },
  {
    sentence: 'His curiosity is what sets him apart.',
    target: 'set apart',
    highlight: 'sets him apart',
    meaning: 'distinguir, diferenciar (dos outros)',
    translation: 'A curiosidade dele é o que o diferencia.',
    nuance:
      'Aquilo que torna alguém ou algo diferente — e geralmente melhor — do que os demais. Estrutura: something sets somebody apart (from others). O objeto costuma ficar no meio: "sets him apart", "set the brand apart".',
    examples: [
      'Her attention to detail sets her apart from other designers.',
      'What sets this restaurant apart is its service.',
      'Good writing skills will set you apart.',
    ],
    ipa: '/set əˈpɑːrt/',
    level: 'B2',
    tags: ['phrasal-verb', 'diagnostic'],
  },
  {
    sentence: 'He went to great lengths to protect his family.',
    target: 'go to great lengths',
    highlight: 'went to great lengths',
    meaning: 'fazer de tudo, não medir esforços',
    translation: 'Ele não mediu esforços para proteger a família.',
    nuance:
      'Fazer um esforço extraordinário, às vezes exagerado, para conseguir algo. Normalmente seguido de "to + verbo". Variações: go to any lengths (fazer qualquer coisa), go to extreme lengths.',
    examples: [
      'She went to great lengths to keep the party a secret.',
      'Some companies go to great lengths to avoid paying taxes.',
      'He would go to any lengths to win.',
    ],
    ipa: '/ɡoʊ tə ɡreɪt leŋθs/',
    level: 'C1',
    tags: ['idiom', 'diagnostic'],
  },
];
