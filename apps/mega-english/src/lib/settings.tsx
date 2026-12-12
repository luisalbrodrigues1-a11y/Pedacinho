import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { DEFAULT_SETTINGS, type Settings } from '../core/types';
import { getSettings, saveSettings } from '../db/repo';
import { db } from '../db/db';

interface Ctx {
  settings: Settings;
  loaded: boolean;
  update: (patch: Partial<Settings>) => Promise<void>;
}

const SettingsContext = createContext<Ctx>({ settings: DEFAULT_SETTINGS, loaded: false, update: async () => {} });

export function SettingsProvider({ children }: { children: ReactNode }) {
  const settings = useLiveQuery(async () => {
    await db.meta.get('settings'); // dependência da consulta reativa
    return getSettings();
  }, []);
  const s = settings ?? DEFAULT_SETTINGS;

  useEffect(() => {
    const apply = () => {
      const dark = s.theme === 'dark' || (s.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      const meta = document.querySelector('meta[name="theme-color"]');
      meta?.setAttribute('content', dark ? '#0f0f10' : '#f7f7f5');
      try {
        localStorage.setItem('me-theme', s.theme);
      } catch {
        /* modo privado */
      }
    };
    apply();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [s.theme]);

  return (
    <SettingsContext.Provider
      value={{
        settings: s,
        loaded: settings !== undefined,
        update: async (patch) => {
          await saveSettings(patch);
        },
      }}
    >
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  return useContext(SettingsContext);
}
