import { Card, ErrorNote, Loading, Pill } from '../components/ui';
import { cx, fmtTime } from '../lib/format';
import { useNow } from '../lib/clock';
import { useItinerary } from './data';
import { DirectionsButton, PageHeader } from './bits';

export function Schedule() {
  const q = useItinerary();
  const now = useNow(30_000);
  const items = q.data?.items ?? [];
  const currentIdx = items.findIndex((i) => i.startsAt && Date.parse(i.startsAt) <= now && (!i.endsAt || Date.parse(i.endsAt) > now));

  return (
    <div>
      <PageHeader eyebrow="Friday 11 December" title="Schedule" />
      <div className="px-5">
        {q.isLoading && <Loading />}
        <ErrorNote error={q.error} />
        <ol className="relative space-y-3 border-l border-line pl-5">
          {items.map((i, idx) => {
            const past = i.endsAt ? Date.parse(i.endsAt) <= now : false;
            const current = idx === currentIdx;
            return (
              <li key={i.id} className="relative">
                <span className={cx('absolute -left-[27px] top-6 h-3 w-3 rounded-full border-2', current ? 'border-gold bg-gold shadow-[0_0_0_4px_rgba(212,185,139,0.2)]' : past ? 'border-line bg-ink-3' : 'border-gold/60 bg-ink')} />
                <Card className={cx(current && 'border-gold/50', past && 'opacity-55')}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="text-sm font-black tabular text-gold">{i.timeLabel ?? `${fmtTime(i.startsAt)}${i.endsAt ? ` – ${fmtTime(i.endsAt)}` : ''}`}</div>
                    <div className="flex gap-1">
                      {current && <Pill tone="gold">Now</Pill>}
                      {i.provisional && <Pill tone="mute">TBC</Pill>}
                    </div>
                  </div>
                  <div className="mt-1 text-lg font-bold leading-snug">{i.title}</div>
                  {i.masked ? (
                    <div className="mt-2 flex items-center gap-2 text-sm text-mute">
                      <span>🔒</span> Secret destination — unlocks when your team finishes the race.
                    </div>
                  ) : (
                    <>
                      {i.description && <div className="mt-1 whitespace-pre-line text-sm text-mute">{i.description}</div>}
                      {(i.locationName || i.address) && (
                        <div className="mt-3 text-sm">
                          {i.locationName && <div className="font-semibold">{i.locationName}</div>}
                          {i.address && <div className="text-mute">{i.address}</div>}
                        </div>
                      )}
                      {i.directionsUrl && <div className="mt-3"><DirectionsButton url={i.directionsUrl} /></div>}
                    </>
                  )}
                </Card>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
