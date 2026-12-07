import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Card, Empty, Loading } from '../components/ui';
import { post } from '../lib/api';
import { fmtAgo, fmtTime } from '../lib/format';
import { useAnnouncements } from './data';
import { PageHeader } from './bits';

export function AnnouncementsPage() {
  const q = useAnnouncements();
  const qc = useQueryClient();
  const list = q.data?.announcements ?? [];

  // Mark everything visible as read.
  useEffect(() => {
    const unread = list.filter((a) => !a.read).map((a) => a.id);
    if (!unread.length) return;
    post('/api/p/announcements/read', { ids: unread }).then(() => qc.invalidateQueries({ queryKey: ['p', 'state'] })).catch(() => {});
  }, [list, qc]);

  return (
    <div>
      <PageHeader eyebrow="From Brendan & Lucy" title="Announcements" />
      <div className="space-y-3 px-5">
        {q.isLoading && <Loading />}
        {!q.isLoading && !list.length && <Empty icon="📣" title="Nothing yet" body="Live updates land here during the day." />}
        {list.map((a) => (
          <Card key={a.id} className={a.read ? '' : 'border-gold/40'}>
            <div className="flex items-start justify-between gap-3">
              <div className="font-bold">{a.title}</div>
              <div className="shrink-0 text-right text-[11px] text-mute">{fmtTime(a.createdAt)}<br />{fmtAgo(a.createdAt)}</div>
            </div>
            {a.body && <div className="mt-2 whitespace-pre-line text-sm text-fg/85">{a.body}</div>}
            {a.audience === 'TEAM' && <div className="mt-2 text-[10px] font-black uppercase tracking-[0.16em] text-gold">Your team only</div>}
          </Card>
        ))}
      </div>
    </div>
  );
}
