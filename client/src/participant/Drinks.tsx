import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { useQueryClient } from '@tanstack/react-query';
import { DRINK_ORDER_STATUS_LABELS } from '@shared/constants';
import { Button, Card, Empty, ErrorNote, Loading, Pill } from '../components/ui';
import { celebrate } from '../components/media';
import { post } from '../lib/api';
import { cx } from '../lib/format';
import { useDrinks, type PState } from './data';
import { PageHeader } from './bits';

export function DrinksPage({ st }: { st: PState }) {
  const q = useDrinks();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [choice, setChoice] = useState<string | 'none' | null>(null);
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [justOrdered, setJustOrdered] = useState(false);

  if (q.isLoading) return <Loading />;
  const d = q.data;
  const header = <PageHeader eyebrow={st.team ? `Team ${st.team.name}` : 'Drinks'} title="First drink" />;
  if (!d?.enabled) return <div>{header}<div className="px-5"><Empty title="Drinks pre-ordering isn’t on today" /></div></div>;
  if (!d.available) return <div>{header}<div className="px-5"><Empty icon="🔒" title="Opens with the secret destination" body="Your first drink order opens when the secret destination is revealed. Everyone orders their own, on their own phone." /></div></div>;

  const order = d.order;
  const showMenu = !order || changing;
  const hasItems = d.categories.some((c) => c.items.length);

  const submit = async () => {
    if (!choice) return;
    setBusy(true);
    setErr(null);
    try {
      await post('/api/p/drinks/order', choice === 'none' ? { drinkItemId: null, noDrink: true } : { drinkItemId: choice, noDrink: false });
      setChanging(false);
      setChoice(null);
      setJustOrdered(true);
      if (choice !== 'none') celebrate('small');
      qc.invalidateQueries({ queryKey: ['p'] });
      setTimeout(() => setJustOrdered(false), 2400);
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      {header}
      <div className="space-y-5 px-5">
        {d.intro && <div className="serif-accent text-xl text-mute">{d.intro}</div>}
        <div className="flex gap-3 rounded-2xl border border-gold/50 bg-gold/10 px-4 py-3 text-sm">
          <span className="text-xl leading-none">📱</span>
          <div><span className="font-bold text-gold">One drink each — order on your own phone.</span> This order is just for you, not your team. Make sure everyone on your team orders their own.</div>
        </div>

        <AnimatePresence>
          {justOrdered && (
            <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} className="rounded-[28px] border border-gold/50 bg-gold/10 p-6 text-center">
              <motion.div initial={{ rotate: -12, scale: 0.6 }} animate={{ rotate: 0, scale: 1 }} transition={{ type: 'spring', damping: 10 }} className="text-5xl">🥂</motion.div>
              <div className="display mt-3 text-3xl">Order in.</div>
              <div className="text-sm text-mute">It’ll be waiting at the bar. Make sure your teammates order theirs on their own phones.</div>
            </motion.div>
          )}
        </AnimatePresence>

        {order && !changing && (
          <Card className="border-gold/40">
            <div className="eyebrow">Your order</div>
            <div className="display mt-2 text-3xl">{order.noDrink ? 'No drink for me' : order.drinkName ?? 'Ordered'}</div>
            <div className="mt-3"><Pill tone={order.status === 'READY' ? 'ok' : 'gold'}>{DRINK_ORDER_STATUS_LABELS[order.status] ?? order.status}</Pill></div>
            {!d.locked && order.status === 'RECEIVED' && <Button variant="ghost" className="mt-4 w-full" onClick={() => { setChanging(true); setChoice(order.noDrink ? 'none' : order.drinkItemId); }}>Change order</Button>}
            {d.locked && <div className="mt-3 text-sm text-mute">Orders are locked — ask at the bar for changes.</div>}
          </Card>
        )}

        {order && !changing && (
          <Button size="lg" className="w-full" onClick={() => navigate('/schedule')}>See the schedule →</Button>
        )}

        {showMenu && (d.locked ? (
          <Empty title="Orders are locked" body="Ask at the bar when you arrive." />
        ) : !hasItems ? (
          <Empty title="Menu coming soon" body="The drinks list hasn’t been published yet. Check back in a minute." />
        ) : (
          <>
            {d.categories.map((c) => (
              <section key={c.id}>
                <div className="eyebrow mb-2">{c.name}</div>
                <div className="space-y-2">
                  {c.items.map((i) => (
                    <button key={i.id} onClick={() => setChoice(i.id)} className={cx('flex w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left transition', choice === i.id ? 'border-gold bg-gold/10' : 'border-line bg-ink-2')}>
                      <span className={cx('grid h-5 w-5 shrink-0 place-items-center rounded-full border-2', choice === i.id ? 'border-gold' : 'border-white/30')}>{choice === i.id && <span className="h-2.5 w-2.5 rounded-full bg-gold" />}</span>
                      <span>
                        <span className="block font-semibold">{i.name}</span>
                        {i.description && <span className="block text-xs text-mute">{i.description}</span>}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            ))}
            <button onClick={() => setChoice('none')} className={cx('w-full rounded-2xl border px-4 py-3 text-left text-sm font-semibold', choice === 'none' ? 'border-gold bg-gold/10' : 'border-line')}>No drink for me, thanks</button>
            <ErrorNote error={err} />
            <div className="flex gap-2">
              {changing && <Button variant="ghost" className="flex-1" onClick={() => { setChanging(false); setChoice(null); }}>Cancel</Button>}
              <Button size="lg" className="flex-1" disabled={!choice} loading={busy} onClick={submit}>{order ? 'Update order' : 'Place order'}</Button>
            </div>
          </>
        ))}
      </div>
    </div>
  );
}
