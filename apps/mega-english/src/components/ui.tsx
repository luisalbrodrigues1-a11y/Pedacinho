import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { ChevronLeft, X } from 'lucide-react';
import { back } from '../lib/router';

export function PageHead({ title, sub, actions }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="page-head">
      <div className="grow">
        <h1>{title}</h1>
        {sub && <p className="sub">{sub}</p>}
      </div>
      {actions && <div className="actions">{actions}</div>}
    </header>
  );
}

export function BackRow({ fallback = '/', label = 'Voltar', right }: { fallback?: string; label?: string; right?: ReactNode }) {
  return (
    <div className="back-row">
      <button className="btn ghost sm" onClick={() => back(fallback)} style={{ paddingLeft: 4 }}>
        <ChevronLeft /> {label}
      </button>
      <div className="row" style={{ gap: 2 }}>
        {right}
      </div>
    </div>
  );
}

export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (v: T) => void;
  label?: string;
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.value)} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <span className="switch">
      <input type="checkbox" role="switch" aria-label={label} checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span />
    </span>
  );
}

export function Field({ label, help, children, htmlFor }: { label: string; help?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="field">
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {help && <div className="help">{help}</div>}
    </div>
  );
}

export function Empty({ icon, title, text, action }: { icon?: ReactNode; title: string; text?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      {icon}
      <h3>{title}</h3>
      {text && <p>{text}</p>}
      {action}
    </div>
  );
}

/** Painel deslizante (bottom sheet no iPhone, modal centralizado no computador). */
export function Sheet({
  open,
  onClose,
  title,
  children,
  actions,
  className = '',
  labelledBy,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  children: ReactNode;
  actions?: ReactNode;
  className?: string;
  labelledBy?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    window.setTimeout(() => ref.current?.focus(), 10);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      prev?.focus?.();
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div
      className="sheet-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={`sheet ${className}`} role="dialog" aria-modal="true" aria-labelledby={labelledBy} ref={ref} tabIndex={-1}>
        <div className="grabber" />
        {(title || actions) && (
          <div className="sheet-head">
            <h2 id={labelledBy}>{title}</h2>
            <div className="row" style={{ gap: 4 }}>
              {actions}
              <button className="icon-btn filled" onClick={onClose} aria-label="Fechar" style={{ width: 34, height: 34 }}>
                <X style={{ width: 17, height: 17 }} />
              </button>
            </div>
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

/* ----------------------------- Confirmação ------------------------------- */

interface ConfirmOpts {
  title: string;
  text?: ReactNode;
  confirm?: string;
  cancel?: string;
  danger?: boolean;
}

const ConfirmContext = createContext<(o: ConfirmOpts) => Promise<boolean>>(async () => false);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null);
  const ask = useCallback((o: ConfirmOpts) => new Promise<boolean>((resolve) => setState({ ...o, resolve })), []);
  const close = (v: boolean) => {
    state?.resolve(v);
    setState(null);
  };
  return (
    <ConfirmContext.Provider value={ask}>
      {children}
      <Sheet open={!!state} onClose={() => close(false)} className="dialog" title={state?.title} labelledBy="confirm-title">
        {state?.text && <p>{state.text}</p>}
        <div className="grid-2">
          <button className="btn" onClick={() => close(false)}>
            {state?.cancel ?? 'Cancelar'}
          </button>
          <button className={`btn ${state?.danger ? 'danger' : 'primary'}`} onClick={() => close(true)} autoFocus>
            {state?.confirm ?? 'Confirmar'}
          </button>
        </div>
      </Sheet>
    </ConfirmContext.Provider>
  );
}

export function useConfirm() {
  return useContext(ConfirmContext);
}

/* ------------------------------- Tags ------------------------------------ */

export function TagInput({ value, onChange, suggestions = [] }: { value: string[]; onChange: (v: string[]) => void; suggestions?: string[] }) {
  const [draft, setDraft] = useState('');
  const add = (raw: string) => {
    const parts = raw
      .split(/[,;\s]+/)
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    if (parts.length) onChange([...new Set([...value, ...parts])]);
    setDraft('');
  };
  const sugg = suggestions.filter((s) => !value.includes(s) && (!draft || s.startsWith(draft.toLowerCase()))).slice(0, 8);
  return (
    <div className="stack" style={{ gap: 8 }}>
      {value.length > 0 && (
        <div className="chips">
          {value.map((t) => (
            <button key={t} type="button" className="chip" onClick={() => onChange(value.filter((x) => x !== t))} aria-label={`Remover tag ${t}`}>
              {t} <X style={{ width: 12, height: 12 }} />
            </button>
          ))}
        </div>
      )}
      <input
        className="input"
        placeholder="Adicionar tag e pressionar Enter"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault();
            add(draft);
          } else if (e.key === 'Backspace' && !draft && value.length) onChange(value.slice(0, -1));
        }}
        onBlur={() => draft && add(draft)}
        enterKeyHint="done"
        autoCapitalize="none"
      />
      {sugg.length > 0 && (
        <div className="chips">
          {sugg.map((s) => (
            <button key={s} type="button" className="chip" onClick={() => add(s)}>
              + {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
