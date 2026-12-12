import { lazy, Suspense, useEffect } from 'react';
import { BookOpen, ChartColumn, House, Layers, Pickaxe, Settings as Gear } from 'lucide-react';
import { useRoute, navigate } from './lib/router';
import { useDailyPlan } from './lib/data';
import Dashboard from './screens/Dashboard';
import Review from './screens/Review';

const Mining = lazy(() => import('./screens/Mining'));
const CardDetail = lazy(() => import('./screens/CardDetail'));
const Import = lazy(() => import('./screens/Import'));
const Texts = lazy(() => import('./screens/Texts'));
const TextEditor = lazy(() => import('./screens/Texts').then((m) => ({ default: m.TextEditor })));
const Reader = lazy(() => import('./screens/Reader'));
const Progress = lazy(() => import('./screens/Progress'));
const Settings = lazy(() => import('./screens/Settings'));
const BackupSettings = lazy(() => import('./screens/Settings').then((m) => ({ default: m.BackupSettings })));
const SyncSettings = lazy(() => import('./screens/Settings').then((m) => ({ default: m.SyncSettings })));
const Guide = lazy(() => import('./screens/Guide'));
const NewCard = lazy(() => import('./screens/NewCard'));

const TABS = [
  { path: '/', label: 'Início', icon: House },
  { path: '/texts', label: 'Textos', icon: BookOpen },
  { path: '/review', label: 'Revisão', icon: Layers },
  { path: '/mine', label: 'Mineração', icon: Pickaxe },
  { path: '/progress', label: 'Progresso', icon: ChartColumn },
];

function Screen() {
  const { parts } = useRoute();
  const [a, b, c] = parts;
  switch (a) {
    case undefined:
      return <Dashboard />;
    case 'review':
      return <Review />;
    case 'mine':
      if (!b) return <Mining />;
      if (b === 'new') return <NewCard />;
      if (b === 'import') return <Import />;
      return <CardDetail id={b} edit={c === 'edit'} />;
    case 'texts':
      if (!b) return <Texts />;
      if (b === 'new') return <TextEditor />;
      if (c === 'edit') return <TextEditor id={b} />;
      return <Reader id={b} />;
    case 'progress':
      return <Progress />;
    case 'settings':
      if (b === 'backup') return <BackupSettings />;
      if (b === 'sync') return <SyncSettings />;
      if (b === 'guide') return <Guide />;
      return <Settings />;
    default:
      return <Dashboard />;
  }
}

export default function App() {
  const { path, parts } = useRoute();
  const plan = useDailyPlan();
  const pending = plan ? plan.reviews.length + plan.newCards.length : 0;

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [path]);

  const active = (p: string) => (p === '/' ? parts.length === 0 : path.startsWith(p));

  return (
    <div className="app">
      <nav className="tabbar" aria-label="Navegação principal">
        <div className="brand">Mega English</div>
        {TABS.map((t) => (
          <a
            key={t.path}
            href={`#${t.path}`}
            className="tab"
            aria-current={active(t.path) ? 'page' : undefined}
            onClick={(e) => {
              e.preventDefault();
              navigate(t.path);
            }}
          >
            <t.icon aria-hidden />
            <span>{t.label}</span>
            {t.path === '/review' && pending > 0 && <span className="tab-badge">{pending > 99 ? '99+' : pending}</span>}
          </a>
        ))}
        <a
          href="#/settings"
          className="tab tab-settings desktop-only"
          aria-current={active('/settings') ? 'page' : undefined}
          onClick={(e) => {
            e.preventDefault();
            navigate('/settings');
          }}
        >
          <Gear aria-hidden />
          <span>Ajustes</span>
        </a>
      </nav>
      <Suspense fallback={<div className="main" aria-busy="true" />}>
        <Screen key={path} />
      </Suspense>
    </div>
  );
}
