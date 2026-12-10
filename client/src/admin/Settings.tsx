// Event settings, branding, secret destination and itinerary.
import { useState } from 'react';
import { STAGES } from '../../../shared/constants';
import type { EventSettings, SecretDestination } from '../../../shared/types';
import { del, post, put } from '../lib/api';
import { fmtTime, fromLocalInput, toLocalInput, cx } from '../lib/format';
import { Button, ErrorNote, Loading, Pill, Sheet } from '../components/ui';
import { MediaView } from '../components/media';
import { Page, Panel, Select, TextField, Toggle, UploadButton, useAct, useAdmin, useAsk } from './common';

interface SettingsData {
  event: { id: string; name: string; startsAt: string; timezone: string; isTest: boolean; stage: string };
  settings: EventSettings;
  secret: SecretDestination;
  media: { logoUrl: string | null; heroUrl: string | null; trophyUrl: string | null; venuePhotoUrl: string | null };
}

type Tab = 'event' | 'branding' | 'secret' | 'itinerary';

export default function Settings() {
  const [tab, setTab] = useState<Tab>('event');
  const q = useAdmin<SettingsData>('/settings', ['settings', 'admin', 'destination']);
  return (
    <Page eyebrow="Setup" title="Settings">
      <div className="mb-4 flex flex-wrap gap-2">
        {([['event', 'Event & homepage'], ['branding', 'Branding'], ['secret', 'Secret destination'], ['itinerary', 'Itinerary']] as [Tab, string][]).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={cx('rounded-full px-4 py-2 text-sm font-bold', tab === k ? 'bg-gold text-ink' : 'bg-white/5 text-mute hover:text-fg')}>{l}</button>
        ))}
      </div>
      {tab === 'itinerary' ? <Itinerary /> : q.isLoading ? <Loading /> : !q.data ? <ErrorNote error={q.error} /> : (
        tab === 'event' ? <EventForm key={JSON.stringify(q.data.settings) + q.data.event.name + q.data.event.startsAt} d={q.data} /> :
          tab === 'branding' ? <Branding d={q.data} /> : <Secret key={JSON.stringify(q.data.secret)} d={q.data} />
      )}
    </Page>
  );
}

function EventForm({ d }: { d: SettingsData }) {
  const { run, busy } = useAct();
  const [ev, setEv] = useState({ name: d.event.name, startsAt: toLocalInput(d.event.startsAt, d.event.timezone), timezone: d.event.timezone });
  const [s, setS] = useState<EventSettings>(d.settings);
  const set = <K extends keyof EventSettings>(k: K, v: EventSettings[K]) => setS((x) => ({ ...x, [k]: v }));
  const saveEvent = () => run('ev', () => put('/api/admin/event', { name: ev.name, timezone: ev.timezone, startsAt: fromLocalInput(ev.startsAt, ev.timezone) ?? undefined }), 'Event saved');
  const saveSettings = () => {
    // Send everything except branding/readiness (handled elsewhere).
    const { branding: _b, readiness: _r, ...patch } = s;
    void _b; void _r;
    return run('s', () => put('/api/admin/settings', patch), 'Settings saved');
  };
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel title="Event">
        <div className="space-y-3">
          <TextField label="Event name" value={ev.name} onChange={(v) => setEv({ ...ev, name: v })} />
          <TextField label={`Start (${ev.timezone})`} type="datetime-local" value={ev.startsAt} onChange={(v) => setEv({ ...ev, startsAt: v })} hint="drives the homepage countdown" />
          <TextField label="Timezone" value={ev.timezone} onChange={(v) => setEv({ ...ev, timezone: v })} />
          <Button size="sm" loading={busy === 'ev'} onClick={saveEvent}>Save event</Button>
        </div>
      </Panel>

      <Panel title="Homepage">
        <div className="space-y-3">
          <TextField label="Headline lines" hint="one per line" multiline rows={2} value={s.headlineLines.join('\n')} onChange={(v) => set('headlineLines', v.split('\n'))} />
          <TextField label="Date line" value={s.dateLine} onChange={(v) => set('dateLine', v)} />
          <TextField label="Tagline" value={s.tagline} onChange={(v) => set('tagline', v)} />
          <TextField label="Intro" multiline rows={2} value={s.intro ?? ''} onChange={(v) => set('intro', v)} />
        </div>
      </Panel>

      <Panel title="Meeting point">
        <div className="space-y-3">
          <TextField label="Name" value={s.meetingLocation.name} onChange={(v) => set('meetingLocation', { ...s.meetingLocation, name: v })} />
          <TextField label="Address" multiline rows={3} value={s.meetingLocation.address} onChange={(v) => set('meetingLocation', { ...s.meetingLocation, address: v })} />
          <TextField label="Directions link" value={s.meetingLocation.directionsUrl} onChange={(v) => set('meetingLocation', { ...s.meetingLocation, directionsUrl: v })} />
        </div>
      </Panel>

      <Panel title="Reminders" actions={<Button size="sm" variant="ghost" onClick={() => set('reminders', [...s.reminders, { label: '', value: '' }])}>+ Add</Button>}>
        <div className="space-y-2">
          {s.reminders.map((r, i) => (
            <div key={i} className="flex gap-2">
              <input className="field !w-32" value={r.label} placeholder="Label" onChange={(e) => set('reminders', s.reminders.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
              <input className="field" value={r.value} placeholder="Value" onChange={(e) => set('reminders', s.reminders.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
              <button className="px-2 text-mute" onClick={() => set('reminders', s.reminders.filter((_, j) => j !== i))} aria-label="Remove">×</button>
            </div>
          ))}
          <TextField label="Dress code (short)" value={s.dressCode} onChange={(v) => set('dressCode', v)} />
        </div>
      </Panel>

      <Panel title="Prize">
        <div className="space-y-3">
          <TextField label="Title" value={s.prize.title} onChange={(v) => set('prize', { ...s.prize, title: v })} />
          <TextField label="Lines" hint="one per line" multiline rows={3} value={s.prize.lines.join('\n')} onChange={(v) => set('prize', { ...s.prize, lines: v.split('\n') })} />
          <TextField label="Footnote" multiline rows={2} value={s.prize.footnote ?? ''} onChange={(v) => set('prize', { ...s.prize, footnote: v })} />
        </div>
      </Panel>

      <Panel title="Features">
        <div className="space-y-3">
          <Toggle checked={s.features.drinks} onChange={(v) => set('features', { ...s.features, drinks: v })} label="Drinks pre-ordering" />
          <Toggle checked={s.features.gallery} onChange={(v) => set('features', { ...s.features, gallery: v })} label="Gallery" />
          <Toggle checked={s.features.announcements} onChange={(v) => set('features', { ...s.features, announcements: v })} label="Announcements" />
          <Toggle checked={s.features.autoUnlockDestinationOnRaceEnd} onChange={(v) => set('features', { ...s.features, autoUnlockDestinationOnRaceEnd: v })} label="Unlock destination automatically when the race ends" />
          <Toggle checked={s.features.allowLateSubmissions} onChange={(v) => set('features', { ...s.features, allowLateSubmissions: v })} label="Accept late submissions (flagged)" />
          <Toggle checked={Boolean(s.phoneDeck?.enabled)} onChange={(v) => set('phoneDeck', { opensAt: '13:30', ...s.phoneDeck, enabled: v })} label="Lunch presentation on guests’ phones" />
          <TextField label="Phone presentation opens at (e.g. 13:30)" value={s.phoneDeck?.opensAt ?? ''} onChange={(v) => set('phoneDeck', { enabled: true, ...s.phoneDeck, opensAt: v })} />
          <div>
            <div className="eyebrow mb-1">Other teams’ challenge media visible in gallery from</div>
            <Select value={s.features.galleryShowChallengeMediaFromStage} onChange={(v) => set('features', { ...s.features, galleryShowChallengeMediaFromStage: v })} options={STAGES.map((x) => ({ value: x.key, label: x.label }))} />
          </div>
        </div>
      </Panel>

      <Panel title="Race timing">
        <div className="grid grid-cols-2 gap-3">
          <TextField label="Rounds" type="number" value={s.race.rounds} onChange={(v) => set('race', { ...s.race, rounds: Number(v) })} />
          <TextField label="Challenge minutes" type="number" value={s.race.challengeMinutes} onChange={(v) => set('race', { ...s.race, challengeMinutes: Number(v) })} />
          <TextField label="Transition minutes" type="number" value={s.race.transitionMinutes} onChange={(v) => set('race', { ...s.race, transitionMinutes: Number(v) })} />
          <TextField label="Upload grace minutes" type="number" value={s.race.uploadGraceMinutes} onChange={(v) => set('race', { ...s.race, uploadGraceMinutes: Number(v) })} />
          <TextField label="Warning at (minutes left)" type="number" value={s.race.warningMinutes} onChange={(v) => set('race', { ...s.race, warningMinutes: Number(v) })} />
          <TextField label="Scheduled start label" value={s.race.scheduledStartLabel} onChange={(v) => set('race', { ...s.race, scheduledStartLabel: v })} />
          <TextField label="Finish by (e.g. 12:30 — blank = timed rounds)" value={s.race.finishBy ?? ''} onChange={(v) => set('race', { ...s.race, finishBy: v })} />
        </div>
        <p className="mt-2 text-xs text-mute">Timing changes apply to the next phase. Use +/− minutes on the race clock to change a phase already running.</p>
      </Panel>

      <Panel title="NO FILTER & scoring">
        <div className="grid grid-cols-3 gap-3">
          {Object.entries(s.questions.perCategory).map(([k, v]) => (
            <TextField key={k} label={`${k.toLowerCase()} / team`} type="number" value={v} onChange={(x) => set('questions', { ...s.questions, perCategory: { ...s.questions.perCategory, [k]: Number(x) } })} />
          ))}
          <TextField label="Spare buffer" type="number" value={s.questions.replacementBuffer} onChange={(x) => set('questions', { ...s.questions, replacementBuffer: Number(x) })} />
          <TextField label="Replacements / team" type="number" value={s.questions.maxReplacementsPerTeam} onChange={(x) => set('questions', { ...s.questions, maxReplacementsPerTeam: Number(x) })} />
        </div>
        <TextField className="mt-3" label="Tiebreakers (in order)" hint="total · main · bonus · criterion:<key>" multiline rows={4} value={s.scoring.tiebreakers.join('\n')} onChange={(v) => set('scoring', { tiebreakers: v.split('\n').map((x) => x.trim()).filter(Boolean) })} />
      </Panel>

      <div className="sticky bottom-4 z-10 lg:col-span-2">
        <div className="flex justify-end">
          <Button size="lg" loading={busy === 's'} onClick={saveSettings} className="shadow-2xl">Save settings</Button>
        </div>
      </div>
    </div>
  );
}

function Branding({ d }: { d: SettingsData }) {
  const { run } = useAct();
  const slots: { key: 'logoMediaId' | 'heroMediaId' | 'trophyMediaId'; label: string; url: string | null; help: string }[] = [
    { key: 'logoMediaId', label: 'WNDRR logo (white, transparent PNG)', url: d.media.logoUrl, help: 'Until uploaded, the app uses the wordmark from Tuesday.' },
    { key: 'heroMediaId', label: 'Homepage hero — Queen Royal yacht', url: d.media.heroUrl, help: 'Use a verified photo of the actual Queen Royal only — never a stock yacht.' },
    { key: 'trophyMediaId', label: 'The WNDRR Cup (trophy photo)', url: d.media.trophyUrl, help: 'Shown on the prize slide and results.' },
  ];
  return (
    <div className="grid gap-4 md:grid-cols-3">
      {slots.map((s) => (
        <Panel key={s.key} title={s.label}>
          <div className="mb-3 grid aspect-video place-items-center overflow-hidden rounded-2xl border border-line bg-ink">
            {s.url ? <MediaView kind="IMAGE" url={s.url} className="h-full w-full" fit="contain" /> : <span className="text-sm text-mute">Not uploaded</span>}
          </div>
          <p className="mb-3 text-xs text-mute">{s.help}</p>
          <div className="flex gap-2">
            <UploadButton purpose="BRANDING" label={s.url ? 'Replace' : 'Upload'} variant="gold" onUploaded={(id) => run('up', () => put('/api/admin/settings', { branding: { [s.key]: id } }), 'Uploaded')} />
            {s.url && <Button size="sm" variant="ghost" onClick={() => run('rm', () => put('/api/admin/settings', { branding: { [s.key]: null } }), 'Removed')}>Remove</Button>}
          </div>
        </Panel>
      ))}
    </div>
  );
}

function Secret({ d }: { d: SettingsData }) {
  const { run, busy } = useAct();
  const [s, setS] = useState<SecretDestination>(d.secret);
  const set = (p: Partial<SecretDestination>) => setS((x) => ({ ...x, ...p }));
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
      <Panel title="Secret destination (hidden until each team unlocks it)">
        {!s.verified && <div className="mb-4 rounded-2xl border border-warn/50 bg-warn/10 px-4 py-3 text-sm font-semibold text-warn">⚠ UNVERIFIED — confirm the address, directions link, bar timing and drinks info with the venue, then tick “verified”.</div>}
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Headline" value={s.headline} onChange={(v) => set({ headline: v })} />
          <TextField label="Sub-headline" value={s.subheadline} onChange={(v) => set({ subheadline: v })} />
          <TextField label="Venue name" value={s.name} onChange={(v) => set({ name: v })} />
          <TextField label="Venue subtitle" value={s.subtitle} onChange={(v) => set({ subtitle: v })} />
          <TextField className="sm:col-span-2" label="Message" value={s.message} onChange={(v) => set({ message: v })} />
          <TextField className="sm:col-span-2" label="Address" multiline rows={2} value={s.address} onChange={(v) => set({ address: v })} />
          <TextField className="sm:col-span-2" label="Directions link" value={s.directionsUrl} onChange={(v) => set({ directionsUrl: v })} />
          <TextField className="sm:col-span-2" label="Drinks info" value={s.drinksInfo} onChange={(v) => set({ drinksInfo: v })} />
          <TextField label="Lunch time" value={s.lunchTime} onChange={(v) => set({ lunchTime: v })} />
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-4">
          <Toggle checked={s.verified} onChange={(v) => set({ verified: v })} label="Details verified with the venue" />
          <Button className="ml-auto" loading={busy === 'save'} onClick={() => run('save', () => put('/api/admin/secret', { ...s, photoMediaId: undefined }), 'Saved')}>Save</Button>
        </div>
      </Panel>
      <Panel title="Venue photo">
        <div className="mb-3 grid aspect-video place-items-center overflow-hidden rounded-2xl border border-line bg-ink">
          {d.media.venuePhotoUrl ? <MediaView kind="IMAGE" url={d.media.venuePhotoUrl} className="h-full w-full" /> : <span className="text-sm text-mute">None</span>}
        </div>
        <div className="flex gap-2">
          <UploadButton purpose="BRANDING" label={d.media.venuePhotoUrl ? 'Replace' : 'Upload'} onUploaded={(id) => run('ph', () => put('/api/admin/secret', { photoMediaId: id }), 'Photo saved')} />
          {d.media.venuePhotoUrl && <Button size="sm" variant="ghost" onClick={() => run('ph', () => put('/api/admin/secret', { photoMediaId: null }), 'Removed')}>Remove</Button>}
        </div>
        <p className="mt-3 text-xs text-mute">Only use a photo of the actual venue.</p>
      </Panel>
    </div>
  );
}

// ───────────────────────── Itinerary ─────────────────────────

interface Itin { id: string; startsAt: string | null; endsAt: string | null; timeLabel: string | null; title: string; description: string | null; locationName: string | null; address: string | null; directionsUrl: string | null; visibility: 'PUBLIC' | 'HIDDEN'; isSecret: boolean; provisional: boolean; sortOrder: number }

function Itinerary() {
  const q = useAdmin<{ items: Itin[] }>('/itinerary', ['itinerary']);
  const [edit, setEdit] = useState<Itin | 'new' | null>(null);
  if (q.isLoading) return <Loading />;
  if (!q.data) return <ErrorNote error={q.error} />;
  return (
    <Panel title="Run of day (what participants see)" actions={<Button size="sm" variant="dark" onClick={() => setEdit('new')}>+ Add item</Button>}>
      <ul className="divide-y divide-line">
        {q.data.items.map((i) => (
          <li key={i.id}>
            <button className={cx('flex w-full gap-4 py-3 text-left hover:text-gold', i.visibility === 'HIDDEN' && 'opacity-50')} onClick={() => setEdit(i)}>
              <span className="w-20 shrink-0 font-bold tabular text-gold">{i.timeLabel ?? fmtTime(i.startsAt)}</span>
              <span className="flex-1">
                <span className="font-bold">{i.title}</span>
                {i.locationName && <span className="block text-sm text-mute">{i.locationName}</span>}
                <span className="mt-1 flex flex-wrap gap-1">
                  {i.isSecret && <Pill tone="gold">Secret until unlocked</Pill>}
                  {i.provisional && <Pill tone="warn">Provisional</Pill>}
                  {i.visibility === 'HIDDEN' && <Pill tone="mute">Hidden</Pill>}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {edit && <ItinSheet item={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
    </Panel>
  );
}

function ItinSheet({ item, onClose }: { item: Itin | null; onClose: () => void }) {
  const { run, busy } = useAct();
  const { ask, node } = useAsk();
  const [f, setF] = useState({
    title: item?.title ?? '', timeLabel: item?.timeLabel ?? '', startsAt: toLocalInput(item?.startsAt), endsAt: toLocalInput(item?.endsAt),
    description: item?.description ?? '', locationName: item?.locationName ?? '', address: item?.address ?? '', directionsUrl: item?.directionsUrl ?? '',
    visibility: item?.visibility ?? 'PUBLIC', isSecret: item?.isSecret ?? false, provisional: item?.provisional ?? false, sortOrder: item?.sortOrder ?? 0,
  });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const body = {
    title: f.title, timeLabel: f.timeLabel || null, startsAt: fromLocalInput(f.startsAt), endsAt: fromLocalInput(f.endsAt),
    description: f.description || null, locationName: f.locationName || null, address: f.address || null, directionsUrl: f.directionsUrl || null,
    visibility: f.visibility, isSecret: f.isSecret, provisional: f.provisional, ...(item ? { sortOrder: Number(f.sortOrder) } : {}),
  };
  return (
    <Sheet open onClose={onClose} title={item ? 'Edit item' : 'New item'}>
      <div className="space-y-3">
        <TextField label="Title" value={f.title} onChange={(v) => set({ title: v })} />
        <div className="grid grid-cols-2 gap-3">
          <TextField label="Starts" type="datetime-local" value={f.startsAt} onChange={(v) => set({ startsAt: v })} />
          <TextField label="Ends" type="datetime-local" value={f.endsAt} onChange={(v) => set({ endsAt: v })} />
        </div>
        <TextField label="Time label (overrides start time display)" value={f.timeLabel} onChange={(v) => set({ timeLabel: v })} placeholder="10:30am" />
        <TextField label="Description" multiline rows={2} value={f.description} onChange={(v) => set({ description: v })} />
        <TextField label="Location name" value={f.locationName} onChange={(v) => set({ locationName: v })} />
        <TextField label="Address" multiline rows={2} value={f.address} onChange={(v) => set({ address: v })} />
        <TextField label="Directions link" value={f.directionsUrl} onChange={(v) => set({ directionsUrl: v })} />
        <div className="flex flex-wrap gap-4">
          <Toggle checked={f.visibility === 'PUBLIC'} onChange={(v) => set({ visibility: v ? 'PUBLIC' : 'HIDDEN' })} label="Visible" />
          <Toggle checked={f.isSecret} onChange={(v) => set({ isSecret: v })} label="Secret until team unlocks" />
          <Toggle checked={f.provisional} onChange={(v) => set({ provisional: v })} label="Provisional" />
        </div>
        {item && <TextField label="Sort order" type="number" value={f.sortOrder} onChange={(v) => set({ sortOrder: Number(v) })} className="w-32" />}
        <Button className="w-full" disabled={!f.title.trim()} loading={busy === 'save'} onClick={() => run('save', () => (item ? put(`/api/admin/itinerary/${item.id}`, body) : post('/api/admin/itinerary', body)), 'Saved').then((r) => r && onClose())}>Save</Button>
        {item && <Button className="w-full" variant="outline" onClick={() => ask({ title: `Delete “${item.title}”?`, danger: true, onConfirm: () => run('del', () => del(`/api/admin/itinerary/${item.id}`), 'Deleted').then(() => onClose()) })}>Delete…</Button>}
      </div>
      {node}
    </Sheet>
  );
}
