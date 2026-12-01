import { createContext, useCallback, useContext, useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { STATUS_LABEL, STATUS_TONE } from '../lib/format';
import type { DeliveryStatus } from '../lib/types';

// ---------- Buttons ----------
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { tone?: 'primary' | 'plain' | 'danger'; small?: boolean };
export function Button({ tone = 'plain', small, className = '', ...rest }: BtnProps) {
  const base = 'inline-flex items-center justify-center gap-2 rounded-md font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed';
  const size = small ? 'px-2.5 py-1 text-[13px]' : 'px-4 py-2 text-[14px]';
  const look =
    tone === 'primary' ? 'bg-danfo text-danfo-ink hover:bg-danfo-deep'
    : tone === 'danger' ? 'bg-white text-bad border border-bad/40 hover:bg-bad/5'
    : 'bg-white text-ink border border-line hover:bg-ground';
  return <button type="button" className={`${base} ${size} ${look} ${className}`} {...rest} />;
}

// ---------- Form pieces ----------
export function Field({ label, hint, children, className = '' }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="block text-[13px] font-semibold text-ink mb-1">{label}</span>
      {children}
      {hint && <span className="block text-[12px] text-muted mt-1">{hint}</span>}
    </label>
  );
}
const inputCls = 'w-full rounded-md border border-line bg-white px-3 py-2 text-[14px] placeholder:text-muted/70';
export const Input = (p: React.InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={`${inputCls} ${p.className ?? ''}`} />;
export const Select = (p: React.SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={`${inputCls} ${p.className ?? ''}`} />;
export const TextArea = (p: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} className={`${inputCls} ${p.className ?? ''}`} />;

// ---------- Status badge ----------
export function StatusBadge({ status }: { status: DeliveryStatus }) {
  const t = STATUS_TONE[status];
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12.5px] font-semibold whitespace-nowrap"
      style={{ background: t.bg, color: t.fg }}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: t.bar }} />
      {STATUS_LABEL[status]}
    </span>
  );
}

// ---------- Layout bits ----------
export function PageHeader({ title, sub, actions }: { title: string; sub?: string; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
      <div>
        <h1 className="text-[26px] font-bold tracking-tight leading-tight">{title}</h1>
        {sub && <p className="text-muted mt-0.5">{sub}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Panel({ title, children, actions, className = '' }: { title?: string; children: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <section className={`bg-surface rounded-lg border border-line ${className}`}>
      {(title || actions) && (
        <div className="flex items-center justify-between px-4 py-3 border-b border-line">
          <h2 className="font-bold text-[15px]">{title}</h2>
          {actions}
        </div>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="text-center py-12 px-4">
      <p className="font-semibold">{title}</p>
      {children && <p className="text-muted mt-1 max-w-md mx-auto">{children}</p>}
    </div>
  );
}

export const Spinner = ({ label = 'Loading' }: { label?: string }) => (
  <div className="py-12 text-center text-muted" role="status">{label}…</div>
);

export function ErrorNote({ error }: { error: string | null }) {
  if (!error) return null;
  return <div role="alert" className="rounded-md border border-bad/30 bg-bad/5 text-bad px-3 py-2 text-[14px] mb-4">{error}</div>;
}

// ---------- Modal ----------
export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink/50 p-4" onMouseDown={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title}
        className={`mt-10 w-full ${wide ? 'max-w-2xl' : 'max-w-md'} rounded-lg bg-surface shadow-xl`}
        onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className="font-bold">{title}</h2>
          <button aria-label="Close" className="text-muted hover:text-ink text-xl leading-none px-1" onClick={onClose}>×</button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}

// ---------- Toasts ----------
interface Toast { id: number; text: string; bad?: boolean }
const ToastCtx = createContext<(text: string, bad?: boolean) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const n = useRef(0);
  const push = useCallback((text: string, bad?: boolean) => {
    const id = ++n.current;
    setItems((x) => [...x, { id, text, bad }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), bad ? 7000 : 3500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 max-w-sm" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} role={t.bad ? 'alert' : 'status'}
            className={`rounded-md px-4 py-2.5 shadow-lg text-[14px] font-medium ${t.bad ? 'bg-bad text-white' : 'bg-ink text-white'}`}>
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

// ---------- Small helpers ----------
export function KV({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 py-1.5">
      <dt className="w-36 shrink-0 text-muted">{k}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

export const telLink = (phone: string | null | undefined) =>
  phone ? <a href={`tel:${phone}`} className="underline underline-offset-2">{phone}</a> : <span>–</span>;
