'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Bell, ChevronDown, LayoutDashboard, LogOut, Menu, Moon, ShieldCheck, Sun, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AuthProvider, useAuth } from '@/lib/auth';
import { I18nProvider, useI18n } from '@/lib/i18n';
import { ToastProvider } from '@/lib/toast';
import { Avatar, cx } from './ui';

export function Providers({ children }: { children: ReactNode }) {
  return (
    <I18nProvider>
      <AuthProvider>
        <ToastProvider>
          <Header />
          <main className="mx-auto min-h-[70vh] w-full max-w-7xl px-4 py-6 sm:px-6">{children}</main>
          <Footer />
        </ToastProvider>
      </AuthProvider>
    </I18nProvider>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <Link href="/" className={cx('flex items-center gap-2 font-black tracking-tight', className)} aria-label="CricCampus home">
      <svg viewBox="0 0 40 40" className="h-8 w-8" aria-hidden>
        <rect width="40" height="40" rx="11" fill="#0b1530" />
        <circle cx="20" cy="20" r="9.5" fill="#dc2626" />
        <path d="M13.5 14.5c4.5 3.2 8.5 3.2 13 0M13.5 25.5c4.5-3.2 8.5-3.2 13 0" stroke="#fde68a" strokeWidth="1.6" fill="none" strokeDasharray="1.6 1.6" />
        <rect x="27" y="5" width="3" height="16" rx="1.5" fill="#22c55e" transform="rotate(35 28.5 13)" />
      </svg>
      <span className="text-lg">
        Cric<span className="text-brand">Campus</span>
      </span>
    </Link>
  );
}

function ThemeToggle() {
  const [dark, setDark] = useState(true);
  useEffect(() => setDark(document.documentElement.classList.contains('dark')), []);
  const toggle = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
    try {
      localStorage.setItem('cc_theme', next ? 'dark' : 'light');
    } catch {
      /* ignore */
    }
  };
  return (
    <button onClick={toggle} className="rounded-lg p-2 text-muted hover:bg-surface-2 hover:text-ink" aria-label="Toggle theme">
      {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
    </button>
  );
}

function Header() {
  const { me, ready, logout, isSuper } = useAuth();
  const { t, lang, setLang } = useI18n();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setOpen(false);
    setMenu(false);
  }, [path]);
  useEffect(() => {
    const h = (e: MouseEvent) => menuRef.current && !menuRef.current.contains(e.target as Node) && setMenu(false);
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);
  const nav = [
    { href: '/live', label: t('nav.live') },
    { href: '/rankings', label: t('nav.rankings') },
    { href: '/tournaments', label: t('nav.tournaments') },
    { href: '/institutions', label: t('nav.institutions') },
    { href: '/players', label: t('nav.players') },
    { href: '/national', label: t('nav.national') },
  ];
  const userLinks = [
    { href: '/dashboard', label: t('nav.dashboard') },
    { href: '/me/identity', label: t('nav.myIdentity') },
    { href: '/me/analytics', label: t('nav.myAnalytics') },
    { href: '/teams', label: t('nav.myTeams') },
    { href: '/me/tournaments', label: t('nav.myTournaments') },
    { href: '/me/achievements', label: t('nav.achievements') },
    { href: '/me/rankings', label: t('nav.rankingHistory') },
    { href: '/compare', label: t('nav.compare') },
    { href: '/matches/new', label: t('nav.newMatch') },
    { href: '/disputes', label: t('nav.disputes') },
    { href: '/me/profile', label: t('nav.profile') },
  ];
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-bg/85 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-4 px-4 sm:px-6">
        <Logo />
        <nav className="ml-4 hidden items-center gap-1 lg:flex">
          {nav.map((n) => (
            <Link key={n.href} href={n.href} className={cx('rounded-lg px-3 py-2 text-sm font-semibold transition', path.startsWith(n.href) ? 'bg-surface-2 text-ink' : 'text-muted hover:text-ink')}>
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-1">
          <button onClick={() => setLang(lang === 'en' ? 'bn' : 'en')} className="rounded-lg px-2 py-1.5 text-xs font-bold text-muted hover:bg-surface-2 hover:text-ink" aria-label="Switch language">
            {t('lang')}
          </button>
          <ThemeToggle />
          {ready && me ? (
            <>
              <Link href="/notifications" className="relative rounded-lg p-2 text-muted hover:bg-surface-2 hover:text-ink" aria-label="Notifications">
                <Bell className="h-4 w-4" />
                {me.unreadNotifications > 0 && <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">{me.unreadNotifications > 9 ? '9+' : me.unreadNotifications}</span>}
              </Link>
              <div className="relative" ref={menuRef}>
                <button onClick={() => setMenu((m) => !m)} className="flex items-center gap-2 rounded-xl py-1 pl-1 pr-2 hover:bg-surface-2" aria-haspopup="menu" aria-expanded={menu}>
                  <Avatar src={me.player?.photoUrl} name={me.fullName} size={30} />
                  <span className="hidden max-w-28 truncate text-sm font-semibold sm:block">{me.fullName.split(' ')[0]}</span>
                  <ChevronDown className="h-4 w-4 text-muted" />
                </button>
                {menu && (
                  <div role="menu" className="absolute right-0 mt-2 w-64 overflow-hidden rounded-2xl border border-line bg-surface shadow-xl">
                    <div className="border-b border-line px-4 py-3">
                      <div className="truncate font-semibold">{me.fullName}</div>
                      <div className="font-mono text-xs text-brand">{me.player?.cricketId}</div>
                    </div>
                    <div className="max-h-[60vh] overflow-y-auto py-1">
                      {userLinks.map((l) => (
                        <Link key={l.href} href={l.href} className="block px-4 py-2 text-sm hover:bg-surface-2" role="menuitem">
                          {l.label}
                        </Link>
                      ))}
                      {isSuper && (
                        <Link href="/admin" className="flex items-center gap-2 px-4 py-2 text-sm font-semibold text-brand hover:bg-surface-2" role="menuitem">
                          <ShieldCheck className="h-4 w-4" /> {t('nav.admin')}
                        </Link>
                      )}
                      {me.roles.filter((r) => r.role === 'INSTITUTION_ADMIN' && r.institution).map((r) => (
                        <Link key={r.institution!.id} href={`/manage/institutions/${r.institution!.id}`} className="block truncate px-4 py-2 text-sm hover:bg-surface-2" role="menuitem">
                          Manage {r.institution!.name}
                        </Link>
                      ))}
                    </div>
                    <button onClick={logout} className="flex w-full items-center gap-2 border-t border-line px-4 py-2.5 text-sm text-danger hover:bg-surface-2" role="menuitem">
                      <LogOut className="h-4 w-4" /> {t('nav.logout')}
                    </button>
                  </div>
                )}
              </div>
            </>
          ) : ready ? (
            <div className="hidden items-center gap-2 sm:flex">
              <Link href="/login" className="rounded-xl px-3 py-2 text-sm font-semibold hover:bg-surface-2">
                {t('nav.login')}
              </Link>
              <Link href="/register" className="rounded-xl bg-brand-strong px-4 py-2 text-sm font-semibold text-white hover:bg-brand">
                {t('nav.register')}
              </Link>
            </div>
          ) : null}
          <button onClick={() => setOpen((o) => !o)} className="rounded-lg p-2 lg:hidden" aria-label="Menu">
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>
      {open && (
        <div className="border-t border-line bg-surface px-4 py-3 lg:hidden">
          {[...nav, { href: '/championship', label: t('nav.championship') }].map((n) => (
            <Link key={n.href} href={n.href} className="block rounded-lg px-3 py-2.5 font-semibold hover:bg-surface-2">
              {n.label}
            </Link>
          ))}
          {me ? (
            <Link href="/dashboard" className="mt-2 flex items-center gap-2 rounded-lg bg-surface-2 px-3 py-2.5 font-semibold">
              <LayoutDashboard className="h-4 w-4" /> {t('nav.dashboard')}
            </Link>
          ) : (
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Link href="/login" className="rounded-xl border border-line py-2.5 text-center font-semibold">
                {t('nav.login')}
              </Link>
              <Link href="/register" className="rounded-xl bg-brand-strong py-2.5 text-center font-semibold text-white">
                {t('nav.register')}
              </Link>
            </div>
          )}
        </div>
      )}
    </header>
  );
}

function Footer() {
  const { t } = useI18n();
  return (
    <footer className="mt-16 border-t border-line bg-surface">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:px-6 md:grid-cols-4">
        <div className="md:col-span-2">
          <Logo />
          <p className="mt-3 max-w-md text-sm text-muted">{t('tagline2')}</p>
          <p className="mt-2 text-xs text-muted">Times shown in Asia/Dhaka (BST, UTC+6). Records marked “Demo data” are fictional sample content.</p>
        </div>
        <div>
          <h3 className="mb-3 text-xs font-bold uppercase tracking-widest text-muted">Platform</h3>
          <ul className="space-y-2 text-sm">
            {[['/live', 'Live Match Center'], ['/rankings', 'National Leaderboard'], ['/tournaments', 'Tournament Directory'], ['/championship', 'National Championship'], ['/institutions', 'Institution Directory']].map(([h, l]) => (
              <li key={h}><Link href={h} className="hover:text-brand">{l}</Link></li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="mb-3 text-xs font-bold uppercase tracking-widest text-muted">Resources</h3>
          <ul className="space-y-2 text-sm">
            {[['/methodology', 'Rating methodology'], ['/compare', 'Compare players'], ['/register', 'Create a Cricket ID'], ['/institutions/new', 'Register an institution'], ['/api/docs', 'API documentation']].map(([h, l]) => (
              <li key={h}><a href={h} className="hover:text-brand">{l}</a></li>
            ))}
          </ul>
        </div>
      </div>
      <div className="border-t border-line py-4 text-center text-xs text-muted">© {new Date().getFullYear()} CricCampus · {t('tagline')}</div>
    </footer>
  );
}
