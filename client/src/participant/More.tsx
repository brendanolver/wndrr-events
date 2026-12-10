import { useState } from 'react';
import { Link } from 'react-router-dom';
import { fmtTime } from '../lib/format';
import { useQueryClient } from '@tanstack/react-query';
import { stageAtLeast } from '@shared/constants';
import { Card, Confirm } from '../components/ui';
import { post } from '../lib/api';
import { disconnectRealtime } from '../lib/realtime';
import type { PState } from './data';
import { DirectionsButton, PageHeader } from './bits';

export function More({ st }: { st: PState }) {
  const qc = useQueryClient();
  const [out, setOut] = useState(false);
  const e = st.event;
  const links = [
    { to: '/announcements', label: 'Announcements', sub: st.unread ? `${st.unread} unread` : 'Live updates', show: e.features.announcements, badge: st.unread },
    { to: '/gallery', label: 'Gallery', sub: 'Photos & videos from the day', show: e.features.gallery },
    { to: '/destination', label: 'Secret destination', sub: st.team?.destinationUnlocked ? 'Unlocked' : 'Locked', show: Boolean(st.team?.destinationUnlocked) },
    { to: '/drinks', label: 'First drink', sub: st.drinks.ordered ? 'Ordered ✓' : 'Pre-order', show: st.drinks.enabled && Boolean(st.team?.destinationUnlocked) },
    { to: '/presentation', label: 'Lunch presentation', sub: st.deck?.open ? 'Watch it on your phone' : `Opens at ${fmtTime(st.deck?.opensAt)}`, show: Boolean(st.deck?.enabled) },
    { to: '/results', label: 'Results', sub: 'The champion', show: e.resultsRevealed },
    { to: '/reveal', label: 'Replay team reveal', sub: 'Watch it again', show: stageAtLeast(e.stage, 'TEAM_REVEAL') },
    { to: '/schedule', label: 'Schedule', sub: 'The full day', show: true },
  ].filter((l) => l.show);

  const signOut = async () => {
    await post('/api/auth/logout').catch(() => {});
    disconnectRealtime();
    qc.clear();
    window.location.href = '/';
  };

  return (
    <div>
      <PageHeader eyebrow={`Signed in as ${st.me.name}`} title="More" />
      <div className="space-y-5 px-5">
        <Card className="!p-0">
          {links.map((l) => (
            <Link key={l.to} to={l.to} className="flex items-center justify-between border-b border-line px-5 py-4 last:border-0 active:bg-white/5">
              <div>
                <div className="font-semibold">{l.label}</div>
                <div className="text-xs text-mute">{l.sub}</div>
              </div>
              <div className="flex items-center gap-2">
                {!!l.badge && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-gold px-1.5 text-[10px] font-black text-ink">{l.badge}</span>}
                <span className="text-mute">›</span>
              </div>
            </Link>
          ))}
        </Card>

        <Card>
          <div className="eyebrow mb-2">Meeting point</div>
          <div className="font-bold">{e.meetingLocation.name}</div>
          <div className="text-sm text-mute">{e.meetingLocation.address}</div>
          <div className="mt-3"><DirectionsButton url={e.meetingLocation.directionsUrl} /></div>
        </Card>

        <Card>
          <div className="eyebrow mb-2">Need help?</div>
          <div className="text-sm text-mute">Find Brendan or Lucy — they run the day and can fix anything in the app.</div>
        </Card>

        <Card>
          <div className="eyebrow mb-2">Add to home screen</div>
          <div className="text-sm text-mute">iPhone: tap Share → “Add to Home Screen”. Android: menu → “Install app”. It opens full-screen and stays signed in.</div>
        </Card>

        <button className="w-full py-3 text-center text-xs text-mute underline" onClick={() => setOut(true)}>Sign out of this device</button>
      </div>
      <Confirm open={out} title="Sign out?" body="Your name is freed up — sign back in any time with the event code." confirmLabel="Sign out" danger onConfirm={signOut} onClose={() => setOut(false)} />
    </div>
  );
}
