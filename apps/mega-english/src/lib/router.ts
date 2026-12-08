import { useEffect, useState } from 'react';

/** Roteamento por hash: funciona em qualquer subpasta e offline. */
export function currentPath(): string {
  const h = window.location.hash.replace(/^#/, '');
  return h.startsWith('/') ? h : '/';
}

let depth = 0;

export function navigate(path: string, opts: { replace?: boolean } = {}) {
  const url = `#${path}`;
  if (opts.replace) window.history.replaceState(null, '', url);
  else {
    window.history.pushState(null, '', url);
    depth++;
  }
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

/** Volta uma tela; se a navegação começou aqui (link direto), vai para `fallback`. */
export function back(fallback = '/') {
  if (depth > 0) {
    depth--;
    window.history.back();
  } else navigate(fallback, { replace: true });
}

export function useRoute(): { path: string; parts: string[]; query: URLSearchParams } {
  const [path, setPath] = useState(currentPath);
  useEffect(() => {
    const on = () => setPath(currentPath());
    window.addEventListener('hashchange', on);
    window.addEventListener('popstate', on);
    return () => {
      window.removeEventListener('hashchange', on);
      window.removeEventListener('popstate', on);
    };
  }, []);
  const [p, q = ''] = path.split('?');
  return { path: p, parts: p.split('/').filter(Boolean), query: new URLSearchParams(q) };
}
