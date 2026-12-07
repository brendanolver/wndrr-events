// Remote control for the presentation screen (/present): screen, slide, highlights.
import { useEffect } from 'react';
import { put } from '../lib/api';
import { cx } from '../lib/format';
import { Button, ErrorNote, Loading, Pill } from '../components/ui';
import { Page, Panel, Toggle, useAct, useAdmin, useAsk } from './common';
import type { PresentationData, Slide } from '../present/slides';

export function slideLabel(s: Slide): string {
  const team = (s.team as { name?: string } | undefined)?.name;
  const ch = (s.challenge as { title?: string } | undefined)?.title;
  switch (s.type) {
    case 'intro': return 'Intro';
    case 'team': return `Team · ${team}`;
    case 'challenge-title': return `Challenge · ${s.title as string}`;
    case 'submission': return `${ch} · ${team}`;
    case 'missing': return `${ch} · ${team} (no submission)`;
    case 'section': return s.title as string;
    case 'results-intro': return 'Results intro';
    case 'place': return `${ordinal(s.rank as number)} place · ${team}`;
    case 'leaderboard': return 'Final leaderboard';
    case 'locked': return 'Results not locked yet';
    case 'prize': return 'Prize';
    default: return s.type;
  }
}
export const ordinal = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;

export default function PresentRemote() {
  const q = useAdmin<PresentationData>('/presentation', ['presentation', 'leaderboard', 'submissions']);
  const { run } = useAct();
  const { ask, node } = useAsk();
  const d = q.data;
  const slide = Math.min(d?.state.slide ?? 0, Math.max(0, (d?.slides.length ?? 1) - 1));
  const go = (n: number) => d && run('go', () => put('/api/admin/presentation', { screen: 'lunch', slide: Math.max(0, Math.min(d.slides.length - 1, n)) }));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input,textarea,select')) return;
      if (e.key === 'ArrowRight') go(slide + 1);
      if (e.key === 'ArrowLeft') go(slide - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (q.isLoading) return <Loading />;
  if (!d) return <Page title="Presentation"><ErrorNote error={q.error} /></Page>;
  const screen = d.state.screen ?? 'home';
  const cur = d.slides[slide];
  const resultsAhead = cur && ['place', 'leaderboard'].includes(cur.type);

  return (
    <Page eyebrow="Projector" title="Presentation remote" actions={<a href="/present" target="_blank" rel="noreferrer"><Button size="sm">Open screen ↗</Button></a>}>
      <p className="mb-4 max-w-3xl text-sm text-mute">Open the presentation screen on the laptop connected to the TV (signed in as an admin) and press F for full screen. Drive it from here on your phone, or with ← → on either device.</p>
      <div className="grid gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
        <div className="space-y-4">
          <Panel title="Screen">
            <div className="grid grid-cols-3 gap-2">
              {(['home', 'reveal', 'lunch'] as const).map((s) => (
                <button key={s} onClick={() => run('scr', () => put('/api/admin/presentation', { screen: s, ...(s === 'reveal' ? { revealNonce: Date.now() } : {}) }))}
                  className={cx('rounded-2xl border px-3 py-3 text-sm font-bold capitalize', screen === s ? 'border-gold bg-gold/15 text-gold' : 'border-line bg-ink/60')}>
                  {s === 'home' ? 'Home' : s === 'reveal' ? 'Team reveal' : 'Lunch slides'}
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-mute">Home shows the countdown, race clock and progress (no points). Choosing “Team reveal” replays the animation — it only shows teams once they’ve been revealed.</p>
          </Panel>
          <Panel title="Slides">
            <Toggle checked={Boolean(d.state.highlightsOnly)} onChange={(v) => run('hl', () => put('/api/admin/presentation', { highlightsOnly: v, slide: 0 }))} label="Bonus: highlights only" />
            <div className="mt-3 flex gap-2">
              <Button variant="dark" className="flex-1" onClick={() => go(slide - 1)} disabled={slide <= 0}>← Prev</Button>
              <Button className="flex-1" onClick={() => {
                const next = d.slides[slide + 1];
                if (next && ['place', 'leaderboard'].includes(next.type) && !d.resultsRevealed && next.type === 'place' && (next.rank as number) === 1) {
                  ask({ title: 'Show the WINNER on screen?', body: 'Phones don’t show results until you press “Reveal results” on the Leaderboard. Do both together.', confirmLabel: 'Show winner', onConfirm: () => go(slide + 1) });
                } else go(slide + 1);
              }} disabled={slide >= d.slides.length - 1}>Next →</Button>
            </div>
            <div className="mt-2 text-center text-xs text-mute tabular">{slide + 1} / {d.slides.length}{screen !== 'lunch' && ' · not showing (screen is ' + screen + ')'}</div>
            {resultsAhead && !d.resultsRevealed && <div className="mt-2 rounded-xl bg-warn/10 px-3 py-2 text-xs text-warn">Results are on screen but not yet revealed on phones.</div>}
            {!d.resultsLocked && <div className="mt-2 text-xs text-mute">Lock results on the Leaderboard to load the reveal slides.</div>}
          </Panel>
        </div>
        <Panel title="All slides">
          <ol className="max-h-[70dvh] space-y-1 overflow-y-auto">
            {d.slides.map((s, i) => (
              <li key={i}>
                <button onClick={() => go(i)} className={cx('flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm', i === slide ? 'bg-gold/15 text-gold' : 'hover:bg-white/5')}>
                  <span className="w-7 text-right text-xs tabular text-mute">{i + 1}</span>
                  <span className="flex-1 truncate">{slideLabel(s)}</span>
                  {s.type === 'submission' && <Pill tone="mute">{String(s.layout)}</Pill>}
                </button>
              </li>
            ))}
          </ol>
        </Panel>
      </div>
      {node}
    </Page>
  );
}
