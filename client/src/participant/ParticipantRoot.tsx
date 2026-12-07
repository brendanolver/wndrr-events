// Participant entry: unauthenticated landing, or the signed-in app shell.
import { useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useMe } from '../lib/auth';
import { connectRealtime } from '../lib/realtime';
import { Loading } from '../components/ui';
import { Shell } from './Shell';

export function ParticipantRoot() {
  const me = useMe();
  if (me.isLoading) return <Splash />;
  if (me.data?.role === 'participant') return <SignedIn />;
  if (me.data?.role === 'admin') return <AdminHere name={me.data.admin?.displayName ?? 'Admin'} />;
  return <Landing />;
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

function Landing() {
  const loc = useLocation();
  const invalid = new URLSearchParams(loc.search).get('invite') === 'invalid';
  return (
    <div className="grain relative flex min-h-dvh flex-col justify-between overflow-hidden bg-ink px-6 py-10 safe-top safe-bottom">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(212,185,139,0.12),transparent_60%)]" />
      <img src="/brand/wndrr-logo-white.png" alt="WNDRR" className="relative h-6 w-auto self-start" />
      <div className="relative">
        <div className="display text-[18vw] leading-[0.85] sm:text-8xl">WNDRR.</div>
        <div className="display text-[18vw] leading-[0.85] text-gold sm:text-8xl">XMAS ’26</div>
        <div className="mt-6 text-sm font-semibold tracking-[0.2em] text-mute">11.12.26 — MELBOURNE</div>
        <div className="serif-accent mt-3 text-2xl">One crew. Three teams. One champion.</div>
      </div>
      <div className="relative space-y-4">
        {invalid ? (
          <div className="rounded-2xl border border-bad/30 bg-bad/10 p-4 text-sm">
            <div className="font-bold text-bad">That invite link isn’t working.</div>
            <div className="mt-1 text-mute">It may have been replaced with a new one. Ask Brendan or Lucy to send you a fresh link.</div>
          </div>
        ) : (
          <div className="rounded-2xl border border-line bg-ink-2/70 p-4 text-sm text-mute">
            This is a private, invite-only app. Open the personal link Brendan or Lucy sent you to get in.
          </div>
        )}
        <Link to="/admin" className="block text-center text-xs text-mute/70 underline">Organiser login</Link>
      </div>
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
        <div className="text-xs text-mute">To see the participant view, open a participant’s invite link in a private window.</div>
      </div>
    </div>
  );
}

export { Loading };
