import { useState } from 'react';
import { motion } from 'framer-motion';
import { useQueryClient } from '@tanstack/react-query';
import { stageAtLeast } from '@shared/constants';
import { Avatar, Button, Card, Confirm, Empty, ErrorNote, Loading, Pill, SectionTitle } from '../components/ui';
import { MediaView, celebrate } from '../components/media';
import { post } from '../lib/api';
import { cx } from '../lib/format';
import { useRace, useTeams, type PState } from './data';
import { PageHeader } from './bits';
import { SubmissionForm } from './SubmissionForm';

export function TeamPage({ st }: { st: PState }) {
  const teams = useTeams();
  const race = useRace();
  const qc = useQueryClient();
  const [pick, setPick] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [retake, setRetake] = useState(false);

  if (teams.isLoading) return <Loading />;
  if (!teams.data?.revealed || !st.team) {
    return (
      <div>
        <PageHeader eyebrow="Teams" title="Your team" />
        <div className="px-5"><Empty icon="🎲" title="Teams are a secret… for now" body="Three teams of five, revealed live at WNDRR HQ on the morning." /></div>
      </div>
    );
  }
  const mine = teams.data.teams.find((t) => t.id === st.team!.id)!;
  const others = teams.data.teams.filter((t) => t.id !== st.team!.id);
  const captain = mine.members.find((m) => m.id === mine.captainId);
  const selfie = race.data?.selfie;

  const confirmCaptain = async () => {
    if (!pick) return;
    setBusy(true);
    setErr(null);
    try {
      await post('/api/p/team/captain', { captainId: pick });
      celebrate('small');
      setConfirming(false);
      qc.invalidateQueries({ queryKey: ['p'] });
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader eyebrow="Your team" title={<span style={{ color: mine.color }}>{mine.name}</span>} />
      <div className="space-y-6 px-5">
        {mine.tagline && <div className="serif-accent -mt-2 text-xl text-mute">{mine.tagline}</div>}

        {/* Team photo */}
        {st.team.selfieUrl && !retake ? (
          <motion.div initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} className="relative overflow-hidden rounded-[28px]" style={{ boxShadow: `0 0 0 2px ${mine.color}` }}>
            <MediaView kind="IMAGE" url={st.team.selfieUrl} className="aspect-[4/5] w-full" />
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-4">
              <div className="display text-2xl">TEAM {mine.name}</div>
            </div>
          </motion.div>
        ) : null}

        {/* Captain */}
        <section>
          <SectionTitle eyebrow="Captain" />
          {captain ? (
            <Card className="flex items-center gap-4">
              <Avatar name={captain.name} color={mine.color} />
              <div className="flex-1">
                <div className="text-lg font-bold">{captain.name} {captain.id === st.me.id && <span className="text-gold">(you)</span>}</div>
                <div className="text-sm text-mute">{captain.id === st.me.id ? 'You submit every challenge for the team.' : 'Submits every challenge for the team.'}</div>
              </div>
              <Pill tone="gold">C</Pill>
            </Card>
          ) : (
            <Card className="border-gold/40">
              <div className="font-bold">Choose your captain</div>
              <div className="mb-4 mt-1 text-sm text-mute">One phone runs the race: the captain submits everything. Decide together, then one of you confirms.</div>
              <div className="grid grid-cols-1 gap-2">
                {mine.members.map((m) => (
                  <button key={m.id} onClick={() => setPick(m.id)} className={cx('flex items-center gap-3 rounded-2xl border px-4 py-3 text-left transition', pick === m.id ? 'border-gold bg-gold/10' : 'border-line bg-ink')}>
                    <span className={cx('grid h-5 w-5 place-items-center rounded-full border-2', pick === m.id ? 'border-gold' : 'border-white/30')}>{pick === m.id && <span className="h-2.5 w-2.5 rounded-full bg-gold" />}</span>
                    <span className="font-semibold">{m.name}{m.id === st.me.id ? ' (me)' : ''}</span>
                  </button>
                ))}
              </div>
              <Button className="mt-4 w-full" disabled={!pick} onClick={() => setConfirming(true)}>Confirm captain</Button>
            </Card>
          )}
        </section>

        {/* Team selfie */}
        {captain && selfie && stageAtLeast(st.event.stage, 'TEAM_REVEAL') && (
          <section>
            <SectionTitle eyebrow="Team selfie" />
            {!st.team.hasSelfie || retake ? (
              st.me.isCaptain ? (
                <Card>
                  <div className="font-bold">{selfie.challenge.title}</div>
                  {selfie.challenge.description && <div className="mb-4 mt-1 whitespace-pre-line text-sm text-mute">{selfie.challenge.description}</div>}
                  <SubmissionForm challenge={selfie.challenge} purpose="SELFIE" submitLabel="Use as team photo" onDone={() => setRetake(false)} />
                  {retake && <Button variant="ghost" className="mt-2 w-full" onClick={() => setRetake(false)}>Keep current photo</Button>}
                </Card>
              ) : (
                <Card><div className="text-sm text-mute">{captain.name} is on selfie duty. Get everyone in the frame — this becomes your team photo all day.</div></Card>
              )
            ) : (
              <Card className="flex items-center justify-between gap-3">
                <div className="text-sm"><span className="font-bold text-ok">✓ Done.</span> <span className="text-mute">Not scored — just for glory.</span></div>
                {st.me.isCaptain && <Button size="sm" variant="ghost" onClick={() => setRetake(true)}>Retake</Button>}
              </Card>
            )}
          </section>
        )}

        {/* Members */}
        <section>
          <SectionTitle eyebrow="The crew" />
          <div className="grid grid-cols-1 gap-2">
            {mine.members.map((m) => (
              <div key={m.id} className="flex items-center gap-3 rounded-2xl border border-line bg-ink-2 px-4 py-3">
                <Avatar name={m.name} color={mine.color} size={40} />
                <div className="flex-1 font-semibold">{m.name}{m.id === st.me.id ? <span className="ml-1 text-mute">(you)</span> : ''}</div>
                {m.id === mine.captainId && <Pill tone="gold">Captain</Pill>}
              </div>
            ))}
          </div>
        </section>

        {/* Readiness */}
        <section>
          <SectionTitle eyebrow="Race ready?" />
          <Card className="!p-0">
            {[
              { ok: Boolean(captain), label: 'Captain confirmed' },
              { ok: st.team.hasSelfie, label: 'Team selfie uploaded' },
              { ok: st.team.readyOverride || (Boolean(captain) && st.team.hasSelfie), label: 'Cleared for the race' },
            ].map((r) => (
              <div key={r.label} className="flex items-center justify-between border-b border-line px-5 py-3 last:border-0">
                <span className="text-sm">{r.label}</span>
                <span className={r.ok ? 'text-ok' : 'text-mute'}>{r.ok ? '✓' : '—'}</span>
              </div>
            ))}
          </Card>
        </section>

        {/* Other teams */}
        <section>
          <SectionTitle eyebrow="The competition" />
          <div className="space-y-3">
            {others.map((t) => (
              <Card key={t.id}>
                <div className="flex items-center gap-3">
                  {t.selfieUrl ? <img src={t.selfieUrl} alt="" className="h-12 w-12 rounded-xl object-cover" /> : <div className="h-12 w-12 rounded-xl" style={{ background: `${t.color}33` }} />}
                  <div className="display text-xl" style={{ color: t.color }}>{t.name}</div>
                </div>
                <div className="mt-3 text-sm text-mute">{t.members.map((m) => m.name + (m.id === t.captainId ? ' (C)' : '')).join(' · ')}</div>
              </Card>
            ))}
          </div>
        </section>
      </div>

      <Confirm
        open={confirming}
        title={`Lock in ${mine.members.find((m) => m.id === pick)?.name} as captain?`}
        body="Only Brendan or Lucy can change this afterwards."
        confirmLabel="Lock it in"
        busy={busy}
        onConfirm={confirmCaptain}
        onClose={() => setConfirming(false)}
      >
        <ErrorNote error={err} />
      </Confirm>
    </div>
  );
}
