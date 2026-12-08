/**
 * Gráficos em SVG puro: leves, nítidos e coerentes com o tema.
 * Marcas finas, cantos de 4px na ponta dos dados, grade discreta,
 * tooltip ao passar o dedo/mouse e texto sempre nas cores de texto.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';

/** Largura real do contêiner: o SVG usa pixels de tela, então o texto não encolhe. */
function useWidth(ref: RefObject<HTMLDivElement | null>, fallback = 640) {
  const [w, setW] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => el.clientWidth && setW(el.clientWidth);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}
import { formatDateShort, keyToDate, monthLabel } from '../core/dates';
import type { HeatCell } from '../core/stats';

interface Tip {
  x: number;
  y: number;
  content: ReactNode;
}

/** Mantém o tooltip (centralizado no ponto) dentro do gráfico. */
function clampTip(x: number, width: number) {
  return Math.min(Math.max(x, 90), Math.max(90, width - 90));
}

function niceMax(v: number): number {
  if (v <= 4) return 4;
  const pow = 10 ** Math.floor(Math.log10(v));
  const n = v / pow;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return step * pow;
}

function compact(n: number): string {
  if (n >= 10_000) return `${Math.round(n / 1000)}K`;
  return n.toLocaleString('pt-BR');
}

export interface BarDatum {
  key: string;
  label: string;
  value: number;
  tip: ReactNode;
}

/** Colunas verticais com uma série. */
export function Bars({ data, height = 150, labelEvery = 1, ariaLabel }: { data: BarDatum[]; height?: number; labelEvery?: number; ariaLabel: string }) {
  const [tip, setTip] = useState<Tip | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const W = useWidth(ref);
  const padL = 30;
  const padB = 22;
  const padT = 8;
  const max = niceMax(Math.max(1, ...data.map((d) => d.value)));
  const plotW = W - padL;
  const plotH = height - padB - padT;
  const band = plotW / Math.max(1, data.length);
  const bw = Math.min(24, band * 0.62);
  const ticks = [0, max / 2, max];

  const show = (i: number) => {
    const d = data[i];
    const x = clampTip(padL + band * i + band / 2, W);
    const y = padT + plotH - (d.value / max) * plotH;
    setTip({ x, y, content: d.tip });
  };

  return (
    <div className="chart" ref={ref} onMouseLeave={() => setTip(null)}>
      <svg viewBox={`0 0 ${W} ${height}`} role="img" aria-label={ariaLabel}>
        {ticks.map((t) => {
          const y = padT + plotH - (t / max) * plotH;
          return (
            <g key={t}>
              <line className="grid" x1={padL} x2={W} y1={y} y2={y} />
              <text className="axis" x={padL - 6} y={y + 3.5} textAnchor="end">
                {compact(t)}
              </text>
            </g>
          );
        })}
        {data.map((d, i) => {
          const h = (d.value / max) * plotH;
          const x = padL + band * i + (band - bw) / 2;
          const y = padT + plotH - h;
          const r = Math.min(4, h, bw / 2);
          return (
            <g key={d.key}>
              {h > 0 && (
                <path
                  d={`M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + bw - r} Q${x + bw},${y} ${x + bw},${y + r} V${y + h} Z`}
                  fill="var(--series)"
                />
              )}
              {i % labelEvery === 0 && (
                <text className="axis" x={x + bw / 2} y={height - 6} textAnchor="middle">
                  {d.label}
                </text>
              )}
              <rect
                x={padL + band * i}
                y={0}
                width={band}
                height={height - padB}
                fill="transparent"
                onMouseEnter={() => show(i)}
                onClick={() => show(i)}
              />
            </g>
          );
        })}
      </svg>
      {tip && (
        <div className="chart-tip" style={{ left: tip.x, top: tip.y }}>
          {tip.content}
        </div>
      )}
    </div>
  );
}

export interface LineDatum {
  key: string;
  label: string;
  value: number | null;
  tip: ReactNode;
}

/** Linha com área suave; valores nulos (sem dados) interrompem a linha. */
export function LineChart({
  data,
  height = 160,
  min = 0,
  max = 1,
  format = (v: number) => `${Math.round(v * 100)}%`,
  labelEvery = 1,
  target,
  ariaLabel,
}: {
  data: LineDatum[];
  height?: number;
  min?: number;
  max?: number;
  format?: (v: number) => string;
  labelEvery?: number;
  target?: { value: number; label: string };
  ariaLabel: string;
}) {
  const [tip, setTip] = useState<(Tip & { i: number }) | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const W = useWidth(ref);
  const padL = 38;
  const padR = 10;
  const padB = 22;
  const padT = 10;
  const plotW = W - padL - padR;
  const plotH = height - padB - padT;
  const xAt = (i: number) => padL + (data.length <= 1 ? plotW / 2 : (plotW * i) / (data.length - 1));
  const yAt = (v: number) => padT + plotH - ((v - min) / (max - min)) * plotH;
  const ticks = [min, (min + max) / 2, max];

  const segments = useMemo(() => {
    const segs: { i: number; v: number }[][] = [];
    let cur: { i: number; v: number }[] = [];
    data.forEach((d, i) => {
      if (d.value === null) {
        if (cur.length) segs.push(cur);
        cur = [];
      } else cur.push({ i, v: d.value });
    });
    if (cur.length) segs.push(cur);
    return segs;
  }, [data]);

  const show = (i: number) => {
    const v = data[i].value;
    setTip({ i, x: clampTip(xAt(i), W), y: v === null ? padT + plotH / 2 : yAt(v), content: data[i].tip });
  };

  const last = [...data].reverse().find((d) => d.value !== null);
  const lastIdx = last ? data.lastIndexOf(last) : -1;

  return (
    <div className="chart" ref={ref} onMouseLeave={() => setTip(null)}>
      <svg viewBox={`0 0 ${W} ${height}`} role="img" aria-label={ariaLabel}>
        {ticks.map((t) => (
          <g key={t}>
            <line className="grid" x1={padL} x2={W - padR} y1={yAt(t)} y2={yAt(t)} />
            <text className="axis" x={padL - 6} y={yAt(t) + 3.5} textAnchor="end">
              {format(t)}
            </text>
          </g>
        ))}
        {target && (
          <g>
            <line x1={padL} x2={W - padR} y1={yAt(target.value)} y2={yAt(target.value)} stroke="var(--text-3)" strokeWidth={1} opacity={0.7} />
            <text className="axis" x={W - padR} y={yAt(target.value) - 5} textAnchor="end">
              {target.label}
            </text>
          </g>
        )}
        {segments.map((seg, k) => {
          const d = seg.map((p, j) => `${j ? 'L' : 'M'}${xAt(p.i)},${yAt(p.v)}`).join(' ');
          const area = `${d} L${xAt(seg[seg.length - 1].i)},${yAt(min)} L${xAt(seg[0].i)},${yAt(min)} Z`;
          return (
            <g key={k}>
              <path d={area} fill="var(--series-wash)" />
              <path d={d} fill="none" stroke="var(--series)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              {seg.length === 1 && <circle cx={xAt(seg[0].i)} cy={yAt(seg[0].v)} r={4} fill="var(--series)" stroke="var(--surface)" strokeWidth={2} />}
            </g>
          );
        })}
        {lastIdx >= 0 && last && last.value !== null && (
          <circle cx={xAt(lastIdx)} cy={yAt(last.value)} r={4.5} fill="var(--series)" stroke="var(--surface)" strokeWidth={2} />
        )}
        {tip && <line x1={xAt(tip.i)} x2={xAt(tip.i)} y1={padT} y2={padT + plotH} stroke="var(--text-3)" strokeWidth={1} />}
        {tip && data[tip.i].value !== null && (
          <circle cx={xAt(tip.i)} cy={yAt(data[tip.i].value!)} r={4.5} fill="var(--series)" stroke="var(--surface)" strokeWidth={2} />
        )}
        {data.map((d, i) =>
          i % labelEvery === 0 ? (
            <text key={d.key} className="axis" x={xAt(i)} y={height - 6} textAnchor="middle">
              {d.label}
            </text>
          ) : null,
        )}
        {data.map((d, i) => (
          <rect
            key={`h${d.key}`}
            x={xAt(i) - plotW / Math.max(1, data.length - 1) / 2}
            y={0}
            width={plotW / Math.max(1, data.length - 1)}
            height={height - padB}
            fill="transparent"
            onMouseEnter={() => show(i)}
            onClick={() => show(i)}
          />
        ))}
      </svg>
      {tip && (
        <div className="chart-tip" style={{ left: tip.x, top: tip.y }}>
          {tip.content}
        </div>
      )}
    </div>
  );
}

/** Calendário de atividade (estilo contribuições): intensidade = revisões no dia. */
export function Heatmap({ cols, today }: { cols: HeatCell[][]; today: string }) {
  const [tip, setTip] = useState<Tip | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const max = Math.max(1, ...cols.flat().map((c) => c.count));
  const level = (n: number) => (n <= 0 ? 0 : n <= max * 0.25 ? 1 : n <= max * 0.5 ? 2 : n <= max * 0.75 ? 3 : 4);
  const months = cols.map((col, i) => {
    const d = keyToDate(col[0].day);
    const prev = i ? keyToDate(cols[i - 1][0].day) : null;
    return !prev || prev.getMonth() !== d.getMonth() ? monthLabel(d.getMonth()) : '';
  });
  return (
    <div className="chart" ref={ref} onMouseLeave={() => setTip(null)}>
      <div className="heat-months" aria-hidden>
        {months.map((m, i) => (
          <span key={i}>{m}</span>
        ))}
      </div>
      <div className="heat" role="img" aria-label="Calendário de atividades das últimas semanas">
        {cols.map((col, i) => (
          <div className="heat-col" key={i}>
            {col.map((c) => {
              const lv = level(c.count);
              return (
                <div
                  key={c.day}
                  className={`heat-cell ${c.future ? 'future' : ''} ${c.day === today ? 'today' : ''}`}
                  style={lv ? { background: `var(--seq-${lv})` } : undefined}
                  onMouseEnter={(e) => place(e.currentTarget, c)}
                  onClick={(e) => place(e.currentTarget, c)}
                />
              );
            })}
          </div>
        ))}
      </div>
      <div className="legend" aria-hidden>
        <span>Menos</span>
        {[0, 1, 2, 3, 4].map((l) => (
          <span key={l} className="sw" style={{ background: l ? `var(--seq-${l})` : 'var(--surface-2)', marginRight: 0 }} />
        ))}
        <span>Mais</span>
      </div>
      {tip && (
        <div className="chart-tip" style={{ left: tip.x, top: tip.y }}>
          {tip.content}
        </div>
      )}
    </div>
  );

  function place(el: HTMLElement, c: HeatCell) {
    if (c.future || !ref.current) return;
    const box = ref.current.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const min = Math.round(c.ms / 60000);
    setTip({
      x: r.left - box.left + r.width / 2,
      y: r.top - box.top,
      content: (
        <>
          <b>{formatDateShort(keyToDate(c.day))}</b> · {c.count} {c.count === 1 ? 'revisão' : 'revisões'}
          {min > 0 ? ` · ${min} min` : ''}
        </>
      ),
    });
  }
}

export interface Segment {
  key: string;
  label: string;
  value: number;
  color: string;
}

/** Barra segmentada (distribuição) com legenda e valores. */
export function SegmentBar({ segments, ariaLabel }: { segments: Segment[]; ariaLabel: string }) {
  const total = segments.reduce((a, s) => a + s.value, 0);
  return (
    <div>
      <div className="seg-bar" role="img" aria-label={ariaLabel} style={{ background: total ? undefined : 'var(--surface-2)' }}>
        {total > 0 &&
          segments
            .filter((s) => s.value > 0)
            .map((s) => <div key={s.key} title={`${s.label}: ${s.value}`} style={{ width: `${(s.value / total) * 100}%`, background: s.color }} />)}
      </div>
      <div className="legend">
        {segments.map((s) => (
          <span key={s.key}>
            <span className="sw" style={{ background: s.color }} />
            {s.label} <b style={{ color: 'var(--text)', fontWeight: 600 }}>{s.value}</b>
            {total > 0 && <span className="muted"> · {Math.round((s.value / total) * 100)}%</span>}
          </span>
        ))}
      </div>
    </div>
  );
}
