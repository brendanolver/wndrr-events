// Lunch presentation slide renderers (1920×1080 canvas). Data comes from server/presentation.ts.
import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import type { PresentationState } from '../../../shared/types';
import { fmtPoints } from '../lib/format';
import { MediaView, celebrate } from '../components/media';

export type Slide = { index: number; type: string } & Record<string, unknown>;
export interface PresentationData { state: PresentationState; slides: Slide[]; stage: string; resultsLocked: boolean; resultsRevealed: boolean; eventId: string }

interface TeamInfo { id: string; name: string; color: string; selfieUrl: string | null; tagline?: string | null; members?: string[] }
interface MediaItem { slotKey: string; kind: string; url: string | null; downloadUrl?: string | null }

const ordinal = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'ST' : n % 10 === 2 && n % 100 !== 12 ? 'ND' : n % 10 === 3 && n % 100 !== 13 ? 'RD' : 'TH'}`;
const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const fade = { initial: { opacity: 0, y: 30 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.6, ease: [0.2, 0.7, 0.2, 1] as const } };

function TeamChip({ team, big }: { team: TeamInfo; big?: boolean }) {
  return (
    <div className="flex items-center gap-4">
      {team.selfieUrl ? (
        <img src={team.selfieUrl} alt="" className={big ? 'h-24 w-24 rounded-3xl object-cover' : 'h-14 w-14 rounded-2xl object-cover'} style={{ boxShadow: `0 0 0 3px ${team.color}` }} />
      ) : (
        <div className={big ? 'h-24 w-24 rounded-3xl' : 'h-14 w-14 rounded-2xl'} style={{ background: team.color }} />
      )}
      <div className={big ? 'display text-7xl' : 'display text-4xl'} style={{ color: team.color }}>{team.name}</div>
    </div>
  );
}

function Header({ team, challenge }: { team: TeamInfo; challenge?: { code?: string; title?: string } }) {
  return (
    <div className="absolute inset-x-0 top-0 z-10 flex items-center justify-between px-16 pt-12">
      <TeamChip team={team} />
      {challenge && <div className="text-right"><div className="eyebrow !text-lg">{challenge.code}</div><div className="display text-4xl">{challenge.title}</div></div>}
    </div>
  );
}

function Pane({ m, label, autoPlay }: { m: MediaItem | undefined; label?: string; autoPlay?: boolean }) {
  return (
    <div className="relative flex h-full min-h-0 flex-col">
      {label && <div className="mb-4 text-center text-2xl font-black tracking-[0.3em] text-gold">{label}</div>}
      <div className="relative min-h-0 flex-1 overflow-hidden rounded-[32px] bg-black/60">
        {m ? <MediaView kind={m.kind} url={m.url} downloadUrl={m.downloadUrl} fit="contain" className="h-full w-full" autoPlay={autoPlay} /> : <div className="grid h-full place-items-center text-3xl text-mute">Missing</div>}
      </div>
    </div>
  );
}

function SubmissionSlide({ s }: { s: Slide }) {
  const team = s.team as TeamInfo;
  const challenge = s.challenge as { code: string; title: string; kind: string };
  const media = (s.media as (MediaItem | undefined)[]) ?? [];
  const layout = s.layout as string;
  const questions = s.questions as string[] | undefined;
  const questionNumber = s.questionNumber as number | undefined;
  const link = s.link as string | null | undefined;
  const explanation = s.explanation as string | null | undefined;

  if (layout === 'compare') {
    const labels = (s.compareLabels as string[]) ?? ['THE ORIGINAL', 'THE RECREATION'];
    return (
      <div className="absolute inset-0">
        <Header team={team} challenge={challenge} />
        <div className="absolute inset-x-16 bottom-14 top-44 grid grid-cols-2 gap-10">
          <motion.div {...fade} className="min-h-0"><Pane m={media[0]} label={labels[0]} /></motion.div>
          <motion.div {...fade} transition={{ ...fade.transition, delay: reduced() ? 0 : 0.8 }} className="min-h-0"><Pane m={media[1]} label={labels[1]} /></motion.div>
        </div>
      </div>
    );
  }
  if (layout === 'street') {
    const street = s.street as { cleanedName: string; matched: string[] };
    const name = String(s.streetName ?? '');
    const counts: Record<string, number> = {};
    for (const l of street.matched) counts[l] = (counts[l] ?? 0) + 1;
    const letters = ['W', 'N', 'D', 'R', 'R'];
    const seen: Record<string, number> = {};
    return (
      <div className="absolute inset-0">
        <Header team={team} challenge={challenge} />
        <div className="absolute inset-x-16 bottom-14 top-44 grid grid-cols-[1.1fr_1fr] gap-12">
          <div className="min-h-0"><Pane m={media[0]} /></div>
          <div className="flex flex-col justify-center">
            <div className="eyebrow !text-xl">The street</div>
            <div className="display mt-4 text-8xl leading-[0.9]">{name || '—'}</div>
            <div className="mt-14 flex gap-5">
              {letters.map((l, i) => {
                seen[l] = (seen[l] ?? 0) + 1;
                const hit = (counts[l] ?? 0) >= seen[l];
                return (
                  <motion.div key={i} initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: reduced() ? 0 : 0.6 + i * 0.25 }}
                    className="grid h-32 w-28 place-items-center rounded-3xl text-7xl font-black" style={{ background: hit ? '#D4B98B' : 'rgba(255,255,255,.08)', color: hit ? '#0B0B0B' : 'rgba(255,255,255,.3)' }}>
                    {l}
                  </motion.div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    );
  }
  const visual = media.filter(Boolean) as MediaItem[];
  const side = questions?.length || explanation || link;
  return (
    <div className="absolute inset-0">
      <Header team={team} challenge={challenge} />
      <div className={`absolute inset-x-16 bottom-14 top-44 grid gap-10 ${side ? 'grid-cols-[1.6fr_1fr]' : 'grid-cols-1'}`}>
        <div className={`grid min-h-0 gap-6 ${visual.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {visual.length ? visual.slice(0, 4).map((m, i) => <motion.div key={i} {...fade} transition={{ ...fade.transition, delay: reduced() ? 0 : i * 0.3 }} className="min-h-0"><Pane m={m} autoPlay={layout === 'video'} /></motion.div>) : (
            <div className="grid place-items-center rounded-[32px] bg-white/5 text-3xl text-mute">{link ? 'Posted on Instagram' : 'No media'}</div>
          )}
        </div>
        {side && (
          <div className="flex min-h-0 flex-col justify-center gap-8">
            {questions && questions.length > 0 && (
              <div>
                {questionNumber ? (
                  <>
                    <div className="eyebrow !text-xl">Question {questionNumber}</div>
                    <div className="serif-accent mt-4 text-5xl leading-tight">{questions[0]}</div>
                  </>
                ) : (
                  <>
                    <div className="eyebrow !text-xl">The questions</div>
                    <ol className="mt-4 space-y-4 text-3xl font-semibold leading-snug">
                      {questions.map((q, i) => <li key={i} className="flex gap-4"><span className="text-gold tabular">{i + 1}</span><span>{q}</span></li>)}
                    </ol>
                  </>
                )}
              </div>
            )}
            {explanation && <div className="serif-accent text-5xl leading-tight">“{explanation}”</div>}
            {link && <div><div className="eyebrow !text-lg">On Instagram</div><div className="mt-2 break-all text-2xl text-gold">{link.replace(/^https?:\/\/(www\.)?/, '')}</div></div>}
          </div>
        )}
      </div>
    </div>
  );
}

function PlaceSlide({ s }: { s: Slide }) {
  const team = s.team as TeamInfo;
  const totals = s.totals as { main: number; bonus: number; total: number };
  const winner = Boolean(s.winner);
  const [shown, setShown] = useState(reduced());
  useEffect(() => {
    if (reduced()) return;
    const t = setTimeout(() => setShown(true), winner ? 3200 : 1800);
    return () => clearTimeout(t);
  }, [winner]);
  useEffect(() => {
    if (shown && winner) celebrate('big');
  }, [shown, winner]);
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
      <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="eyebrow !text-3xl !tracking-[0.5em]">
        {winner ? 'AND THE WNDRR CUP GOES TO' : `${ordinal(s.rank as number)} PLACE`}
      </motion.div>
      <AnimatePresence>
        {shown ? (
          <motion.div key="t" initial={{ opacity: 0, y: 60, scale: 0.92 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: 'spring', damping: 18, stiffness: 120 }} className="mt-10 flex flex-col items-center">
            {team.selfieUrl && <img src={team.selfieUrl} alt="" className={winner ? 'mb-10 h-[420px] rounded-[40px] object-cover' : 'mb-8 h-[320px] rounded-[36px] object-cover'} style={{ boxShadow: `0 0 0 6px ${team.color}` }} />}
            <div className={winner ? 'display text-[220px]' : 'display text-[160px]'} style={{ color: team.color }}>{team.name}</div>
            {team.members && <div className="mt-6 text-3xl text-mute">{team.members.join(' · ')}</div>}
            <div className="mt-8 flex gap-10 text-2xl text-mute tabular">
              <span>Main <b className="text-fg">{fmtPoints(totals.main)}</b></span>
              <span>Bonus <b className="text-fg">{fmtPoints(totals.bonus)}</b></span>
              <span>Total <b className="text-gold">{fmtPoints(totals.total)}</b></span>
            </div>
          </motion.div>
        ) : (
          <motion.div key="d" className="mt-16 flex gap-6" exit={{ opacity: 0 }}>
            {[0, 1, 2].map((i) => <motion.span key={i} className="h-6 w-6 rounded-full bg-gold" animate={{ opacity: [0.2, 1, 0.2] }} transition={{ repeat: Infinity, duration: 1.2, delay: i * 0.2 }} />)}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function SlideView({ slide, logoUrl, trophyFallback }: { slide: Slide; logoUrl: string; trophyFallback?: string | null }) {
  const s = slide;
  switch (s.type) {
    case 'intro':
      return (
        <div className="absolute inset-0 flex flex-col justify-center px-32">
          <img src={logoUrl} alt="WNDRR" className="mb-16 h-16 w-auto self-start" />
          {((s.headlineLines as string[]) ?? []).map((l, i) => <motion.div key={i} {...fade} transition={{ ...fade.transition, delay: i * 0.2 }} className="display text-[230px]">{l}</motion.div>)}
          <motion.div {...fade} transition={{ ...fade.transition, delay: 0.6 }} className="mt-10 text-4xl font-bold tracking-[0.2em] text-gold">{s.dateLine as string}</motion.div>
          <motion.div {...fade} transition={{ ...fade.transition, delay: 0.8 }} className="serif-accent mt-6 text-6xl text-mute">{s.tagline as string}</motion.div>
        </div>
      );
    case 'team': {
      const t = s.team as TeamInfo;
      return (
        <div className="absolute inset-0 grid grid-cols-2 items-center gap-20 px-28">
          <motion.div {...fade} className="aspect-[4/5] max-h-[860px] overflow-hidden rounded-[48px]" style={{ boxShadow: `0 0 0 6px ${t.color}` }}>
            {t.selfieUrl ? <img src={t.selfieUrl} alt="" className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center text-4xl text-mute" style={{ background: `${t.color}22` }}>No selfie</div>}
          </motion.div>
          <div>
            <div className="eyebrow !text-2xl">Team</div>
            <motion.div {...fade} className="display mt-4 text-[200px]" style={{ color: t.color }}>{t.name}</motion.div>
            {t.tagline && <div className="serif-accent mt-6 text-5xl">{t.tagline}</div>}
            <ul className="mt-12 space-y-3 text-5xl font-bold">{(t.members ?? []).map((m, i) => <motion.li key={m} initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: reduced() ? 0 : 0.3 + i * 0.12 }}>{m}</motion.li>)}</ul>
          </div>
        </div>
      );
    }
    case 'challenge-title':
      return (
        <div className="absolute inset-0 flex flex-col justify-center px-32">
          <motion.div {...fade} className="eyebrow !text-3xl !text-gold">{s.code as string}</motion.div>
          <motion.div {...fade} transition={{ ...fade.transition, delay: 0.15 }} className="display mt-6 text-[210px]">{s.title as string}</motion.div>
          {s.tagline ? <motion.div {...fade} transition={{ ...fade.transition, delay: 0.3 }} className="serif-accent mt-8 text-6xl text-mute">{s.tagline as string}</motion.div> : null}
          {s.description ? <div className="mt-8 max-w-[1300px] text-3xl text-mute">{s.description as string}</div> : null}
        </div>
      );
    case 'submission':
      return <SubmissionSlide s={s} />;
    case 'missing': {
      const t = s.team as TeamInfo;
      return (
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <TeamChip team={t} big />
          <div className="mt-10 text-4xl text-mute">{(s.challenge as { title: string }).title}</div>
          <div className="display mt-6 text-8xl text-white/30">No submission</div>
        </div>
      );
    }
    case 'section':
      return (
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <motion.div {...fade} className="display text-[180px]">{s.title as string}</motion.div>
          {s.subtitle ? <div className="serif-accent mt-6 text-6xl text-gold">{s.subtitle as string}</div> : null}
        </div>
      );
    case 'results-intro':
      return (
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <motion.div {...fade} className="eyebrow !text-3xl !tracking-[0.5em]">The moment of truth</motion.div>
          <motion.div {...fade} transition={{ ...fade.transition, delay: 0.3 }} className="display mt-8 text-[240px]">The results.</motion.div>
          <motion.div {...fade} transition={{ ...fade.transition, delay: 0.6 }} className="serif-accent mt-6 text-6xl text-gold">One crew. Three teams. One champion.</motion.div>
        </div>
      );
    case 'place':
      return <PlaceSlide key={s.index} s={s} />;
    case 'leaderboard': {
      const rows = s.rows as { rank: number; team: string; color: string; selfieUrl: string | null; main: number; bonus: number; total: number }[];
      return (
        <div className="absolute inset-0 flex flex-col justify-center px-40">
          <div className="display mb-14 text-9xl">Final standings</div>
          <div className="space-y-6">
            {rows.map((r, i) => (
              <motion.div key={r.team} initial={{ opacity: 0, x: -40 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: reduced() ? 0 : i * 0.25 }} className="flex items-center gap-10 rounded-[36px] bg-white/5 px-10 py-7">
                <div className="w-24 text-8xl font-black tabular text-gold">{r.rank}</div>
                {r.selfieUrl ? <img src={r.selfieUrl} alt="" className="h-28 w-28 rounded-3xl object-cover" /> : <div className="h-28 w-28 rounded-3xl" style={{ background: r.color }} />}
                <div className="display flex-1 text-8xl" style={{ color: r.color }}>{r.team}</div>
                <div className="text-right text-2xl text-mute tabular">Main {fmtPoints(r.main)} · Bonus {fmtPoints(r.bonus)}</div>
                <div className="w-48 text-right text-8xl font-black tabular">{fmtPoints(r.total)}</div>
              </motion.div>
            ))}
          </div>
        </div>
      );
    }
    case 'locked':
      return (
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <div className="display text-8xl text-white/40">Results loading…</div>
          <div className="mt-6 text-2xl text-mute">{s.message as string}</div>
        </div>
      );
    case 'prize': {
      const p = s.prize as { title: string; lines: string[]; footnote?: string };
      const trophy = (s.trophyUrl as string | null) ?? trophyFallback;
      return (
        <div className={`absolute inset-0 grid items-center gap-20 px-32 ${trophy ? 'grid-cols-[1fr_1.2fr]' : 'grid-cols-1'}`}>
          {trophy && <motion.img {...fade} src={trophy} alt="The WNDRR Cup" className="max-h-[860px] justify-self-center rounded-[40px] object-contain" />}
          <div>
            <div className="eyebrow !text-2xl !text-gold">The prize</div>
            <div className="display mt-6 text-[170px]">{p.title}</div>
            <div className="mt-10 space-y-3">{p.lines.map((l, i) => <motion.div key={i} {...fade} transition={{ ...fade.transition, delay: 0.3 + i * 0.2 }} className="text-5xl font-black">{l}</motion.div>)}</div>
            {p.footnote && <div className="mt-10 max-w-[900px] text-2xl text-mute">{p.footnote}</div>}
          </div>
        </div>
      );
    }
    default:
      return <div className="absolute inset-0 grid place-items-center text-4xl text-mute">{s.type}</div>;
  }
}
