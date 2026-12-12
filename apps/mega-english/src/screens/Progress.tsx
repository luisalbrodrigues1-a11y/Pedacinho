import { useMemo, useState } from 'react';
import { ClipboardCopy, Download } from 'lucide-react';
import { addDaysKey, DAY, dayKey, formatDateShort, formatDateTime, formatDuration, keyToDate } from '../core/dates';
import { buildDayMap, forecast, maturity, periodSeries, recentErrors, retention, totalMs, weakVocabulary } from '../core/stats';
import { difficultyReport, performanceReport } from '../core/report';
import { Bars, LineChart, SegmentBar } from '../components/charts';
import { PageHead, Segmented } from '../components/ui';
import { useCards, useReviews, useStudy, useTexts } from '../lib/data';
import { copyText, saveFile, timestampName } from '../lib/files';
import { navigate } from '../lib/router';
import { useSettings } from '../lib/settings';
import { useToast } from '../lib/toast';

export default function Progress() {
  const { settings } = useSettings();
  const cards = useCards();
  const reviews = useReviews();
  const study = useStudy();
  const texts = useTexts();
  const toast = useToast();
  const [period, setPeriod] = useState<'week' | 'month'>('week');
  const [range, setRange] = useState<30 | 90>(30);
  const now = Date.now();
  const today = dayKey(now, settings.dayStartHour);

  const d = useMemo(() => {
    if (!cards || !reviews || !study) return null;
    const live = cards.filter((c) => !c.deletedAt);
    const byId = new Map(cards.map((c) => [c.id, c]));
    const dayMap = buildDayMap(reviews, study, settings.dayStartHour);
    const days = Array.from({ length: range }, (_, i) => addDaysKey(today, i - range + 1));
    return {
      live,
      dayMap,
      days,
      mat: maturity(live),
      series: periodSeries(dayMap, live, today, period, period === 'week' ? 12 : 12, settings.dayStartHour),
      fc: forecast(cards, settings, now, 30),
      weak: weakVocabulary(live, reviews, settings, now, 15),
      errors: recentErrors(reviews, byId, 20),
      ret30: retention(reviews, now - 30 * DAY),
      retAll: retention(reviews, 0),
      totalMs: [...dayMap.values()].reduce((a, x) => a + totalMs(x), 0),
      readingMs: [...dayMap.values()].reduce((a, x) => a + x.readingMs, 0),
    };
  }, [cards, reviews, study, settings, period, range, today, now]);

  if (!d || !cards || !reviews || !study || !texts) return <div className="main" aria-busy="true" />;

  const reportInput = { cards, reviews, study, texts, settings };
  const copy = async (kind: 'full' | 'weak') => {
    const ok = await copyText(kind === 'full' ? performanceReport(reportInput) : difficultyReport(reportInput));
    toast(ok ? 'Relatório copiado. Cole no ChatGPT.' : 'Não foi possível copiar.', { kind: ok ? 'info' : 'error' });
  };

  const labelEvery = range === 30 ? 5 : 15;

  return (
    <div className="main">
      <PageHead title="Progresso" sub={`${reviews.length.toLocaleString('pt-BR')} revisões registradas`} />

      <div className="panel panel-pad stack">
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <div className="grow">
            <div style={{ fontWeight: 600 }}>Relatório para o professor</div>
            <p className="hint small" style={{ margin: '2px 0 0' }}>
              Desempenho, vocabulário não consolidado e erros recentes, em formato que o ChatGPT interpreta bem.
            </p>
          </div>
        </div>
        <div className="grid-2">
          <button className="btn primary" onClick={() => copy('full')}>
            <ClipboardCopy /> Copiar relatório
          </button>
          <button className="btn" onClick={() => copy('weak')}>
            Só dificuldades
          </button>
        </div>
        <button
          className="btn ghost sm"
          style={{ alignSelf: 'center' }}
          onClick={() => saveFile(timestampName('mega-english-relatorio', 'md'), performanceReport(reportInput), 'text/markdown').catch(() => {})}
        >
          <Download /> Salvar como arquivo
        </button>
      </div>

      <h2 className="section-title">Resumo</h2>
      <div className="stats">
        <Tile label="Retenção (30 dias)" value={d.ret30.rate === null ? '—' : `${Math.round(d.ret30.rate * 100)}%`} foot={`meta ${Math.round(settings.desiredRetention * 100)}% · n=${d.ret30.n}`} />
        <Tile label="Retenção geral" value={d.retAll.rate === null ? '—' : `${Math.round(d.retAll.rate * 100)}%`} foot={`${d.retAll.n} revisões maduras`} />
        <Tile label="Tempo total" value={formatDuration(d.totalMs)} foot={`leitura ${formatDuration(d.readingMs)}`} />
        <Tile label="Expressões" value={d.live.length} foot={`${d.mat.mature} maduras`} />
        <Tile label="Revisões" value={reviews.length.toLocaleString('pt-BR')} foot={`${reviews.filter((r) => r.rating === 1).length} erros no total`} />
        <Tile label="Textos" value={texts.filter((t) => !t.deletedAt).length} foot="na biblioteca" />
      </div>

      <h2 className="section-title">Maturidade dos cartões</h2>
      <div className="panel panel-pad">
        <SegmentBar
          ariaLabel="Distribuição dos cartões por maturidade"
          segments={[
            { key: 'new', label: 'Novos', value: d.mat.new, color: 'var(--ord-1)' },
            { key: 'learning', label: 'Aprendendo', value: d.mat.learning, color: 'var(--ord-2)' },
            { key: 'young', label: 'Jovens', value: d.mat.young, color: 'var(--ord-3)' },
            { key: 'mature', label: 'Maduros', value: d.mat.mature, color: 'var(--ord-4)' },
          ]}
        />
        <p className="hint small" style={{ margin: '10px 0 0' }}>
          Jovem: intervalo menor que 21 dias. Maduro: 21 dias ou mais.{d.mat.suspended ? ` ${d.mat.suspended} suspenso(s) não entram na conta.` : ''}
        </p>
      </div>

      <h2 className="section-title">
        <span>Sentenças estudadas por dia</span>
        <span style={{ width: 150 }}>
          <Segmented label="Intervalo" value={range} onChange={setRange} options={[{ value: 30, label: '30 d' }, { value: 90, label: '90 d' }]} />
        </span>
      </h2>
      <div className="panel panel-pad">
        <Bars
          ariaLabel={`Revisões por dia nos últimos ${range} dias`}
          labelEvery={labelEvery}
          data={d.days.map((k) => {
            const s = d.dayMap.get(k);
            return {
              key: k,
              label: formatDateShort(keyToDate(k)),
              value: s?.reviews ?? 0,
              tip: (
                <>
                  <b>{formatDateShort(keyToDate(k))}</b> · {s?.reviews ?? 0} revisões · {s?.newCards ?? 0} novas · {s?.again ?? 0} erros
                  <br />
                  {formatDuration(totalMs(s))} de estudo
                </>
              ),
            };
          })}
        />
      </div>

      <h2 className="section-title">
        <span>Evolução</span>
        <span style={{ width: 170 }}>
          <Segmented label="Período" value={period} onChange={setPeriod} options={[{ value: 'week', label: 'Semanas' }, { value: 'month', label: 'Meses' }]} />
        </span>
      </h2>
      <div className="panel panel-pad">
        <div className="label" style={{ marginBottom: 8 }}>
          Retenção ao longo do tempo
        </div>
        <LineChart
          ariaLabel="Retenção por período"
          min={0.5}
          max={1}
          labelEvery={period === 'week' ? 2 : 2}
          target={{ value: settings.desiredRetention, label: `meta ${Math.round(settings.desiredRetention * 100)}%` }}
          data={d.series.map((p) => ({
            key: p.key,
            label: p.label,
            value: p.retention === null ? null : Math.max(0.5, p.retention),
            tip: (
              <>
                <b>{period === 'week' ? `Semana de ${p.label}` : p.label}</b> · {p.retention === null ? 'sem revisões maduras' : `${Math.round(p.retention * 100)}%`}
              </>
            ),
          }))}
        />
        <div className="divider" />
        <div className="label" style={{ marginBottom: 8 }}>
          Tempo dedicado (minutos)
        </div>
        <Bars
          ariaLabel="Minutos de estudo por período"
          data={d.series.map((p) => ({
            key: p.key,
            label: p.label,
            value: Math.round(p.ms / 60000),
            tip: (
              <>
                <b>{p.label}</b> · {formatDuration(p.ms)}
              </>
            ),
          }))}
          labelEvery={2}
        />
        <div className="divider" />
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{period === 'week' ? 'Semana' : 'Mês'}</th>
                <th>Revisões</th>
                <th>Novas</th>
                <th>Mineradas</th>
                <th>Erros</th>
                <th>Retenção</th>
                <th>Tempo</th>
              </tr>
            </thead>
            <tbody>
              {[...d.series].reverse().map((p) => (
                <tr key={p.key}>
                  <td>{p.label}</td>
                  <td>{p.reviews}</td>
                  <td>{p.newCards}</td>
                  <td>{p.mined}</td>
                  <td>{p.again}</td>
                  <td>{p.retention === null ? '—' : `${Math.round(p.retention * 100)}%`}</td>
                  <td>{formatDuration(p.ms)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <h2 className="section-title">Carga futura (30 dias)</h2>
      <div className="panel panel-pad">
        <Bars
          ariaLabel="Revisões previstas nos próximos 30 dias"
          labelEvery={5}
          data={d.fc.map((x, i) => ({
            key: x.day,
            label: i === 0 ? 'hoje' : formatDateShort(keyToDate(x.day)),
            value: x.count,
            tip: (
              <>
                <b>{i === 0 ? 'Hoje (inclui atrasadas)' : formatDateShort(keyToDate(x.day))}</b> · {x.count}
              </>
            ),
          }))}
        />
        <p className="hint small" style={{ margin: '8px 0 0' }}>
          Média diária prevista: {(d.fc.reduce((a, x) => a + x.count, 0) / 30).toFixed(1).replace('.', ',')} revisões, sem contar novas.
        </p>
      </div>

      <h2 className="section-title">Expressões com mais dificuldade</h2>
      {d.weak.length === 0 ? (
        <p className="hint" style={{ margin: '0 4px' }}>
          Ainda não há dados suficientes. Elas aparecem aqui depois de lapsos e erros nas revisões.
        </p>
      ) : (
        <div className="list">
          {d.weak.map((w) => (
            <button key={w.card.id} className="card-row" onClick={() => navigate(`/mine/${w.card.id}`)}>
              <span className="grow">
                <span className="row between" style={{ alignItems: 'baseline' }}>
                  <span className="t">{w.card.target}</span>
                  <span className="small muted">{w.retrievability === null ? '' : `${Math.round(w.retrievability * 100)}% agora`}</span>
                </span>
                <span className="s">{w.card.sentence}</span>
                <span className="m" style={{ display: 'block' }}>
                  {w.lapses} lapso(s) · {w.again30} erro(s) em 30 dias · dificuldade {w.difficulty.toFixed(1)}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}

      <h2 className="section-title">Histórico de erros</h2>
      {d.errors.length === 0 ? (
        <p className="hint" style={{ margin: '0 4px' }}>
          Nenhum “Again” registrado.
        </p>
      ) : (
        <div className="list">
          {d.errors.map(({ review, card }) => (
            <button key={review.id} className="card-row" onClick={() => navigate(`/mine/${card.id}`)}>
              <span className="state-dot" style={{ background: 'var(--again)' }} aria-hidden />
              <span className="grow">
                <span className="row between" style={{ alignItems: 'baseline' }}>
                  <span className="t">{card.target}</span>
                  <span className="small muted">{formatDateTime(review.review)}</span>
                </span>
                <span className="m" style={{ display: 'block' }}>
                  {card.meaning} · {review.mode === 'listening' ? 'listening' : review.mode === 'cloze' ? 'cloze' : 'leitura'}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Tile({ label, value, foot }: { label: string; value: React.ReactNode; foot?: string }) {
  return (
    <div className="stat">
      <div className="label">{label}</div>
      <div className="value">{value}</div>
      {foot && <div className="foot">{foot}</div>}
    </div>
  );
}
