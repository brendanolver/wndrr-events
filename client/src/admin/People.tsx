// Teams & participants: names, captains, readiness override, invite links, revoke/regenerate.
import { useState } from 'react';
import { del, post, put } from '../lib/api';
import { fmtAgo, cx } from '../lib/format';
import { Avatar, Button, ErrorNote, Loading, Pill, Sheet } from '../components/ui';
import { copyText, Page, Panel, Select, TextField, Toggle, useAct, useAdmin, useAsk } from './common';

interface TeamRow { id: string; name: string; color: string; tagline: string | null; captainId: string | null; readyOverride: boolean; selfieUrl: string | null; eta: string | null }
interface Person {
  id: string; name: string; teamId: string | null; active: boolean; online: boolean; lastSeenAt: string | null; devices: number;
  invite: { createdAt: string; lastUsedAt: string | null; useCount: number; url: string | null } | null;
}
export interface TeamsData { teams: TeamRow[]; participants: Person[]; access?: { nameLogin: boolean; code: string; joinUrl: string } }

export default function People() {
  const q = useAdmin<TeamsData>('/teams', ['teams', 'presence', 'team']);
  const { run } = useAct();
  const { ask, node } = useAsk();
  const [editTeam, setEditTeam] = useState<TeamRow | null>(null);
  const [editPerson, setEditPerson] = useState<Person | null>(null);
  const [newName, setNewName] = useState('');
  const [newTeam, setNewTeam] = useState('');

  if (q.isLoading) return <Loading />;
  if (!q.data) return <Page title="Teams & people"><ErrorNote error={q.error} /></Page>;
  const { teams, participants } = q.data;
  const teamOpts = [{ value: '', label: 'No team' }, ...teams.map((t) => ({ value: t.id, label: t.name }))];
  const groups = [...teams.map((t) => ({ team: t as TeamRow | null, people: participants.filter((p) => p.teamId === t.id) })), { team: null, people: participants.filter((p) => !p.teamId) }];

  const allLinks = () =>
    participants.filter((p) => p.active && p.invite?.url).map((p) => `${p.name}: ${p.invite!.url}`).join('\n');

  const regenerate = (p: Person) =>
    ask({
      title: `New invite link for ${p.name}?`,
      body: 'Their old link stops working. Phones already signed in stay signed in.',
      confirmLabel: 'Generate',
      onConfirm: () => run('regen', async () => {
        const r = await post<{ url: string }>(`/api/admin/participants/${p.id}/invite`);
        await copyText(r.url, 'New link copied');
      }),
    });
  const release = (p: Person) =>
    ask({
      title: `Release ${p.name}’s name?`,
      body: `Signs ${p.name} out on ${p.devices === 1 ? 'their phone' : `all ${p.devices} phones`} so they can sign in again with the event code (e.g. new phone, or someone tapped the wrong name). Nothing they submitted is lost.`,
      confirmLabel: 'Release',
      onConfirm: () => run('release', () => post(`/api/admin/participants/${p.id}/release`), `${p.name} released`),
    });
  const revoke = (p: Person) =>
    ask({
      title: `Revoke ${p.name}’s access?`,
      body: 'Their invite link stops working and their phone is signed out. Generate a new link to let them back in.',
      danger: true,
      confirmLabel: 'Revoke & sign out',
      onConfirm: () => run('revoke', () => post(`/api/admin/participants/${p.id}/revoke`, { signOut: true }), 'Access revoked'),
    });

  return (
    <Page
      eyebrow="People"
      title="Teams & invites"
      actions={<Button variant="dark" size="sm" onClick={() => copyText(allLinks(), 'All invite links copied')}>Copy all invite links</Button>}
    >
      {q.data.access && <AccessPanel access={q.data.access} />}
      <p className="mb-4 max-w-3xl text-sm text-mute">
        People sign in with the event code and their name — the first phone to claim a name keeps it. Use <b>Release</b> if someone changes phone or taps the wrong name.
        Personal links still work as a backup: anyone with a link can act as that person, so send links privately.
      </p>
      <div className="grid gap-4 xl:grid-cols-2">
        {groups.map(({ team, people }) => (
          (team || people.length > 0) && (
            <Panel
              key={team?.id ?? 'none'}
              title={
                <span className="flex items-center gap-2">
                  {team && <span className="h-3 w-3 rounded-full" style={{ background: team.color }} />}
                  {team ? team.name : 'Not on a team'}
                  <span className="text-mute">({people.length})</span>
                </span>
              }
              actions={team && <Button size="sm" variant="ghost" onClick={() => setEditTeam(team)}>Edit team</Button>}
            >
              {team && (
                <div className="mb-3 flex flex-wrap items-center gap-3 text-sm">
                  <Avatar url={team.selfieUrl} color={team.color} name={team.name} size={40} />
                  <div className="min-w-[160px] flex-1">
                    <div className="eyebrow">Captain</div>
                    <Select
                      value={team.captainId ?? ''}
                      onChange={(v) => ask({ title: v ? `Make ${people.find((p) => p.id === v)?.name} captain of ${team.name}?` : `Clear ${team.name}’s captain?`, body: 'Only the captain can submit challenges for the team.', onConfirm: () => run('capt', () => put(`/api/admin/teams/${team.id}`, { captainId: v || null }), 'Captain updated') })}
                      options={[{ value: '', label: '— none —' }, ...people.filter((p) => p.active).map((p) => ({ value: p.id, label: p.name }))]}
                    />
                  </div>
                  <Toggle checked={team.readyOverride} onChange={(v) => run('ready', () => put(`/api/admin/teams/${team.id}`, { readyOverride: v }), v ? 'Marked ready' : 'Override removed')} label="Ready override" />
                </div>
              )}
              <ul className="divide-y divide-line">
                {people.map((p) => (
                  <li key={p.id} className={cx('flex flex-wrap items-center gap-2 py-2', !p.active && 'opacity-50')}>
                    <span className={cx('h-2 w-2 rounded-full', p.online ? 'bg-ok' : 'bg-white/20')} title={p.online ? 'Online now' : 'Offline'} />
                    <button className="min-w-[90px] text-left font-semibold hover:text-gold" onClick={() => setEditPerson(p)}>{p.name}</button>
                    {team?.captainId === p.id && <Pill tone="gold">Captain</Pill>}
                    {!p.active && <Pill tone="mute">Inactive</Pill>}
                    <span className="text-xs text-mute">
                      {p.online ? 'online' : p.lastSeenAt ? `seen ${fmtAgo(p.lastSeenAt)}` : 'not signed in'}
                      {p.devices > 1 && ` · ${p.devices} phones`}
                    </span>
                    <div className="ml-auto flex flex-wrap gap-1">
                      {p.devices > 0 && <Button size="sm" variant="ghost" onClick={() => release(p)}>Release</Button>}
                      {p.invite?.url ? (
                        <Button size="sm" variant="ghost" onClick={() => copyText(p.invite!.url!, `${p.name}’s link copied`)}>Copy link</Button>
                      ) : (
                        <Pill tone="bad">No active link</Pill>
                      )}
                      <Button size="sm" variant="ghost" onClick={() => regenerate(p)}>New link</Button>
                      {p.invite && <Button size="sm" variant="ghost" onClick={() => revoke(p)}>Revoke</Button>}
                    </div>
                  </li>
                ))}
                {people.length === 0 && <li className="py-2 text-sm text-mute">No one yet.</li>}
              </ul>
            </Panel>
          )
        ))}
      </div>

      <Panel title="Add a participant" className="mt-4">
        <div className="flex flex-wrap items-end gap-2">
          <TextField label="Name" value={newName} onChange={setNewName} className="min-w-[200px] flex-1" />
          <div className="min-w-[160px]"><div className="eyebrow mb-1">Team</div><Select value={newTeam} onChange={setNewTeam} options={teamOpts} /></div>
          <Button disabled={!newName.trim()} onClick={() => run('add', () => post('/api/admin/participants', { name: newName.trim(), teamId: newTeam || null }), `${newName} added`).then(() => setNewName(''))}>Add</Button>
        </div>
        <p className="mt-2 text-xs text-mute">An invite link is created automatically. Moving someone after the reveal is logged in the audit trail.</p>
      </Panel>

      {editTeam && <TeamSheet team={editTeam} onClose={() => setEditTeam(null)} />}
      {editPerson && (
        <PersonSheet
          person={editPerson}
          teamOpts={teamOpts}
          onClose={() => setEditPerson(null)}
          onDelete={() => ask({ title: `Delete ${editPerson.name}?`, body: 'Only possible if they have no submissions. Deactivating is safer.', danger: true, confirmLabel: 'Delete', onConfirm: () => run('del', () => del(`/api/admin/participants/${editPerson.id}`), 'Deleted').then(() => setEditPerson(null)) })}
        />
      )}
      {node}
    </Page>
  );
}

function TeamSheet({ team, onClose }: { team: TeamRow; onClose: () => void }) {
  const { run, busy } = useAct();
  const [name, setName] = useState(team.name);
  const [color, setColor] = useState(team.color);
  const [tagline, setTagline] = useState(team.tagline ?? '');
  return (
    <Sheet open onClose={onClose} title={`Edit ${team.name}`}>
      <div className="space-y-3">
        <TextField label="Team name" value={name} onChange={setName} />
        <label className="block">
          <div className="eyebrow mb-1">Colour</div>
          <div className="flex gap-2">
            <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-12 w-16 rounded-xl border border-line bg-ink-2" />
            <input className="field" value={color} onChange={(e) => setColor(e.target.value)} />
          </div>
        </label>
        <TextField label="Tagline" value={tagline} onChange={setTagline} />
        <Button className="w-full" loading={busy === 'save'} onClick={() => run('save', () => put(`/api/admin/teams/${team.id}`, { name, color, tagline: tagline || null }), 'Team saved').then((r) => r && onClose())}>Save</Button>
      </div>
    </Sheet>
  );
}

function PersonSheet({ person, teamOpts, onClose, onDelete }: { person: Person; teamOpts: { value: string; label: string }[]; onClose: () => void; onDelete: () => void }) {
  const { run, busy } = useAct();
  const [name, setName] = useState(person.name);
  const [teamId, setTeamId] = useState(person.teamId ?? '');
  const [active, setActive] = useState(person.active);
  return (
    <Sheet open onClose={onClose} title={`Edit ${person.name}`}>
      <div className="space-y-3">
        <TextField label="Name (as shown everywhere)" value={name} onChange={setName} />
        <div><div className="eyebrow mb-1">Team</div><Select value={teamId} onChange={setTeamId} options={teamOpts} /></div>
        <Toggle checked={active} onChange={setActive} label="Active (inactive people are hidden and can’t sign in)" />
        {person.invite?.url && (
          <div className="rounded-2xl border border-line bg-ink p-3">
            <div className="eyebrow mb-1">Invite link</div>
            <div className="break-all font-mono text-xs text-mute">{person.invite.url}</div>
            <div className="mt-2 flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => copyText(person.invite!.url!, 'Link copied')}>Copy</Button>
              <span className="self-center text-xs text-mute">Opened {person.invite.useCount}× {person.invite.lastUsedAt ? `· last ${fmtAgo(person.invite.lastUsedAt)}` : ''}</span>
            </div>
          </div>
        )}
        <Button className="w-full" loading={busy === 'save'} onClick={() => run('save', () => put(`/api/admin/participants/${person.id}`, { name, teamId: teamId || null, active }), 'Saved').then((r) => r && onClose())}>Save</Button>
        <Button className="w-full" variant="outline" onClick={onDelete}>Delete participant…</Button>
      </div>
    </Sheet>
  );
}

function AccessPanel({ access }: { access: { nameLogin: boolean; code: string; joinUrl: string } }) {
  const { run } = useAct();
  const [code, setCode] = useState(access.code);
  const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const withCode = `${access.joinUrl}${access.joinUrl.includes('?') ? '&' : '?'}code=${encodeURIComponent(access.code)}`;
  return (
    <Panel title="Sign-in with event code" className="mb-4">
      <div className="flex flex-wrap items-end gap-3">
        <Toggle checked={access.nameLogin} onChange={(v) => run('acc', () => put('/api/admin/settings', { access: { nameLogin: v } }), v ? 'Code sign-in on' : 'Code sign-in off')} label="Allow sign-in with code + name" />
        <TextField label="Event code" value={code} onChange={setCode} className="w-40" />
        <Button size="sm" disabled={!clean || clean === access.code} onClick={() => run('code', () => put('/api/admin/settings', { access: { code: clean } }), 'Code updated')}>Save code</Button>
      </div>
      <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
        <div className="rounded-xl bg-ink px-3 py-2">
          <div className="eyebrow">Sign-in link</div>
          <div className="flex items-center gap-2"><span className="flex-1 truncate font-mono text-xs">{access.joinUrl}</span><Button size="sm" variant="ghost" onClick={() => copyText(access.joinUrl, 'Link copied')}>Copy</Button></div>
        </div>
        <div className="rounded-xl bg-ink px-3 py-2">
          <div className="eyebrow">Link with code built in (for a QR code)</div>
          <div className="flex items-center gap-2"><span className="flex-1 truncate font-mono text-xs">{withCode}</span><Button size="sm" variant="ghost" onClick={() => copyText(withCode, 'Link copied')}>Copy</Button></div>
        </div>
      </div>
      <p className="mt-2 text-xs text-mute">Codes are letters and numbers only, case doesn’t matter. Changing the code doesn’t sign anyone out.</p>
    </Panel>
  );
}
