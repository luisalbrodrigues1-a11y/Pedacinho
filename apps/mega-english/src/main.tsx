import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useRegisterSW } from 'virtual:pwa-register/react';
import App from './App';
import { ConfirmProvider } from './components/ui';
import { dailySnapshot, ensureSeeded, getSettings, setMeta } from './db/repo';
import { SettingsProvider } from './lib/settings';
import { ToastProvider, useToast } from './lib/toast';
import { requestPersistence } from './lib/platform';
import { loadSyncConfig, syncNow } from './lib/sync';
import './styles/app.css';

/** Tarefas de inicialização: dados iniciais, cópia diária, persistência e sincronização. */
function Startup() {
  const toast = useToast();
  useEffect(() => {
    (async () => {
      try {
        await ensureSeeded();
        const settings = await getSettings();
        await dailySnapshot(settings);
        const persisted = await requestPersistence();
        await setMeta('storagePersisted', persisted);
      } catch (e) {
        toast(`Erro ao abrir o banco de dados: ${(e as Error).message}`, { kind: 'error', duration: 10000 });
      }
      const cfg = loadSyncConfig();
      if (cfg.token && cfg.auto && navigator.onLine) {
        syncNow()
          .then((r) => r !== 'Tudo em dia.' && r !== 'Enviado.' && toast(r))
          .catch((e) => toast(`Sincronização: ${(e as Error).message}`, { kind: 'error' }));
      }
    })();
    const onHide = () => {
      const cfg = loadSyncConfig();
      if (document.visibilityState === 'hidden' && cfg.token && cfg.auto && navigator.onLine) syncNow().catch(() => {});
    };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, [toast]);
  return null;
}

function UpdatePrompt() {
  const toast = useToast();
  const [shown, setShown] = useState(false);
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, reg) {
      // Verifica atualizações a cada hora enquanto o app estiver aberto.
      if (reg) window.setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);
    },
  });
  useEffect(() => {
    if (needRefresh && !shown) {
      setShown(true);
      toast('Nova versão disponível.', { action: { label: 'Atualizar', run: () => updateServiceWorker(true) }, duration: 60000 });
    }
  }, [needRefresh, shown, toast, updateServiceWorker]);
  return null;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ToastProvider>
      <ConfirmProvider>
        <SettingsProvider>
          <Startup />
          <UpdatePrompt />
          <App />
        </SettingsProvider>
      </ConfirmProvider>
    </ToastProvider>
  </StrictMode>,
);
