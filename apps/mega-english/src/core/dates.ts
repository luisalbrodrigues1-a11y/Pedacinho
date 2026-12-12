/**
 * Utilitários de data. Um "dia de estudo" começa em `dayStartHour`
 * (padrão 4h, como no Anki), para que estudar à 1h da manhã conte no dia anterior.
 */
export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

function pad(n: number) {
  return n < 10 ? `0${n}` : String(n);
}

/** Chave YYYY-MM-DD de uma data local (sem ajuste de virada). */
export function localDateKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Chave do dia de estudo de um instante. */
export function dayKey(ts: number, dayStartHour = 4): string {
  return localDateKey(new Date(ts - dayStartHour * HOUR));
}

/** Início (epoch ms) do dia de estudo que contém `ts`. */
export function dayStart(ts: number, dayStartHour = 4): number {
  const d = new Date(ts - dayStartHour * HOUR);
  d.setHours(0, 0, 0, 0);
  return d.getTime() + dayStartHour * HOUR;
}

/** Fim (exclusivo) do dia de estudo que contém `ts`. */
export function dayEnd(ts: number, dayStartHour = 4): number {
  const start = new Date(dayStart(ts, dayStartHour));
  start.setDate(start.getDate() + 1); // respeita horário de verão
  return start.getTime();
}

/** Converte uma chave YYYY-MM-DD em Date local (meia-noite). */
export function keyToDate(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

/** Soma dias a uma chave. */
export function addDaysKey(key: string, days: number): string {
  const d = keyToDate(key);
  d.setDate(d.getDate() + days);
  return localDateKey(d);
}

/** Diferença em dias entre duas chaves (b - a). */
export function diffDaysKey(a: string, b: string): number {
  return Math.round((keyToDate(b).getTime() - keyToDate(a).getTime()) / DAY);
}

export function isValidDateKey(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = keyToDate(s);
  return localDateKey(d) === s;
}

/** Formata um intervalo em ms de forma curta, em português. */
export function formatInterval(ms: number): string {
  if (ms < MINUTE) return '<1 min';
  if (ms < HOUR) return `${Math.round(ms / MINUTE)} min`;
  if (ms < DAY) return `${Math.round(ms / HOUR)} h`;
  const days = ms / DAY;
  if (days < 30) return `${Math.round(days)} d`;
  if (days < 365) return `${(days / 30).toFixed(1).replace('.', ',').replace(',0', '')} m`;
  return `${(days / 365).toFixed(1).replace('.', ',').replace(',0', '')} a`;
}

/** Formata duração de estudo: "42 min", "3 h 05". */
export function formatDuration(ms: number): string {
  const totalMin = Math.round(ms / MINUTE);
  if (totalMin < 60) return `${totalMin} min`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m ? `${h} h ${pad(m)}` : `${h} h`;
}

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const WEEKDAYS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];

export function formatDateShort(ts: number | Date): string {
  const d = ts instanceof Date ? ts : new Date(ts);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

export function formatDateLong(ts: number | Date): string {
  const d = ts instanceof Date ? ts : new Date(ts);
  return `${WEEKDAYS[d.getDay()]}, ${d.getDate()} de ${MONTHS[d.getMonth()]}`;
}

export function formatDateTime(ts: number): string {
  const d = new Date(ts);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function monthLabel(monthIndex: number): string {
  return MONTHS[monthIndex];
}
