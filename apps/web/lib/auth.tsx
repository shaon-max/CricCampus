'use client';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api } from './api';

export interface Me {
  id: string;
  email: string;
  username: string;
  fullName: string;
  phone: string | null;
  locale: 'en' | 'bn';
  emailVerified: boolean;
  roles: { role: string; institution: { id: string; name: string; slug: string } | null; tournament: { id: string; name: string; slug: string } | null }[];
  player: null | {
    id: string; cricketId: string; displayName: string; photoUrl: string | null; playingRole: string | null; battingStyle: string | null; bowlingStyle: string | null; bio: string | null;
    isPublic: boolean; isVerified: boolean; privacy: { showInstitution: boolean; showDepartment: boolean; showHostel: boolean; showBatch: boolean };
    affiliation: null | { institutionId: string; departmentId: string | null; hostelId: string | null; batch: string | null; studentId: string | null; verified: boolean; institution: { id: string; name: string; slug: string; type: string }; department: { id: string; name: string } | null; hostel: { id: string; name: string } | null };
  };
  unreadNotifications: number;
  pendingJoinRequests: { id: string; institution: { name: string; slug: string } }[];
}

const Ctx = createContext<{ me: Me | null; ready: boolean; refresh: () => Promise<void>; logout: () => Promise<void>; isSuper: boolean; adminOf: (instId: string) => boolean }>({
  me: null, ready: false, refresh: async () => undefined, logout: async () => undefined, isSuper: false, adminOf: () => false,
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [ready, setReady] = useState(false);
  const refresh = useCallback(async () => {
    try {
      setMe(await api<Me>('/auth/me'));
    } catch {
      setMe(null);
    } finally {
      setReady(true);
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  const logout = useCallback(async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    setMe(null);
    window.location.href = '/';
  }, []);
  const isSuper = !!me?.roles.some((r) => r.role === 'SUPER_ADMIN');
  const adminOf = (instId: string) => isSuper || !!me?.roles.some((r) => r.role === 'INSTITUTION_ADMIN' && r.institution?.id === instId);
  return <Ctx.Provider value={{ me, ready, refresh, logout, isSuper, adminOf }}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
