/**
 * Processamento de texto: normalização, divisão em sentenças, tokenização
 * e localização da expressão-alvo dentro da sentença (destaque e cloze).
 */

export function normalize(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[‘’ʼ`´]/g, "'")
    .replace(/[“”]/g, '"')
    .toLowerCase()
    .replace(/[^a-z0-9' ]+/g, ' ')
    .replace(/'(?![a-z])|(?<![a-z])'/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Normaliza a expressão-alvo para comparação (remove "to" inicial de verbos). */
export function normalizeTarget(s: string): string {
  return normalize(s).replace(/^to /, '');
}

export function words(s: string): string[] {
  const n = normalize(s);
  return n ? n.split(' ') : [];
}

export interface Token {
  text: string;
  start: number;
  end: number;
  isWord: boolean;
}

const WORD_RE = /[A-Za-zÀ-ÖØ-öø-ÿ0-9]+(?:['’][A-Za-zÀ-ÖØ-öø-ÿ]+)*(?:-[A-Za-zÀ-ÖØ-öø-ÿ0-9]+)*/g;

/** Divide uma string em tokens (palavras e não-palavras), preservando offsets. */
export function tokenize(s: string, offset = 0): Token[] {
  const out: Token[] = [];
  let last = 0;
  for (const m of s.matchAll(WORD_RE)) {
    const i = m.index ?? 0;
    if (i > last) out.push({ text: s.slice(last, i), start: offset + last, end: offset + i, isWord: false });
    out.push({ text: m[0], start: offset + i, end: offset + i + m[0].length, isWord: true });
    last = i + m[0].length;
  }
  if (last < s.length) out.push({ text: s.slice(last), start: offset + last, end: offset + s.length, isWord: false });
  return out;
}

const ABBREVIATIONS = new Set([
  'mr', 'mrs', 'ms', 'dr', 'prof', 'sr', 'jr', 'st', 'vs', 'etc', 'e.g', 'i.e', 'u.s', 'u.k', 'no', 'fig', 'approx', 'inc', 'ltd', 'co',
]);

export interface Span {
  start: number;
  end: number;
}

/** Localiza sentenças em um texto, devolvendo intervalos [start, end). */
export function splitSentences(text: string): Span[] {
  const spans: Span[] = [];
  let start = 0;
  const re = /[.!?…]+["'”’)\]]*(?=\s+|$)|\n{2,}|\n/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const end = m.index + m[0].length;
    const isBreak = m[0].startsWith('\n');
    if (!isBreak) {
      // Evita quebrar em abreviações ("Mr.") e iniciais ("J. K.").
      const before = text.slice(start, m.index);
      const lastWord = (before.match(/([A-Za-z.]+)$/)?.[1] ?? '').toLowerCase();
      if (m[0] === '.' && (ABBREVIATIONS.has(lastWord) || /^[a-z]$/i.test(lastWord))) continue;
    }
    const segEnd = isBreak ? m.index : end;
    pushTrimmed(text, start, segEnd, spans);
    start = end;
  }
  pushTrimmed(text, start, text.length, spans);
  return spans;
}

function pushTrimmed(text: string, start: number, end: number, out: Span[]) {
  let s = start;
  let e = end;
  while (s < e && /\s/.test(text[s])) s++;
  while (e > s && /\s/.test(text[e - 1])) e--;
  if (e > s) out.push({ start: s, end: e });
}

/** Devolve a sentença que contém o intervalo [start, end). */
export function sentenceAround(text: string, start: number, end: number): string {
  const spans = splitSentences(text);
  const first = spans.find((sp) => start >= sp.start && start < sp.end);
  const last = spans.find((sp) => end > sp.start && end <= sp.end);
  if (!first) return text.slice(start, end).trim();
  return text.slice(first.start, (last ?? first).end).trim();
}

/* ----------------------------------------------------------------------------
 * Localização da expressão-alvo
 * -------------------------------------------------------------------------- */

const IRREGULAR: Record<string, string[]> = {
  be: ['am', 'is', 'are', 'was', 'were', 'been', 'being'],
  have: ['has', 'had', 'having'],
  do: ['does', 'did', 'done', 'doing'],
  go: ['goes', 'went', 'gone', 'going'],
  give: ['gave', 'given'],
  take: ['took', 'taken'],
  come: ['came'],
  make: ['made'],
  get: ['got', 'gotten'],
  run: ['ran'],
  bring: ['brought'],
  keep: ['kept'],
  hold: ['held'],
  fall: ['fell', 'fallen'],
  break: ['broke', 'broken'],
  see: ['saw', 'seen'],
  think: ['thought'],
  find: ['found'],
  tell: ['told'],
  leave: ['left'],
  feel: ['felt'],
  stand: ['stood'],
  lose: ['lost'],
  pay: ['paid'],
  meet: ['met'],
  lead: ['led'],
  begin: ['began', 'begun'],
  write: ['wrote', 'written'],
  speak: ['spoke', 'spoken'],
  wear: ['wore', 'worn'],
  drive: ['drove', 'driven'],
  rise: ['rose', 'risen'],
  throw: ['threw', 'thrown'],
  catch: ['caught'],
  buy: ['bought'],
  teach: ['taught'],
  fight: ['fought'],
  seek: ['sought'],
  cling: ['clung'],
  sink: ['sank', 'sunk'],
  shrink: ['shrank', 'shrunk'],
  swear: ['swore', 'sworn'],
  bear: ['bore', 'borne'],
  tear: ['tore', 'torn'],
  stick: ['stuck'],
  strike: ['struck', 'stricken'],
  spin: ['spun'],
  dig: ['dug'],
  win: ['won'],
  lay: ['laid'],
  say: ['said'],
  sell: ['sold'],
  send: ['sent'],
  spend: ['spent'],
  build: ['built'],
  bend: ['bent'],
  feed: ['fed'],
  flee: ['fled'],
  grow: ['grew', 'grown'],
  know: ['knew', 'known'],
  blow: ['blew', 'blown'],
  draw: ['drew', 'drawn'],
  fly: ['flew', 'flown', 'flies'],
  forget: ['forgot', 'forgotten'],
  hide: ['hid', 'hidden'],
  ride: ['rode', 'ridden'],
  shake: ['shook', 'shaken'],
  steal: ['stole', 'stolen'],
  swim: ['swam', 'swum'],
  wake: ['woke', 'woken'],
  choose: ['chose', 'chosen'],
  freeze: ['froze', 'frozen'],
  sleep: ['slept'],
  sweep: ['swept'],
  weep: ['wept'],
  creep: ['crept'],
  deal: ['dealt'],
  mean: ['meant'],
  hang: ['hung'],
  shine: ['shone'],
  shoot: ['shot'],
  sit: ['sat'],
  understand: ['understood'],
  overcome: ['overcame'],
  undergo: ['underwent', 'undergone'],
  withdraw: ['withdrew', 'withdrawn'],
  arise: ['arose', 'arisen'],
  awake: ['awoke', 'awoken'],
};

const FORM_TO_BASE = new Map<string, string>();
for (const [base, forms] of Object.entries(IRREGULAR)) for (const f of forms) FORM_TO_BASE.set(f, base);

/** Palavras do alvo que funcionam como "curinga" (someone, one's, sth...). */
const WILDCARDS = new Set([
  "one's", 'ones', 'oneself', 'someone', "someone's", 'somebody', "somebody's", 'something', 'sb', "sb's", 'sth', 'smb', 'smth', 'x', '...', '…',
]);

function baseOf(w: string): string {
  return FORM_TO_BASE.get(w) ?? w;
}

function wordMatches(targetWord: string, sentenceWord: string): boolean {
  const t = targetWord.toLowerCase();
  const s = sentenceWord.toLowerCase().replace(/[’]/g, "'");
  if (t === s) return true;
  if (baseOf(s) === t || baseOf(s) === baseOf(t)) return true;
  // Flexões regulares: crumble→crumbled, cling→clings, riddle→riddled, study→studies.
  const stem = t.replace(/(e|y)$/, '');
  if (stem.length >= 3 && s.startsWith(stem) && s.length - stem.length <= 4) return true;
  // Consoante dobrada: set→setting, stop→stopped
  if (t.length >= 3 && s.startsWith(t + t[t.length - 1])) return true;
  return false;
}

/**
 * Encontra a ocorrência da expressão-alvo na sentença.
 * Ordem: `highlight` literal → alvo literal → correspondência flexível
 * (flexões, verbos irregulares, curingas e até 2 palavras intercaladas).
 */
export function locateTarget(sentence: string, target: string, highlight?: string): Span | null {
  const lower = sentence.toLowerCase().replace(/[’]/g, "'");
  for (const cand of [highlight, target]) {
    const c = cand?.trim().toLowerCase().replace(/[’]/g, "'");
    if (!c) continue;
    const re = new RegExp(`(^|[^A-Za-z0-9])(${escapeRegExp(c)})(?![A-Za-z0-9])`);
    const m = re.exec(lower);
    if (m) {
      const start = m.index + m[1].length;
      return { start, end: start + c.length };
    }
  }
  const tWords = (target || '')
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/[()[\]{}"“”,;:!?]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .filter((w, i, arr) => !(i === 0 && w === 'to' && arr.length > 1));
  if (!tWords.length) return null;
  const sTokens = tokenize(sentence).filter((t) => t.isWord);
  const MAX_GAP = 2;
  for (let i = 0; i < sTokens.length; i++) {
    if (!WILDCARDS.has(tWords[0]) && !wordMatches(tWords[0], sTokens[i].text)) continue;
    let j = i;
    let gaps = 0;
    let ok = true;
    let lastIdx = i;
    for (let k = 1; k < tWords.length; k++) {
      j = lastIdx + 1;
      let found = false;
      while (j < sTokens.length && j - lastIdx - 1 + gaps <= MAX_GAP) {
        if (WILDCARDS.has(tWords[k]) || wordMatches(tWords[k], sTokens[j].text)) {
          gaps += j - lastIdx - 1;
          lastIdx = j;
          found = true;
          break;
        }
        j++;
      }
      if (!found) {
        ok = false;
        break;
      }
    }
    if (ok) return { start: sTokens[i].start, end: sTokens[lastIdx].end };
  }
  return null;
}

export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export interface ClozeParts {
  before: string;
  answer: string;
  after: string;
}

export function clozeParts(sentence: string, target: string, highlight?: string): ClozeParts | null {
  const span = locateTarget(sentence, target, highlight);
  if (!span) return null;
  return {
    before: sentence.slice(0, span.start),
    answer: sentence.slice(span.start, span.end),
    after: sentence.slice(span.end),
  };
}

/** Compara a resposta digitada no cloze com a esperada (tolerante a maiúsculas/pontuação). */
export function clozeAnswerMatches(given: string, expected: string): boolean {
  return normalize(given) === normalize(expected);
}

/** Coeficiente de Dice sobre trigramas de caracteres (0..1). */
export function similarity(a: string, b: string): number {
  const na = normalize(a);
  const nb = normalize(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const grams = (s: string) => {
    const m = new Map<string, number>();
    const p = `  ${s} `;
    for (let i = 0; i < p.length - 2; i++) {
      const g = p.slice(i, i + 3);
      m.set(g, (m.get(g) ?? 0) + 1);
    }
    return m;
  };
  const ga = grams(na);
  const gb = grams(nb);
  let inter = 0;
  let total = 0;
  for (const [g, c] of ga) {
    inter += Math.min(c, gb.get(g) ?? 0);
    total += c;
  }
  for (const c of gb.values()) total += c;
  return (2 * inter) / total;
}
