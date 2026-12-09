// Drinks pre-ordering (menu, orders, statuses, export) + arrivals / On Our Way.
import { useState } from 'react';
import { del, post, put } from '../lib/api';
import { fmtAgo, fmtTime, cx } from '../lib/format';
import { Avatar, Button, ErrorNote, Loading, Pill, Sheet } from '../components/ui';
import { copyText, Page, Panel, Select, StatusPill, TextField, Toggle, useAct, useAdmin, useAsk } from './common';

interface DrinksData {
  enabled: boolean; locked: boolean; intro: string;
  categories: { id: string; name: string; sortOrder: number; items: { id: string; name: string; description: string | null; available: boolean; sortOrder: number; categoryId: string }[] }[];
  rows: { participantId: string; name: string; teamId: string | null; team: string | null; order: { id: string; drink: string; category: string | null; status: string; updatedAt: string; noDrink: boolean } | null }[];
  consolidated: { name: string; qty: number }[];
  totals: { orders: number; drinks: number; noDrink: number; outstanding: number };
  statuses: { key: string; label: string }[];
}
interface Arrivals {
  teams: { id: string; name: string; color: string; selfieUrl: string | null; completed: number; total: number; drinksOrdered: number; members: number; destinationUnlockedAt: string | null; onOurWayAt: string | null; eta: string | null; arrivedAt: string | null }[];
}

export default function Drinks() {
  const q = useAdmin<DrinksData>('/drinks', ['drinks']);
  const arr = useAdmin<Arrivals>('/arrivals', ['arrivals', 'tracker', 'drinks', 'destination']);
  const { run } = useAct();
  const { ask, node } = useAsk();
  const [intro, setIntro] = useState<string | null>(null);
  const [orderFor, setOrderFor] = useState<DrinksData['rows'][number] | null>(null);
  if (q.isLoading) return <Loading />;
  if (!q.data) return <Page title="Drinks"><ErrorNote error={q.error} /></Page>;
  const d = q.data;
  const itemCount = d.categories.reduce((s, c) => s + c.items.length, 0);
  const summary = () => [
    `WNDRR XMAS '26 — drinks pre-order (${d.totals.drinks} drinks)`,
    '',
    ...d.consolidated.map((c) => `${c.qty} × ${c.name}`),
    '',
    'By person:',
    ...d.rows.filter((r) => r.order).map((r) => `${r.name}${r.team ? ` (${r.team})` : ''}: ${r.order!.drink}`),
    ...(d.totals.outstanding ? ['', `Not ordered yet: ${d.rows.filter((r) => !r.order).map((r) => r.name).join(', ')}`] : []),
  ].join('\n');
  // One team's order, ready to paste to the bar when that team is on its way.
  const teamSummary = (teamId: string, teamName: string) => {
    const rows = d.rows.filter((r) => r.teamId === teamId);
    const drinks = rows.filter((r) => r.order && !r.order.noDrink);
    const counts = new Map<string, number>();
    for (const r of drinks) counts.set(r.order!.drink, (counts.get(r.order!.drink) ?? 0) + 1);
    const noDrink = rows.filter((r) => r.order?.noDrink).map((r) => r.name);
    const missing = rows.filter((r) => !r.order).map((r) => r.name);
    return [
      `${teamName} — ${drinks.length} drink${drinks.length === 1 ? '' : 's'}`,
      '',
      ...[...counts.entries()].sort((a, b) => b[1] - a[1]).map(([name, qty]) => `${qty} × ${name}`),
      '',
      'By person:',
      ...drinks.map((r) => `${r.name}: ${r.order!.drink}`),
      ...(noDrink.length ? ['', `No drink: ${noDrink.join(', ')}`] : []),
      ...(missing.length ? ['', `Not ordered yet: ${missing.join(', ')}`] : []),
    ].join('\n');
  };
  // Next step for a team's orders: Received → Sent to bar → Ready → Collected.
  const STEPS: { from: string; to: string; label: string }[] = [
    { from: 'RECEIVED', to: 'SENT', label: 'Send team’s drinks to bar' },
    { from: 'SENT', to: 'READY', label: 'Mark team’s drinks ready' },
    { from: 'READY', to: 'COLLECTED', label: 'Mark team’s drinks collected' },
  ];
  const teamStep = (teamId: string) => {
    const statuses = d.rows.filter((r) => r.teamId === teamId && r.order && !r.order.noDrink).map((r) => r.order!.status);
    const step = STEPS.find((st) => statuses.includes(st.from));
    return step ? { ...step, count: statuses.filter((x) => x === step.from).length } : null;
  };

  return (
    <Page
      eyebrow="Secret destination"
      title="Drinks & arrivals"
      actions={<>
        <Button size="sm" variant="dark" onClick={() => copyText(summary(), 'Order summary copied')}>Copy summary for the bar</Button>
        <a href="/api/admin/drinks/export.csv"><Button size="sm" variant="dark">Export CSV</Button></a>
      </>}
    >
      <Panel title="Arrivals" className="mb-4">
        <div className="grid gap-3 md:grid-cols-3">
          {(arr.data?.teams ?? []).map((t) => (
            <div key={t.id} className="rounded-2xl border border-line bg-ink/60 p-3">
              <div className="flex items-center gap-2">
                <Avatar url={t.selfieUrl} color={t.color} name={t.name} size={36} />
                <div className="font-black">{t.name}</div>
                <span className="ml-auto text-xs tabular text-mute">{t.completed}/{t.total} done</span>
              </div>
              <div className="mt-2 flex flex-wrap gap-1 text-xs">
                <Pill tone={t.destinationUnlockedAt ? 'gold' : 'mute'}>{t.destinationUnlockedAt ? `Unlocked ${fmtTime(t.destinationUnlockedAt)}` : 'Locked'}</Pill>
                {t.onOurWayAt && <Pill tone="warn">On the way {fmtAgo(t.onOurWayAt)}{t.eta ? ` · ETA ${t.eta}` : ''}</Pill>}
                {t.arrivedAt && <Pill tone="ok">Arrived {fmtTime(t.arrivedAt)}</Pill>}
                <Pill tone="mute">Drinks {t.drinksOrdered}/{t.members}</Pill>
              </div>
              {(() => {
                const step = teamStep(t.id);
                return (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button size="sm" variant="dark" onClick={() => copyText(teamSummary(t.id, t.name), `${t.name} order copied`)}>Copy team order</Button>
                    {step && (
                      <Button size="sm" onClick={() => run('team-st', () => post('/api/admin/drinks/orders/bulk-status', { teamId: t.id, from: step.from, status: step.to }), `${t.name}: ${step.count} → ${d.statuses.find((x) => x.key === step.to)?.label}`)}>
                        {step.label} ({step.count})
                      </Button>
                    )}
                  </div>
                );
              })()}
              <div className="mt-2 flex gap-2">
                {!t.arrivedAt ? (
                  <Button size="sm" variant="dark" onClick={() => run('arr', () => put(`/api/admin/teams/${t.id}`, { arrived: true }), `${t.name} arrived`)}>Mark arrived</Button>
                ) : (
                  <button className="text-xs text-mute underline" onClick={() => run('arr', () => put(`/api/admin/teams/${t.id}`, { arrived: false }))}>Undo arrived</button>
                )}
              </div>
            </div>
          ))}
        </div>
      </Panel>

      <div className="mb-4 grid gap-4 lg:grid-cols-3">
        <Panel title="Settings">
          <div className="space-y-3">
            <Toggle checked={d.enabled} onChange={(v) => run('en', () => put('/api/admin/drinks/settings', { enabled: v }), v ? 'Drinks on' : 'Drinks off')} label="Drinks pre-ordering enabled" />
            <Toggle checked={d.locked} onChange={(v) => run('lock', () => put('/api/admin/drinks/settings', { locked: v }), v ? 'Orders locked' : 'Orders open')} label="Lock orders (no more changes)" />
            <TextField label="Intro text" value={intro ?? d.intro} onChange={setIntro} multiline rows={2} />
            {intro !== null && <Button size="sm" onClick={() => run('intro', () => put('/api/admin/drinks/settings', { intro }), 'Saved').then(() => setIntro(null))}>Save intro</Button>}
            <p className="text-xs text-mute">Phones show the menu once their team unlocks the secret destination.</p>
          </div>
        </Panel>
        <Panel title="Totals" className="lg:col-span-2">
          <div className="mb-3 flex flex-wrap gap-2 text-sm">
            <Pill tone="gold">{d.totals.drinks} drinks</Pill>
            <Pill tone="mute">{d.totals.noDrink} no drink</Pill>
            <Pill tone={d.totals.outstanding ? 'warn' : 'ok'}>{d.totals.outstanding} not ordered</Pill>
          </div>
          {d.consolidated.length ? (
            <ul className="columns-2 text-sm">
              {d.consolidated.map((c) => <li key={c.name} className="break-inside-avoid"><b className="tabular">{c.qty}×</b> {c.name}</li>)}
            </ul>
          ) : <div className="text-sm text-mute">No orders yet.</div>}
          <div className="mt-3 flex flex-wrap gap-2">
            {d.statuses.map((s) => (
              <Button key={s.key} size="sm" variant="ghost" onClick={() => ask({ title: `Set every order to “${s.label}”?`, onConfirm: () => run('bulk', () => post('/api/admin/drinks/orders/bulk-status', { status: s.key }), `All → ${s.label}`) })}>All → {s.label}</Button>
            ))}
          </div>
        </Panel>
      </div>

      <Panel title="Orders" className="mb-4">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="text-left text-[11px] uppercase tracking-wider text-mute"><tr><th className="py-2">Name</th><th>Team</th><th>Drink</th><th>Status</th><th /></tr></thead>
            <tbody>
              {d.rows.map((r) => (
                <tr key={r.participantId} className="border-t border-line">
                  <td className="py-2 font-semibold">{r.name}</td>
                  <td className="text-mute">{r.team ?? '—'}</td>
                  <td>{r.order ? <>{r.order.drink}{r.order.category && <span className="text-mute"> · {r.order.category}</span>}</> : <span className="text-mute">—</span>}</td>
                  <td>
                    {r.order ? (
                      <Select className="!w-36 !py-1 text-sm" value={r.order.status} onChange={(v) => run('st', () => put(`/api/admin/drinks/orders/${r.order!.id}`, { status: v }))} options={d.statuses.map((s) => ({ value: s.key, label: s.label }))} />
                    ) : <StatusPill status="PENDING" />}
                  </td>
                  <td className="text-right"><button className="text-xs text-gold underline" onClick={() => setOrderFor(r)}>{r.order ? 'Change' : 'Order for them'}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <MenuEditor d={d} />
      {itemCount === 0 && <div className="mt-3 rounded-2xl border border-warn/30 bg-warn/10 px-4 py-3 text-sm text-warn">The menu is empty. Enter the actual Belasco drinks list here — don’t add placeholder drinks; participants will see exactly what’s listed.</div>}

      {orderFor && (
        <Sheet open onClose={() => setOrderFor(null)} title={`Order for ${orderFor.name}`}>
          <div className="space-y-2">
            {d.categories.map((c) => (
              <div key={c.id}>
                <div className="eyebrow mb-1">{c.name}</div>
                <div className="flex flex-wrap gap-2">
                  {c.items.filter((i) => i.available).map((i) => (
                    <Button key={i.id} size="sm" variant="dark" onClick={() => run('for', () => post(`/api/admin/drinks/orders/for/${orderFor.participantId}`, { drinkItemId: i.id, noDrink: false }), 'Order saved').then(() => setOrderFor(null))}>{i.name}</Button>
                  ))}
                </div>
              </div>
            ))}
            <Button size="sm" variant="outline" className="mt-2" onClick={() => run('for', () => post(`/api/admin/drinks/orders/for/${orderFor.participantId}`, { drinkItemId: null, noDrink: true }), 'Saved').then(() => setOrderFor(null))}>No drink for now</Button>
          </div>
        </Sheet>
      )}
      {node}
    </Page>
  );
}

function MenuEditor({ d }: { d: DrinksData }) {
  const { run } = useAct();
  const { ask, node } = useAsk();
  const [cat, setCat] = useState('');
  const [newItem, setNewItem] = useState<Record<string, { name: string; description: string }>>({});
  const [paste, setPaste] = useState<string | null>(null);
  const [replace, setReplace] = useState(false);
  const hasMenu = d.categories.some((c) => c.items.length);
  return (
    <Panel title="Menu" actions={<Button size="sm" variant="dark" onClick={() => { setPaste(''); setReplace(hasMenu); }}>Paste menu</Button>}>
      <div className="space-y-4">
        {d.categories.map((c) => (
          <div key={c.id} className="rounded-2xl border border-line bg-ink/50 p-3">
            <div className="mb-2 flex items-center gap-2">
              <input className="field !w-auto !py-1.5 font-bold" defaultValue={c.name} onBlur={(e) => e.target.value !== c.name && e.target.value.trim() && run('cn', () => put(`/api/admin/drinks/categories/${c.id}`, { name: e.target.value.trim() }), 'Renamed')} />
              <button className="ml-auto text-xs text-mute underline" onClick={() => ask({ title: `Delete “${c.name}” and its drinks?`, danger: true, onConfirm: () => run('dc', () => del(`/api/admin/drinks/categories/${c.id}`), 'Deleted') })}>Delete category</button>
            </div>
            <ul className="divide-y divide-line">
              {c.items.map((i) => (
                <li key={i.id} className={cx('flex flex-wrap items-center gap-2 py-1.5 text-sm', !i.available && 'opacity-50')}>
                  <span className="font-semibold">{i.name}</span>
                  {i.description && <span className="text-mute">{i.description}</span>}
                  <span className="ml-auto" />
                  <Toggle checked={i.available} onChange={(v) => run('av', () => put(`/api/admin/drinks/items/${i.id}`, { available: v }))} label="Available" />
                  <button className="text-xs text-mute underline" onClick={() => ask({ title: `Remove ${i.name}?`, body: 'Existing orders for it show as “(removed item)”. Prefer switching it to unavailable.', danger: true, onConfirm: () => run('di', () => del(`/api/admin/drinks/items/${i.id}`), 'Removed') })}>Remove</button>
                </li>
              ))}
            </ul>
            <div className="mt-2 flex flex-wrap gap-2">
              <input className="field !w-48 !py-1.5" placeholder="Drink name" value={newItem[c.id]?.name ?? ''} onChange={(e) => setNewItem({ ...newItem, [c.id]: { name: e.target.value, description: newItem[c.id]?.description ?? '' } })} />
              <input className="field !w-64 !py-1.5" placeholder="Description (optional)" value={newItem[c.id]?.description ?? ''} onChange={(e) => setNewItem({ ...newItem, [c.id]: { name: newItem[c.id]?.name ?? '', description: e.target.value } })} />
              <Button size="sm" variant="dark" disabled={!newItem[c.id]?.name?.trim()} onClick={() => run('ai', () => post('/api/admin/drinks/items', { categoryId: c.id, name: newItem[c.id].name.trim(), description: newItem[c.id].description.trim() || null, available: true }), 'Added').then(() => setNewItem({ ...newItem, [c.id]: { name: '', description: '' } }))}>Add</Button>
            </div>
          </div>
        ))}
        <div className="flex gap-2">
          <input className="field !w-64 !py-2" placeholder="New category (e.g. Cocktails)" value={cat} onChange={(e) => setCat(e.target.value)} />
          <Button size="sm" variant="dark" disabled={!cat.trim()} onClick={() => run('ac', () => post('/api/admin/drinks/categories', { name: cat.trim() }), 'Category added').then(() => setCat(''))}>Add category</Button>
        </div>
      </div>
      {paste !== null && (
        <Sheet open onClose={() => setPaste(null)} title="Paste a menu">
          <p className="mb-2 text-sm text-mute">One heading per category, then one drink per line. Anything after “|” is the description.</p>
          <textarea className="field font-mono text-xs" rows={14} value={paste} onChange={(e) => setPaste(e.target.value)} spellCheck={false}
            placeholder={'## Cocktails\nFifth Avenue Vesper | Belvedere, Beefeater, Italicus, Lillet\n\n## Beer\nStone & Wood Pacific Ale'} aria-label="Menu text" />
          <div className="my-3"><Toggle checked={replace} onChange={setReplace} label="Replace the current menu (otherwise adds to it)" /></div>
          <Button className="w-full" disabled={!paste.trim()} onClick={() => run('imp', () => post<{ categories: number; items: number }>('/api/admin/drinks/import', { text: paste, replace }), 'Menu imported').then((r) => r && setPaste(null))}>
            {replace ? 'Replace menu' : 'Add to menu'}
          </Button>
        </Sheet>
      )}
      {node}
    </Panel>
  );
}
