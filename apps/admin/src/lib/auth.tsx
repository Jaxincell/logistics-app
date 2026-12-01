import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import type { Profile } from './types';

interface AuthState {
  loading: boolean;
  session: Session | null;
  profile: Profile | null;
  isStaff: boolean;
  isAdmin: boolean;
  signOut: () => Promise<void>;
}
const Ctx = createContext<AuthState>(null as unknown as AuthState);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);

  useEffect(() => {
    let alive = true;
    supabase.auth.getSession().then(({ data }) => {
      if (alive) setSession(data.session);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => { alive = false; sub.subscription.unsubscribe(); };
  }, []);

  useEffect(() => {
    let alive = true;
    if (!session) { setProfile(null); setLoading(false); return; }
    setLoading(true);
    supabase.from('profiles').select('*').eq('id', session.user.id).then(({ data }) => {
      if (!alive) return;
      setProfile(((data ?? []) as Profile[])[0] ?? null);
      setLoading(false);
    });
    return () => { alive = false; };
  }, [session?.user.id]);

  const isStaff = !!profile && profile.is_active && (profile.role === 'admin' || profile.role === 'dispatcher');
  const isAdmin = !!profile && profile.is_active && profile.role === 'admin';
  const signOut = async () => { await supabase.auth.signOut(); };

  return <Ctx.Provider value={{ loading, session, profile, isStaff, isAdmin, signOut }}>{children}</Ctx.Provider>;
}
