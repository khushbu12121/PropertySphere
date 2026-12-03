'use client';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, tokenStore } from './api';
import type { Role, User } from './types';

interface AuthCtx { user: User | null; ready: boolean; login: (email: string, password: string) => Promise<User>; register: (b: any) => Promise<User>; logout: () => Promise<void>; refreshMe: () => Promise<void> }
const Ctx = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);

  const refreshMe = useCallback(async () => {
    try { const me = await api.get<User>('/auth/me'); setUser(me); localStorage.setItem('ps_user', JSON.stringify(me)); } catch { setUser(null); }
  }, []);

  useEffect(() => {
    const cached = localStorage.getItem('ps_user');
    if (cached && tokenStore.access) setUser(JSON.parse(cached));
    (tokenStore.access ? refreshMe() : Promise.resolve()).finally(() => setReady(true));
  }, [refreshMe]);

  const finish = (d: any) => { tokenStore.set(d.accessToken, d.refreshToken); localStorage.setItem('ps_user', JSON.stringify(d.user)); setUser(d.user); return d.user as User; };
  const login = async (email: string, password: string) => finish(await api.post('/auth/login', { email, password }));
  const register = async (b: any) => finish(await api.post('/auth/register', b));
  const logout = async () => {
    const r = tokenStore.refresh;
    if (r) await api.post('/auth/logout', { refreshToken: r }).catch(() => {});
    tokenStore.clear();
    setUser(null);
  };
  return <Ctx.Provider value={{ user, ready, login, register, logout, refreshMe }}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAuth must be used inside AuthProvider');
  return c;
}

export const can = (user: User | null, ...roles: Role[]) => !!user && roles.includes(user.role);
export const isManager = (user: User | null) => can(user, 'admin', 'owner', 'broker');
