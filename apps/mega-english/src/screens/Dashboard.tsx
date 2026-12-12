import { useMemo } from 'react';
import { CalendarDays, Clock, Flame, Layers, Pickaxe, Settings as Gear, ShieldAlert, Sparkles, Target, Download } from 'lucide-react';
import { addDaysKey, DAY, dayKey, formatDateLong, formatDateShort, formatDuration, keyToDate } from '../core/dates';
import { buildDayMap, forecast, heatmap, retention, streaks, sumMs, totalMs } from '../core/stats';
import { Bars, Heatmap } from '../components/charts';
import { useCards, useDailyPlan, useReviews, useStudy } from '../lib/data';
import { navigate } from '../lib/router';
import { useSettings } from '../lib/settings';
import { useLiveQuery } from 'dexie-react-hooks';
import { getMeta } from '../db/repo';
import { db } from '../db/db';
import { isIOS, isStandalone } from '../lib/platform';

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function greeting(h: number) {
  if (h < 5) return 'Boa noite';
  if (h < 12) return 'Bom dia';
  if (h < 18) return 'Boa tarde';
  return 'Boa noite';
}

export default function Dashboard() {
  const { settings } = useSettings();
  const cards = useCards();
  const reviews = useReviews();
  const study = useStudy();
  const plan = useDailyPlan();
  const lastBackup = useLiveQuery(async () => {
    await db.meta.get('lastBackupAt');
    return getMeta<number>('lastBackupAt', 0);
  }, []);
  const now = Date.now();
  const today = dayKey(now, settings.dayStartHour);

  const data = useMemo(() => {
    if (!cards || !reviews || !study) return null;
    const live = cards.filter((c) => !c.deletedAt);
    const dayMap = buildDayMap(reviews, study, settings.dayStartHour);
    const st = streaks(dayMap, today);
    const ret = retention(reviews, now - 30 * DAY);
    const avgMs = (() => {
      const recent = reviews.slice(-200).filter((r) => r.durationMs > 0);
      return recent.length ? recent.reduce((a, r) => a + r.durationMs, 0) / recent.length : 12_000;
    })();
    return {
      live,
      dayMap,
      st,
      ret,
      avgMs,
      todayMs: totalMs(dayMap.get(today)),
      weekMs: sumMs(dayMap, addDaysKey(today, -6), today),
      heat: heatmap(dayMap, today, 18),
      fc: forecast(cards, settings, now, 14),
    };
  }, [cards, reviews, study, settings, today, now]);

  if (!data || !plan) return <div className="main" aria-busy="true" />;

  const sessionTotal = plan.reviews.length + plan.newCards.length;
  const estMin = Math.max(1, Math.round((sessionTotal * data.avgMs * 1.25) / 60000));
  const backupAge = lastBackup ? Math.floor((now - lastBackup) / DAY) : null;
  const needsBackup = data.live.length > 0 && (backupAge === null || backupAge >= 7) && (reviews?.length ?? 0) > 0;

  return (
    <div className="main">
      <header className="page-head">
        <div className="grow">
          <p className="sub" style={{ margin: '0 0 2px' }}>
            {capitalize(formatDateLong(now))}
          </p>
          <h1>
            {greeting(new Date(now).getHours())}, {settings.name}.
          </h1>
        </div>
        <div className="actions">
          <button className="icon-btn" aria-label="Ajustes" onClick={() => navigate('/settings')}>
            <Gear />
          </button>
        </div>
      </header>

      <section className="panel hero" aria-label="Sessão de hoje">
        <div className="counts">
          <div className="count">
            <div className="n">{plan.reviews.length}</div>
            <div className="t">revisões</div>
          </div>
          <div className="count">
            <div className="n">{plan.newCards.length}</div>
            <div className="t">novas sentenças</div>
          </div>
        </div>
        {sessionTotal > 0 ? (
          <>
            <button className="btn primary lg block" onClick={() => navigate('/review')}>
              Iniciar sessão diária
            </button>
            <p className="hint small" style={{ margin: '10px 2px 0', textAlign: 'center' }}>
              Cerca de {estMin} min{plan.cappedOut > 0 ? ` · ${plan.cappedOut} revisões ficam para amanhã (limite diário)` : ''}
            </p>
          </>
        ) : (
          <div className="notice ok">
            <Sparkles />
            <div className="grow">
              <b>Tudo em dia.</b>{' '}
              {plan.newInDeck === 0
                ? 'Não há sentenças novas no baralho — minere algumas a partir de um texto.'
                : `Meta de novas cumprida hoje (${plan.newDoneToday}/${plan.newLimit}).`}
            </div>
          </div>
        )}
        {plan.adjustment && (
          <p className="hint small" style={{ margin: '12px 2px 0' }}>
            {plan.adjustment}
          </p>
        )}
      </section>

      {(needsBackup || (isIOS() && !isStandalone())) && (
        <div className="stack" style={{ marginTop: 12, gap: 8 }}>
          {needsBackup && (
            <button className="notice warn" style={{ textAlign: 'left', width: '100%' }} onClick={() => navigate('/settings/backup')}>
              <Download />
              <div className="grow">
                <b>Faça um backup.</b> {backupAge === null ? 'Você ainda não exportou seus dados.' : `Último backup há ${backupAge} dias.`} Seus dados vivem
                só neste dispositivo.
              </div>
            </button>
          )}
          {isIOS() && !isStandalone() && (
            <button className="notice warn" style={{ textAlign: 'left', width: '100%' }} onClick={() => navigate('/settings/backup')}>
              <ShieldAlert />
              <div className="grow">
                <b>Adicione à Tela de Início.</b> No Safari, dados de sites não usados por 7 dias podem ser apagados; como app instalado, eles ficam
                protegidos.
              </div>
            </button>
          )}
        </div>
      )}

      <h2 className="section-title">Visão geral</h2>
      <div className="stats">
        <Stat icon={<Layers />} label="Revisões pendentes" value={plan.dueTotal} foot={plan.dueTotal ? 'vencidas até o fim do dia' : 'nenhuma vencida'} />
        <Stat icon={<Sparkles />} label="Novas disponíveis" value={plan.newCards.length} foot={`${plan.newInDeck} no baralho · meta ${settings.newPerDay}/dia`} />
        <Stat icon={<Pickaxe />} label="Expressões mineradas" value={data.live.length} foot={`${data.live.filter((c) => c.createdAt >= now - 7 * DAY).length} nos últimos 7 dias`} />
        <Stat
          icon={<Flame />}
          label="Sequência"
          value={data.st.current}
          unit={data.st.current === 1 ? 'dia' : 'dias'}
          foot={data.st.studiedToday ? `recorde ${data.st.longest}` : data.st.current ? 'estude hoje para manter' : `recorde ${data.st.longest}`}
        />
        <Stat icon={<Clock />} label="Tempo de estudo" value={formatDuration(data.todayMs)} foot={`hoje · 7 dias: ${formatDuration(data.weekMs)}`} />
        <Stat
          icon={<Target />}
          label="Retenção"
          value={data.ret.rate === null ? '—' : `${Math.round(data.ret.rate * 100)}%`}
          foot={data.ret.n ? `30 dias · ${data.ret.n} revisões` : 'sem revisões maduras ainda'}
        />
      </div>

      <h2 className="section-title">
        <span>Atividade</span>
        <span className="link muted" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <CalendarDays style={{ width: 15, height: 15 }} /> 18 semanas
        </span>
      </h2>
      <div className="panel panel-pad">
        <Heatmap cols={data.heat} today={today} />
      </div>

      <h2 className="section-title">
        <span>Previsão de revisões</span>
        <button className="link" style={{ color: 'var(--accent-text)' }} onClick={() => navigate('/progress')}>
          Progresso
        </button>
      </h2>
      <div className="panel panel-pad">
        <Bars
          ariaLabel="Revisões previstas para os próximos 14 dias"
          data={data.fc.map((d, i) => ({
            key: d.day,
            label: i === 0 ? 'hoje' : String(keyToDate(d.day).getDate()),
            value: d.count,
            tip: (
              <>
                <b>{i === 0 ? 'Hoje' : formatDateShort(keyToDate(d.day))}</b> · {d.count} {d.count === 1 ? 'revisão' : 'revisões'}
              </>
            ),
          }))}
          labelEvery={1}
        />
        <p className="hint small" style={{ margin: '8px 0 0' }}>
          Próximos 7 dias: {data.fc.slice(0, 7).reduce((a, d) => a + d.count, 0)} revisões. Hoje inclui as atrasadas.
        </p>
      </div>
    </div>
  );
}

function Stat({ icon, label, value, unit, foot }: { icon: React.ReactNode; label: string; value: React.ReactNode; unit?: string; foot?: string }) {
  return (
    <div className="stat">
      <div className="label">
        {icon}
        {label}
      </div>
      <div className="value">
        {value}
        {unit && <small>{unit}</small>}
      </div>
      {foot && <div className="foot">{foot}</div>}
    </div>
  );
}
