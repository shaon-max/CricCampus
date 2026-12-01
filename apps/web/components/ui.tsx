'use client';
import clsx from 'clsx';
import Link from 'next/link';
import { Loader2, X } from 'lucide-react';
import { useEffect, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';

export const cx = clsx;

type BtnVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline';
const btn: Record<BtnVariant, string> = {
  primary: 'bg-brand-strong text-white hover:bg-brand shadow-sm',
  secondary: 'bg-surface-2 text-ink hover:brightness-95 dark:hover:brightness-125',
  ghost: 'text-ink hover:bg-surface-2',
  danger: 'bg-red-600 text-white hover:bg-red-700',
  outline: 'border border-line text-ink hover:bg-surface-2',
};

export function Button({ variant = 'primary', loading, className, children, size = 'md', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; loading?: boolean; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <button
      {...p}
      disabled={p.disabled || loading}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
        size === 'sm' ? 'px-3 py-1.5 text-xs' : size === 'lg' ? 'px-6 py-3 text-base' : 'px-4 py-2 text-sm',
        btn[variant],
        className,
      )}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

export function LinkButton({ href, variant = 'primary', className, children, size = 'md' }: { href: string; variant?: BtnVariant; className?: string; children: ReactNode; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <Link href={href} className={cx('inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition', size === 'sm' ? 'px-3 py-1.5 text-xs' : size === 'lg' ? 'px-6 py-3 text-base' : 'px-4 py-2 text-sm', btn[variant], className)}>
      {children}
    </Link>
  );
}

export function Card({ className, children, title, action, padded = true }: { className?: string; children: ReactNode; title?: ReactNode; action?: ReactNode; padded?: boolean }) {
  return (
    <section className={cx('rounded-2xl border border-line bg-surface shadow-sm', className)}>
      {(title || action) && (
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
          <h2 className="text-sm font-bold tracking-wide text-ink">{title}</h2>
          {action}
        </div>
      )}
      <div className={padded ? 'p-5' : ''}>{children}</div>
    </section>
  );
}

export function Badge({ children, tone = 'neutral', className }: { children: ReactNode; tone?: 'neutral' | 'green' | 'red' | 'amber' | 'blue' | 'live'; className?: string }) {
  const tones = {
    neutral: 'bg-surface-2 text-muted',
    green: 'bg-brand-soft text-brand',
    red: 'bg-red-500/10 text-red-500',
    amber: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
    blue: 'bg-sky-500/15 text-sky-600 dark:text-sky-400',
    live: 'bg-red-600 text-white',
  };
  return <span className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide', tones[tone], className)}>{children}</span>;
}

export const LiveBadge = () => (
  <Badge tone="live">
    <span className="live-dot h-1.5 w-1.5 rounded-full bg-white" /> Live
  </Badge>
);
export const DemoBadge = () => <Badge tone="amber">Demo data</Badge>;

export function Field({ label, hint, error, children, className }: { label: string; hint?: string; error?: string | null; children: ReactNode; className?: string }) {
  return (
    <label className={cx('block', className)}>
      <span className="mb-1 block text-xs font-semibold text-muted">{label}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-xs text-muted">{hint}</span>}
      {error && <span className="mt-1 block text-xs text-danger">{error}</span>}
    </label>
  );
}

const inputCls = 'w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-muted/70 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30';
export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx(inputCls, p.className)} />;
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea rows={3} {...p} className={cx(inputCls, p.className)} />;
export const Select = ({ children, ...p }: SelectHTMLAttributes<HTMLSelectElement>) => (
  <select {...p} className={cx(inputCls, 'pr-8', p.className)}>
    {children}
  </select>
);

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 py-1.5 text-sm">
      <span>{label}</span>
      <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className={cx('relative h-6 w-11 rounded-full transition', checked ? 'bg-brand-strong' : 'bg-surface-2 ring-1 ring-line')}>
        <span className={cx('absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition', checked ? 'left-5' : 'left-0.5')} />
      </button>
    </label>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange, className }: { tabs: { id: T; label: ReactNode }[]; value: T; onChange: (v: T) => void; className?: string }) {
  return (
    <div className={cx('scroll-thin flex gap-1 overflow-x-auto rounded-xl bg-surface-2 p-1', className)} role="tablist">
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={cx('whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-semibold transition', value === t.id ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink')}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className={cx('max-h-[92vh] w-full overflow-y-auto rounded-t-2xl border border-line bg-surface shadow-2xl sm:rounded-2xl', wide ? 'sm:max-w-3xl' : 'sm:max-w-lg')} onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-surface px-5 py-3">
          <h3 className="font-bold">{title}</h3>
          <button onClick={onClose} className="rounded-lg p-1 text-muted hover:bg-surface-2" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

export const Spinner = ({ label }: { label?: string }) => (
  <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted">
    <Loader2 className="h-5 w-5 animate-spin" /> {label ?? 'Loading…'}
  </div>
);

export const Empty = ({ title, children, icon }: { title: string; children?: ReactNode; icon?: ReactNode }) => (
  <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-line px-6 py-10 text-center">
    {icon && <div className="text-muted">{icon}</div>}
    <p className="font-semibold">{title}</p>
    {children && <div className="text-sm text-muted">{children}</div>}
  </div>
);

export const ErrorBox = ({ error, retry }: { error: string; retry?: () => void }) => (
  <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-600 dark:text-red-300">
    {error}
    {retry && (
      <button onClick={retry} className="ml-3 font-semibold underline">
        Retry
      </button>
    )}
  </div>
);

export function StatCard({ label, value, sub, icon, className }: { label: string; value: ReactNode; sub?: ReactNode; icon?: ReactNode; className?: string }) {
  return (
    <div className={cx('rounded-2xl border border-line bg-surface p-4', className)}>
      <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-muted">
        {label}
        {icon}
      </div>
      <div className="tabular mt-1 text-2xl font-extrabold">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-muted">{sub}</div>}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions, kicker }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; kicker?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {kicker && <div className="mb-1 text-xs font-bold uppercase tracking-widest text-brand">{kicker}</div>}
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 max-w-2xl text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Avatar({ src, name, size = 40, className }: { src?: string | null; name: string; size?: number; className?: string }) {
  const initials = name.split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={name} width={size} height={size} className={cx('shrink-0 rounded-full object-cover ring-2 ring-line', className)} style={{ width: size, height: size }} />
  ) : (
    <div className={cx('flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand-strong to-emerald-800 font-bold text-white ring-2 ring-line', className)} style={{ width: size, height: size, fontSize: size * 0.36 }}>
      {initials || '?'}
    </div>
  );
}

export function TeamLogo({ src, name, size = 36 }: { src?: string | null; name: string; size?: number }) {
  const initials = name.replace(/\(.*?\)/g, '').split(/\s+/).filter((w) => /^[A-Za-zঀ-৿]/.test(w)).map((w) => w[0]).slice(0, 3).join('').toUpperCase();
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={name} className="shrink-0 rounded-xl object-cover ring-1 ring-line" style={{ width: size, height: size }} />
  ) : (
    <div className="flex shrink-0 items-center justify-center rounded-xl bg-navy font-black text-emerald-300 ring-1 ring-line" style={{ width: size, height: size, fontSize: size * 0.32 }}>
      {initials || 'T'}
    </div>
  );
}

export function Table({ head, children, className, dense }: { head: ReactNode[]; children: ReactNode; className?: string; dense?: boolean }) {
  return (
    <div className={cx('scroll-thin overflow-x-auto', className)}>
      <table className="tabular w-full text-sm">
        <thead>
          <tr className="border-b border-line text-left text-[11px] font-bold uppercase tracking-wider text-muted">
            {head.map((h, i) => (
              <th key={i} className={cx(dense ? 'px-2 py-1.5' : 'px-3 py-2', i > 0 && 'text-right')}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">{children}</tbody>
      </table>
    </div>
  );
}

export function Td({ children, className, left }: { children: ReactNode; className?: string; left?: boolean }) {
  return <td className={cx('px-3 py-2', !left && 'text-right', className)}>{children}</td>;
}

export function RequireLogin({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <p className="mb-4 text-lg font-semibold">Please log in to continue.</p>
      <LinkButton href={`/login?next=${typeof window !== 'undefined' ? encodeURIComponent(window.location.pathname + window.location.search) : '/'}`}>Log in</LinkButton>
      {children}
    </div>
  );
}

export function Section({ title, children, action }: { title: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="mb-10">
      <div className="mb-4 flex items-end justify-between gap-3">
        <h2 className="text-xl font-extrabold tracking-tight">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
