// Participant entry: unauthenticated landing, or the signed-in app shell.
import { useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useMe } from '../lib/auth';
import { connectRealtime } from '../lib/realtime';
import { Loading } from '../components/ui';
import { post } from '../lib/api';
import { Shell } from './Shell';
import { Join } from './Join';

export function ParticipantRoot() {
  const me = useMe();
  const loc = useLocation();
  const joinSlug = loc.pathname.match(/^\/join\/([^/]+)/)?.[1];
  if (me.isLoading) return <Splash />;
  // /join/<event-slug> always shows sign-in (e.g. moving a phone onto the rehearsal event).
  if (joinSlug) return <Join slug={decodeURIComponent(joinSlug)} signedInAs={me.data?.participant?.name ?? null} />;
  if (me.data?.role === 'participant') return <SignedIn />;
  if (me.data?.role === 'admin') return <AdminHere name={me.data.admin?.displayName ?? 'Admin'} />;
  return <Join />;
}

function SignedIn() {
  const qc = useQueryClient();
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    connectRealtime(qc);
  }, [qc]);
  return <Shell />;
}

function Splash() {
  return (
    <div className="grid min-h-dvh place-items-center bg-ink">
      <img src="/brand/wndrr-logo-white.png" alt="WNDRR" className="h-8 opacity-80" />
    </div>
  );
}

function AdminHere({ name }: { name: string }) {
  return (
    <div className="grid min-h-dvh place-items-center bg-ink px-6">
      <div className="w-full max-w-sm space-y-4 text-center">
        <img src="/brand/wndrr-logo-white.png" alt="WNDRR" className="mx-auto h-6" />
        <div className="text-mute">Signed in as <span className="font-semibold text-fg">{name}</span> (organiser).</div>
        <Link to="/admin" className="block rounded-full bg-gold py-3 font-bold text-ink">Open control centre</Link>
        <Link to="/present" className="block rounded-full border border-white/20 py-3 font-semibold">Open presentation screen</Link>
        <button onClick={async () => { await post('/api/auth/logout').catch(() => {}); window.location.assign('/'); }} className="block w-full rounded-full border border-white/20 py-3 font-semibold">Sign out → guest sign in</button>
        <div className="text-xs text-mute">Or open the app in a private window to see the participant view while staying signed in here.</div>
      </div>
    </div>
  );
}

export { Loading };
