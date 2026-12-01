import { useCallback, useEffect, useState } from 'react';
import { listProfiles, listRiders, listSenders } from './api';
import type { Profile, Rider, Sender } from './types';

export interface Directory {
  riders: Rider[];
  senders: Sender[];
  profiles: Profile[];
  riderName: (id: string | null | undefined) => string;
  riderPhone: (id: string | null | undefined) => string | null;
  senderName: (id: string | null | undefined) => string;
}

const empty: Directory = {
  riders: [], senders: [], profiles: [],
  riderName: () => '–', riderPhone: () => null, senderName: () => 'Walk-in customer',
};

export const senderLabel = (s: Sender) => s.business_name || s.contact_name || s.contact_phone || 'Unnamed customer';

export function buildDirectory(riders: Rider[], senders: Sender[], profiles: Profile[]): Directory {
  const pById = new Map(profiles.map((p) => [p.id, p]));
  const rById = new Map(riders.map((r) => [r.id, r]));
  const sById = new Map(senders.map((s) => [s.id, s]));
  return {
    riders, senders, profiles,
    riderName: (id) => {
      const r = id ? rById.get(id) : undefined;
      return r ? pById.get(r.profile_id)?.full_name || pById.get(r.profile_id)?.email || 'Rider' : '–';
    },
    riderPhone: (id) => {
      const r = id ? rById.get(id) : undefined;
      return r ? pById.get(r.profile_id)?.phone ?? null : null;
    },
    senderName: (id) => {
      const s = id ? sById.get(id) : undefined;
      return s ? senderLabel(s) : 'Walk-in customer';
    },
  };
}

export function useDirectory() {
  const [dir, setDir] = useState<Directory>(empty);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try {
      const [r, s, p] = await Promise.all([listRiders(), listSenders(), listProfiles()]);
      setDir(buildDirectory(r, s, p));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => { reload(); }, [reload]);
  return { dir, reload, error };
}
