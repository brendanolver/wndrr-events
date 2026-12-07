// Who am I? Shared by participant, admin and presentation roots.
import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import { recordServerTime } from './clock';

export interface Me {
  role: 'admin' | 'participant' | null;
  eventId?: string;
  participant?: { id: string; name: string } | null;
  admin?: { id: string; username: string; displayName: string; isJudge: boolean } | null;
  serverTime?: string;
}

export function useMe() {
  return useQuery({
    queryKey: ['auth', 'me'],
    queryFn: async () => {
      const me = await api<Me>('/api/auth/me');
      recordServerTime(me.serverTime);
      return me;
    },
    staleTime: 60_000,
    meta: { topics: ['auth'] },
  });
}
