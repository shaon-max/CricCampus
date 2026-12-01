'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { cx, ErrorBox, RequireLogin, Spinner } from '@/components/ui';

const NAV = [['/admin', 'Overview'], ['/admin/institutions', 'Institution verification'], ['/admin/tournaments', 'Tournament approvals'], ['/admin/rankings', 'Ranking management'], ['/admin/corrections', 'Score corrections'], ['/admin/disputes', 'Disputes'], ['/admin/monitoring', 'Monitoring & audit'], ['/admin/users', 'Users & roles']];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const { me, ready, isSuper } = useAuth();
  const path = usePathname();
  if (!ready) return <Spinner />;
  if (!me) return <RequireLogin>{null}</RequireLogin>;
  const instAdmin = me.roles.some((r) => r.role === 'INSTITUTION_ADMIN');
  // Institution admins may use corrections & disputes; everything else is super-admin only.
  const allowed = isSuper || (instAdmin && ['/admin/corrections', '/admin/disputes'].includes(path));
  return (
    <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
      <aside className="no-print">
        <div className="mb-2 text-xs font-bold uppercase tracking-widest text-brand">National admin</div>
        <nav className="scroll-thin flex gap-1 overflow-x-auto lg:flex-col">
          {NAV.filter(([h]) => isSuper || ['/admin/corrections', '/admin/disputes'].includes(h)).map(([h, l]) => (
            <Link key={h} href={h} className={cx('whitespace-nowrap rounded-xl px-3 py-2 text-sm font-semibold', path === h ? 'bg-surface-2 text-ink' : 'text-muted hover:text-ink')}>{l}</Link>
          ))}
        </nav>
      </aside>
      <div className="min-w-0">{allowed ? children : <ErrorBox error="Super admin permission required." />}</div>
    </div>
  );
}
