'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, LogIn, LogOut, Menu, X } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { navFor, ROLE_LABEL } from '@/lib/nav';
import { relative } from '@/lib/format';
import type { Notification } from '@/lib/types';
import { Logo } from './Logo';
import { Button, cn, Spinner } from './ui';

const PUBLIC = [/^\/listings(\/[^/]+)?$/];

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { user } = useAuth();
  const path = usePathname();
  const items = user ? navFor(user.role) : navFor('prospect').filter((n) => n.href === '/listings');
  const sections = [...new Set(items.map((i) => i.section))];
  return (
    <nav className="flex h-full flex-col bg-ink-900 px-3 py-5" aria-label="Main">
      <div className="px-2"><Logo light /></div>
      <div className="mt-8 flex-1 space-y-6 overflow-y-auto scrollbar-thin">
        {sections.map((s) => (
          <div key={s}>
            <p className="px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">{s}</p>
            <ul className="mt-2 space-y-0.5">
              {items.filter((i) => i.section === s).map((i) => {
                const active = path === i.href || path.startsWith(i.href + '/');
                return (
                  <li key={i.href}>
                    <Link href={i.href} onClick={onNavigate} aria-current={active ? 'page' : undefined}
                      className={cn('flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition', active ? 'bg-white/10 text-white' : 'text-slate-400 hover:bg-white/5 hover:text-slate-200')}>
                      <i.icon className={cn('h-[18px] w-[18px]', active ? 'text-brand-300' : '')} />{i.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
      {user && (
        <div className="mt-4 rounded-xl bg-white/5 p-3">
          <p className="truncate text-sm font-medium text-white">{user.fullName}</p>
          <p className="truncate text-xs text-slate-400">{ROLE_LABEL[user.role]}</p>
        </div>
      )}
    </nav>
  );
}

function Notifications() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const qc = useQueryClient();
  const router = useRouter();
  const q = useQuery({ queryKey: ['notifications'], queryFn: () => api.page<Notification>('/notifications?limit=8'), refetchInterval: 30_000 });
  const readAll = useMutation({ mutationFn: () => api.post('/notifications/read-all'), onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }) });
  const readOne = useMutation({ mutationFn: (id: string) => api.post(`/notifications/${id}/read`), onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }) });
  useEffect(() => {
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);
  const unread = q.data?.meta.unread || 0;
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen(!open)} className="relative rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label={`Notifications (${unread} unread)`}>
        <Bell className="h-5 w-5" />
        {unread > 0 && <span className="absolute right-1 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">{unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-[min(92vw,360px)] rounded-xl border border-slate-200 bg-white shadow-lift">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <p className="text-sm font-semibold">Notifications</p>
            {unread > 0 && <button className="text-xs font-medium text-brand-600 hover:underline" onClick={() => readAll.mutate()}>Mark all read</button>}
          </div>
          <ul className="max-h-96 overflow-y-auto">
            {q.isLoading && <Spinner />}
            {q.data?.data.length === 0 && <li className="px-4 py-8 text-center text-sm text-slate-500">You&apos;re all caught up</li>}
            {q.data?.data.map((n) => (
              <li key={n.id}>
                <button className={cn('w-full px-4 py-3 text-left hover:bg-slate-50', !n.read_at && 'bg-brand-50/40')} onClick={() => { readOne.mutate(n.id); setOpen(false); if (n.link) router.push(n.link); }}>
                  <div className="flex items-start gap-2">
                    {!n.read_at && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand-500" />}
                    <div className="min-w-0"><p className="text-sm font-medium text-slate-900">{n.title}</p><p className="line-clamp-2 text-xs text-slate-500">{n.body}</p><p className="mt-1 text-[11px] text-slate-400">{relative(n.created_at)}</p></div>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, ready, logout } = useAuth();
  const router = useRouter();
  const path = usePathname();
  const [mobile, setMobile] = useState(false);
  const isPublic = PUBLIC.some((r) => r.test(path));

  useEffect(() => { if (ready && !user && !isPublic) router.replace(`/login?next=${encodeURIComponent(path)}`); }, [ready, user, isPublic, path, router]);
  if (!ready || (!user && !isPublic)) return <div className="grid min-h-screen place-items-center"><Spinner /></div>;

  return (
    <div className="min-h-screen lg:pl-64">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 lg:block"><Sidebar /></aside>
      {mobile && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/50" onClick={() => setMobile(false)} />
          <div className="relative h-full w-72"><Sidebar onNavigate={() => setMobile(false)} /><button className="absolute right-3 top-5 text-slate-400" onClick={() => setMobile(false)} aria-label="Close menu"><X /></button></div>
        </div>
      )}
      <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-slate-200/70 bg-white/80 px-4 backdrop-blur sm:px-6">
        <button className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 lg:hidden" onClick={() => setMobile(true)} aria-label="Open menu"><Menu className="h-5 w-5" /></button>
        <div className="flex-1" />
        {user ? (
          <>
            <Notifications />
            <div className="hidden text-right sm:block"><p className="text-sm font-medium leading-tight">{user.fullName}</p><p className="text-xs text-slate-500">{ROLE_LABEL[user.role]}</p></div>
            <div className="grid h-9 w-9 place-items-center rounded-full bg-gradient-to-br from-brand-500 to-violet-500 text-sm font-semibold text-white">{user.fullName.split(' ').map((s) => s[0]).slice(0, 2).join('')}</div>
            <Button variant="ghost" size="sm" onClick={async () => { await logout(); router.replace('/login'); }} aria-label="Sign out"><LogOut className="h-4 w-4" /></Button>
          </>
        ) : (
          <Link href={`/login?next=${encodeURIComponent(path)}`}><Button size="sm"><LogIn className="h-4 w-4" />Sign in</Button></Link>
        )}
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:py-8">{children}</main>
    </div>
  );
}
